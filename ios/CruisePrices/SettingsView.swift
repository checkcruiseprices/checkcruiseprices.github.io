import SwiftUI

struct SettingsView: View {
    @EnvironmentObject var store: Store
    @AppStorage("notify") private var notify = false
    @AppStorage("notifyDates") private var notifyDates = false
    @AppStorage("faceID") private var lock = false
    @State private var denied = false
    @State private var leaving = false
    #if DEBUG
    @State private var demoPhone = CommandLine.arguments.contains("phone")
    #endif

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    NavigationLink { TagView() } label: { Label("Tag other reservations", systemImage: "tag") }
                } footer: {
                    Text("The app shows your own reservations: everything you imported or signed up yourself. Tag anyone else's to add it.")
                }
                Section {
                    NavigationLink { PhoneAlertsView() } label: { Label("Phone alerts", systemImage: "bell.badge") }
                } footer: {
                    Text("Get the tracker's news on your phone instead of by email.")
                }
                Section {
                    Toggle("Payment reminders", isOn: $notify)
                        .onChange(of: notify) { _, on in
                            remind(on) { notify = false }
                        }
                } footer: {
                    Text("14 and 3 days before final payment. Until phone alerts are on, this also announces price drops it finds in the background.")
                }
                Section {
                    Toggle("Key date reminders", isOn: $notifyDates)
                        .onChange(of: notifyDates) { _, on in
                            remind(on) { notifyDates = false }
                        }
                } footer: {
                    Text("At 9 AM on the day check-in, dining or excursions open, and the day before other deadlines.")
                }
                Section {
                    Toggle("Require Face ID", isOn: $lock)
                }
                Section {
                    Button("Sign out", role: .destructive) { leaving = true }
                } footer: {
                    Text("Version \(Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "")")
                }
            }
            .readable()
            .navigationTitle("Settings")
            #if DEBUG
            .navigationDestination(isPresented: $demoPhone) { PhoneAlertsView() }
            #endif
            .alert("Notifications are off for this app", isPresented: $denied) { Button("OK") {} } message: {
                Text("Turn them on in the Settings app, under Cruise Prices.")
            }
            .alert("Sign out of the tracker?", isPresented: $leaving) {
                Button("Sign out", role: .destructive) { Task { await store.signOut() } }
                Button("Cancel", role: .cancel) {}
            } message: { Text("You'll need a new emailed code to sign back in.") }
        }
    }

    private func remind(_ on: Bool, off: @escaping () -> Void) {
        Task {
            if on, await !Reminders.ask() { off(); denied = true; return }
            await Reminders.update(store.cruises)
            CruisePricesApp.scheduleRefresh()
        }
    }
}

/// Everyone else's sign-ups, to bring one into the app. Also where hidden ones of your own come back.
struct TagView: View {
    @EnvironmentObject var store: Store
    @State private var list: [OtherSignup]?
    @State private var problem: String?
    @State private var search = ""
    @State private var saving: Int?

    private var found: [OtherSignup] {
        let words = search.lowercased().split(separator: " ")
        return (list ?? []).filter { o in
            let hay = [o.email, o.line, o.ship, o.cabin, o.sail, Day.long(o.sail)].joined(separator: " ").lowercased()
            return words.allSatisfy { hay.contains($0) }
        }
        .sorted { ($0.shown ? 0 : 1, $0.mine ? 0 : 1, $0.sail) < ($1.shown ? 0 : 1, $1.mine ? 0 : 1, $1.sail) }
    }

    var body: some View {
        List {
            if let problem { Label(problem, systemImage: "exclamationmark.triangle").foregroundStyle(Color.watch) }
            ForEach(found) { o in
                Button { flip(o) } label: {
                    HStack(alignment: .top) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(o.ship.isEmpty ? (o.line.isEmpty ? "Unfinished sign-up" : o.line) : o.ship).font(.headline)
                            Text([o.sail.isEmpty ? "" : Day.long(o.sail), o.cabin].filter { !$0.isEmpty }.joined(separator: " · "))
                                .font(.subheadline).foregroundStyle(.secondary)
                            Text(o.mine ? "Yours, hidden" : o.email).font(.subheadline).foregroundStyle(.secondary)
                        }
                        Spacer()
                        if saving == o.row { ProgressView() }
                        else { Image(systemName: o.shown ? "tag.fill" : "tag").foregroundStyle(o.shown ? Color.brand : Color.secondary) }
                    }
                }
                .foregroundStyle(.primary)
                .accessibilityValue(o.shown ? "Tagged" : "Not tagged")
                .disabled(saving != nil)
            }
        }
        .readable()
        .overlay {
            if list == nil && problem == nil { ProgressView() }
            else if !search.isEmpty && found.isEmpty { ContentUnavailableView.search(text: search) }
        }
        .searchable(text: $search, prompt: "Email, ship or date")
        .navigationTitle("Tag reservations")
        .navigationBarTitleDisplayMode(.inline)
        .task { await load() }
        .refreshable { await load() }
    }

    private func load() async {
        do { list = try await store.others(); problem = nil } catch is CancellationError {} catch { problem = error.localizedDescription }
    }

    private func flip(_ o: OtherSignup) {
        saving = o.row
        Task {
            do {
                try await store.change("tag", row: o.row, ["shown": !o.shown])
                await load()
            } catch { problem = error.localizedDescription }
            saving = nil
        }
    }
}

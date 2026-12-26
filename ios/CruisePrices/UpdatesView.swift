import SwiftUI

/// What the tracker used to email: drops, daily prices, sailings that went off sale, what the importer did.
struct UpdatesView: View {
    @EnvironmentObject var store: Store
    @State private var path: [Update] = []

    private struct DayGroup: Identifiable { let id: String; let items: [Update] }

    private var days: [DayGroup] {
        Dictionary(grouping: store.updates?.updates ?? [], by: \.day).sorted { $0.key > $1.key }
            .map { DayGroup(id: $0.key, items: $0.value.sorted { $0.at > $1.at }) }
    }

    var body: some View {
        NavigationStack(path: $path) {
            List {
                if let e = store.updatesError { Label(e, systemImage: "exclamationmark.triangle").foregroundStyle(Color.watch) }
                if let u = store.updates, !u.phone, !u.updates.isEmpty {
                    Section { } footer: { Text("New updates are going to your email. Change that in Settings, under Phone alerts.") }
                }
                ForEach(days) { d in
                    Section(Day.heading(d.id)) {
                        ForEach(d.items) { u in NavigationLink(value: u) { row(u) } }
                    }
                }
            }
            .readable()
            .overlay {
                if let u = store.updates {
                    if u.updates.isEmpty {
                        ContentUnavailableView("No updates yet", systemImage: "bell",
                            description: Text(u.phone ? "Price drops and other news from the tracker show up here."
                                                      : "Turn on phone alerts in Settings to get the tracker's news here instead of by email."))
                    }
                } else if store.updatesError == nil { ProgressView() }
            }
            .navigationTitle("Updates")
            .navigationDestination(for: Update.self) { UpdateView(update: $0) }
            .navigationDestination(for: Int.self) { CruiseDetailView(row: $0) }
            .refreshable { await store.refreshUpdates() }
            .onAppear { store.markUpdatesRead() }
            .onChange(of: store.updates?.updates.first?.id) { store.markUpdatesRead() }
        }
        #if DEBUG
        .onAppear { if CommandLine.arguments.contains("update"), let u = store.updates?.updates.first { path = [u] } }
        #endif
    }

    private func row(_ u: Update) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            HStack {
                Text(u.kind).foregroundStyle(u.good ? Color.good : .secondary)
                Spacer()
                Text(u.time).foregroundStyle(.secondary)
            }
            .font(.subheadline)
            Text(u.title)
        }
    }
}

struct UpdateView: View {
    @EnvironmentObject var store: Store
    let update: Update

    var body: some View {
        List {
            Section {
                VStack(alignment: .leading, spacing: 6) {
                    Text("\(update.kind), \(update.time)").font(.subheadline).foregroundStyle(update.good ? Color.good : .secondary)
                    Text(update.title).font(.title3.bold())
                }
                .padding(.vertical, 4)
            }
            if store.cruises.contains(where: { $0.row == update.row }) {
                Section { NavigationLink("Open this cruise", value: update.row) }
            }
            Section { Text(update.text).textSelection(.enabled) }
            if !update.links.isEmpty {
                Section {
                    ForEach(update.links, id: \.self) { l in
                        if let url = URL(string: l.url) { Link(l.name, destination: url) }
                    }
                }
            }
        }
        .readable()
        .navigationTitle(Day.heading(update.day))
        .navigationBarTitleDisplayMode(.inline)
    }
}

/// Setting up alerts that arrive while the app is closed, through our alerts page on the
/// Home Screen (a SideStore app can't receive them itself), and turning the emails off once they do.
struct PhoneAlertsView: View {
    @EnvironmentObject var store: Store
    @Environment(\.openURL) private var openURL
    @State private var phone: API.Phone?
    @State private var busy = false
    @State private var tested = false
    @State private var copied = false
    @State private var problem: String?

    var body: some View {
        Form {
            if let phone {
                Section {
                    Link("Open the alerts page", destination: URL(string: "https://checkcruiseprices.github.io/app/alerts/")!)
                    Button(copied ? "Copied" : "Copy your private code") { UIPasteboard.general.string = phone.topic; copied = true }
                } header: { Text("1. Connect Cruise Alerts") } footer: {
                    Text("Add the page to your Home Screen from Safari's Share menu, open Cruise Alerts there, and paste the code. The code works once. To connect again, come back here for a new one.")
                }
                Section {
                    Button("Send a test alert") { run { try await store.testPhone(); tested = true } }.disabled(busy)
                } header: { Text("2. Test it") } footer: {
                    if tested { Text("Sent. It should arrive within a few seconds.") }
                }
                Section {
                    Toggle("Alerts here instead of email", isOn: Binding(get: { phone.on }, set: { on in
                        run { self.phone = try await store.setPhone(on: on) }
                    }))
                    .disabled(busy || !(tested || phone.on))
                } header: { Text("3. Switch over") } footer: {
                    Text("\(tested || phone.on ? "" : "Send a test first. ")Covers \(phone.addresses.joined(separator: " and ")). The weekly summary still comes by email, and nobody else's emails change. If Apple doesn't accept an alert, the email is sent.")
                }
            }
            if let problem { Section { Label(problem, systemImage: "exclamationmark.triangle").foregroundStyle(Color.watch) } }
        }
        .readable()
        .overlay { if phone == nil && problem == nil { ProgressView() } }
        .navigationTitle("Phone alerts")
        .navigationBarTitleDisplayMode(.inline)
        .task { run { phone = try await store.phoneAlerts() } }
    }

    private func run(_ work: @escaping () async throws -> Void) {
        busy = true
        problem = nil
        Task {
            do { try await work() } catch is CancellationError {} catch { problem = error.localizedDescription }
            busy = false
        }
    }
}

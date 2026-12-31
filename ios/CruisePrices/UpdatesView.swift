import SwiftUI

/// What the tracker used to email: drops, daily prices, sailings that went off sale, what the importer did.
/// CruisePages.html draws the list and each update; the screens they open are the app's.
struct UpdatesView: View {
    @EnvironmentObject var store: Store
    @State private var path = NavigationPath()          // holds updates and the cruises opened from them

    var body: some View {
        NavigationStack(path: $path) {
            page("updates", store.updates?.updates ?? [])
                .navigationTitle("Updates")
                .navigationBarTitleDisplayMode(.inline)
                .navigationDestination(for: Update.self) { u in
                    page("update", [u]).navigationTitle(Day.heading(u.day)).navigationBarTitleDisplayMode(.inline)
                }
                .navigationDestination(for: Int.self) { CruiseDetailView(row: $0) }
                .onAppear { store.markUpdatesRead() }
                .onChange(of: store.updates?.updates.first?.id) { store.markUpdatesRead() }
        }
        #if DEBUG
        .onAppear {
            let a = CommandLine.arguments
            if a.contains("update"), path.isEmpty, let u = store.updates?.updates.first {
                path.append(u)
                if a.contains("opened") { path.append(u.row) }
            }
        }
        #endif
    }

    private func page(_ name: String, _ list: [Update]) -> some View {
        PageView(state: store.updatesPage(name, list), ask: ask) { await store.refreshUpdates() }
            .ignoresSafeArea(.container, edges: .bottom)
    }

    private func ask(_ a: PageAsk) {
        let all = store.updates?.updates ?? []
        switch a.op {
        case "push":
            if let row = a.more["row"] as? Int, store.cruises.contains(where: { $0.row == row }) { path.append(row) }
            else if let u = all.first(where: { $0.id == a["update"] }) { path.append(u) }
        case "questions": store.goTo = "questions"
        case "safari":         // only a link the tracker sent with an update
            if all.contains(where: { $0.links.contains { $0.url == a["url"] } }), let u = URL(string: a["url"]), u.scheme == "https" { UIApplication.shared.open(u) }
        default: break
        }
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

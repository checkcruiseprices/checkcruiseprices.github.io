import SwiftUI
import BackgroundTasks
import LocalAuthentication

@main
struct CruisePricesApp: App {
    @StateObject private var store = Store()
    @Environment(\.scenePhase) private var phase

    var body: some Scene {
        WindowGroup {
            Root().environmentObject(store).tint(.brand)
        }
        .onChange(of: phase) { _, now in
            if now == .background { Self.scheduleRefresh() }
        }
        .backgroundTask(.appRefresh(Reminders.refreshTask)) {
            await Self.scheduleRefresh()
            guard Reminders.on, Keychain.token != nil,
                  let data = try? await API.call("cruises"),
                  let list = try? API.decode(API.CruiseList.self, data) else { return }
            await Reminders.update(list.cruises, announceDrops: true)
        }
    }

    /// iOS decides when: usually a few times a day for an app that's opened often.
    static func scheduleRefresh() {
        guard Reminders.on, Keychain.token != nil else { return }
        let r = BGAppRefreshTaskRequest(identifier: Reminders.refreshTask)
        r.earliestBeginDate = Date(timeIntervalSinceNow: 2 * 3600)
        try? BGTaskScheduler.shared.submit(r)
    }
}

struct Root: View {
    @EnvironmentObject var store: Store
    @Environment(\.scenePhase) private var phase
    @AppStorage("faceID") private var lock = false
    @State private var unlocked = false
    @State private var tab = Root.firstTab

    static var firstTab: String {
        #if DEBUG
        if let t = ["quote", "updates", "questions", "settings"].first(where: CommandLine.arguments.contains) { return t }
        #endif
        return "cruises"
    }

    var body: some View {
        Group {
            if !store.signedIn {
                SignInView()
            } else {
                TabView(selection: $tab) {
                    CruiseListView().tabItem { Label("Cruises", systemImage: "ferry") }
                        .badge(store.roomsDue).tag("cruises")
                    QuoteView().tabItem { Label("Quote", systemImage: "doc.text.magnifyingglass") }.tag("quote")
                    UpdatesView().tabItem { Label("Updates", systemImage: "bell") }
                        .badge(store.unread).tag("updates")
                    QuestionsView().tabItem { Label("Questions", systemImage: "questionmark.bubble") }
                        .badge(store.openQuestions).tag("questions")
                    SettingsView().tabItem { Label("Settings", systemImage: "gearshape") }.tag("settings")
                }
                // iPad: the iPhone's tab bar along the bottom. The one at the top has no room for all five and hides Settings.
                .environment(\.horizontalSizeClass, .compact)
            }
        }
        // Client names: covered while locked, and in the app switcher when the lock is on
        .overlay { if lock && store.signedIn && (!unlocked || phase != .active) { LockView(unlock: unlock) } }
        .onChange(of: phase) { _, now in
            if now == .background { unlocked = false }
            if now == .active {
                if lock && !unlocked { unlock() }
                Task { await load() }
            }
        }
        .task { await load() }
        .onChange(of: store.goTo) { _, t in if let t { tab = t; store.goTo = nil } }
        #if DEBUG
        .task {                      // screenshots of an iPad on its side
            guard CommandLine.arguments.contains("sideways") else { return }
            try? await Task.sleep(for: .seconds(1))
            (UIApplication.shared.connectedScenes.first as? UIWindowScene)?.requestGeometryUpdate(.iOS(interfaceOrientations: .landscapeRight))
        }
        #endif
        .onOpenURL(perform: follow)
        #if DEBUG
        .task {                      // follows a sign-up alert's link, at launch ("linked") or with another tab open ("linked later")
            let a = CommandLine.arguments
            guard a.contains("linked") else { return }
            if a.contains("later") { tab = "settings"; try? await Task.sleep(for: .seconds(4)) }
            follow(URL(string: "cruiseprices://signup?row=12")!)
        }
        #endif
        .fullScreenCover(item: $store.check) { CheckPageView(page: $0) }
    }

    /// A link from the alerts page
    private func follow(_ url: URL) {
        if url.host() == "updates" { tab = "updates"; Task { await store.refreshUpdates() } }
        if url.host() == "signup", store.signedIn, let s = SignUp(url) { tab = "cruises"; store.check = nil; store.signUp = s }
        if url.host() == "check", store.signedIn { store.check = PageToCheck(url) }
    }

    private func load() async {
        await store.refresh()
        await store.refreshUpdates()
        await store.refreshQuestions()
    }

    private func unlock() {
        let ctx = LAContext()
        guard ctx.canEvaluatePolicy(.deviceOwnerAuthentication, error: nil) else { unlocked = true; return }   // no passcode set
        ctx.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: "Unlock your cruises") { ok, _ in
            Task { @MainActor in unlocked = ok }
        }
    }
}

struct LockView: View {
    let unlock: () -> Void
    var body: some View {
        ZStack {
            Color(.systemBackground).ignoresSafeArea()
            VStack(spacing: 16) {
                Image(systemName: "lock.fill").font(.largeTitle).foregroundStyle(.secondary)
                Button("Unlock", action: unlock).buttonStyle(.borderedProminent)
            }
        }
    }
}

struct SignInView: View {
    @EnvironmentObject var store: Store
    @State private var pairing: API.Pairing?
    @State private var code = ""
    @State private var busy = false
    @State private var problem: String?
    @FocusState private var typing: Bool

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    VStack(alignment: .leading, spacing: 8) {
                        Image(systemName: "ferry.fill").font(.system(size: 40)).foregroundStyle(Color.brand)
                        Text("Cruise Prices").font(.largeTitle.bold())
                        Text("See what your tracked cruises cost today, and change what's tracked.").foregroundStyle(.secondary)
                    }
                    .padding(.vertical, 8)
                }
                if let pairing {
                    Section {
                        TextField("8-digit code", text: $code)
                            .keyboardType(.numberPad).textContentType(.oneTimeCode)
                            .font(.title2.monospacedDigit()).focused($typing)
                        Button("Sign in") { finish(pairing) }
                            .disabled(busy || code.filter(\.isNumber).count != 8)
                    } footer: {
                        Text("Sent to \(pairing.sentTo). It works for 10 minutes.")
                    }
                    Section { Button("Send a new code", action: send).disabled(busy) }
                } else {
                    Section {
                        Button("Email me a code", action: send).disabled(busy)
                    } footer: {
                        Text("The code goes to your Ships Afloat inbox. You only do this once on each device.")
                    }
                }
                if let problem = problem ?? store.error {
                    Section { Label(problem, systemImage: "exclamationmark.triangle").foregroundStyle(.red) }
                }
            }
            .readable()
            .overlay { if busy { ProgressView() } }
        }
    }

    private func send() {
        run { pairing = try await store.requestCode(); code = ""; typing = true }
    }

    private func finish(_ p: API.Pairing) {
        run { try await store.finish(p, code: code) }
    }

    private func run(_ work: @escaping () async throws -> Void) {
        busy = true
        problem = nil
        store.error = nil
        Task {
            do { try await work() } catch { problem = error.localizedDescription }
            busy = false
        }
    }
}

/// Keeps a list's lines a readable length on a wide iPad screen: a column in the middle. Narrower screens keep the usual edges.
private struct Readable: ViewModifier {
    @State private var width: CGFloat = 0
    private let column: CGFloat = 720

    func body(content: Content) -> some View {
        content
            .contentMargins(.horizontal, width > column + 40 ? (width - column) / 2 : nil, for: .scrollContent)
            .background { GeometryReader { g in Color.clear.onAppear { width = g.size.width }.onChange(of: g.size.width) { _, w in width = w } } }
    }
}

extension View {
    func readable() -> some View { modifier(Readable()) }
}

extension Color {
    static let brand = Color(uiColor: UIColor { $0.userInterfaceStyle == .dark ? UIColor(red: 0.40, green: 0.82, blue: 0.80, alpha: 1)
                                                                               : UIColor(red: 0.055, green: 0.431, blue: 0.486, alpha: 1) })
    static let good = Color(uiColor: UIColor { $0.userInterfaceStyle == .dark ? UIColor(red: 0.36, green: 0.80, blue: 0.53, alpha: 1)
                                                                              : UIColor(red: 0.07, green: 0.47, blue: 0.27, alpha: 1) })
    static let watch = Color(uiColor: UIColor { $0.userInterfaceStyle == .dark ? UIColor(red: 0.96, green: 0.72, blue: 0.35, alpha: 1)
                                                                               : UIColor(red: 0.60, green: 0.35, blue: 0.00, alpha: 1) })
}

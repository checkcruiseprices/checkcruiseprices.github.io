import SwiftUI
import SafariServices

/// One cruise. CruisePages.html draws the page; the sheets, alerts and everything its buttons do are the app's.
struct CruiseDetailView: View {
    @EnvironmentObject var store: Store
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    let row: Int
    var new = false                     // from a sign-up's alert: the list may not have it yet
    @State private var looked = false
    @State private var sheet: Sheet?
    @State private var asking: Question?
    @State private var busy = false
    @State private var pricing = false
    @State private var message: String?

    enum Sheet: String, Identifiable { case edit, reprice, watch; var id: String { rawValue } }
    struct Question { let title, text, button: String; let ask: PageAsk }

    var body: some View {
        if let c = store.cruises.first(where: { $0.row == row }) {
            content(c)
        } else if new, !looked {
            ProgressView("Getting this sign-up…").task { await store.find(row); looked = true }
        } else if new {
            ContentUnavailableView {
                Label("Sign-up not found", systemImage: "questionmark.circle")
            } description: {
                Text(store.error ?? "It isn't in the tracker anymore.")
            } actions: {
                Button("Try again") { looked = false }
            }
        } else {
            ContentUnavailableView("Not in the app", systemImage: "eye.slash", description: Text("You can bring it back in Settings."))
        }
    }

    private func content(_ c: Cruise) -> some View {
        PageView(state: store.page("cruise", [c]), ask: { ask($0, c) }, refresh: { await store.refresh() })
        .ignoresSafeArea(.container, edges: .bottom)
        .navigationTitle(c.title)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { Button("Edit") { sheet = .edit } }
        .modifier(PricePage(row: row, open: $pricing))
        .disabled(busy || pricing)
        .overlay { if busy || pricing { ProgressView() } }
        .alert(asking?.title ?? "", isPresented: Binding(get: { asking != nil }, set: { if !$0 { asking = nil } }), presenting: asking) { q in
            Button(q.button, role: .destructive) { change(q.ask) }
            Button("Cancel", role: .cancel) {}
        } message: { Text($0.text) }
        .alert(message ?? "", isPresented: Binding(get: { message != nil }, set: { if !$0 { message = nil } })) { Button("OK") {} }
        .sheet(item: $sheet) { s in
            switch s {
            case .edit: EditView(cruise: c)
            case .reprice: RepriceView(cruise: c) { message = $0 }
            case .watch: AddWatchView(from: c)
            }
        }
        #if DEBUG
        .onAppear {
            if CommandLine.arguments.contains("edit") { sheet = .edit }
            if CommandLine.arguments.contains("reprice") { sheet = .reprice }
        }
        #endif
    }

    /// Everything a button on the page can do. The page is loaded from the web, so it can only ask for these.
    private func ask(_ a: PageAsk, _ c: Cruise) {
        guard !busy, !pricing else { return }
        switch a.op {
        case "price": pricing = true
        case "sheet": sheet = Sheet(rawValue: a["name"])
        case "copy":
            UIPasteboard.general.string = a["text"]
            message = a["say"].isEmpty ? nil : a["say"]
        case "safari":
            // Only opens it. CruisingPower's terms rule out reading it automatically or keeping its sign-in here.
            guard let u = URL(string: a["url"]), u.scheme == "https", u.query() == nil, u.host() == "www.cruisingpower.com" || PricePage.sites.contains(u.host() ?? "") else { return }
            if !a["copy"].isEmpty { UIPasteboard.general.string = a["copy"] }
            openURL(u)
        case "change":
            if let q = a.more["ask"] as? [String: String] {
                asking = Question(title: q["title"] ?? "Are you sure?", text: q["text"] ?? "", button: q["button"] ?? "Yes", ask: a)
            } else { change(a) }
        default: break
        }
    }

    private func change(_ a: PageAsk) {
        guard ["stop", "tag"].contains(a["action"]), let body = a.more["body"] as? [String: Any] else { return }
        busy = true
        Task {
            do {
                try await store.change(a["action"], row: row, body)
                if a.more["leave"] as? Bool == true { dismiss() }
            } catch { message = error.localizedDescription }
            busy = false
        }
    }
}

/// Opens this sailing on the cruise line's own site. Royal Caribbean, Celebrity and Carnival open in the page reader, which
/// also saves the room prices it sees to the tracker; the rest open in Safari's viewer.
struct PricePage: ViewModifier {
    @EnvironmentObject var store: Store
    let row: Int
    @Binding var open: Bool             // true from the tap until the page is up
    @StateObject private var browser = QuoteBrowser(.capture)
    @State private var reading = false
    @State private var page: Page?
    @State private var problem: String?

    struct Page: Identifiable { let url: URL; var id: URL { url } }

    static let lines = ["Royal Caribbean", "Celebrity", "Norwegian", "Carnival", "Princess", "Holland America"]
    static let sites = QuoteBrowser.sites

    func body(content: Content) -> some View {
        content
        .onChange(of: open) { _, now in if now { find() } }
        .alert("The page didn't open", isPresented: Binding(get: { problem != nil }, set: { if !$0 { problem = nil } })) { Button("OK") {} } message: { Text(problem ?? "") }
        .sheet(item: $page) { SafariPage(url: $0.url).ignoresSafeArea() }
        .fullScreenCover(isPresented: $reading, onDismiss: { browser.closeAll(); Task { await store.refresh() } }) {
            NavigationStack {
                BrowserView(browser: browser)
                    .ignoresSafeArea(.container, edges: .bottom)
                    .navigationTitle(browser.title)
                    .navigationBarTitleDisplayMode(.inline)
                    .toolbar { PageButtons(browser: browser) { reading = false } }
            }
        }
    }

    private func find() {
        Task {
            do {
                let u = try await store.pricePage(row)
                if browser.openPage(u, front: true) != nil { reading = true } else { page = Page(url: u) }
            } catch is CancellationError {
            } catch { problem = error.localizedDescription }
            open = false
        }
    }
}

struct SafariPage: UIViewControllerRepresentable {
    let url: URL
    func makeUIViewController(context: Context) -> SFSafariViewController { SFSafariViewController(url: url) }
    func updateUIViewController(_ v: SFSafariViewController, context: Context) {}
}

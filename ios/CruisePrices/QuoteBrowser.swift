import CryptoKit
import SwiftUI
import WebKit

/// Runs the Cruise Quote and Category Capture Chrome extensions inside the app (QuoteWeb.json, built by make_quote.py).
/// Cruise-line pages open in ordinary web views, one at a time, and the extensions' own code reads what's on them.
/// Nothing is clicked, nothing is retried, and a page the site refuses ends the run.
@MainActor
final class QuoteBrowser: NSObject, ObservableObject {
    enum Mode { case quote, capture }

    /// A page you can see: opened by you, or brought forward because it wouldn't finish in the background
    @Published private(set) var front: Int?
    @Published private(set) var open: [Int] = []
    @Published private(set) var title = ""
    @Published private(set) var loading = false
    @Published var problem: String?
    let mode: Mode
    let host = UIView()
    private var pages: [Int: WKWebView] = [:]
    private var panel: WKWebView?
    private var nextID = 1
    private var saved: [String: Any] = [:]
    private var watching: [NSKeyValueObservation] = []
    private var refused: Set<Int> = []       // pages the site answered with "no" (403 and the like)
    private var failed: [Int: String] = [:]  // pages that never arrived: no connection

    /// The quote's own code: the copy in the app, or a newer one from the public site (kept on the phone), so most changes need no app update
    private static var web: [String: String] = {
        let inApp = Bundle.main.url(forResource: "QuoteWeb", withExtension: "json").flatMap { try? Data(contentsOf: $0) }.flatMap(read) ?? [:]
        let kept = (try? Data(contentsOf: newest)).flatMap(read) ?? [:]
        return made(kept) > made(inApp) ? kept : inApp
    }()
    private static let newest = URL.applicationSupportDirectory.appending(path: "QuoteWeb.json")
    private static let source = URL(string: "https://checkcruiseprices.github.io/ios/CruisePrices/QuoteWeb.json")!
    private static var looked = Date.distantPast
    nonisolated private static func made(_ w: [String: String]) -> Int { Int(w["made"] ?? "") ?? 0 }

    /// Only a complete copy that this version of the app can run
    nonisolated private static func read(_ data: Data) -> [String: String]? {
        guard let w = try? JSONDecoder().decode([String: String].self, from: data), w["panel"]?.contains("getQuotes") == true, w["shim"] != nil,
              let needs = Int(w["needs"] ?? ""), needs <= Int(Bundle.main.infoDictionary?["CFBundleVersion"] as? String ?? "") ?? 0 else { return nil }
        return w
    }

    /// Looks for a newer quote on the public site. It takes over at once unless you've started one; then it waits for the next launch.
    func refresh() async {
        guard mode == .quote, Self.looked.timeIntervalSinceNow < -120 else { return }
        Self.looked = .now
        var r = URLRequest(url: Self.source)
        r.cachePolicy = .reloadIgnoringLocalCacheData
        guard let (data, response) = try? await Self.session.data(for: r), (response as? HTTPURLResponse)?.statusCode == 200,
              let w = Self.read(data), Self.made(w) > Self.made(Self.web) else { return }
        try? FileManager.default.createDirectory(at: URL.applicationSupportDirectory, withIntermediateDirectories: true)
        try? data.write(to: Self.newest, options: .atomic)
        let busy = try? await panel?.evaluateJavaScript("running || document.getElementById('message').value !== ''") as? Bool
        guard busy == false, pages.isEmpty else { return }
        Self.web = w
        panel?.loadHTMLString(w["panel"] ?? "", baseURL: nil)
    }

    private static let world = WKContentWorld.world(name: "cruise-prices")
    static let sites = ["www.royalcaribbean.com", "www.celebritycruises.com", "www.carnival.com", "www.ncl.com", "www.princess.com",
                        "www.hollandamerica.com", "www.seabourn.com", "www.vikingcruises.com"]
    /// The cruise lines' public searches the quote may ask (finder.js). Nothing else, and never a booking.
    private static let searches = ["https://www.royalcaribbean.com/cruises/graph", "https://www.celebritycruises.com/graph", "https://www.carnival.com/cruisesearch/api/search?",
                                   "https://www.ncl.com/api/v2/vacations/search?", "https://www.ncl.com/api/vacation-builder/v2/itinerary/",
                                   "https://www.princess.com/assetroot/js/global/princess-libs.combined.js", "https://gw.api.princess.com/pcl-web/internal/resdb/",
                                   "https://gw.api.princess.com/pcl-web/internal/caps/pc/pricing/v1/cruises", "https://www.hollandamerica.com/search/halcruisesearch?",
                                   "https://www.hollandamerica.com/api/v2/", "https://www.seabourn.com/search/sbncruisesearch?"]
    private static let session: URLSession = {
        let c = URLSessionConfiguration.ephemeral       // no cookies or history kept
        c.timeoutIntervalForRequest = 45
        return URLSession(configuration: c)
    }()
    private var file: URL { URL.applicationSupportDirectory.appending(path: mode == .quote ? "quote.json" : "capture.json") }

    init(_ mode: Mode) {
        self.mode = mode
        super.init()
        host.backgroundColor = .systemGroupedBackground
        if let d = try? Data(contentsOf: file), let o = try? JSONSerialization.jsonObject(with: d) as? [String: Any] { saved = o }
        #if DEBUG
        if CommandLine.arguments.contains("-demo") { saved = mode == .quote ? Demo.quote : [:] }
        #endif
        if mode == .quote { makePanel() }
        #if DEBUG
        if mode == .quote && CommandLine.arguments.contains("read") { readDemoPage() }
        if mode == .quote && CommandLine.arguments.contains("live") { askLive() }
        #endif
    }

    #if DEBUG
    /// A made-up room page at Royal Caribbean's address, loaded without the network: checks that the page's scripts, the app and the
    /// quote really talk to each other on iOS.
    private func readDemoPage() {
        saved["readings"] = nil
        let day = Demo.day(200), q = "?sailDate=\(day)&shipCode=OA&packageCode=OA3&r0a=2&r0c=0"
        guard let id = openPage(URL(string: "https://www.royalcaribbean.com/room-selection/type-and-subtype" + q)!, front: false, html: Demo.roomPage(day)) else { return }
        Task {
            try? await Task.sleep(for: .seconds(6))
            close(id)
            _ = try? await panel?.evaluateJavaScript("document.getElementById('rooms').scrollIntoView(); 0")
        }
    }
    #endif

    #if DEBUG
    /// Types a request and presses Get quotes, against Princess's real public search: checks the whole way through on iOS.
    private func askLive() {
        saved = [:]
        Task {
            for _ in 0..<30 {
                try? await Task.sleep(for: .seconds(1))
                if (try? await panel?.evaluateJavaScript("document.readyState === 'complete' && !!document.getElementById('getQuotes')")) as? Bool == true { break }
            }
            try? await Task.sleep(for: .seconds(2))
            let year = Calendar.current.component(.year, from: .now) + 1
            _ = try? await panel?.callAsyncJavaScript("""
                const m = document.getElementById('message');
                m.value = 'Princess sailing from Fort Lauderdale in March of ' + year + '. Any ship, 7 nights, balcony and suite';
                m.dispatchEvent(new Event('input'));
                document.getElementById('getQuotes').click();
                """, arguments: ["year": year], in: nil, contentWorld: .page)
        }
    }
    #endif

    /// Signing out forgets the quote and everything else kept here.
    static func forget() {
        for name in ["quote.json", "capture.json", "letterhead.json"] {
            try? FileManager.default.removeItem(at: URL.applicationSupportDirectory.appending(path: name))
        }
    }

    /// Room codes checked today, "RCCL|OA|2027-01-08|2|0" → "2026-12-23"
    var checked: [String: String] { saved["done"] as? [String: String] ?? [:] }

    // MARK: web views

    private func makePanel() {
        let c = WKWebViewConfiguration()
        c.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "cq")
        let v = WKWebView(frame: .zero, configuration: c)
        v.navigationDelegate = self
        v.scrollView.keyboardDismissMode = .interactive
        v.isOpaque = false
        v.backgroundColor = .systemGroupedBackground
        panel = v
        add(v)
        v.loadHTMLString(Self.web["panel"] ?? "", baseURL: nil)
    }

    private func add(_ v: UIView) {
        v.frame = host.bounds
        v.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        host.addSubview(v)
        arrange()
    }

    /// The page in front, or the quote on top of whatever is loading behind it
    private func arrange() {
        if let front, let v = pages[front] { host.bringSubviewToFront(v) } else if let panel { host.bringSubviewToFront(panel) }
        for (id, v) in pages { v.accessibilityElementsHidden = id != front }
        panel?.accessibilityElementsHidden = front != nil
        open = pages.keys.sorted()
        watching = []
        title = ""
        loading = false
        if let front, let v = pages[front] {
            watching = [v.observe(\.url, options: [.initial, .new]) { [weak self] v, _ in MainActor.assumeIsolated { self?.title = v.url?.host() ?? "" } },
                        v.observe(\.isLoading, options: [.initial, .new]) { [weak self] v, _ in MainActor.assumeIsolated { self?.loading = v.isLoading } }]
        }
        // A run takes minutes: don't let the screen lock end it
        UIApplication.shared.isIdleTimerDisabled = !pages.isEmpty
    }

    @discardableResult
    func openPage(_ url: URL, front show: Bool, html: String? = nil) -> Int? {
        guard url.scheme == "https", Self.sites.contains(url.host() ?? "") else { return nil }
        let c = WKWebViewConfiguration()
        // Pages read in the background use the desktop layout the extension was made for; one you browse yourself fits the phone
        c.defaultWebpagePreferences.preferredContentMode = show ? .mobile : .desktop
        let u = c.userContentController
        u.addScriptMessageHandler(self, contentWorld: Self.world, name: "cq")
        let own = mode == .quote ? "quote" : "capture"
        u.addUserScript(WKUserScript(source: (Self.web["shim"] ?? "") + "\n" + (Self.web[own] ?? ""), injectionTime: .atDocumentEnd, forMainFrameOnly: true, in: Self.world))
        u.addUserScript(WKUserScript(source: Self.web[own + "Page"] ?? "", injectionTime: .atDocumentEnd, forMainFrameOnly: true, in: .page))
        let v = WKWebView(frame: host.bounds, configuration: c)
        v.uiDelegate = self
        v.navigationDelegate = self
        v.allowsBackForwardNavigationGestures = true
        let id = nextID
        nextID += 1
        pages[id] = v
        if show { front = id }
        add(v)
        if let html { v.loadHTMLString(html, baseURL: url) } else { v.load(URLRequest(url: url)) }
        return id
    }

    func close(_ id: Int) {
        guard let v = pages.removeValue(forKey: id) else { return }
        v.stopLoading()
        v.configuration.userContentController.removeAllScriptMessageHandlers()
        v.removeFromSuperview()
        refused.remove(id)
        failed[id] = nil
        if front == id { front = nil }
        arrange()
    }

    func closeAll() { pages.keys.forEach(close) }
    func show(_ id: Int?) { front = id.flatMap { pages[$0] == nil ? nil : $0 }; arrange() }
    func reload() { if let front { pages[front]?.reload() } }
    func back() { if let front { pages[front]?.goBack() } }

    enum Reading { case waiting, saved, problem(String), refused, offline(String) }

    /// How a page opened for its prices is doing. The capture script's note on the page is the one place that says so.
    func reading(_ id: Int) async -> Reading {
        if refused.contains(id) { return .refused }
        if let why = failed[id] { return .offline(why) }
        guard let v = pages[id] else { return .waiting }
        let look = "[document.getElementById('ccp-capture-badge')?.textContent || '', document.title].join('\\n')"
        guard let text = try? await v.evaluateJavaScript(look, in: nil, contentWorld: Self.world) as? String else { return .waiting }
        let parts = text.split(separator: "\n", maxSplits: 1, omittingEmptySubsequences: false).map(String.init)
        if parts[0].hasPrefix("Captured ✓") { return .saved }
        if parts[0].hasPrefix("Capture: ") { return .problem(String(parts[0].dropFirst(9))) }
        return parts.last?.hasPrefix("Access Denied") == true ? .refused : .waiting
    }

    // MARK: what the extensions ask for (shim.js)

    private func answer(_ m: [String: Any]) async throws -> [String: Any] {
        switch m["op"] as? String {
        case "get":
            guard let keys = m["keys"] as? [String] else { return ["values": saved] }
            return ["values": saved.filter { keys.contains($0.key) }]
        case "set":
            let new = m["values"] as? [String: Any] ?? [:]
            saved.merge(new) { $1 }
            changed(new.mapValues { ["newValue": $0] })
        case "remove":
            let keys = (m["keys"] as? [String] ?? []).filter { saved[$0] != nil }
            keys.forEach { saved[$0] = nil }
            changed(Dictionary(uniqueKeysWithValues: keys.map { ($0, [String: Any]()) }))
        case "open":
            guard let url = URL(string: m["url"] as? String ?? ""), let id = openPage(url, front: m["active"] as? Bool ?? false) else {
                throw APIError(message: "That page isn't on a cruise line's site.")
            }
            return ["id": id]
        case "close": close(m["id"] as? Int ?? 0)
        case "front": show(m["id"] as? Int)
        case "which": return ["id": front ?? 0]
        case "search": return try await carnivalSearch(m["id"] as? Int ?? 0, m["url"] as? String ?? "")
        case "fetch": return try await fetch(m)
        case "template": return try await template()
        case "think": return try await OnDeviceAI.answer(m)
        case "copy": UIPasteboard.general.string = m["text"] as? String
        case "shareText": share(m["text"] as? String ?? "")
        case "shareFile":
            guard let data = Data(base64Encoded: m["data"] as? String ?? "") else { throw APIError(message: "The document didn't come out right.") }
            let name = (m["name"] as? String ?? "").replacingOccurrences(of: "/", with: "-")
            let url = URL.temporaryDirectory.appending(path: name.isEmpty ? "Cruise Quote.docx" : name)
            try data.write(to: url, options: .atomic)
            share(url)
        case "capture":
            let data = try await API.call("capture", ["capture": m["capture"] ?? [:]])
            return ["added": (try JSONSerialization.jsonObject(with: data) as? [String: Any])?["added"] ?? 0]
        default: throw APIError(message: "Not something the app can do.")
        }
        return [:]
    }

    private func changed(_ changes: [String: Any]) {
        if let d = try? JSONSerialization.data(withJSONObject: saved) {
            try? FileManager.default.createDirectory(at: URL.applicationSupportDirectory, withIntermediateDirectories: true)
            try? d.write(to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
        }
        objectWillChange.send()
        panel?.callAsyncJavaScript("window.__cqChanged(changes)", arguments: ["changes": changes], in: nil, in: .page)
    }

    /// One request to a cruise line's public search, for the quote panel
    private func fetch(_ m: [String: Any]) async throws -> [String: Any] {
        guard let s = m["url"] as? String, Self.searches.contains(where: s.hasPrefix), let url = URL(string: s) else { throw APIError(message: "not a search address") }
        var r = URLRequest(url: url)
        r.httpMethod = m["method"] as? String ?? "GET"
        for (k, v) in m["headers"] as? [String: String] ?? [:] { r.setValue(v, forHTTPHeaderField: k) }
        if let body = m["body"] as? String, !body.isEmpty { r.httpBody = Data(body.utf8) }
        #if DEBUG
        if CommandLine.arguments.contains("-demo"), !CommandLine.arguments.contains("live") { throw APIError(message: "no network in the demo") }
        #endif
        let (data, response) = try await Self.session.data(for: r)
        return ["status": (response as? HTTPURLResponse)?.statusCode ?? 0, "text": String(decoding: data, as: UTF8.self)]
    }

    /// Carnival's public cruise search, asked from inside a carnival.com page like the site does. Booking pages are never called.
    private func carnivalSearch(_ id: Int, _ url: String) async throws -> [String: Any] {
        guard url.hasPrefix("https://www.carnival.com/cruisesearch/api/search?"), let v = pages[id] else { throw APIError(message: "not a search address") }
        guard !v.isLoading, v.url?.host() == "www.carnival.com" else { throw APIError(message: "the carnival.com page is still loading") }
        let out = try await v.callAsyncJavaScript("""
            const r = await fetch(url, {credentials: "include", headers: {accept: "application/json"}});
            return r.ok ? await r.text() : "answered " + r.status;
            """, arguments: ["url": url], in: nil, contentWorld: Self.world) as? String ?? ""
        guard let json = try? JSONSerialization.jsonObject(with: Data(out.utf8)) else {
            return ["problem": out.hasPrefix("answered") ? "Carnival's search \(out)" : "Carnival's search answered with something else"]
        }
        return ["json": json]
    }

    /// The Word template. Its letterhead (contact details) is encrypted, because the app file is public: the tracker gives the key once.
    private func template() async throws -> [String: Any] {
        guard var t = try JSONSerialization.jsonObject(with: Data((Self.web["template"] ?? "{}").utf8)) as? [String: Any],
              var files = t["files"] as? [String: String] else { throw APIError(message: "The document template is missing.") }
        let kept = URL.applicationSupportDirectory.appending(path: "letterhead.json")
        let data: Data
        if let d = try? Data(contentsOf: kept) { data = d } else { data = try await API.call("letterhead") }
        guard let text = (try? JSONSerialization.jsonObject(with: data) as? [String: Any])?["key"] as? String, let key = Data(base64Encoded: text),
              let locked = Data(base64Encoded: Self.web["letterhead"] ?? ""), let box = try? AES.GCM.SealedBox(combined: locked),
              let plain = try? AES.GCM.open(box, using: SymmetricKey(data: key)),
              let head = try? JSONDecoder().decode([String: String].self, from: plain) else {
            try? FileManager.default.removeItem(at: kept)
            throw APIError(message: "Couldn't get your letterhead from the tracker. Try again.")
        }
        try? data.write(to: kept, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
        files.merge(head) { $1 }
        t["files"] = files
        return t
    }

    private func share(_ item: Any) {
        guard var top = host.window?.rootViewController else { return }
        while let next = top.presentedViewController { top = next }
        let sheet = UIActivityViewController(activityItems: [item], applicationActivities: nil)
        if let pop = sheet.popoverPresentationController {        // iPad: in the middle, not pointing at anything
            pop.sourceView = host
            pop.sourceRect = CGRect(x: host.bounds.midX, y: host.bounds.midY, width: 0, height: 0)
            pop.permittedArrowDirections = []
        }
        top.present(sheet, animated: true)
    }
}

extension QuoteBrowser: WKScriptMessageHandlerWithReply {
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) async -> (Any?, String?) {
        var out: [String: Any]
        do {
            guard let m = try JSONSerialization.jsonObject(with: Data((message.body as? String ?? "").utf8)) as? [String: Any] else {
                throw APIError(message: "unreadable")
            }
            // Cruise-line pages only ever store what they read, or hand a capture to the tracker
            if message.webView !== panel, !["get", "set", "remove", "capture"].contains(m["op"] as? String ?? "") { throw APIError(message: "not allowed") }
            out = try await answer(m)
        } catch { out = ["error": error.localizedDescription] }
        let text = (try? JSONSerialization.data(withJSONObject: out)).flatMap { String(data: $0, encoding: .utf8) }
        return (text ?? "{\"error\":\"The answer couldn't be read.\"}", nil)
    }
}

extension QuoteBrowser: WKNavigationDelegate, WKUIDelegate {
    /// Links that ask for a new window open in the same page
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction,
                 windowFeatures: WKWindowFeatures) -> WKWebView? {
        if action.targetFrame == nil { webView.load(action.request) }
        return nil
    }

    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse, decisionHandler: @escaping @MainActor (WKNavigationResponsePolicy) -> Void) {
        if response.isForMainFrame, let code = (response.response as? HTTPURLResponse)?.statusCode, [401, 403, 429].contains(code),
           let id = pages.first(where: { $0.value === webView })?.key { refused.insert(id) }
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        let code = (error as NSError).code
        if code != NSURLErrorCancelled, code != 102, let id = pages.first(where: { $0.value === webView })?.key { failed[id] = error.localizedDescription }   // 102: replaced by the next page
        guard code != NSURLErrorCancelled, let front, pages[front] === webView else { return }
        problem = error.localizedDescription
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        if webView === panel { webView.loadHTMLString(Self.web["panel"] ?? "", baseURL: nil) } else { webView.reload() }
    }
}

struct BrowserView: UIViewRepresentable {
    let browser: QuoteBrowser
    func makeUIView(context: Context) -> UIView {
        let v = UIView()
        browser.host.frame = v.bounds
        browser.host.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        v.addSubview(browser.host)
        return v
    }
    func updateUIView(_ v: UIView, context: Context) {}
}

struct QuoteView: View {
    @StateObject private var browser = QuoteBrowser(.quote)

    var body: some View {
        NavigationStack {
            BrowserView(browser: browser)
                .toolbarBackground(.visible, for: .tabBar)      // the quote scrolls in a web view, so the bar can't tell what's under it
                .navigationTitle(browser.front == nil ? "Quote" : browser.title)
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    if let front = browser.front {
                        PageButtons(browser: browser) { browser.close(front) }
                    } else {
                        ToolbarItem(placement: .primaryAction) {
                            Menu {
                                Section("Browse, and rooms you open are added") {
                                    Button("Royal Caribbean") { browse("https://www.royalcaribbean.com/cruises") }
                                    Button("Carnival") { browse("https://www.carnival.com/cruise-search") }
                                }
                                Section("Just to look") {
                                    Button("Celebrity") { browse("https://www.celebritycruises.com/cruises") }
                                    Button("Norwegian") { browse("https://www.ncl.com/vacations") }
                                    Button("Princess") { browse("https://www.princess.com/cruise-search/cruises/") }
                                    Button("Holland America") { browse("https://www.hollandamerica.com/en/us/find-a-cruise") }
                                    Button("Seabourn") { browse("https://www.seabourn.com/en/us/find-a-cruise") }
                                    Button("Viking") { browse("https://www.vikingcruises.com/oceans/search-cruises/index.html") }
                                }
                                if !browser.open.isEmpty {
                                    Section("Open pages") {
                                        Button("Show the newest page") { browser.show(browser.open.last) }
                                        Button("Close all pages") { browser.closeAll() }
                                    }
                                }
                            } label: { Label("Browse", systemImage: "safari") }
                        }
                    }
                }
        }
        .task { await browser.refresh() }
        .onReceive(NotificationCenter.default.publisher(for: UIApplication.willEnterForegroundNotification)) { _ in Task { await browser.refresh() } }
        .alert("That page didn't open", isPresented: Binding(get: { browser.problem != nil }, set: { if !$0 { browser.problem = nil } })) {
            Button("OK") {}
        } message: { Text(browser.problem ?? "") }
    }

    private func browse(_ s: String) { if let u = URL(string: s) { browser.openPage(u, front: true) } }
}

struct PageButtons: ToolbarContent {
    @ObservedObject var browser: QuoteBrowser
    let done: () -> Void
    var body: some ToolbarContent {
        ToolbarItem(placement: .cancellationAction) { Button("Done", action: done) }
        ToolbarItemGroup(placement: .primaryAction) {
            if browser.loading { ProgressView() }
            Button { browser.back() } label: { Label("Back", systemImage: "chevron.left") }
            Button { browser.reload() } label: { Label("Reload", systemImage: "arrow.clockwise") }
        }
    }
}

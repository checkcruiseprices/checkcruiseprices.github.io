import SwiftUI
import WebKit

/// The Cruises list, a cruise's page and the updates are drawn by CruisePages.html: the copy in the app, or a newer one from the public site.
/// So a change to how they look needs no app update. The page only draws. It gets the cruises from the app, can't load or send
/// anything itself, and asks the app to do things (PageAsk).
@MainActor
enum CruisePages {
    private(set) static var html: String = {
        let kept = (try? Data(contentsOf: newest)).flatMap(read)
        return kept.map { made($0) > made(inApp) ? $0 : inApp } ?? inApp
    }()
    static let inApp = Bundle.main.url(forResource: "CruisePages", withExtension: "html").flatMap { try? String(contentsOf: $0, encoding: .utf8) } ?? ""
    private static let newest = URL.applicationSupportDirectory.appending(path: "CruisePages.html")
    private static let source = URL(string: "https://checkcruiseprices.github.io/ios/CruisePrices/CruisePages.html")!
    private static var looked = Date.distantPast
    static let changed = Notification.Name("CruisePagesChanged")
    private static var refused = 0          // a copy that didn't draw isn't taken again until there's a newer one

    private static func number(_ name: String, _ s: String) -> Int {
        s.firstMatch(of: try! Regex("<meta name=\"\(name)\" content=\"([0-9]+)\">")).flatMap { $0[1].substring }.flatMap { Int($0) } ?? 0
    }
    private static func made(_ s: String) -> Int { number("made", s) }

    /// Only a complete copy that this version of the app can run
    private static func read(_ data: Data) -> String? {
        guard let s = String(data: data, encoding: .utf8), s.contains("function draw("), s.contains("</html>"), made(s) > 0,
              number("needs", s) <= Int(Bundle.main.infoDictionary?["CFBundleVersion"] as? String ?? "") ?? 0 else { return nil }
        return s
    }

    /// Every open page reloads itself when there's a newer one
    static func refresh() async {
        #if DEBUG
        if CommandLine.arguments.contains("-demo") { return }
        #endif
        guard looked.timeIntervalSinceNow < -120 else { return }
        looked = .now
        var r = URLRequest(url: source)
        r.cachePolicy = .reloadIgnoringLocalCacheData
        guard let (data, response) = try? await URLSession(configuration: .ephemeral).data(for: r), (response as? HTTPURLResponse)?.statusCode == 200,
              let s = read(data), made(s) > made(html), made(s) != refused else { return }
        try? FileManager.default.createDirectory(at: URL.applicationSupportDirectory, withIntermediateDirectories: true)
        try? data.write(to: newest, options: .atomic)
        html = s
        NotificationCenter.default.post(name: changed, object: nil)
    }

    /// Back to the copy in the app. False when that's the one that failed.
    static func fallBack() -> Bool {
        guard html != inApp else { return false }
        refused = made(html)
        try? FileManager.default.removeItem(at: newest)
        html = inApp
        return true
    }

    /// Blocks every request, so a page can't send anything anywhere
    static let sealed = Task { @MainActor in
        try? await WKContentRuleListStore.default().compileContentRuleList(forIdentifier: "nothing", encodedContentRuleList:
            #"[{"trigger":{"url-filter":"^[a-z]+://"},"action":{"type":"block"}}]"#)
    }
}

/// What a page asks the app to do: {op: "push", screen: "cruise", row: 100001}
struct PageAsk {
    let op: String
    let more: [String: Any]
    subscript(_ key: String) -> String { more[key] as? String ?? "" }
}

struct PageView: UIViewRepresentable {
    let state: [String: Any]
    let ask: (PageAsk) -> Void
    let refresh: () async -> Void

    func makeCoordinator() -> Page { Page() }
    func makeUIView(context: Context) -> WKWebView { context.coordinator.make() }
    func updateUIView(_ v: WKWebView, context: Context) {
        context.coordinator.ask = ask
        context.coordinator.refresh = refresh
        context.coordinator.draw(state)
    }
    static func dismantleUIView(_ v: WKWebView, coordinator: Page) { v.configuration.userContentController.removeAllScriptMessageHandlers() }

    @MainActor
    final class Page: NSObject, WKNavigationDelegate, WKScriptMessageHandler {
        var ask: (PageAsk) -> Void = { _ in }
        var refresh: () async -> Void = {}
        private weak var view: WKWebView?
        private var ready = false
        private var sealed = false
        private var state = "{}"
        private var drawn = ""

        func make() -> WKWebView {
            let c = WKWebViewConfiguration()
            c.websiteDataStore = .nonPersistent()
            c.userContentController.add(self, name: "app")
            let v = WKWebView(frame: .zero, configuration: c)
            v.navigationDelegate = self
            v.isOpaque = false
            v.backgroundColor = .systemGroupedBackground
            v.scrollView.keyboardDismissMode = .onDrag
            v.allowsLinkPreview = false
            let pull = UIRefreshControl()
            pull.addAction(UIAction { [weak self, weak pull] _ in Task { await self?.refresh(); pull?.endRefreshing() } }, for: .valueChanged)
            v.scrollView.refreshControl = pull
            view = v
            NotificationCenter.default.addObserver(self, selector: #selector(load), name: CruisePages.changed, object: nil)
            NotificationCenter.default.addObserver(self, selector: #selector(look), name: UIApplication.willEnterForegroundNotification, object: nil)
            Task {
                if let rules = await CruisePages.sealed.value { c.userContentController.add(rules); sealed = true }
                load()
                look()
            }
            return v
        }

        @objc private func look() { Task { await CruisePages.refresh() } }

        /// Without the block on requests, only the app's own copy is used
        @objc private func load() {
            ready = false
            view?.loadHTMLString(sealed ? CruisePages.html : CruisePages.inApp, baseURL: nil)
        }

        func draw(_ s: [String: Any]) {
            guard let d = try? JSONSerialization.data(withJSONObject: s, options: .sortedKeys) else { return }
            state = String(decoding: d, as: UTF8.self)
            show()
        }

        private func show() {
            guard ready, let view, drawn != state else { return }
            drawn = state
            Task {
                let ok = try? await view.callAsyncJavaScript("return draw(JSON.parse(state))", arguments: ["state": state], in: nil, contentWorld: .page) as? Bool
                if ok != true, CruisePages.fallBack() { load() }
                #if DEBUG
                if CommandLine.arguments.contains("prices") {
                    _ = try? await view.evaluateJavaScript("document.getElementById('rooms-Interior')?.scrollIntoView(\(!CommandLine.arguments.contains("types"))); 0")
                }
                #endif
            }
        }

        func webView(_ v: WKWebView, didFinish navigation: WKNavigation!) {
            ready = true
            drawn = ""
            show()
        }
        func webViewWebContentProcessDidTerminate(_ v: WKWebView) { load() }
        func webView(_ v: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
            action.request.url?.scheme == "about" ? .allow : .cancel
        }
        func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) {
            guard let d = m.body as? [String: Any], let op = d["op"] as? String else { return }
            ask(PageAsk(op: op, more: d))
        }
    }
}

extension Store {
    /// Everything a page needs to draw. `cruises` is what the tracker sent, as is, with what the app worked out beside it in `x`.
    func page(_ screen: String, _ list: [Cruise], search: String = "") -> [String: Any] {
        var s: [String: Any] = ["screen": screen, "today": Day.string(Date()), "device": UIDevice.current.model, "search": search, "loading": loading && cruises.isEmpty,
                                "booked": Catalog.shared.booked, "rooms": ["count": rooms.count, "waiting": rooms.filter { $0.flagged == true }.count, "due": roomsDue],
                                "cruises": list.compactMap { c in raw[c.row].map { r in r.merging(["x": c.workedOut]) { $1 } } }]
        if let error { s["error"] = error }
        if let n = KeyDate.coming(cruises).first { s["next"] = ["name": n.name, "date": n.date] }
        if let updated, Date().timeIntervalSince(updated) > 3600 { s["stale"] = updated.formatted(.relative(presentation: .named)) }
        return s
    }

    /// The same for the updates list, or for one update with its cruise
    func updatesPage(_ screen: String, _ list: [Update]) -> [String: Any] {
        var s = page(screen, screen == "update" ? cruises.filter { $0.row == list.first?.row } : [])
        s["updates"] = list.map { u in ["id": u.id, "day": u.day, "time": u.time, "label": u.label, "kind": u.kind, "title": u.title, "text": u.text, "row": u.row,
                                        "links": u.links.map { ["name": $0.name, "url": $0.url] }] as [String: Any] }
        s["phone"] = updates?.phone ?? true
        s["open"] = openQuestions               // since 1.18: the page can send him to the Questions tab
        s["loading"] = updates == nil && updatesError == nil
        s["error"] = updatesError
        return s
    }
}

extension Store {
    /// The importer's questions. `tick` changes with every answer from the tracker, so the page knows its own answer was dealt with.
    func questionsPage(_ tick: Int) -> [String: Any] {
        var s: [String: Any] = ["screen": "questions", "tick": tick, "loading": questions == nil && questionsError == nil,
                                "questions": (questions?.questions ?? []).map { ["code": $0.code, "what": $0.what, "why": $0.why, "how": $0.how, "link": $0.link, "answered": $0.answered] }]
        let states = Dictionary(grouping: cruises.compactMap(\.state).filter { !$0.isEmpty }) { $0 }.mapValues(\.count)
        s["states"] = states.sorted { ($1.value, $0.key) < ($0.value, $1.key) }.map(\.key)          // the most common first
        s["error"] = questionsError
        return s
    }
}

private extension Cruise {
    var workedOut: [String: Any] {
        let names: [Group: String] = [.reprice: "reprice", .booked: "booked", .watching: "watching", .closed: "closed", .done: "done"]
        let count = guests.isEmpty ? (Int(adults) ?? 2) + kids.split(separator: ",").count : Int(guests) ?? 2
        var x: [String: Any] = [
            "group": names[group]!, "reachedTarget": reachedTarget, "party": party, "headcount": headcount, "count": count, "roomText": roomText,
            "discounts": discounts, "savedSoFar": savedSoFar, "known": Catalog.line(line) != nil, "canPrice": PricePage.lines.contains(line),
            "cabinTypes": cabinTypes.map { t in ["name": t.name, "day": t.day, "none": t.none].merging(t.total.map { ["total": $0] } ?? [:]) { $1 } as [String: Any] },
            "keyDates": keyDates.map { ["name": $0.name, "date": $0.date, "about": $0.about, "note": $0.note, "status": $0.status,
                                        "kind": $0.kind == .opens ? "opens" : $0.kind == .due ? "due" : "sails"] as [String: Any] }]
        x["roomPrice"] = roomPrice
        x["saving"] = saving
        x["maybeSaving"] = maybeSaving
        x["otherBalcony"] = otherBalcony
        x["notice"] = notice
        if let r = checkedRoom { x["checkedRoom"] = ["total": r.total, "day": r.day, "similar": r.similar] as [String: Any] }
        return x
    }
}

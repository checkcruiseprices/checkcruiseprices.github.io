import SwiftUI

/// A sailing whose exact room price only shows on the cruise line's own booking page (the tracker's Capture Queue).
struct RoomCheck: Decodable, Identifiable, Hashable {
    let key, line, shipCode, sailDate, url: String
    let shipName: String?
    let adults: Int
    let children: Int?
    let categories: [String]?
    let discounts: [String]?
    let flagged: Bool?
    let captured: String?
    var id: String { key }

    var ship: String { shipName.flatMap { $0.isEmpty ? nil : $0 } ?? shipCode }
    var party: String {
        let who = ["CARNIVAL", "PRINCESS"].contains(line) ? "guest" : "adult", kids = children ?? 0
        return "\(adults) \(who)\(adults == 1 ? "" : "s")" + (kids == 0 ? "" : kids == 1 ? ", 1 child" : ", \(kids) children")
    }
    /// The booking this check is for, not just another cabin on the same sailing
    func isFor(_ c: Cruise) -> Bool {
        guard matches(c) else { return false }          // not by discounts: the list learns new ones only the next morning
        let n = c.guests.isEmpty ? (Int(c.adults) ?? 2) + c.kids.split(separator: ",").count : Int(c.guests) ?? 2
        guard n == adults + (children ?? 0) else { return false }
        return c.category.isEmpty || (categories ?? []).isEmpty || (categories ?? []).contains { $0.contains(c.category) }
    }
    var lineName: String { ["RCCL": "Royal Caribbean", "CELEBRITY": "Celebrity", "CARNIVAL": "Carnival", "PRINCESS": "Princess"][line] ?? line }
    func matches(_ c: Cruise) -> Bool {
        return c.line == lineName && c.sail.hasPrefix(sailDate) && (c.ship == ship || c.ship.hasPrefix(ship) || ship.hasPrefix(c.ship)) && !c.stopped && !c.past
    }
}

/// A Princess page from a tapped alert: cruiseprices://check?page=https%3A%2F%2Fwww.princess.com%2Fcruise-search%2F…
/// Only Princess's public search pages, so a stray link can't open anything else here.
struct PageToCheck: Identifiable {
    let id = UUID()
    let url: URL
    init?(_ link: URL) {
        guard let page = URLComponents(url: link, resolvingAgainstBaseURL: false)?.queryItems?.first(where: { $0.name == "page" })?.value,
              let u = Self.allowed(page) else { return nil }
        url = u
    }
    static func allowed(_ page: String) -> URL? {
        guard let u = URL(string: page), u.scheme == "https", u.host() == "www.princess.com", u.path().hasPrefix("/cruise-search/") else { return nil }
        return u
    }
}

/// Opens it, and the capture script saves its prices
struct CheckPageView: View {
    let page: PageToCheck
    @EnvironmentObject var store: Store
    @Environment(\.dismiss) private var dismiss
    @StateObject private var browser = QuoteBrowser(.capture)

    var body: some View {
        NavigationStack {
            BrowserView(browser: browser)
                .ignoresSafeArea(.container, edges: .bottom)
                .navigationTitle(browser.title)
                .navigationBarTitleDisplayMode(.inline)
                .toolbar { PageButtons(browser: browser) { dismiss() } }
                .safeAreaInset(edge: .top, spacing: 0) {
                    Text("Wait for the green note. There's nothing to tap.")
                        .font(.subheadline).foregroundStyle(Color.secondary).frame(maxWidth: .infinity).padding(8).background(.bar)
                }
        }
        .onAppear { if browser.open.isEmpty { browser.openPage(page.url, front: true) } }
        .onDisappear { browser.closeAll(); Task { await store.refresh() } }
    }
}

/// Check all: opens each sailing's room page, one at a time and in plain sight, waits for its prices to save, then moves on.
/// Nothing is clicked. A cruise line that refuses a page, or has two in a row that don't save, isn't asked again in that run.
@MainActor
final class CheckAllRun: ObservableObject {
    enum Result { case saved, missed(String) }
    let rooms: [RoomCheck]
    @Published private(set) var results: [String: Result] = [:]
    @Published private(set) var now: Int?            // the sailing on screen
    @Published private(set) var ended = false
    @Published private(set) var stopped: [String] = []     // why some weren't opened
    private static let patience = 90                 // seconds for one sailing: finding it and changing currency each load a page
    private static let pause = 4                     // seconds between sailings

    init(_ rooms: [RoomCheck]) { self.rooms = rooms }

    var saved: Int { results.values.filter { if case .saved = $0 { true } else { false } }.count }

    /// Due Princess sailings, and every Royal Caribbean or Celebrity one whose link goes straight to its room prices
    nonisolated static func takes(_ r: RoomCheck) -> Bool {
        if r.line == "PRINCESS" { return r.flagged == true }
        return page(r)?.path().hasPrefix("/room-selection/type-and-subtype") == true
    }

    nonisolated private static func page(_ r: RoomCheck) -> URL? {
        if r.line == "PRINCESS" { return PageToCheck.allowed(r.url) }
        guard let u = URL(string: r.url), u.scheme == "https",
              u.host() == ["RCCL": "www.royalcaribbean.com", "CELEBRITY": "www.celebritycruises.com"][r.line] else { return nil }
        return u
    }

    /// A cruisetour without its link opens Princess's search, and only a person can pick the right tour there
    private static func needsYou(_ u: URL) -> Bool { u.path().contains("/results") && u.fragment()?.contains("_") != true }

    func go(_ browser: QuoteBrowser) async {
        guard now == nil, !ended else { return }
        defer { ended = true; now = nil; browser.closeAll() }
        var shown: Int?, slow: [String: Int] = [:], off: Set<String> = []
        for (i, r) in rooms.enumerated() where !off.contains(r.line) {
            guard let u = Self.page(r) else { results[r.key] = .missed("its link isn't a room page"); continue }
            if Self.needsYou(u) { results[r.key] = .missed("it's a cruisetour without a link, so open it from the list and pick the tour"); continue }
            if shown != nil { do { try await Task.sleep(for: .seconds(Self.pause)) } catch { return } }
            now = i
            #if DEBUG
            let html = CommandLine.arguments.contains("-demo") && !CommandLine.arguments.contains("net") ? Demo.checkedPage(i) : nil
            #else
            let html: String? = nil
            #endif
            guard let id = browser.openPage(u, front: true, html: html) else { continue }
            if let shown { browser.close(shown) }    // after the next one is up, so the screen stays awake
            shown = id
            let name = r.lineName
            var complaint = "", times = 0, answer: Result?, refused = false
            for _ in 0..<Self.patience {             // counted, not timed: nothing runs while the app is in the background
                do { try await Task.sleep(for: .seconds(1)) } catch { return }
                switch await browser.reading(id) {
                case .saved: answer = .saved
                case .refused: refused = true
                case .offline(let why): stopped.append("The page didn't open: \(why)"); return buzz()
                case .problem(let why):              // it can still sort itself out: believe it once it has stayed a while
                    times = why == complaint ? times + 1 : 1
                    complaint = why
                    if times >= 10 { answer = .missed(why) }
                case .waiting: times = 0
                }
                if answer != nil || refused { break }
            }
            if refused {
                results[r.key] = .missed("\(name) refused the page")
                stopped.append("\(name) refused a page, so no more of theirs were opened. Try again tomorrow.")
                off.insert(r.line)
                continue
            }
            results[r.key] = answer ?? .missed("its prices didn't save")
            // a quiet refusal looks like pages that open without prices
            slow[r.line] = answer == nil || times >= 10 && complaint.contains("load") ? (slow[r.line] ?? 0) + 1 : 0
            if slow[r.line] == 2, rooms[(i + 1)...].contains(where: { $0.line == r.line }) {
                stopped.append("Two \(name) sailings in a row didn't save, so no more of theirs were opened. Try again later.")
                off.insert(r.line)
            }
        }
        buzz()
    }

    private func buzz() { UINotificationFeedbackGenerator().notificationOccurred(.success) }
}

struct CheckAllView: View {
    @ObservedObject var browser: QuoteBrowser
    @StateObject private var run: CheckAllRun
    @Environment(\.dismiss) private var dismiss

    init(browser: QuoteBrowser, rooms: [RoomCheck]) {
        self.browser = browser
        _run = StateObject(wrappedValue: CheckAllRun(rooms))
    }

    var body: some View {
        NavigationStack {
            Group {
                if run.ended { summary } else {
                    BrowserView(browser: browser)
                        .ignoresSafeArea(.container, edges: .bottom)
                        .safeAreaInset(edge: .top, spacing: 0) { progress }
                }
            }
            .navigationTitle("Check all")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button(run.ended ? "Done" : "Stop") { dismiss() } } }
        }
        .task { await run.go(browser) }
    }

    private var progress: some View {
        let i = run.now ?? 0
        return VStack(alignment: .leading, spacing: 6) {
            if run.rooms.indices.contains(i) { Text("\(i + 1) of \(run.rooms.count): \(run.rooms[i].ship), \(Day.short(run.rooms[i].sailDate))").font(.headline) }
            ProgressView(value: Double(i), total: Double(run.rooms.count))
            Text("Keep the app open. You don't need to watch.").font(.subheadline).foregroundStyle(Color.secondary)
        }
        .frame(maxWidth: .infinity, alignment: .leading).padding().background(.bar)
    }

    private var summary: some View {
        List {
            Section {
                Text("Saved prices for \(run.saved) of \(run.rooms.count) sailings").font(.headline)
                ForEach(run.stopped, id: \.self) { why in Label(why, systemImage: "exclamationmark.triangle").foregroundStyle(Color.watch) }
            }
            Section {
                ForEach(run.rooms) { r in
                    VStack(alignment: .leading, spacing: 3) {
                        Text("\(r.ship), \(Day.short(r.sailDate))").font(.headline)
                        switch run.results[r.key] {
                        case .saved: Text("Saved").font(.subheadline).foregroundStyle(Color.good)
                        case .missed(let why): Text("Not saved: \(why)").font(.subheadline).foregroundStyle(Color.watch)
                        case nil: Text("Not opened").font(.subheadline).foregroundStyle(Color.secondary)
                        }
                    }
                }
            }
        }
        .readable()
    }
}

struct RoomChecksView: View {
    @EnvironmentObject var store: Store
    @StateObject private var browser = QuoteBrowser(.capture)
    @State private var loaded = false
    @State private var problem: String?
    @State private var viewing = false
    @State private var batch: Batch?
    private struct Batch: Identifiable { let id = UUID(), rooms: [RoomCheck] }     // handed to the screen whole: a separate list could still be empty when it opens

    var body: some View {
        let mine = store.rooms
        let today = Day.string(Date())
        let due = mine.filter { CheckAllRun.takes($0) && !checked($0, today) }.sorted { ($0.line, $0.sailDate) < ($1.line, $1.sailDate) }
        List {
            if let problem { Label(problem, systemImage: "exclamationmark.triangle").foregroundStyle(Color.watch) }
            if !due.isEmpty {
                Section {
                    Button { batch = Batch(rooms: due) } label: {
                        Label("Check all (\(due.count))", systemImage: "play.circle.fill").font(.headline)
                    }
                } footer: {
                    Text("Royal Caribbean, and any Princess that's due. Opens one sailing after another and saves its prices. Keep the app open until the phone buzzes.")
                }
            }
            if !mine.isEmpty {
                Section {
                    ForEach(mine.sorted { ($0.flagged == true ? 0 : 1, $0.sailDate) < ($1.flagged == true ? 0 : 1, $1.sailDate) }) { r in
                        Button { if let u = URL(string: r.url), browser.openPage(u, front: true) != nil { viewing = true } } label: { row(r, today) }
                    }
                } footer: {
                    Text("Or tap one and wait for the note on its page. If it opens a search page instead, set the guests shown and go on to the room types.")
                }
            }
        }
        .readable()
        .overlay {
            if mine.isEmpty && !loaded && problem == nil { ProgressView() }
            else if loaded && mine.isEmpty { ContentUnavailableView("Nothing to check", systemImage: "checkmark.circle", description: Text("No cruise needs a room price looked up.")) }
        }
        .navigationTitle("Rooms to check")
        .navigationBarTitleDisplayMode(.inline)
        #if DEBUG
        .task {                      // the button's own action, a moment after the list has settled. "net": a real page, Royal Caribbean only
            guard CommandLine.arguments.contains("tap") else { return }
            try? await Task.sleep(for: .seconds(4))
            let net = CommandLine.arguments.contains("net")
            batch = Batch(rooms: store.rooms.filter { CheckAllRun.takes($0) && (!net || $0.line == "RCCL") })
        }
        #endif
        .task {
            await load()
            #if DEBUG
            if CommandLine.arguments.contains("checkall") { batch = Batch(rooms: store.rooms.filter(CheckAllRun.takes).sorted { ($0.line, $0.sailDate) < ($1.line, $1.sailDate) }) }
            #endif
        }
        .fullScreenCover(item: $batch, onDismiss: { browser.closeAll(); Task { await load(); await store.refresh() } }) {
            CheckAllView(browser: browser, rooms: $0.rooms)
        }
        .refreshable { await load() }
        .fullScreenCover(isPresented: $viewing, onDismiss: { browser.closeAll(); Task { await store.refresh() } }) {
            NavigationStack {
                BrowserView(browser: browser)
                    .ignoresSafeArea(.container, edges: .bottom)
                    .navigationTitle(browser.title)
                    .navigationBarTitleDisplayMode(.inline)
                    .toolbar { PageButtons(browser: browser) { viewing = false } }
            }
        }
    }

    private func checked(_ r: RoomCheck, _ today: String) -> Bool { browser.checked[r.key] == today || r.captured == today }

    private func row(_ r: RoomCheck, _ today: String) -> some View {
        let done = checked(r, today)
        return VStack(alignment: .leading, spacing: 3) {
            Text(r.ship).font(.headline).foregroundStyle(Color.primary)
            Text("\(Day.long(r.sailDate)) · \(r.party)").font(.subheadline).foregroundStyle(Color.secondary)
            if !store.cruises.contains(where: r.matches) { Text("Not your booking: a sign-up").font(.subheadline).foregroundStyle(Color.secondary) }
            if let c = r.categories, !c.isEmpty { Text("Room \(c.joined(separator: ", "))").font(.subheadline).foregroundStyle(Color.secondary) }
            ForEach(store.cruises.filter(r.isFor)) { c in
                HStack(alignment: .firstTextBaseline) {
                    VStack(alignment: .leading, spacing: 1) {
                        if !c.who.isEmpty { Text(c.who).font(.subheadline) }
                        if let p = c.paid { Text("Paid \(Money.text(p, c.currency))").font(.subheadline.monospacedDigit()).foregroundStyle(Color.secondary) }
                    }
                    Spacer(minLength: 12)
                    VStack(alignment: .trailing, spacing: 1) {
                        if let p = c.roomPrice {
                            Text(Money.text(p, c.currency)).font(.headline.monospacedDigit())
                            if let s = c.saving { Text("\(Money.text(s, c.currency)) less").font(.subheadline.weight(.semibold)).foregroundStyle(Color.good) }
                        } else if let k = c.pick {
                            if let p = k.total {
                                Text(Money.text(p, c.currency)).font(.headline.monospacedDigit())
                                Text("\(k.similar ? "Similar room" : "Room price"), \(Day.short(k.day))").font(.subheadline).foregroundStyle(Color.secondary)
                            }
                        } else if let p = c.price {
                            Text(Money.text(p, c.currency)).font(.headline.monospacedDigit())
                            Text("Lowest \(c.priceType)").font(.subheadline).foregroundStyle(Color.secondary)
                        } else if let r = c.checkedRoom {
                            Text(Money.text(r.total, c.currency)).font(.headline.monospacedDigit())
                            Text("\(r.similar ? "Similar room" : "Room price"), \(Day.short(r.day))").font(.subheadline).foregroundStyle(Color.secondary)
                        }
                    }
                }
                .foregroundStyle(Color.primary)
            }
            if let d = r.discounts, !d.isEmpty { Text("With \(d.joined(separator: " + "))").font(.subheadline).foregroundStyle(Color.secondary) }
            Text(done ? "Checked today" : r.flagged == true ? (r.line == "PRINCESS" ? "Due for a look" : "Price may have dropped") : r.captured.map { $0.isEmpty ? "Not checked yet" : "Last checked \(Day.long($0))" } ?? "Not checked yet")
                .font(.subheadline.weight(.medium)).foregroundStyle(done ? Color.good : r.flagged == true ? Color.watch : Color.secondary)
        }
        .padding(.vertical, 2)
    }

    private func load() async {
        do { try await store.roomChecks(); loaded = true; problem = nil }
        catch is CancellationError {}
        catch { problem = error.localizedDescription }
    }
}

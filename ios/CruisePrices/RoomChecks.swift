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
    func matches(_ c: Cruise) -> Bool {
        let name = ["RCCL": "Royal Caribbean", "CELEBRITY": "Celebrity", "CARNIVAL": "Carnival", "PRINCESS": "Princess"][line]
        return c.line == name && c.sail.hasPrefix(sailDate) && (c.ship == ship || c.ship.hasPrefix(ship) || ship.hasPrefix(c.ship)) && !c.stopped && !c.past
    }
}

/// A Princess page from a tapped alert: cruiseprices://check?page=https%3A%2F%2Fwww.princess.com%2Fcruise-search%2F…
/// Only Princess's public search pages, so a stray link can't open anything else here.
struct PageToCheck: Identifiable {
    let id = UUID()
    let url: URL
    init?(_ link: URL) {
        guard let page = URLComponents(url: link, resolvingAgainstBaseURL: false)?.queryItems?.first(where: { $0.name == "page" })?.value,
              let u = URL(string: page), u.scheme == "https", u.host() == "www.princess.com", u.path().hasPrefix("/cruise-search/") else { return nil }
        url = u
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

struct RoomChecksView: View {
    @EnvironmentObject var store: Store
    @StateObject private var browser = QuoteBrowser(.capture)
    @State private var loaded = false
    @State private var problem: String?
    @State private var viewing = false

    var body: some View {
        let mine = store.rooms
        let today = Day.string(Date())
        List {
            if let problem { Label(problem, systemImage: "exclamationmark.triangle").foregroundStyle(Color.watch) }
            if !mine.isEmpty {
                Section {
                    ForEach(mine.sorted { ($0.flagged == true ? 0 : 1, $0.sailDate) < ($1.flagged == true ? 0 : 1, $1.sailDate) }) { r in
                        Button { if let u = URL(string: r.url), browser.openPage(u, front: true) != nil { viewing = true } } label: { row(r, today) }
                    }
                } footer: {
                    Text("Princess: tap one and wait for the green note at the bottom of the page. There's nothing else to tap. Others: set the guests shown and go on to the room types. Prices are saved to the tracker by themselves.")
                }
            }
        }
        .readable()
        .overlay {
            if mine.isEmpty && !loaded && problem == nil { ProgressView() }
            else if loaded && mine.isEmpty { ContentUnavailableView("Nothing to check", systemImage: "checkmark.circle", description: Text("None of your cruises need a room price looked up.")) }
        }
        .navigationTitle("Rooms to check")
        .navigationBarTitleDisplayMode(.inline)
        .task { await load() }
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

    private func row(_ r: RoomCheck, _ today: String) -> some View {
        let done = browser.checked[r.key] == today || r.captured == today
        return VStack(alignment: .leading, spacing: 3) {
            Text(r.ship).font(.headline).foregroundStyle(Color.primary)
            Text("\(Day.long(r.sailDate)) · \(r.party)").font(.subheadline).foregroundStyle(Color.secondary)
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

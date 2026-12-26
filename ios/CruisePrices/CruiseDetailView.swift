import SwiftUI
import Charts
import SafariServices

struct CruiseDetailView: View {
    @EnvironmentObject var store: Store
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    let row: Int
    @State private var sheet: Sheet?
    @State private var asking = false
    @State private var busy = false
    @State private var message: String?

    enum Sheet: String, Identifiable { case edit, reprice, watch; var id: String { rawValue } }

    var body: some View {
        if let c = store.cruises.first(where: { $0.row == row }) {
            content(c)
        } else {
            ContentUnavailableView("Not in the app", systemImage: "eye.slash", description: Text("You can bring it back in Settings."))
        }
    }

    private func content(_ c: Cruise) -> some View {
        ScrollViewReader { scroll in
        List {
            Section { PriceHeader(cruise: c) }
            if let n = c.notice { Section { Label(n, systemImage: "info.circle").font(.subheadline) } }
            if !c.past && PricePageButton.lines.contains(c.line) {
                Section { PricePageButton(cruise: c) } footer: { Text(PricePageButton.note(c)) }
            }
            if !c.isWatching && !c.stopped && !c.past {
                Section {
                    Button { sheet = .reprice } label: { Label("I repriced this", systemImage: "checkmark.circle") }
                }
            }
            if ["Royal Caribbean", "Celebrity"].contains(c.line) && !c.isWatching && !c.past {
                Section {
                    Button { openCruisingPower(c) } label: { Label("Open CruisingPower", systemImage: "arrow.up.right.square") }
                } footer: {
                    Text(c.resnum.isEmpty ? "Opens in Safari, where your \(UIDevice.current.model) can fill in your sign-in."
                         : "Copies reservation \(c.resnum) and opens Safari, where your \(UIDevice.current.model) can fill in your sign-in.")
                }
            }
            if c.history.count > 1 { Section("Price history") { HistoryChart(cruise: c) } }
            CabinTypeList(cruise: c)
            RoomPriceList(cruise: c)
            if c.hasKeyDates {
                Section {
                    ForEach(c.keyDates) { KeyDateRow(date: $0) }
                } header: { Text("Key dates") } footer: {
                    Text("From \(c.line)'s usual rules, so check with them before counting on a day.")
                }
            }
            Section("Booking") {
                fact("Guest", c.guest)
                fact("Status", Catalog.shared.booked[c.booked] ?? "")
                fact("Cruise line", c.line)
                fact("Ship", c.ship)
                fact("Sails", "\(Day.long(c.sail)), \(Day.away(c.sail))")
                fact("Nights", c.nights)
                fact("Room", c.roomText)
                fact("Party", c.party)
                fact("Discounts", c.discounts.joined(separator: ", "))
                if !c.isWatching && (!c.hasKeyDates || c.booked == "full") {      // otherwise it's in Key dates
                    fact(c.finalPaymentEstimated ? "Final payment (estimate)" : "Final payment", Day.long(c.finalPayment))
                }
                if !c.resnum.isEmpty {
                    Button { UIPasteboard.general.string = c.resnum; message = "Reservation number copied." } label: {
                        LabeledContent("Reservation") { HStack(spacing: 6) { Text(c.resnum); Image(systemName: "doc.on.doc") } }
                    }
                    .foregroundStyle(.primary)
                }
            }
            Section("Alerts") {
                fact("Go to", c.email)
                fact("Copy to", c.also)
                fact("Alert on a drop of", c.drop)
                if let t = c.target { fact("Target price", Money.text(t, c.currency)) }
                if c.daily { fact("Every morning", "Yes") }
                fact("Last alert", c.lastAlert.isEmpty ? "" : Day.long(c.lastAlert))
                fact("Last checked", c.checked.isEmpty ? "Not yet" : Day.long(c.checked))
            }
            Section {
                Button { sheet = .watch } label: { Label("Watch another cabin on this sailing", systemImage: "plus.square.on.square") }
                    .disabled(Catalog.line(c.line) == nil || c.past)
                if c.stopped {
                    Button { act(c, "stop", ["stopped": false]) } label: { Label("Turn alerts back on", systemImage: "bell") }
                } else if !c.past {
                    Button { asking = true } label: { Label("Stop alerts for this cruise", systemImage: "bell.slash") }
                }
                Button { act(c, "tag", ["shown": false], leave: true) } label: {
                    Label(c.mine ? "Hide from this app" : "Remove tag", systemImage: c.mine ? "eye.slash" : "tag.slash")
                }
            } footer: {
                Text(c.mine ? "Hiding changes only this app. Alerts keep going." : "You tagged this reservation. Removing the tag changes only this app.")
            }
        }
        .readable()
        #if DEBUG
        .task {
            guard CommandLine.arguments.contains("prices") else { return }
            try? await Task.sleep(for: .seconds(1))
            scroll.scrollTo("rooms-Interior", anchor: CommandLine.arguments.contains("types") ? .bottom : .top)
        }
        #endif
        }
        .navigationTitle(c.title)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { Button("Edit") { sheet = .edit } }
        .refreshable { await store.refresh() }
        .disabled(busy)
        .overlay { if busy { ProgressView() } }
        .alert("Stop alerts for this cruise?", isPresented: $asking) {
            Button("Stop alerts", role: .destructive) { act(c, "stop", ["stopped": true]) }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text(c.mine ? "The tracker stops checking its price. You can turn it back on here."
                        : "\(c.email) stops getting emails about this cruise.")
        }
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

    @ViewBuilder private func fact(_ name: String, _ value: String) -> some View {
        if !value.isEmpty { LabeledContent(name, value: value) }
    }

    /// Only opens it. CruisingPower's terms rule out reading it automatically or keeping its sign-in here.
    private func openCruisingPower(_ c: Cruise) {
        if !c.resnum.isEmpty { UIPasteboard.general.string = c.resnum }
        openURL(URL(string: "https://www.cruisingpower.com/")!)
    }

    private func act(_ c: Cruise, _ action: String, _ body: [String: Any], leave: Bool = false) {
        busy = true
        Task {
            do {
                try await store.change(action, row: c.row, body)
                if leave { dismiss() }
            } catch { message = error.localizedDescription }
            busy = false
        }
    }
}

/// Opens this sailing on the cruise line's own site. Royal Caribbean, Celebrity and Carnival open in the page reader, which
/// also saves the room prices it sees to the tracker; the rest open in Safari's viewer.
struct PricePageButton: View {
    @EnvironmentObject var store: Store
    let cruise: Cruise
    @StateObject private var browser = QuoteBrowser(.capture)
    @State private var busy = false
    @State private var reading = false
    @State private var page: Page?
    @State private var problem: String?

    struct Page: Identifiable { let url: URL; var id: URL { url } }

    static let lines = ["Royal Caribbean", "Celebrity", "Norwegian", "Carnival", "Princess", "Holland America"]
    static let sites = QuoteBrowser.sites + ["www.ncl.com", "www.princess.com", "www.hollandamerica.com"]

    /// What the page opens with, and what's left to choose on it
    static func note(_ c: Cruise) -> String {
        let found = c.discounts.joined(separator: ", ")
        switch c.line {
        case "Royal Caribbean", "Celebrity":
            return found.isEmpty ? "No discounts are saved for this cruise. Add them in Edit and the page opens with them." : "Opens with these discounts: \(found)."
        case "Carnival":
            return found.isEmpty ? "Choose any discounts on Carnival's page." : "Choose these on Carnival's page: \(found)."
        case "Norwegian":
            return "Norwegian adds military, teacher and first responder discounts only after you verify with them."
        default:
            let n = c.guests.isEmpty ? (Int(c.adults) ?? 2) + c.kids.split(separator: ",").count : Int(c.guests) ?? 2
            return n == 2 ? "Opens with 2 guests." : "Opens with 2 guests. Change it to \(n) on the page."
        }
    }

    var body: some View {
        Button(action: open) {
            HStack {
                Label("See current price", systemImage: "safari")
                Spacer()
                if busy { ProgressView() }
            }
        }
        .disabled(busy)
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

    private func open() {
        busy = true
        Task {
            do {
                let u = try await store.pricePage(cruise.row)
                if browser.openPage(u, front: true) != nil { reading = true } else { page = Page(url: u) }
            } catch is CancellationError {
            } catch { problem = error.localizedDescription }
            busy = false
        }
    }
}

struct SafariPage: UIViewControllerRepresentable {
    let url: URL
    func makeUIViewController(context: Context) -> SFSafariViewController { SFSafariViewController(url: url) }
    func updateUIViewController(_ v: SFSafariViewController, context: Context) {}
}

/// The lowest price of every cabin type, and why when there isn't one.
struct CabinTypeList: View {
    let cruise: Cruise

    var body: some View {
        let c = cruise, types = c.cabinTypes, day = String(c.checked.prefix(10))
        if !types.isEmpty {
            Section {
                ForEach(types, id: \.self) { row($0) }
            } header: {
                Text(day.isEmpty || day == Day.string(Date()) ? "Cabin types today" : "Cabin types on \(Day.long(day))")
            } footer: {
                if types.contains(where: { !$0.none && ($0.total == nil || !$0.day.isEmpty) }) {
                    Text("Royal Caribbean's daily prices include only the cheapest kind of balcony. Tap See current price to update the other kind.")
                }
            }
        }
    }

    private func row(_ t: CabinType) -> some View {
        let own = t.name == cruise.priceType
        return LabeledContent {
            VStack(alignment: .trailing, spacing: 2) {
                if let p = t.total {
                    Text(Money.text(p, cruise.currency)).monospacedDigit().foregroundStyle(own ? Color.primary : Color.secondary)
                    if !t.day.isEmpty { Text(t.day == Day.string(Date()) ? "Room page, today" : "Room page, \(Day.short(t.day))").font(.footnote).foregroundStyle(.secondary) }
                } else {
                    Text(t.none ? "None for \(cruise.headcount)" : "See current price").font(.subheadline).foregroundStyle(.secondary)
                }
            }
        } label: { Text(CabinType.label(t.name)).fontWeight(own ? .semibold : .regular) }
        .accessibilityElement(children: .combine)
    }
}

/// Every room price on this sailing, by cabin type, with the booked category highlighted.
struct RoomPriceList: View {
    let cruise: Cruise

    var body: some View {
        let c = cruise, rooms = c.rooms ?? [], day = c.roomsDay ?? ""
        let types = rooms.reduce(into: [String]()) { if !$0.contains($1.type) { $0.append($1.type) } }
        if !rooms.isEmpty {
            Section {
                ForEach(types, id: \.self) { type in
                    Text(CabinType.label(type)).font(.subheadline.weight(.semibold)).foregroundStyle(.secondary)
                        .accessibilityAddTraits(.isHeader)
                        .listRowSeparator(.hidden, edges: .bottom)
                        .id("rooms-" + type)
                    ForEach(rooms.filter { $0.type == type }, id: \.self) { row($0) }
                }
            } header: {
                Text(day == Day.string(Date()) ? "All room prices today" : "All room prices on \(Day.long(day))")
            } footer: { Text(note(rooms)) }
        } else if canRead && !c.past && !c.stopped {
            Section("All room prices") {
                Text("Tap See current price above. When you close the page, every room price on it is listed here.")
                    .font(.subheadline).foregroundStyle(.secondary)
            }
        }
    }

    /// Lines whose prices come from the page he opens; the tracker reads the others each morning.
    private var canRead: Bool { ["Royal Caribbean", "Celebrity"].contains(cruise.line) }

    private func row(_ r: RoomPrice) -> some View {
        let own = !r.own.isEmpty
        return HStack(alignment: .firstTextBaseline) {
            VStack(alignment: .leading, spacing: 2) {
                Text(r.name.isEmpty ? r.type : r.name).fontWeight(own ? .semibold : .regular)
                Text([r.code, r.assigned ? "they pick the cabin" : ""].filter { !$0.isEmpty }.joined(separator: " · "))
                    .font(.footnote).foregroundStyle(.secondary)
                if own { Text(label(r)).font(.footnote.weight(.semibold)).foregroundStyle(Color.brand) }
            }
            Spacer(minLength: 12)
            Text(Money.text(r.total, cruise.currency)).monospacedDigit().fontWeight(own ? .semibold : .regular)
        }
        .listRowBackground(own ? Color.brand.opacity(0.16) : nil)
        .accessibilityElement(children: .combine)
    }

    private func label(_ r: RoomPrice) -> String {
        let mine = cruise.isWatching ? "The" : "Your"
        if r.own == "category" { return cruise.isWatching ? "The category you're watching" : "Your category" }
        return cruise.category.isEmpty ? "\(mine) room type" : "\(mine) room type, booked as \(cruise.category)"
    }

    private func note(_ rooms: [RoomPrice]) -> String {
        var s = ["Whole cabin, for this party."]
        if canRead { s.append("The page shows the cheapest category of each room type. Tap See current price to update this list.") }
        if cruise.roomsNonrefundable == true { s.append("These are non-refundable deposit prices. This booking's deposit is refundable.") }
        if !cruise.category.isEmpty && !rooms.contains(where: { !$0.own.isEmpty }) {
            s.append("Category \(cruise.category) isn't in the list, so it may be sold out.")
        }
        return s.joined(separator: " ")
    }
}

struct KeyDateRow: View {
    let date: KeyDate
    var cruise: String?

    var body: some View {
        let urgent = date.status == "Check now" || date.kind == .due && (Day.until(date.date).map { (0...14).contains($0) } ?? false)
        let over = date.status == "Passed"
        HStack(alignment: .firstTextBaseline) {
            VStack(alignment: .leading, spacing: 2) {
                Text(date.name)
                if let cruise { Text(cruise).font(.subheadline).foregroundStyle(.secondary) }
                if !date.note.isEmpty && !over { Text(date.note).font(.footnote).foregroundStyle(.secondary) }
            }
            Spacer(minLength: 12)
            VStack(alignment: .trailing, spacing: 2) {
                Text((date.about ? "About " : "") + Day.long(date.date))
                Text(date.status).font(.subheadline)
                    .foregroundStyle(urgent ? Color.watch : date.status == "Open now" ? Color.good : .secondary)
            }
            .multilineTextAlignment(.trailing)
        }
        .foregroundStyle(over ? .secondary : .primary)
        .accessibilityElement(children: .combine)
    }
}

/// Every cruise's key dates in one list, soonest first.
struct KeyDatesView: View {
    @EnvironmentObject var store: Store

    var body: some View {
        let coming = KeyDate.coming(store.cruises)
        let months = Dictionary(grouping: coming) { String($0.date.prefix(7)) }.sorted { $0.key < $1.key }
        List(months, id: \.key) { month, dates in
            Section(Day.month(month + "-01")) {
                ForEach(dates) { d in
                    NavigationLink(value: d.row) {
                        KeyDateRow(date: d, cruise: store.cruises.first { $0.row == d.row }.map { [$0.title, $0.who].filter { !$0.isEmpty }.joined(separator: " · ") })
                    }
                }
            }
        }
        .readable()
        .overlay { if coming.isEmpty { ContentUnavailableView("Nothing coming up", systemImage: "calendar", description: Text("Key dates for booked cruises show up here.")) } }
        .navigationTitle("Key dates")
        .navigationBarTitleDisplayMode(.inline)
    }
}

/// Today's price, and how it compares: the one thing the screen is for.
struct PriceHeader: View {
    let cruise: Cruise

    var body: some View {
        let c = cruise
        VStack(alignment: .leading, spacing: 10) {
            if let p = c.roomPrice ?? c.price {
                VStack(alignment: .leading, spacing: 2) {
                    Text(caption).font(.subheadline).foregroundStyle(.secondary)
                    Text(Money.text(p, c.currency)).font(.system(.largeTitle, design: .rounded).bold().monospacedDigit())
                    if let s = c.saving {
                        Text("\(Money.text(s, c.currency)) less than paid").font(.headline).foregroundStyle(Color.good)
                    } else if let s = c.maybeSaving {
                        Text("\(Money.text(s, c.currency)) under what was paid, but not this room's price. Check it before calling.")
                            .font(.subheadline).foregroundStyle(Color.watch)
                    } else if c.reachedTarget, let t = c.target {
                        Text("At or below your \(Money.text(t, c.currency)) target").font(.headline).foregroundStyle(Color.good)
                    } else if c.closed {
                        Text("Final payment has passed, so a lower price usually isn't refunded.").font(.subheadline).foregroundStyle(.secondary)
                    }
                }
            } else if let r = c.checkedRoom {
                VStack(alignment: .leading, spacing: 2) {
                    Text("\(r.similar ? "A similar room" : "This room") on \(Day.long(r.day)), whole cabin").font(.subheadline).foregroundStyle(.secondary)
                    Text(Money.text(r.total, c.currency)).font(.system(.largeTitle, design: .rounded).bold().monospacedDigit())
                }
            } else {
                Text(c.otherBalcony == nil ? "No price today" : "Check this room's price").font(.title2.bold())
            }
            if let other = c.otherBalcony, c.roomPrice == nil {
                Text("Royal Caribbean's cheapest balcony today is a \(other), a different cabin type from this one. Tap See current price for today's \(c.priceType) prices.")
                    .font(.footnote).foregroundStyle(.secondary)
            }
            if c.signal && c.roomPrice == nil && c.price != nil {
                Text("\(c.yourRoom.isEmpty ? "This room" : c.yourRoom.prefix(1).uppercased() + c.yourRoom.dropFirst()) is priced separately. This is the lowest \(c.priceType) rate, which often moves with it.")
                    .font(.footnote).foregroundStyle(.secondary)
            }
            if !c.comparable && !c.isWatching {
                Text("This booking is a different kind of fare from the public price, so the two aren't compared.")
                    .font(.footnote).foregroundStyle(.secondary)
            }
            HStack(alignment: .top, spacing: 20) {
                if let v = c.paid { stat("Paid", v) }
                if let v = c.low { stat("Lowest seen", v) }
                if c.signal, !c.exactToday, let v = c.exact { stat("This room's low", v) }
                else if c.savedSoFar >= 1 { stat("Saved so far", c.savedSoFar) }
                else if let v = c.first { stat("At the start", v) }
            }
        }
        .padding(.vertical, 4)
    }

    private var caption: String {
        let c = cruise
        if c.signal && c.roomPrice == nil { return "Lowest \(c.priceType) today, whole cabin" }
        return c.stopped ? "Last price, whole cabin" : "Today, whole cabin"
    }

    private func stat(_ name: String, _ v: Double) -> some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(name).font(.caption).foregroundStyle(.secondary)
            Text(Money.text(v, cruise.currency)).font(.subheadline.weight(.semibold).monospacedDigit())
        }
    }
}

struct HistoryChart: View {
    let cruise: Cruise
    @State private var picked: Date?

    private struct Point: Identifiable { let id: Date; let price: Double }

    private var points: [Point] { cruise.history.compactMap { h in Day.date(h.d).map { Point(id: $0, price: h.p) } } }

    private var range: ClosedRange<Double> {
        var all = points.map(\.price)
        if let paid = cruise.paid, cruise.comparable { all.append(paid) }
        let lo = all.min() ?? 0, hi = all.max() ?? 1, pad = max((hi - lo) * 0.15, 20)
        return max(0, lo - pad)...(hi + pad)
    }

    private var near: Point? {
        guard let picked else { return nil }
        return points.min { abs($0.id.timeIntervalSince(picked)) < abs($1.id.timeIntervalSince(picked)) }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(near.map { "\(Money.text($0.price, cruise.currency)) on \($0.id.formatted(.dateTime.month(.abbreviated).day()))" }
                 ?? (cruise.signal ? "Lowest \(cruise.priceType) rate each day" : "Each day it was checked"))
                .font(.subheadline.monospacedDigit()).foregroundStyle(.secondary)
            Chart {
                ForEach(points) { p in
                    LineMark(x: .value("Date", p.id), y: .value("Price", p.price)).interpolationMethod(.stepEnd)
                        .foregroundStyle(Color.brand)
                }
                if let paid = cruise.paid, cruise.comparable {
                    RuleMark(y: .value("Paid", paid)).lineStyle(StrokeStyle(lineWidth: 1, dash: [4, 4])).foregroundStyle(.secondary)
                        .annotation(position: .top, alignment: .trailing) { Text("Paid").font(.caption2).foregroundStyle(.secondary) }
                }
                if let near {
                    RuleMark(x: .value("Date", near.id)).foregroundStyle(.tertiary)
                    PointMark(x: .value("Date", near.id), y: .value("Price", near.price)).foregroundStyle(Color.brand)
                }
            }
            .chartYScale(domain: range)
            .chartYAxis {
                AxisMarks(position: .trailing) { v in
                    AxisGridLine()
                    AxisValueLabel { if let d = v.as(Double.self) { Text(Money.text(d.rounded(), cruise.currency)) } }
                }
            }
            .chartXSelection(value: $picked)
            .frame(height: 180)
        }
        .padding(.vertical, 4)
    }
}

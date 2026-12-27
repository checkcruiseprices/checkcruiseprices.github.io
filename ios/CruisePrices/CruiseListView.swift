import SwiftUI

struct CruiseListView: View {
    @EnvironmentObject var store: Store
    @State private var search = ""
    @State private var adding = false
    @State private var path: [Int] = []
    #if DEBUG
    @State private var demoDates = CommandLine.arguments.contains("dates")
    @State private var demoRooms = CommandLine.arguments.contains("rooms")
    #endif

    private func inGroup(_ g: Cruise.Group) -> [Cruise] {
        let list = store.cruises.filter { $0.group == g && (search.isEmpty || $0.matches(search)) }
        if g == .reprice { return list.sorted { ($0.saving ?? 0) > ($1.saving ?? 0) } }
        return list.sorted { ($0.sail, $0.row) < ($1.sail, $1.row) }
    }

    /// Per currency, so Canadian and US savings are never added together
    private var totals: String {
        Dictionary(grouping: inGroup(.reprice), by: \.currency).sorted { $0.key < $1.key }
            .map { Money.text($0.value.compactMap(\.saving).reduce(0, +), $0.key) }.joined(separator: " + ")
    }

    var body: some View {
        NavigationStack(path: $path) {
            List {
                if let e = store.error {
                    Label(e, systemImage: "exclamationmark.triangle").foregroundStyle(Color.watch)
                }
                if search.isEmpty, let next = KeyDate.coming(store.cruises).first {
                    Section {
                        NavigationLink { KeyDatesView() } label: {
                            Label {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text("Key dates")
                                    Text("Next: \(next.name.lowercased()), \(Day.short(next.date))").font(.subheadline).foregroundStyle(.secondary)
                                }
                            } icon: { Image(systemName: "calendar") }
                        }
                    }
                }
                if search.isEmpty && !store.rooms.isEmpty {
                    let waiting = store.rooms.filter { $0.flagged == true }.count
                    Section {
                        NavigationLink { RoomChecksView() } label: {
                            Label {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text("Rooms to check")
                                    Text(waiting == 0 ? "None waiting" : "\(waiting) may have dropped").font(.subheadline).foregroundStyle(waiting == 0 ? Color.secondary : Color.watch)
                                }
                            } icon: { Image(systemName: "bed.double") }
                        }
                    }
                }
                section(.reprice, "Reprice today", inGroup(.reprice).isEmpty ? nil : "\(totals) below what was paid, for these rooms.")
                section(.booked, "Booked", nil)
                section(.watching, "Watching", nil)
                section(.closed, "Past final payment", nil)
                let done = inGroup(.done)
                if !done.isEmpty {
                    Section {
                        if search.isEmpty {
                            NavigationLink { FinishedView() } label: {
                                LabeledContent("Stopped and sailed", value: "\(done.count)")
                            }
                        } else {
                            ForEach(done) { row($0) }
                        }
                    }
                }
            }
            .readable()
            .listStyle(.insetGrouped)
            .overlay {
                if store.cruises.isEmpty {
                    if store.loading { ProgressView("Reading the tracker…") }
                    else if store.error == nil {
                        ContentUnavailableView("No cruises yet", systemImage: "ferry", description: Text("Add a watch with +, or tag a reservation in Settings."))
                    }
                } else if !search.isEmpty && !store.cruises.contains(where: { $0.matches(search) }) {
                    ContentUnavailableView.search(text: search)
                }
            }
            .navigationTitle("Cruises")
            .navigationDestination(for: Int.self) { CruiseDetailView(row: $0) }
            #if DEBUG
            .navigationDestination(isPresented: $demoDates) { KeyDatesView() }
            .navigationDestination(isPresented: $demoRooms) { RoomChecksView() }
            #endif
            .searchable(text: $search, prompt: "Guest, ship, date or reservation")
            .refreshable { await store.refresh(); await store.refreshQuestions() }
            .toolbar {
                ToolbarItem(placement: .primaryAction) {
                    Button { adding = true } label: { Label("Add a watch", systemImage: "plus") }
                }
            }
            .safeAreaInset(edge: .bottom) {
                if let u = store.updated, Date().timeIntervalSince(u) > 3600 {
                    Text("Last updated \(u.formatted(.relative(presentation: .named)))")
                        .font(.footnote).foregroundStyle(.secondary).padding(6).frame(maxWidth: .infinity).background(.bar)
                }
            }
            .sheet(isPresented: $adding) { AddWatchView(from: nil) }
        }
        #if DEBUG
        .onAppear {
            let a = CommandLine.arguments
            if a.contains("detail") { path = [100001] }
            if a.contains("signal") { path = [100002] }
            if a.contains("balcony") { path = [100008] }
            if a.contains("add") { adding = true }
        }
        #endif
    }

    @ViewBuilder
    private func section(_ g: Cruise.Group, _ title: String, _ footer: String?) -> some View {
        let list = inGroup(g)
        if !list.isEmpty {
            Section { ForEach(list) { row($0) } } header: { Text(title) } footer: { if let footer { Text(footer) } }
        }
    }

    private func row(_ c: Cruise) -> some View {
        NavigationLink(value: c.row) { CruiseRow(cruise: c) }
    }
}

struct FinishedView: View {
    @EnvironmentObject var store: Store
    var body: some View {
        List(store.cruises.filter { $0.group == .done }.sorted { $0.sail > $1.sail }) { c in
            NavigationLink(value: c.row) { CruiseRow(cruise: c) }
        }
        .readable()
        .navigationTitle("Stopped and sailed")
        .navigationBarTitleDisplayMode(.inline)
    }
}

struct CruiseRow: View {
    let cruise: Cruise

    var body: some View {
        let c = cruise
        HStack(alignment: .top, spacing: 12) {
            VStack(alignment: .leading, spacing: 3) {
                Text(c.title).font(.headline)
                Text("\(c.label.isEmpty ? "" : c.ship + ", ")\(Day.long(c.sail))").font(.subheadline).foregroundStyle(.secondary)
                Text([c.roomText, c.who].filter { !$0.isEmpty }.joined(separator: " · ")).font(.subheadline).foregroundStyle(.secondary)
                if !c.resnum.isEmpty { Text("Reservation \(c.resnum)").font(.subheadline.monospacedDigit()).foregroundStyle(.secondary) }
                if let due = finalPayment { Text(due).font(.footnote.weight(.medium)).foregroundStyle(Color.watch) }
            }
            Spacer(minLength: 0)
            VStack(alignment: .trailing, spacing: 3) {
                if let p = c.roomPrice ?? c.price {
                    Text(Money.text(p, c.currency)).font(.headline.monospacedDigit())
                    paid
                    status
                } else if let r = c.checkedRoom {
                    Text(Money.text(r.total, c.currency)).font(.headline.monospacedDigit())
                    paid
                    Text("\(r.similar ? "Similar room" : "Room price"), \(Day.short(r.day))").font(.subheadline).foregroundStyle(.secondary)
                } else if c.otherBalcony != nil {
                    Text("Check room").font(.subheadline.weight(.medium)).foregroundStyle(Color.watch)
                    paid
                } else {
                    Text(c.stopped ? "Stopped" : c.past ? "Sailed" : c.soldOut ? "Not on sale" : "No price").font(.subheadline).foregroundStyle(.secondary)
                    paid
                }
            }
        }
        .padding(.vertical, 2)
        .accessibilityElement(children: .combine)
    }

    @ViewBuilder private var paid: some View {
        if let p = cruise.paid {
            Text("Paid \(Money.text(p, cruise.currency))").font(.subheadline.monospacedDigit()).foregroundStyle(.secondary)
        }
    }

    @ViewBuilder private var status: some View {
        let c = cruise
        Group {
            if c.stopped || c.past { Text(c.stopped ? "Stopped" : "Sailed").foregroundStyle(.secondary) }
            else if let s = c.saving { Text("\(Money.text(s, c.currency)) less").fontWeight(.semibold).foregroundStyle(Color.good) }
            else if c.maybeSaving != nil { Text("Check room").fontWeight(.medium).foregroundStyle(Color.watch) }
            else if c.reachedTarget { Text("At your target").fontWeight(.semibold).foregroundStyle(Color.good) }
            else if c.signal && c.roomPrice == nil { Text("Lowest \(c.priceType)").foregroundStyle(.secondary) }
            else if let paid = c.paid, c.comparable, let now = c.roomPrice {
                Text(now - paid >= 1 ? "\(Money.text(now - paid, c.currency)) more" : "Same price").foregroundStyle(.secondary)
            }
        }
        .font(.subheadline.monospacedDigit())
        .multilineTextAlignment(.trailing)
    }

    /// Only when it's close enough to matter
    private var finalPayment: String? {
        guard cruise.booked == "deposit", !cruise.stopped, !cruise.closed, let n = Day.until(cruise.finalPayment), (0...30).contains(n) else { return nil }
        return "Final payment \(Day.away(cruise.finalPayment))\(cruise.finalPaymentEstimated ? " (estimate)" : "")"
    }
}

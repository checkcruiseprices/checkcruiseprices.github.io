import SwiftUI

/// Runs a save, shows what went wrong in place, and closes the sheet when it worked.
struct SaveSheet<Fields: View>: View {
    @Environment(\.dismiss) private var dismiss
    let title: String
    let action: String
    let ready: Bool
    let save: () async throws -> Void
    @ViewBuilder let fields: () -> Fields
    @State private var busy = false
    @State private var problem: String?

    var body: some View {
        NavigationStack {
            Form {
                if let problem { Section { Label(problem, systemImage: "exclamationmark.triangle").foregroundStyle(.red) } }
                fields()
            }
            #if DEBUG
            .defaultScrollAnchor(CommandLine.arguments.contains("discounts") ? .bottom : nil)
            #endif
            .disabled(busy)
            .navigationTitle(title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() }.disabled(busy) }
                ToolbarItem(placement: .confirmationAction) {
                    if busy { ProgressView() } else {
                        Button(action) {
                            busy = true
                            problem = nil
                            Task {
                                do { try await save(); dismiss() } catch { problem = error.localizedDescription }
                                busy = false
                            }
                        }
                        .disabled(!ready)
                    }
                }
            }
        }
        .interactiveDismissDisabled(busy)
    }
}

struct MoneyField: View {
    let name: String
    @Binding var text: String
    var body: some View {
        LabeledContent(name) {
            TextField("$0", text: $text).keyboardType(.decimalPad).multilineTextAlignment(.trailing).monospacedDigit()
        }
    }
}

/// A date that may be unknown
struct OptionalDate: View {
    let name: String
    @Binding var day: String
    var body: some View {
        Toggle("\(name) known", isOn: Binding(get: { !day.isEmpty }, set: { day = $0 ? Day.string(Date()) : "" }))
        if !day.isEmpty {
            DatePicker(name, selection: Binding(get: { Day.date(day) ?? Date() }, set: { day = Day.string($0) }), displayedComponents: .date)
        }
    }
}

struct PartyFields: View {
    let line: Catalog.Line
    @Binding var adults: Int
    @Binding var kids: String
    @Binding var guests: Int
    var body: some View {
        switch line.party {
        case "adults":
            Stepper("Adults: \(adults)", value: $adults, in: 1...8)
            LabeledContent("Children's ages") {
                TextField("None", text: $kids).multilineTextAlignment(.trailing)
                    .keyboardType(.numbersAndPunctuation).textInputAutocapitalization(.never).autocorrectionDisabled()
            }
        case "guests": Stepper("Guests: \(guests)", value: $guests, in: 1...8)
        default: EmptyView()
        }
    }
}

struct DiscountFields: View {
    let line: String
    @Binding var rates: Set<String>
    @Binding var home: String
    var body: some View {
        let offered = Discount.offered(line)
        if !offered.isEmpty {
            Section {
                ForEach(offered, id: \.id) { d in
                    Toggle(d.name, isOn: Binding(get: { rates.contains(d.id) }, set: { if $0 { rates.insert(d.id) } else { rates.remove(d.id) } }))
                }
                Picker("Lives in", selection: $home) {
                    Text("Not set").tag("")
                    ForEach(Discount.states, id: \.self) { Text($0).tag($0) }
                }
                .pickerStyle(.navigationLink)
            } header: { Text("Discounts") } footer: {
                Text("Turn on what anyone in the cabin qualifies for. The tracker checks these every morning, and \(line) uses the best one.")
            }
        }
    }
}

struct EditView: View {
    @EnvironmentObject var store: Store
    let cruise: Cruise
    @State private var label: String
    @State private var booked: String
    @State private var paid: String
    @State private var target: String
    @State private var drop: String
    @State private var finalPayment: String
    @State private var cabin: String
    @State private var category: String
    @State private var kids: String
    @State private var also: String
    @State private var resnum: String
    @State private var adults: Int
    @State private var guests: Int
    @State private var daily: Bool
    @State private var rates: Set<String>
    @State private var home: String

    init(cruise c: Cruise) {
        cruise = c
        _label = State(initialValue: c.label); _booked = State(initialValue: c.booked)
        _paid = State(initialValue: Money.plain(c.paid)); _target = State(initialValue: Money.plain(c.target))
        _drop = State(initialValue: c.drop); _finalPayment = State(initialValue: c.finalPaymentGiven)
        _cabin = State(initialValue: c.cabin); _category = State(initialValue: c.category); _kids = State(initialValue: c.kids)
        _also = State(initialValue: c.also); _resnum = State(initialValue: c.resnum)
        _adults = State(initialValue: Int(c.adults) ?? 2); _guests = State(initialValue: Int(c.guests) ?? 2)
        _daily = State(initialValue: c.daily)
        _rates = State(initialValue: Set(c.rates ?? [])); _home = State(initialValue: c.state ?? "")
    }

    private var line: Catalog.Line? { Catalog.line(cruise.line) }

    /// Only what was changed is sent, so nothing else in the Sheet is touched.
    private var changes: [String: Any] {
        var ch: [String: Any] = [:]
        if label != cruise.label { ch["label"] = label }
        if booked != cruise.booked { ch["booked"] = booked }
        if booked != "watching", paid != Money.plain(cruise.paid) { ch["paid"] = paid }
        if target != Money.plain(cruise.target) { ch["target"] = target }
        if drop != cruise.drop { ch["drop"] = drop }
        if finalPayment != cruise.finalPaymentGiven { ch["final_payment"] = finalPayment }
        if let line {
            if cabin != cruise.cabin { ch["cabin"] = cabin }
            if line.category, category.uppercased() != cruise.category || (cabin != cruise.cabin && !category.isEmpty) { ch["category"] = category }
            if line.party == "adults" {
                if adults != Int(cruise.adults) { ch["adults"] = adults }
                if kids != cruise.kids { ch["kids"] = kids }
            }
            if line.party == "guests", guests != Int(cruise.guests) { ch["guests"] = guests }
        }
        if rates != Set(cruise.rates ?? []) { ch["rates"] = rates.sorted() }
        if home != cruise.state ?? "" { ch["state"] = home }
        if cruise.imported {
            if also != cruise.also { ch["also"] = also }
            if resnum != cruise.resnum { ch["resnum"] = resnum }
            if daily != cruise.daily { ch["daily"] = daily }
        }
        return ch
    }

    private var newCruise: Bool { ["cabin", "category", "adults", "kids", "guests"].contains { changes[$0] != nil } }

    var body: some View {
        SaveSheet(title: "Edit", action: "Save", ready: !changes.isEmpty) {
            try await store.change("edit", row: cruise.row, ["changes": changes])
        } fields: {
            Section {
                TextField(cruise.ship, text: $label)
            } header: { Text("Name in this app") } footer: { Text("Handy when several cabins are on one sailing.") }
            Section("Booking") {
                Picker("Status", selection: $booked) {
                    ForEach(["watching", "deposit", "full"], id: \.self) { Text(Catalog.shared.booked[$0] ?? $0) }
                }
                if booked != "watching" {
                    MoneyField(name: "Paid, whole cabin", text: $paid)
                    OptionalDate(name: "Final payment", day: $finalPayment)
                }
                if cruise.imported {
                    LabeledContent("Reservation") {
                        TextField("Number", text: $resnum).multilineTextAlignment(.trailing).autocorrectionDisabled()
                    }
                }
            }
            if let line {
                Section {
                    Picker("Cabin type", selection: $cabin) {
                        ForEach(line.cabins.contains(cabin) ? line.cabins : [cabin] + line.cabins, id: \.self) { Text($0) }
                    }
                    .onChange(of: cabin) { _, new in category = new == cruise.cabin ? cruise.category : "" }
                    if line.category {
                        LabeledContent("Category code") {
                            TextField("Optional", text: $category).multilineTextAlignment(.trailing)
                                .textInputAutocapitalization(.characters).autocorrectionDisabled()
                        }
                    }
                    PartyFields(line: line, adults: $adults, kids: $kids, guests: $guests)
                } header: { Text("Room and guests") } footer: {
                    if newCruise {
                        Text("The tracker starts over with this room and emails \(cruise.mine ? "you" : cruise.email) its price\(cruise.mine ? " in a few minutes." : " the next morning.")")
                    }
                }
            }
            DiscountFields(line: cruise.line, rates: $rates, home: $home)
            Section("Alerts") {
                Picker("Alert on a drop of", selection: $drop) {
                    ForEach(Catalog.shared.drops.contains(drop) ? Catalog.shared.drops : [drop] + Catalog.shared.drops, id: \.self) { Text($0) }
                }
                if booked == "watching" { MoneyField(name: "Target price", text: $target) }
                if cruise.imported {
                    Toggle("Email the price every morning", isOn: $daily)
                    TextField("Also send alerts to", text: $also).keyboardType(.emailAddress)
                        .textInputAutocapitalization(.never).autocorrectionDisabled()
                }
            }
        }
    }
}

struct RepriceView: View {
    @EnvironmentObject var store: Store
    let cruise: Cruise
    let done: (String) -> Void
    @State private var how = "lower"
    @State private var amount = ""
    @State private var ours = "yes"

    init(cruise: Cruise, done: @escaping (String) -> Void) {
        self.cruise = cruise
        self.done = done
        _amount = State(initialValue: cruise.saving == nil ? "" : Money.plain(cruise.roomPrice))
    }

    var body: some View {
        SaveSheet(title: "I repriced this", action: "Save", ready: (Money.parse(amount) ?? 0) > 0) {
            let msg = try await store.change("repriced", row: cruise.row, ["how": how, "amount": amount, "ours": ours])
            done(msg ?? "Saved.")
        } fields: {
            Section {
                Picker("What you got", selection: $how) {
                    Text("Lower price").tag("lower"); Text("Onboard credit").tag("obc"); Text("Future cruise credit").tag("fcc")
                }
                .onChange(of: how) { _, _ in amount = "" }
                MoneyField(name: how == "lower" ? "New total, whole cabin" : "Credit amount", text: $amount)
            } footer: {
                if how == "lower", let paid = cruise.paid { Text("Now \(Money.text(paid, cruise.currency)). Alerts will compare with the new total.") }
            }
            Section {
                Picker("Did our alert find it?", selection: $ours) {
                    Text("Yes").tag("yes"); Text("No").tag("no"); Text("Not sure").tag("unsure")
                }
            }
        }
    }
}

struct AddWatchView: View {
    @EnvironmentObject var store: Store
    let from: Cruise?
    @State private var id = UUID().uuidString          // the same id if saving is retried, so it's never added twice
    @State private var line: String
    @State private var ship: String
    @State private var voyage: String
    @State private var cabin: String
    @State private var category: String
    @State private var kids: String
    @State private var label: String
    @State private var sail: Date
    @State private var nights: Int
    @State private var adults: Int
    @State private var guests: Int
    @State private var booked = "watching"
    @State private var paid = ""
    @State private var target = ""
    @State private var finalPayment = ""
    @State private var resnum = ""
    @State private var drop = "Any amount"
    @State private var daily = false

    init(from c: Cruise?) {
        from = c
        _line = State(initialValue: c?.line ?? "Royal Caribbean"); _ship = State(initialValue: c?.ship ?? "")
        _voyage = State(initialValue: c?.voyage ?? ""); _cabin = State(initialValue: ""); _category = State(initialValue: "")
        _kids = State(initialValue: c?.kids ?? ""); _label = State(initialValue: "")
        _sail = State(initialValue: Day.date(c?.sail ?? "") ?? Date().addingTimeInterval(180 * 86400))
        _nights = State(initialValue: Int(c?.nights ?? "") ?? 7)
        _adults = State(initialValue: Int(c?.adults ?? "") ?? 2); _guests = State(initialValue: Int(c?.guests ?? "") ?? 2)
    }

    private var info: Catalog.Line { Catalog.line(line) ?? Catalog.shared.lines[0] }

    private var watch: [String: Any] {
        var w: [String: Any] = ["line": line, "ship": ship, "sail": Day.string(sail), "cabin": cabin, "booked": booked, "drop": drop,
                                "daily": daily, "label": label]
        if info.extra == "nights" { w["nights"] = nights }
        if info.extra == "voyage" { w["voyage"] = voyage }
        if info.party == "adults" { w["adults"] = adults; w["kids"] = kids }
        if info.party == "guests" { w["guests"] = guests }
        if info.category, !category.isEmpty { w["category"] = category }
        if booked == "watching" { w["target"] = target } else {
            w["paid"] = paid
            w["final_payment"] = finalPayment
            w["resnum"] = resnum
        }
        return w
    }

    var body: some View {
        SaveSheet(title: "Add a watch", action: "Add", ready: !ship.isEmpty && !cabin.isEmpty) {
            try await store.change("add", ["id": id, "watch": watch])
        } fields: {
            Section("Sailing") {
                Picker("Cruise line", selection: $line) { ForEach(Catalog.shared.lines) { Text($0.name).tag($0.name) } }
                    .onChange(of: line) { _, _ in ship = ""; cabin = ""; voyage = ""; category = "" }
                Picker(line == "Viking" ? "Itinerary" : "Ship", selection: $ship) {
                    Text("Choose").tag("")
                    ForEach(info.ships.contains(ship) || ship.isEmpty ? info.ships : [ship] + info.ships, id: \.self) { Text($0).tag($0) }
                }
                .pickerStyle(.navigationLink)
                DatePicker("Sails", selection: $sail, in: Date()..., displayedComponents: .date)
                if info.extra == "nights" { Stepper("Nights: \(nights)", value: $nights, in: 1...180) }
                if info.extra == "voyage" {
                    LabeledContent("Voyage number") {
                        TextField("Optional", text: $voyage).multilineTextAlignment(.trailing)
                            .textInputAutocapitalization(.characters).autocorrectionDisabled()
                    }
                }
            }
            Section("Room and guests") {
                Picker("Cabin type", selection: $cabin) {
                    Text("Choose").tag("")
                    ForEach(info.cabins, id: \.self) { Text($0).tag($0) }
                }
                if info.category {
                    LabeledContent("Category code") {
                        TextField("Optional", text: $category).multilineTextAlignment(.trailing)
                            .textInputAutocapitalization(.characters).autocorrectionDisabled()
                    }
                }
                PartyFields(line: info, adults: $adults, kids: $kids, guests: $guests)
            }
            Section("Booking") {
                Picker("Status", selection: $booked) {
                    ForEach(["watching", "deposit", "full"], id: \.self) { Text(Catalog.shared.booked[$0] ?? $0) }
                }
                if booked == "watching" {
                    MoneyField(name: "Target price (optional)", text: $target)
                } else {
                    MoneyField(name: "Paid, whole cabin", text: $paid)
                    OptionalDate(name: "Final payment", day: $finalPayment)
                    LabeledContent("Reservation") {
                        TextField("Optional", text: $resnum).multilineTextAlignment(.trailing).autocorrectionDisabled()
                    }
                }
            }
            Section {
                TextField("Name in this app (optional)", text: $label)
                Picker("Alert on a drop of", selection: $drop) { ForEach(Catalog.shared.drops, id: \.self) { Text($0) } }
                Toggle("Email the price every morning", isOn: $daily)
            } footer: {
                Text("Alerts go to your Ships Afloat inbox. The first price usually arrives in a few minutes.")
            }
        }
    }
}

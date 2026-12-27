import Foundation

// What the bridge (google-form/AppApi.gs) sends. Amounts are whole-cabin totals.

struct PricePoint: Decodable, Hashable {
    let d: String
    let p: Double
}

/// One room category's price on this sailing. own: "category" = the one booked, "type" = the same kind of room.
struct RoomPrice: Decodable, Hashable {
    let type, name, code, own: String
    let total: Double
    let assigned: Bool              // the cruise line picks the cabin
}

/// One cabin type's lowest price. No price and `none` false: the cruise line's daily prices don't include it.
struct CabinType: Decodable, Hashable {
    let name: String
    let total: Double?
    let day: String                 // set when the price is from a room page, not the morning check
    let none: Bool                  // none on sale for this party

    /// "Ocean View" alone is easily read as an ocean view balcony.
    static func label(_ name: String) -> String { name == "Ocean View" ? "Ocean View (window)" : name }
}

struct Cruise: Decodable, Identifiable, Hashable {
    let row: Int
    let mine, imported: Bool
    let email, label, guest: String
    let line, ship, sail, cabin, room, category, voyage, nights: String
    let adults, kids, guests, booked, resnum, also: String
    let daily: Bool
    let target: Double?
    let drop, finalPayment, finalPaymentGiven: String
    let finalPaymentEstimated: Bool
    let currency: String
    let paid, paidFirst: Double?
    let reprices: Int
    let credits: Double
    let price: Double?
    let priceType: String
    let low, first: Double?
    let signal: Bool
    let yourRoom: String
    let exact: Double?
    let exactToday, comparable: Bool
    let others: [String: Double]
    let checked, lastAlert, note: String
    let soldOut, confirmed, stopped, past, closed: Bool
    let history: [PricePoint]
    let rates: [String]?            // "senior", "military", "police"; missing in a list saved by an older version
    let state: String?
    let rooms: [RoomPrice]?         // every price the cruise line's page showed, by cabin type
    let roomsDay: String?
    let roomsNonrefundable: Bool?
    let types: [CabinType]?         // every cabin type on the ship, cheapest first in cabinTypes

    var id: Int { row }
}

struct OtherSignup: Decodable, Identifiable, Hashable {
    let row: Int
    let email, line, ship, sail, cabin: String
    let shown, mine, stopped: Bool
    var id: Int { row }
}

struct Question: Decodable, Identifiable, Hashable {
    let code, what, why, how, link, answered: String
    var id: String { code }

    /// The example the importer gave, without its explanation: "8, 11" out of "8, 11 (each child's age…)"
    var example: String { how.components(separatedBy: " (").first?.trimmingCharacters(in: .whitespaces) ?? "" }
    /// One-tap answers it understands for this question, besides skip
    var quickAnswers: [String] {
        if example == "import" { return ["import"] }
        if how.hasPrefix("replace") { return ["replace", "both"] }
        return []
    }
    /// "Royal Caribbean: Utopia of the Seas · sails Jan 8, 2027 · …" → the first part, and the rest
    var title: String { what.components(separatedBy: " · ").first ?? what }
    var facts: String { what.components(separatedBy: " · ").dropFirst().joined(separator: " · ") }
}

/// One tracker message that came here instead of by email.
struct Update: Decodable, Identifiable, Hashable {
    struct Link: Decodable, Hashable { let name, url: String }
    let id, at, label, title, text: String
    let row: Int
    let links: [Link]

    var date: Date {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f.date(from: at) ?? .distantPast
    }
    var day: String { Day.string(date) }
    var time: String { date.formatted(date: .omitted, time: .shortened) }
    /// "PRICE DROP" → "Price drop"
    var kind: String { label.prefix(1) + label.dropFirst().lowercased() }
    var good: Bool { label == "PRICE DROP" || label == "BACK ON SALE" }
}

struct UpdateList: Decodable {
    let phone: Bool
    let updates: [Update]
}

/// Special rates the tracker checks, for the lines that publish them.
enum Discount {
    static let names = [(id: "senior", name: "Senior 55+"), (id: "military", name: "Military or veteran"), (id: "police", name: "Police, fire or EMT")]
    static func offered(_ line: String) -> [(id: String, name: String)] {
        switch line {
        case "Royal Caribbean", "Celebrity": return names
        case "Carnival": return names.filter { $0.id != "police" }
        default: return []
        }
    }
    static let states = ["Alabama", "Alaska", "Arizona", "Arkansas", "California", "Colorado", "Connecticut", "Delaware", "District of Columbia",
        "Florida", "Georgia", "Hawaii", "Idaho", "Illinois", "Indiana", "Iowa", "Kansas", "Kentucky", "Louisiana", "Maine", "Maryland",
        "Massachusetts", "Michigan", "Minnesota", "Mississippi", "Missouri", "Montana", "Nebraska", "Nevada", "New Hampshire", "New Jersey",
        "New Mexico", "New York", "North Carolina", "North Dakota", "Ohio", "Oklahoma", "Oregon", "Pennsylvania", "Puerto Rico", "Rhode Island",
        "South Carolina", "South Dakota", "Tennessee", "Texas", "Utah", "Vermont", "Virginia", "Washington", "West Virginia", "Wisconsin", "Wyoming",
        "APO Military", "Alberta", "British Columbia", "Manitoba", "New Brunswick", "Newfoundland and Labrador", "Nova Scotia", "Ontario",
        "Prince Edward Island", "Quebec", "Saskatchewan"]
}

struct QuestionList: Decodable {
    let questions: [Question]
    let subject, to, from: String
}

extension Cruise {
    enum Group: Int, CaseIterable { case reprice, booked, watching, closed, done }

    var isWatching: Bool { booked == "watching" }

    /// Today's price for this guest's own room. Nil when the public price is only a signal (a picked or special room)
    /// and the exact one isn't known today.
    var roomPrice: Double? { signal ? (exactToday ? exact : nil) : price }

    /// Royal Caribbean's cheapest balcony today is the other kind (neighborhood vs ocean view), so there's no public price for this one.
    var otherBalcony: String? {
        guard price == nil, !stopped, !past, !soldOut else { return nil }
        return ["Neighborhood Balcony", "Ocean View Balcony"].first { $0 != priceType && priceType.hasSuffix(" Balcony") && others[$0] != nil }
    }

    /// Cheapest first, then the types without a price.
    var cabinTypes: [CabinType] {
        (types ?? others.map { CabinType(name: $0.key, total: $0.value, day: "", none: false) })
            .sorted { ($0.total ?? .infinity, $0.name) < ($1.total ?? .infinity, $1.name) }
    }

    /// "3 guests", for "None for 3 guests"
    var headcount: String {
        let n = Int(guests) ?? (Int(adults) ?? 2) + kids.split(whereSeparator: { $0 == "," || $0 == " " }).count
        return n == 1 ? "1 guest" : "\(n) guests"
    }

    /// This room's price from the last room check, for days without a public price.
    var checkedRoom: (total: Double, day: String, similar: Bool)? {
        guard otherBalcony != nil, roomPrice == nil, let rooms, let day = roomsDay, !day.isEmpty else { return nil }
        let own = rooms.filter { $0.own == "category" }, like = own.isEmpty ? rooms.filter { $0.own == "type" } : own
        return like.map(\.total).min().map { ($0, day, own.isEmpty && !category.isEmpty) }
    }

    /// What repricing would save today, only when it's a like-for-like price and it's still possible.
    var saving: Double? {
        guard !isWatching, comparable, !closed, !past, !stopped, let paid, let now = roomPrice, paid - now >= 1 else { return nil }
        return paid - now
    }

    /// The cabin type's cheapest room is below what was paid, but this room's own price has to be checked.
    var maybeSaving: Double? {
        guard !isWatching, comparable, !closed, !past, !stopped, signal, roomPrice == nil,
              let paid, let price, paid - price >= 1 else { return nil }
        return paid - price
    }

    var reachedTarget: Bool {
        guard isWatching, !past, !stopped, let target, let price else { return false }
        return price <= target
    }

    var group: Group {
        if stopped || past { return .done }
        if saving != nil { return .reprice }
        if isWatching { return .watching }
        return closed ? .closed : .booked
    }

    var title: String { label.isEmpty ? ship : label }

    /// "Senior 55+", "North Carolina resident"
    var discounts: [String] {
        (rates ?? []).compactMap { r in Discount.names.first { $0.id == r }?.name } + (state.flatMap { $0.isEmpty ? nil : ["\($0) resident"] } ?? [])
    }

    // The list says the same things in the same words for every cruise line; the cruise's own page keeps the line's words.
    var listName: String { !guest.isEmpty ? guest : !label.isEmpty ? label : mine ? (isWatching ? "Fare watch" : "No guest name") : email }
    var listNumber: String { resnum.isEmpty ? line : "\(line) #\(resnum)" }
    var listRoom: String {
        let same = ["Inside": "Interior", "Veranda": "Balcony", "Verandah": "Balcony", "Mini-Suite / Club Balcony": "Mini-Suite"]
        let type = cabin == "Balcony" && priceType == "Neighborhood Balcony" ? priceType : same[cabin] ?? cabin
        return category.isEmpty ? type : "\(type) (\(category))"
    }

    var who: String { guest.isEmpty ? (mine ? "" : email) : guest }

    var party: String {
        if !guests.isEmpty { return guests == "1" ? "1 guest" : "\(guests) guests" }
        guard !adults.isEmpty else { return "" }
        let a = adults == "1" ? "1 adult" : "\(adults) adults"
        return kids.isEmpty ? a : "\(a), kids \(kids)"
    }

    var roomText: String {
        var t = room.isEmpty ? cabin : room
        if !category.isEmpty && !t.contains(category) { t += " (\(category))" }
        return t
    }

    var savedSoFar: Double { reprices == 0 ? 0 : max(0, (paidFirst ?? 0) - (paid ?? paidFirst ?? 0)) + credits }

    /// The tracker's status note in plain words, when it's something to know about.
    var notice: String? {
        if stopped { return note.isEmpty || soldOut ? "Alerts are stopped." : "Stopped: \(note)" }
        if !confirmed { return "Waiting for the email address to be confirmed." }
        if soldOut {
            if note.contains("· sailing ") { return "The whole sailing shows sold out, so there's no public price today." }
            if note.contains("· gone ") { return "The cruise line isn't listing this sailing right now." }
            if note.contains("· party ") { return "Not on sale for this many guests right now." }
            return "\(cabin) is sold out right now, so there's no public price today."
        }
        if price == nil && note.isEmpty && otherBalcony == nil { return "Not priced yet." }
        if note.isEmpty || note == "past final payment" || note.hasPrefix("fare ") || note.hasPrefix("NCL discount") { return nil }
        return note.replacingOccurrences(of: "<[^>]+>", with: "", options: .regularExpression)
    }

    func matches(_ q: String) -> Bool {
        let hay = [label, guest, ship, line, cabin, room, category, resnum, email, sail, Day.long(sail)].joined(separator: " ")
        return q.lowercased().split(separator: " ").allSatisfy { hay.lowercased().contains($0) }
    }
}

// Dates travel as "2027-05-23" (a calendar day, no time zone).
enum Day {
    static let calendar = Calendar(identifier: .gregorian)

    static func date(_ s: String) -> Date? {
        let p = s.prefix(10).split(separator: "-").compactMap { Int($0) }
        guard p.count == 3 else { return nil }
        return calendar.date(from: DateComponents(year: p[0], month: p[1], day: p[2]))
    }

    static func string(_ d: Date) -> String {
        let c = calendar.dateComponents([.year, .month, .day], from: d)
        return String(format: "%04d-%02d-%02d", c.year ?? 0, c.month ?? 0, c.day ?? 0)
    }

    static func heading(_ s: String) -> String {
        switch until(s) {
        case 0: return "Today"
        case -1: return "Yesterday"
        default: return format(s, "EEEE, MMM d")
        }
    }

    static func long(_ s: String) -> String { format(s, "MMM d, yyyy") }
    static func month(_ s: String) -> String { format(s, "MMMM yyyy") }
    static func short(_ s: String) -> String { format(s, "MMM d") }

    private static func format(_ s: String, _ f: String) -> String {
        guard let d = date(s) else { return s }
        let df = DateFormatter()
        df.locale = Locale(identifier: "en_US")
        df.dateFormat = f
        return df.string(from: d)
    }

    static func until(_ s: String, from now: Date = Date()) -> Int? {
        guard let d = date(s) else { return nil }
        return calendar.dateComponents([.day], from: calendar.startOfDay(for: now), to: d).day
    }

    static func away(_ s: String) -> String {
        guard let n = until(s) else { return "" }
        if n < 0 { return "passed" }
        return n == 0 ? "today" : n == 1 ? "tomorrow" : "in \(n) days"
    }
}

enum Money {
    static func text(_ v: Double, _ currency: String = "USD") -> String {
        let f = NumberFormatter()
        f.locale = Locale(identifier: "en_US")
        f.numberStyle = .currency
        f.currencyCode = currency
        let whole = abs(v.rounded() - v) < 0.005
        f.minimumFractionDigits = whole ? 0 : 2
        f.maximumFractionDigits = whole ? 0 : 2
        return f.string(from: NSNumber(value: v)) ?? "\(v)"
    }

    static func parse(_ s: String) -> Double? {
        Double(s.replacingOccurrences(of: "[$,\\s]", with: "", options: .regularExpression))
    }

    /// For a text box: 1450 or 1450.25
    static func plain(_ v: Double?) -> String {
        guard let v else { return "" }
        return v.rounded() == v ? String(Int(v)) : String(format: "%.2f", v)
    }
}

// Ships and cabin types per line (Catalog.json, built by make_catalog.py from the tracker's own lists).
struct Catalog: Decodable {
    struct Line: Decodable, Identifiable {
        let name: String
        let ships, cabins: [String]
        let party: String        // "adults" (adults + children's ages), "guests" (a headcount) or "none"
        let extra: String        // "nights", "voyage" or ""
        let category: Bool
        var id: String { name }
    }
    let lines: [Line]
    let booked: [String: String]
    let drops: [String]

    static let shared: Catalog = {
        let url = Bundle.main.url(forResource: "Catalog", withExtension: "json")!
        return try! JSONDecoder().decode(Catalog.self, from: Data(contentsOf: url))
    }()

    static func line(_ name: String) -> Line? { shared.lines.first { $0.name == name } }
}

import Foundation

/// One thing to do or know before a cruise. Worked out on the phone from the line's usual rules (checked Dec 23, 2026),
/// so a line can still open something earlier or later; `about` marks the ones it doesn't publish exactly.
struct KeyDate: Identifiable, Hashable {
    enum Kind { case opens, due, sails }
    let row: Int
    let name: String
    let date: String          // "2027-05-23"
    let kind: Kind
    var about = false
    var note = ""

    var id: String { "\(row)-\(name)" }
    /// "Opens in 12 days", "Open now", "Due tomorrow"
    var status: String {
        guard let n = Day.until(date) else { return "" }
        if kind == .opens && n <= 0 { return "Open now" }
        if name == KeyDate.passport && n <= 0 { return "Check now" }
        if kind == .due && n < 0 { return "Passed" }
        return Day.away(date).prefix(1).uppercased() + Day.away(date).dropFirst()
    }
    /// An opening is worth a reminder on the day, a deadline the day before. Final payment has its own (Reminders).
    var remindDaysBefore: Int? { kind == .opens ? 0 : kind == .due && name != KeyDate.payment ? 1 : nil }

    static let payment = "Final payment"
    static let passport = "Check passports"

    /// What's still ahead across all cruises, soonest first
    static func coming(_ cruises: [Cruise]) -> [KeyDate] {
        cruises.flatMap(\.keyDates).filter { (Day.until($0.date) ?? -1) >= 0 }.sorted { ($0.date, $0.row) < ($1.date, $1.row) }
    }
}

extension Cruise {
    private static let showShips = ["Icon", "Star", "Legend", "Oasis", "Allure", "Harmony", "Symphony", "Wonder", "Utopia",
                                    "Quantum", "Anthem", "Ovation", "Spectrum", "Odyssey"]     // the ones that need show reservations
    var hasKeyDates: Bool { !isWatching && !past && !stopped && Day.date(sail) != nil }

    /// In date order. Empty for a watch, a finished cruise or a line without known rules (it still gets payment and passports).
    var keyDates: [KeyDate] {
        guard hasKeyDates, let sails = Day.date(sail) else { return [] }
        func before(_ days: Int) -> String { Day.string(Day.calendar.date(byAdding: .day, value: -days, to: sails)!) }
        func opens(_ name: String, _ days: Int, about: Bool = false, _ note: String = "") -> KeyDate {
            KeyDate(row: row, name: name, date: before(days), kind: .opens, about: about, note: note)
        }
        func due(_ name: String, _ days: Int, _ note: String = "") -> KeyDate {
            KeyDate(row: row, name: name, date: before(days), kind: .due, note: note)
        }
        var out: [KeyDate] = []
        if booked != "full" && !finalPayment.isEmpty {
            out.append(KeyDate(row: row, name: KeyDate.payment, date: String(finalPayment.prefix(10)), kind: .due, about: finalPaymentEstimated))
        }
        let suite = cabin.localizedCaseInsensitiveContains("suite") && !cabin.localizedCaseInsensitiveContains("mini")
        switch line {
        case "Royal Caribbean":
            if Cruise.showShips.contains(where: { ship.hasPrefix($0) }) {
                let month = Day.calendar.date(from: Day.calendar.dateComponents([.year, .month], from: sails))!
                out.append(KeyDate(row: row, name: "Show reservations", date: Day.string(Day.calendar.date(byAdding: .month, value: -1, to: month)!),
                                   kind: .opens, about: true, note: "Can open earlier, so look from 60 days before."))
            }
            out += [opens("Online check-in", 45), due("Finish check-in on the website", 2)]
        case "Celebrity":
            out += [opens("Online check-in", 45), due("Finish online check-in", 3)]
        case "Norwegian":
            out += [opens("Dining and excursions", 120, about: true, "Norwegian says 90 to 120 days before."),
                    opens("Online check-in", 21), due("Finish online check-in", 3)]
        case "Carnival":
            out += [opens("Online check-in", suite ? 16 : 14, suite ? "" : "16 days before for suites, Platinum, Diamond and Faster to the Fun."),
                    due("Finish online check-in", 1)]
        case "Princess":
            out += [opens("Excursions", 120, about: true), due("Finish online check-in", 1, "Open any time after booking.")]
        case "Holland America":
            out += [due("Finish online check-in", 3), due("Last day to book excursions online", 3)]
        case "Seabourn":
            out += [opens("Online check-in", 45, about: true), due("Last day to book excursions online", 3)]
        case "Viking":
            let c = "\(cabin) \(room)"
            let w: (tours: Int, dining: Int?) = c.contains("Owner") ? (177, 100) : c.contains("Explorer") ? (167, 90) : c.contains("Junior") ? (157, 80)
                : c.contains("Penthouse") ? (147, 70) : c.contains("Deluxe") ? (137, 60) : (130, nil)
            out.append(opens("Excursions", w.tours))
            if let d = w.dining { out.append(opens("Dining and spa bookings", d)) }
            out.append(due("Last day to book excursions online", 7))
        default: break
        }
        out.append(due(KeyDate.passport, 120, "Best valid for 6 months after the trip. Renewing can take weeks."))
        out.append(KeyDate(row: row, name: "Sails", date: String(sail.prefix(10)), kind: .sails))
        return out.enumerated().sorted { ($0.element.date, $0.offset) < ($1.element.date, $1.offset) }.map(\.element)
    }
}

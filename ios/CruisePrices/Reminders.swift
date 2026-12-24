import Foundation
import UserNotifications

/// Notifications the phone makes itself (SideStore apps can't get push from a server): final payments and key dates, which
/// are scheduled ahead, and price drops, found when iOS lets the app refresh in the background. Drops are left to the alerts page
/// once phone alerts are on, so one drop never buzzes twice.
enum Reminders {
    static let refreshTask = "com.justinevans.cruiseprices.refresh"
    static var payments: Bool { UserDefaults.standard.bool(forKey: "notify") }
    static var dates: Bool { UserDefaults.standard.bool(forKey: "notifyDates") }
    static var on: Bool { payments || dates }
    typealias Planned = (id: String, date: Date, title: String, body: String)
    static let pushedKey = "phoneAlertsOn"
    private static let seenKey = "notifiedPrices"

    static func ask() async -> Bool {
        (try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound])) ?? false
    }

    static func clear() {
        UNUserNotificationCenter.current().removeAllPendingNotificationRequests()
        UserDefaults.standard.removeObject(forKey: seenKey)
    }

    /// Final payments: 14 and 3 days ahead, 9 AM, for bookings not yet paid in full.
    static func finalPayments(_ cruises: [Cruise], now: Date = Date()) -> [Planned] {
        cruises.filter { $0.booked == "deposit" && !$0.stopped && !$0.past && !$0.closed }
            .flatMap { c -> [Planned] in
                guard let due = Day.date(c.finalPayment) else { return [] }
                return [14, 3].compactMap { days in
                    guard let day = Day.calendar.date(byAdding: .day, value: -days, to: due),
                          let at = Day.calendar.date(bySettingHour: 9, minute: 0, second: 0, of: day), at > now else { return nil }
                    let who = c.who.isEmpty ? "" : " for \(c.who)"
                    let about = c.finalPaymentEstimated ? "Estimated final payment" : "Final payment"
                    return (id: "fp-\(c.row)-\(days)", date: at, title: "\(about) in \(days) days",
                            body: "\(c.ship)\(who), \(Day.long(c.finalPayment)). Last chance to reprice before then.")
                }
            }
            .sorted { $0.date < $1.date }
    }

    /// Key dates: 9 AM on the day something opens, or the day before a deadline. Ones for the same cruise and day are one alert.
    static func keyDates(_ cruises: [Cruise], now: Date = Date()) -> [Planned] {
        cruises.flatMap { c -> [Planned] in
            let days = Dictionary(grouping: c.keyDates.filter { $0.remindDaysBefore != nil }) { k -> String in
                Day.date(k.date).flatMap { Day.calendar.date(byAdding: .day, value: -(k.remindDaysBefore ?? 0), to: $0) }.map(Day.string) ?? ""
            }
            return days.compactMap { day, list in
                guard let d = Day.date(day), let at = Day.calendar.date(bySettingHour: 9, minute: 0, second: 0, of: d), at > now else { return nil }
                let what = list.map { k in
                    k.kind == .due ? "\(k.name) by tomorrow" : k.about ? "\(k.name) should open about now" : "\(k.name) opens today".replacingOccurrences(of: "s opens", with: "s open")
                }.joined(separator: ". ")
                return (id: "kd-\(c.row)-\(day)", date: at, title: [c.title, c.who].filter { !$0.isEmpty }.joined(separator: " · "),
                        body: "\(what). Sails \(Day.long(c.sail)).")
            }
        }
        .sorted { $0.date < $1.date }
    }

    static func update(_ cruises: [Cruise], announceDrops: Bool = false) async {
        guard on else { clear(); return }
        let center = UNUserNotificationCenter.current()
        let old = await center.pendingNotificationRequests().map(\.identifier).filter { $0.hasPrefix("fp-") || $0.hasPrefix("kd-") }
        center.removePendingNotificationRequests(withIdentifiers: old)
        // iOS keeps at most 64; the rest are planned as these pass, whenever the app opens or refreshes
        let planned = ((payments ? finalPayments(cruises) : []) + (dates ? keyDates(cruises) : [])).sorted { $0.date < $1.date }
        for r in planned.prefix(60) {
            let parts = Day.calendar.dateComponents([.year, .month, .day, .hour, .minute], from: r.date)
            try? await center.add(UNNotificationRequest(identifier: r.id, content: content(r.title, r.body),
                                                        trigger: UNCalendarNotificationTrigger(dateMatching: parts, repeats: false)))
        }
        guard payments else { return }
        // Drops: once per new low price. Opening the app counts as having seen them.
        var seen = UserDefaults.standard.dictionary(forKey: seenKey) as? [String: Double] ?? [:]
        for c in cruises {
            let key = String(c.row)
            guard let save = c.saving, let now = c.roomPrice else { seen[key] = nil; continue }
            if let before = seen[key], now >= before { continue }
            seen[key] = now
            if announceDrops && !UserDefaults.standard.bool(forKey: pushedKey) {
                try? await center.add(UNNotificationRequest(identifier: "drop-\(key)", content: content(
                    "\(Money.text(save, c.currency)) less than paid", "\(c.title), \(Day.long(c.sail)): \(c.roomText) is \(Money.text(now, c.currency)) today."), trigger: nil))
            }
        }
        UserDefaults.standard.set(seen, forKey: seenKey)
    }

    private static func content(_ title: String, _ body: String) -> UNMutableNotificationContent {
        let c = UNMutableNotificationContent()
        c.title = title
        c.body = body
        c.sound = .default
        return c
    }
}

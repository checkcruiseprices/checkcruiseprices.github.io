#if DEBUG
import Foundation

/// Made-up cruises for screenshots and trying the app without the tracker (launch argument -demo).
enum Demo {
    static func cruise(_ row: Int, _ over: [String: Any]) -> [String: Any] {
        var c: [String: Any] = [
            "row": row, "mine": true, "imported": true, "email": "me@example.com", "label": "", "guest": "", "line": "Royal Caribbean",
            "ship": "Allure of the Seas", "sail": day(200), "cabin": "Balcony", "room": "", "category": "", "voyage": "", "nights": "",
            "adults": "2", "kids": "", "guests": "", "booked": "deposit", "resnum": "1234567", "also": "", "daily": false,
            "target": NSNull(), "drop": "Any amount", "final_payment": day(110), "final_payment_given": day(110),
            "final_payment_estimated": false, "currency": "USD", "paid": 2600, "paid_first": 2600, "reprices": 0, "credits": 0,
            "price": 2700, "price_type": "Balcony", "low": 2550, "first": 2650, "signal": false, "your_room": "", "exact": NSNull(),
            "exact_today": false, "comparable": true, "others": [String: Double](), "checked": day(0) + "T07:30:00", "last_alert": "",
            "note": "", "sold_out": false, "confirmed": true, "stopped": false, "past": false, "closed": false, "history": [[String: Any]]()]
        over.forEach { c[$0.key] = $0.value }
        return c
    }

    static func day(_ n: Int) -> String { Day.string(Calendar.current.date(byAdding: .day, value: n, to: Date())!) }

    static func history(_ from: Double, _ steps: [Double]) -> [[String: Any]] {
        steps.enumerated().map { ["d": day($0.offset * 3 - (steps.count - 1) * 3), "p": from + $0.element] }
    }

    static func roomPrices(_ list: [String]) -> [[String: Any]] {
        list.map { $0.split(separator: "|", omittingEmptySubsequences: false).map(String.init) }.map {
            ["type": $0[0], "name": $0[1], "code": $0[2], "total": Double($0[3])!, "own": $0[4], "assigned": ["ZI", "YO", "XB"].contains($0[2])] }
    }

    static let cruises = try! API.decode(API.CruiseList.self, list).cruises
    static let list: Data = {
        let list: [[String: Any]] = [
            cruise(100001, ["guest": "Sam Rivera", "price": 2388.5, "low": 2388.5, "paid": 2640, "paid_first": 2700, "reprices": 1,
                            "category": "XB", "price_type": "Ocean View Balcony", "rates": ["senior"], "state": "North Carolina", "others": ["Interior": 1702.1, "Ocean View": 2110.4, "Ocean View Balcony": 2388.5, "Suite": 4120],
                            "rooms": roomPrices(["Interior|Interior|ZI|1702.1|", "Interior|Interior|4V|1790.1|", "Interior|Promenade View Interior|2T|1907.1|",
                                            "Ocean View|Ocean View|YO|2110.4|", "Ocean View|Ocean View|1N|2241.4|",
                                            "Ocean View Balcony|Balcony|XB|2388.5|category", "Ocean View Balcony|Ocean View Balcony|4D|2480.5|", "Neighborhood Balcony|Boardwalk View Balcony|2I|2420.5|",
                                            "Neighborhood Balcony|Central Park View Balcony|2J|2495.5|", "Suite|Junior Suite|J4|4120|", "Suite|Grand Suite - 1 Bedroom|GS|6160.2|"]),
                            "rooms_day": day(0), "rooms_nonrefundable": false,
                            "history": history(2388.5, [320, 320, 262, 262, 262, 310, 310, 251, 251, 180, 180, 122, 122, 60, 60, 0]), "last_alert": day(0)]),
            cruise(100002, ["guest": "Pat Lindqvist", "line": "Norwegian", "ship": "Norwegian Gem", "sail": day(170), "cabin": "Inside",
                            "category": "IX", "adults": "", "guests": "2", "final_payment": day(12), "price": 2031.2, "paid": 2250, "paid_first": 2250,
                            "low": 1990, "signal": true, "price_type": "Inside", "your_room": "your category IX", "exact": 2190,
                            "others": ["Inside": 2031.2, "Ocean View": 2262, "Balcony": 2951],
                            "history": history(2031.2, [90, 90, 70, 70, 70, 120, 120, 40, 40, 0])]),
            cruise(100003, ["guest": "Jordan Whitfield-Montgomery", "line": "Celebrity", "ship": "Celebrity Beyond", "cabin": "AquaClass", "sail": day(260), "price": 5210, "paid": 5150]),
            cruise(100004, ["label": "More rooms, Icon", "ship": "Icon of the Seas", "booked": "watching", "paid": NSNull(), "target": 5000, "price": 4980, "resnum": "", "daily": true]),
            cruise(100005, ["guest": "Lee Okafor", "ship": "Utopia of the Seas", "sail": day(40), "final_payment": day(-40), "closed": true, "price": 1390, "paid": 1250, "cabin": "Interior"]),
            cruise(100006, ["guest": "Kim Duarte", "ship": "Star of the Seas", "sail": day(330), "price": NSNull(), "sold_out": true,
                            "note": "not currently sold for this party/cabin · sailing since 2026-12-07"]),
            cruise(12, ["mine": false, "imported": false, "email": "friend@example.com", "line": "Princess", "ship": "Star Princess", "cabin": "Mini-Suite", "adults": "", "guests": "3", "sail": day(143), "resnum": "", "answers": [["Timestamp", "Jan 1, 2027, 6:12 PM"], ["Email Address", "friend@example.com"], ["Cruise line", "Princess"]]]),
            cruise(100008, ["guest": "Robin Castellano", "ship": "Utopia of the Seas", "sail": day(90), "final_payment": day(45), "room": "Balcony – Ocean View Balcony (picked)", "category": "3D",
                            "price": NSNull(), "price_type": "Ocean View Balcony", "low": NSNull(), "first": NSNull(), "signal": true, "your_room": "your Ocean View Balcony", "paid": 3105,
                            "others": ["Interior": 2514.2, "Neighborhood Balcony": 2740.2, "Suite": 6490.3], "adults": "2", "kids": "9",
                            "types": [["name": "Interior", "total": 2514.2, "day": "", "none": false], ["name": "Ocean View", "total": NSNull(), "day": "", "none": true],
                                      ["name": "Neighborhood Balcony", "total": 2740.2, "day": "", "none": false],
                                      ["name": "Ocean View Balcony", "total": 2859.2, "day": day(-1), "none": false], ["name": "Suite", "total": 6490.3, "day": "", "none": false]],
                            "rooms": roomPrices(["Interior|Interior|ZI|2480.2|", "Neighborhood Balcony|Boardwalk View Balcony|1I|2698.2|", "Neighborhood Balcony|Central Park View Balcony|1J|2722.2|",
                                            "Ocean View Balcony|Balcony|XB|2859.2|", "Ocean View Balcony|Ocean View Balcony|3D|3164.2|category", "Suite|Junior Suite|J4|6420.3|"]),
                            "rooms_day": day(-1), "rooms_nonrefundable": false]),
            cruise(100007, ["stopped": true, "ship": "Explorer of the Seas"])]
        return try! JSONSerialization.data(withJSONObject: ["cruises": list])
    }()

    static let lead = [["Signed up", "2027-01-01"], ["Status", "Watching"], ["Name", "Sam Rivera"], ["Email", "sam@example.com"], ["Phone", "555-0100"], ["Line", "Carnival"],
                       ["Ship", "Mardi Gras"], ["Sails", "2027-10-02"], ["Cabin", "Interior"], ["Guests", "2"], ["Price paid", "1450"], ["Booked with", "Cruise line"], ["Wants a quote", "Yes"]]

    static let questions = QuestionList(questions: [
        Question(code: "A10", what: "Royal Caribbean: Allure of the Seas · sails Oct 3, 2027 · Balcony (2D) · 2 adult(s) + 2 children · fare+taxes $3,100.00",
                 why: "The booking has 2 guest(s) aged 0–17 — enter each one's age", how: "6, 9 (each child's age, in any order; baby = 0)",
                 link: "https://mail.google.com/", answered: ""),
        Question(code: "A13", what: "Norwegian: Norwegian Gem · sails Sep 12, 2027 · Inside (IX) · 2 adult(s) · fare+taxes $2,250.00",
                 why: "No Free at Sea perks listed on this booking", how: "import (track it as read)", link: "", answered: ""),
        Question(code: "A6", what: "Royal Caribbean: Utopia of the Seas · sails Feb 5, 2027 · Interior (4V)", why: "This is a booking offer (held, not deposited yet).",
                 how: "import (once it's deposited)", link: "", answered: "skip"),
        Question(code: "A14", what: "Royal Caribbean: Icon of the Seas · sails May 8, 2027 · ? (ZZ) · 2 adult(s) · fare+taxes $4,100.00",
                 why: "Category ZZ isn't in the room list for Icon of the Seas — pick the cabin type; A residents' rate is on the booking — choose the guest's state",
                 how: "FL (the guest's state)", link: "", answered: "")],
        subject: "Re: Tracker email import: 3 need you", to: "tracker@example.com", from: "me@example.com")

    static let updates: UpdateList = {
        let at = { (days: Int, h: Int, m: Int) -> String in
            let d = Calendar.current.date(byAdding: .day, value: -days, to: Date())!
            let f = ISO8601DateFormatter()
            f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
            return f.string(from: Calendar.current.date(bySettingHour: h, minute: m, second: 0, of: d)!)
        }
        return UpdateList(phone: true, updates: [
            Update(id: "1", at: at(0, 0, 5), label: "PRICE DROP", title: "Price drop: $251.50 less than you paid — Allure of the Seas · Jul 11 · Royal Caribbean #1234567",
                   text: "Allure of the Seas\nSun, Jul 11, 2027 · Balcony (XB) · 2 adults · Res #1234567\n\nNew price · whole cabin\n$2,700.00 $2,448.50\n$251.50 less than you paid\n\nPer person\n$1,224.25\nLowest we've seen\n$2,448.50\n\nWhat to do: ask the cruise line to reprice this booking before final payment.\n\nEvery cabin type today · total for 2 adults\nInterior GTY ZI $1,702 −$746.50\nBalcony GTY XB $2,448.50 your cabin type\nSuite from GS $3,310 +$861.50",
                   row: 100001, links: []),
            Update(id: "2", at: at(0, 0, 4), label: "DAILY PRICE", title: "Today's price: Icon of the Seas · Jul 11 — $4,980", text: "Icon of the Seas\n\n$4,980", row: 100004, links: []),
            Update(id: "3", at: at(1, 14, 25), label: "BOOKING IMPORT", title: "Tracker email import: 2 done, 1 needs you", text: "IMPORTED (NEW)", row: 0, links: []),
            Update(id: "4", at: at(3, 7, 45), label: "SOLD OUT FOR NOW", title: "Not on sale right now: Star of the Seas · Nov 18", text: "Star of the Seas", row: 100006, links: [])])
    }()

    static let rooms: [RoomCheck] = {
        let list: [[String: Any]] = [
            ["key": "RCCL|AL|\(day(200))|2|0", "line": "RCCL", "ship_code": "AL", "ship_name": "Allure of the Seas", "sail_date": day(200), "adults": 2, "children": 0,
             "categories": ["XB"], "discounts": [String](), "flagged": true, "captured": "", "url": "https://www.royalcaribbean.com/room-selection/type-and-subtype?shipCode=AL"],
            ["key": "CELEBRITY|BY|\(day(260))|2|0", "line": "CELEBRITY", "ship_code": "BY", "ship_name": "Celebrity Beyond", "sail_date": day(260), "adults": 2, "children": 0,
             "categories": ["A2"], "discounts": ["senior"], "flagged": false, "captured": day(-6), "url": "https://www.celebritycruises.com/cruises"]]
            + [("EX", "Enchanted Princess", 130), ("CB", "Caribbean Princess", 190), ("SU", "Sun Princess", 240)].map { code, ship, away in
                ["key": "PRINCESS|\(code)|\(day(away))|2|0", "line": "PRINCESS", "ship_code": code, "ship_name": ship, "sail_date": day(away), "adults": 2, "children": 0,
                 "categories": ["BA + Plus"], "discounts": [String](), "flagged": true, "captured": "",
                 "url": "https://www.princess.com/cruise-search/stateroom-type/?voyageCode=X\(away)&resType=C&guestCount=2#ccp=USD"] }
        return try! API.decode(API.RoomList.self, try! JSONSerialization.data(withJSONObject: ["queue": list])).queue
    }()

    /// A stand-in for a room page that has answered: all save except the third, which is sold out
    static func checkedPage(_ i: Int) -> String {
        let note = i != 2 ? "Captured ✓ 18 prices" : "Capture: every room type on this page is sold out for this party"
        return "<!doctype html><meta name=viewport content='width=device-width'><title>Rooms</title><body style='font:20px sans-serif;padding:24px'>Room page (demo)"
            + "<div id='ccp-capture-badge' style='position:fixed;right:16px;bottom:40px;padding:10px 14px;border-radius:10px;color:#fff;background:\(i != 2 ? "#1E7B4F" : "#B7791F")'>\(note)</div>"
            + "<script>setTimeout(() => document.getElementById('ccp-capture-badge').textContent = '\(note)', 3000)</script>"      // the script has no prices to read here
    }

    static func roomPage(_ day: String) -> String {
        let row = { (name: String, code: String, gty: Bool, total: Double) -> [String: Any] in
            ["name": name, "categoryCode": code, "guarantee": gty, "connecting": false,
             "pricing": ["amount": total, "refundability": "DEPOSIT_NOT_REFUNDABLE", "invoice": ["total": total, "taxesAndFees": 243.62]] as [String: Any]] }
        let types: [[String: Any]] = [
            ["code": "INTERIOR", "stateroomSubtypes": [row("Interior", "ZI", true, 762.62), row("Interior", "4V", false, 783.62)]],
            ["code": "BALCONY", "stateroomSubtypes": [row("Neighborhood View Balcony", "XN", true, 842.62), row("Ocean View Balcony", "XB", true, 982.62),
                                                      row("Ocean View Balcony", "2D", false, 1121.62)]]]
        let json = { (o: Any) in String(data: try! JSONSerialization.data(withJSONObject: o), encoding: .utf8)! }
        let payload = "\"sailDate\":\"\(day)\",\"ship\":{\"code\":\"OA\",\"name\":\"Oasis of the Seas\"},\"departurePort\":{\"code\":\"X\",\"name\":\"Fort Lauderdale\"},"
            + "\"totalNights\":3,\"request\":{\"adultCount\":2,\"childCount\":0},\"stateroomTypes\":\(json(types)),\"end\":1"
        return "<!doctype html><title>Rooms</title><body>Rooms<script>self.__next_f=[]</script><script>self.__next_f.push(\(json([1, payload])))</script></body>"
    }

    static let quote: [String: Any] = {
        let rate = { (cabin: String, name: String, code: String, gty: Bool, total: Double) -> [String: Any] in
            ["cabin": cabin, "name": name, "code": code, "gty": gty, "connecting": false, "total": total, "nrd": true] }
        let rates = [rate("INTERIOR", "Interior", "ZI", true, 762.62), rate("INTERIOR", "Interior", "4V", false, 783.62),
                     rate("BALCONY", "Neighborhood View Balcony", "XN", true, 842.62), rate("BALCONY", "Ocean View Balcony", "XB", true, 982.62),
                     rate("BALCONY", "Ocean View Balcony", "2D", false, 1121.62)]
        let reading = { (code: String, ship: String, port: String) -> [String: Any] in
            ["shipCode": code, "shipName": ship, "sailDate": day(200), "adults": 2, "children": 0, "nights": 3, "port": port, "rates": rates,
             "packageCode": "", "itineraryName": "Bahamas & Perfect Day Cruise", "portsOfCall": ["Nassau, Bahamas"], "when": Date().timeIntervalSince1970 * 1000] }
        return ["prefs": ["rooms": ["Interior", "Balcony"], "gratuities": false],
                "readings": [reading("OA", "Oasis of the Seas", "Fort Lauderdale"), reading("UT", "Utopia of the Seas", "Port Canaveral")]]
    }()

    static let others = [OtherSignup(row: 12, email: "friend@example.com", line: "Princess", ship: "Star Princess", sail: day(143), cabin: "Mini-Suite", shown: true, mine: false, stopped: false),
                         OtherSignup(row: 14, email: "someone@example.com", line: "Carnival", ship: "Carnival Celebration", sail: day(88), cabin: "Balcony", shown: false, mine: false, stopped: false)]
}
#endif

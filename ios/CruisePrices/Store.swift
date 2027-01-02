import Foundation
import SwiftUI
import UIKit

@MainActor
final class Store: ObservableObject {
    @Published var signedIn = Keychain.token != nil
    @Published var cruises: [Cruise] = []
    private(set) var raw: [Int: [String: Any]] = [:]        // each cruise as the tracker sent it, for the pages (CruisePages.swift)
    @Published var questions: QuestionList?
    @Published var updated: Date?
    @Published var loading = false
    @Published var error: String?
    @Published var questionsError: String?
    @Published var updates: UpdateList?
    @Published var updatesError: String?
    @Published var goTo: String?                // a tab another screen asks for
    @Published var rooms: [RoomCheck] = []
    @Published var check: PageToCheck?          // a tapped alert: a sailing to open so its prices are saved
    @Published var signUp: SignUp?              // a tapped alert: a sign-up to open (CruiseListView)
    @Published private var readUpTo = UserDefaults.standard.string(forKey: "updatesRead") ?? ""      // the newest one seen
    private(set) var demo = false

    var openQuestions: Int { questions?.questions.filter { $0.answered.isEmpty }.count ?? 0 }

    var unread: Int { updates?.updates.filter { $0.at > readUpTo }.count ?? 0 }

    func markUpdatesRead() {
        guard let newest = updates?.updates.map(\.at).max(), newest > readUpTo else { return }
        readUpTo = newest
        if !demo { UserDefaults.standard.set(newest, forKey: "updatesRead") }
    }

    init() {
        #if DEBUG
        if CommandLine.arguments.contains("-demo") {
            demo = true
            signedIn = !CommandLine.arguments.contains("pair")
            take(Demo.cruises, Demo.list)
            questions = Demo.questions
            updates = Demo.updates
            rooms = Demo.rooms
            updated = Date()
            return
        }
        #endif
        if signedIn { loadSaved() }
    }

    // MARK: the last answer, kept on the phone so the app opens instantly and works offline

    private static var file: URL {
        let dir = URL.applicationSupportDirectory
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir.appending(path: "cruises.json")
    }
    private static let roomsFile = URL.applicationSupportDirectory.appending(path: "rooms.json")

    private func loadSaved() {
        if let data = try? Data(contentsOf: Self.roomsFile), let list = try? API.decode(API.RoomList.self, data) { rooms = list.queue }
        guard let data = try? Data(contentsOf: Self.file), let list = try? API.decode(API.CruiseList.self, data) else { return }
        take(list.cruises, data)
        updated = (try? FileManager.default.attributesOfItem(atPath: Self.file.path))?[.modificationDate] as? Date
    }

    /// Set before `cruises`, which is what redraws the pages
    private func take(_ list: [Cruise], _ data: Data) {
        let sent = (try? JSONSerialization.jsonObject(with: data) as? [String: Any])?["cruises"] as? [[String: Any]] ?? []
        raw = Dictionary(sent.compactMap { c in (c["row"] as? Int).map { ($0, c) } }) { $1 }
        cruises = list
    }

    // MARK: reading

    func refresh() async {
        guard signedIn, !demo, !loading else { return }
        loading = true
        defer { loading = false }
        async let checks = try? roomChecks()          // at the same time as the cruises: each answer takes the tracker some seconds
        do {
            let data = try await API.call("cruises")
            take(try API.decode(API.CruiseList.self, data).cruises, data)
            try? data.write(to: Self.file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
            updated = Date()
            error = nil
            await Reminders.update(cruises)
            _ = await checks
        } catch is CancellationError {
        } catch { fail(error) }
    }

    /// For a sign-up that may be newer than the list: reads the list again when it isn't in there. Finishes even if the page is closed.
    func find(_ row: Int) async {
        await Task {
            while loading { try? await Task.sleep(for: .milliseconds(200)) }
            if !cruises.contains(where: { $0.row == row }) { await refresh() }
            while loading { try? await Task.sleep(for: .milliseconds(200)) }
        }.value
    }

    /// Someone who signed up on the price watch page: [[column, text]…]. They aren't in the tracker.
    func lead(_ ref: String) async throws -> [[String]] {
        #if DEBUG
        if demo { return Demo.lead }
        #endif
        let data = try await guarded { try await API.call("lead", ["ref": ref]) }
        return (try? JSONSerialization.jsonObject(with: data) as? [String: Any])?["lead"] as? [[String]] ?? []
    }

    func refreshQuestions() async {
        guard signedIn, !demo else { return }
        do {
            questions = try API.decode(QuestionList.self, try await API.call("questions"))
            questionsError = nil
        } catch is CancellationError {
        } catch {
            if (error as? APIError)?.signedOut == true { fail(error) }
            questionsError = error.localizedDescription
        }
    }

    /// Leaves an answer for the importer's next run. The list that comes back has it.
    func answer(_ code: String, _ text: String) async throws {
        if demo, let q = questions {
            questions = QuestionList(questions: q.questions.map { $0.code == code ? Question(code: $0.code, what: $0.what, why: $0.why, how: $0.how, link: $0.link, answered: text) : $0 },
                                     subject: q.subject, to: q.to, from: q.from)
            return
        }
        questions = try await guarded { try API.decode(QuestionList.self, try await API.call("answer", ["code": code, "text": text])) }
        questionsError = nil
    }

    func refreshUpdates() async {
        guard signedIn, !demo else { return }
        do {
            let list = try API.decode(UpdateList.self, try await API.call("updates"))
            updates = list
            updatesError = nil
            UserDefaults.standard.set(list.phone, forKey: Reminders.pushedKey)
        } catch is CancellationError {
        } catch {
            if (error as? APIError)?.signedOut == true { fail(error) }
            updatesError = error.localizedDescription
        }
    }

    /// How many of them Check all would open today: a to-do count that reaches 0 once they've all been checked
    var roomsDue: Int {
        let today = Day.string(Date())
        return rooms.filter { CheckAllRun.takes($0) && $0.captured != today }.count
    }

    /// Picked rooms whose exact price only shows on the cruise line's page: his own cruises and everyone else's sign-ups, like the
    /// Chrome extension's list
    @discardableResult
    func roomChecks() async throws -> [RoomCheck] {
        if demo { return rooms }
        let data = try await guarded { try await API.call("rooms") }
        rooms = try API.decode(API.RoomList.self, data).queue
        try? data.write(to: Self.roomsFile, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
        return rooms
    }

    /// The cruise line's own page for this sailing, party and discounts
    func pricePage(_ row: Int) async throws -> URL {
        if demo { return URL(string: "https://www.royalcaribbean.com/cruises")! }
        let page = try await guarded { try API.decode(API.PricePage.self, try await API.call("price_page", ["row": row])) }
        guard let u = URL(string: page.url), u.scheme == "https", PricePage.sites.contains(u.host() ?? "") else {
            throw APIError(message: "That page isn't on a cruise line's site.")
        }
        return u
    }

    // MARK: phone alerts

    func phoneAlerts() async throws -> API.Phone {
        if demo { return API.Phone(on: false, topic: "cruise-demo", addresses: ["me@example.com"]) }
        return try await guarded { try API.decode(API.Phone.self, try await API.call("phone")) }
    }

    func setPhone(on: Bool) async throws -> API.Phone {
        if demo { return API.Phone(on: on, topic: "cruise-demo", addresses: ["me@example.com"]) }
        let p = try await guarded { try API.decode(API.Phone.self, try await API.call("phone", ["on": on])) }
        await refreshUpdates()
        return p
    }

    func testPhone() async throws {
        if demo { return }
        _ = try await guarded { try await API.call("phone_test") }
    }

    func others() async throws -> [OtherSignup] {
        #if DEBUG
        if demo { return Demo.others }
        #endif
        return try await guarded { try API.decode(API.OtherList.self, try await API.call("others")).others }
    }

    // MARK: changing things. Each answer carries the cruise as the Sheet now has it.

    @discardableResult
    func change(_ action: String, row: Int? = nil, _ body: [String: Any]) async throws -> String? {
        if demo { return nil }
        var b = body
        if let row { b["row"] = row }
        let data = try await guarded { try await API.call(action, b) }
        let out = try API.decode(API.Changed.self, data)
        if let c = out.cruise {
            raw[c.row] = (try? JSONSerialization.jsonObject(with: data) as? [String: Any])?["cruise"] as? [String: Any]
            if let i = cruises.firstIndex(where: { $0.row == c.row }) { cruises[i] = c } else { cruises.append(c) }
        } else if let row {
            cruises.removeAll { $0.row == row }
        }
        return out.msg
    }

    private func guarded<T>(_ work: () async throws -> T) async throws -> T {
        do { return try await work() }
        catch { if (error as? APIError)?.signedOut == true { fail(error) }; throw error }
    }

    private func fail(_ e: Error) {
        error = e.localizedDescription
        if (e as? APIError)?.signedOut == true { forget() }
    }

    // MARK: signing in and out

    func requestCode() async throws -> API.Pairing {
        try API.decode(API.Pairing.self, try await API.call("pair", ["device": UIDevice.current.name]))
    }

    func finish(_ p: API.Pairing, code: String) async throws {
        let data = try await API.call("pair_finish", ["request": p.request, "code": code, "device": UIDevice.current.name])
        Keychain.token = try API.decode(API.Paired.self, data).token
        error = nil
        signedIn = true
        await refresh()
        await refreshUpdates()
        await refreshQuestions()
    }

    func signOut() async {
        if !demo { _ = try? await API.call("sign_out") }
        forget()
    }

    private func forget() {
        Keychain.token = nil
        try? FileManager.default.removeItem(at: Self.file)
        try? FileManager.default.removeItem(at: Self.roomsFile)
        Reminders.clear()
        cruises = []
        raw = [:]
        questions = nil
        updates = nil
        rooms = []
        QuoteBrowser.forget()
        readUpTo = ""
        UserDefaults.standard.removeObject(forKey: "updatesRead")
        UserDefaults.standard.removeObject(forKey: Reminders.pushedKey)
        updated = nil
        signedIn = false
    }
}

import Foundation
import Security

struct APIError: LocalizedError {
    let message: String
    var signedOut = false
    var errorDescription: String? { message }
}

/// Talks to the "Check Cruise Prices bridge" web app. Nothing secret is in here: the address is public, and the token
/// comes from signing in with an emailed code.
struct API {
    static let url = URL(string: "https://script.google.com/macros/s/AKfycbxam4-p1bRYMHGRMrJpTtb6AX9nedK7600hUHAcIf9jHfEB8RnOgf8NcQTLMVfjExlU/exec")!

    private static let session: URLSession = {
        let c = URLSessionConfiguration.ephemeral
        c.timeoutIntervalForRequest = 60
        c.requestCachePolicy = .reloadIgnoringLocalCacheData
        c.httpCookieStorage = nil
        return URLSession(configuration: c)
    }()

    /// One call; returns the raw answer. Google replies with a redirect, which URLSession follows on its own.
    static func call(_ action: String, _ body: [String: Any] = [:]) async throws -> Data {
        var b = body
        b["app"] = action
        if let t = Keychain.token { b["app_token"] = t }
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = try JSONSerialization.data(withJSONObject: b)
        let data: Data
        do { (data, _) = try await session.data(for: req) }
        catch let e as URLError {
            if e.code == .cancelled { throw CancellationError() }
            throw APIError(message: e.code == .notConnectedToInternet ? "No internet connection." : "Couldn't reach the tracker. Try again.")
        }
        guard let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
            throw APIError(message: "Google didn't answer properly. Try again in a minute.")
        }
        if let err = obj["error"] as? String {
            if err == "signed_out" { throw APIError(message: "This device is signed out of the tracker.", signedOut: true) }
            throw APIError(message: err == "bad token" ? "The tracker hasn't been updated for the app yet." : err)
        }
        return data
    }

    static func decode<T: Decodable>(_ type: T.Type, _ data: Data) throws -> T {
        let d = JSONDecoder()
        d.keyDecodingStrategy = .convertFromSnakeCase
        do { return try d.decode(type, from: data) }
        catch { throw APIError(message: "The tracker's answer didn't match this version of the app.") }
    }

    struct CruiseList: Decodable { let cruises: [Cruise] }
    struct OtherList: Decodable { let others: [OtherSignup] }
    struct RoomList: Decodable { let queue: [RoomCheck] }
    struct Changed: Decodable { let cruise: Cruise?; let title, msg: String? }
    struct PricePage: Decodable { let url: String }
    struct Pairing: Decodable { let request, sentTo: String }
    struct Paired: Decodable { let token: String }
    struct Phone: Decodable { let on: Bool; let topic: String; let addresses: [String] }
}

/// The sign-in token, readable only on this phone (and in the background after the first unlock).
enum Keychain {
    private static let query: [String: Any] = [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: "cruise-prices", kSecAttrAccount as String: "app-token"]

    static var token: String? {
        get {
            var q = query
            q[kSecReturnData as String] = true
            var out: CFTypeRef?
            guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let d = out as? Data else { return nil }
            return String(data: d, encoding: .utf8)
        }
        set {
            SecItemDelete(query as CFDictionary)
            guard let newValue else { return }
            var q = query
            q[kSecValueData as String] = Data(newValue.utf8)
            q[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
            SecItemAdd(q as CFDictionary, nil)
        }
    }
}

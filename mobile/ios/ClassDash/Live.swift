// Talking to the ClassDash on your computer: finding it on the Wi-Fi, pairing,
// reading the home API, and keeping the last copy for when it can't be
// reached. The computer does all the checking; the phone only reads.
//
// Trust works like computer-to-computer sync (src/58-sync.js): ClassDash's
// certificate is its own, so the phone remembers its fingerprint when it
// pairs and from then on talks only to that certificate. The one exception
// is an address through a tunnel, whose certificate is a public one the
// system has already checked. Either way every request carries the key the
// phone got by pairing, kept in the phone's keychain.
//
// Wi-Fi only for now. Bluetooth (from the idea backlog) would be a second
// way to fetch the same JSON; Store doesn't care where it came from.

import Foundation
import Network
import Security
import CryptoKit

// MARK: - What the API answers (src/17-api.js)

/// A value shown as text that the API may send as text or as a number: a
/// schedule's period is a number (35-school-schedule.js), a grade's is text.
struct Loose: Codable, CustomStringConvertible {
    let description: String
    init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if let s = try? c.decode(String.self) { description = s }
        else if let i = try? c.decode(Int.self) { description = String(i) }
        else if let d = try? c.decode(Double.self) { description = String(d) }
        else if let b = try? c.decode(Bool.self) { description = String(b) }
        else { throw DecodingError.typeMismatch(String.self, .init(codingPath: c.codingPath, debugDescription: "not text or a number")) }
    }
    func encode(to encoder: Encoder) throws { var c = encoder.singleValueContainer(); try c.encode(description) }
}

struct APIStatus: Codable {
    var collectedAt: String?
    var minutesAgo: Int?
    var dueSoon: Int?
    var overdue: Int?
    var collecting: Bool?
    var schoolToday: Bool?
    var scheduleToday: Loose?
}

struct APIAssignment: Codable, Identifiable {
    var id: String
    var title: String?
    var `class`: String?
    var platform: String?
    var due: String?
    var daysUntilDue: Int?
    var tags: [String]?
    var link: String?
}

struct APIGrades: Codable {
    struct Class: Codable { var source: String?; var period: Loose?; var `class`: String?; var grade: Loose?; var percent: Double?; var term: Loose?
        /// Another source's grade for the same class, one this class doesn't go by
        /// (Q first, then Canvas, then Classroom: ranked in 40-grades.js).
        var superseded: Bool? }
    var provider: String?
    var classes: [Class]?
}

/// /api/grades/detail: each class's grade over time (a point per change)
/// and its graded work. Older computers don't have it; the cards then just
/// show the grade.
struct APIGradeDetail: Codable {
    struct Point: Codable { var at: String?; var percent: Double?; var grade: Loose?; var est: Bool? }
    struct Work: Codable {
        var title: String?; var due: String?; var score: Double?; var possible: Double?; var percent: Double?
        var scoreText: String?; var category: String?; var missing: Bool?; var late: Bool?; var excused: Bool?
    }
    struct Class: Codable { var `class`: String?; var source: String?; var history: [Point]?; var assignments: [Work]? }
    var classes: [Class]?
}

struct APISchedule: Codable {
    struct Day: Codable {
        struct Entry: Codable { var `class`: String?; var period: Loose? }
        var date: String?
        var schoolDay: Bool?
        var day: Loose?
        var label: Loose?
        var classes: [Entry]?
    }
    var type: String?
    var today: Day?
    var nextSchoolDay: Day?
}

struct APICalendar: Codable {
    struct Span: Codable { var from: String?; var to: String?; var kind: String?; var label: String? }
    var available: Bool?
    var upcoming: [Span]?
}

/// Everything one sync reads, saved whole as the offline copy.
struct Snapshot: Codable {
    var at: Date
    var status: APIStatus
    var dueSoon: [APIAssignment]
    var overdue: [APIAssignment]
    var ahead: [APIAssignment]
    var grades: APIGrades
    var schedule: APISchedule
    var calendar: APICalendar
    var gradeDetail: APIGradeDetail? = nil
}

/// Where the phone is paired to. The key itself is in the keychain.
struct Pairing: Codable {
    var name: String
    var url: URL
    var fingerprint: String
}

// MARK: - Trust

/// The certificate's fingerprint as ClassDash writes it: SHA-256 of the DER,
/// upper-case hex in pairs joined by colons (certFingerprint in 23-api-security.js).
func fingerprint(of trust: SecTrust) -> String? {
    guard let chain = SecTrustCopyCertificateChain(trust) as? [SecCertificate], let leaf = chain.first else { return nil }
    let der = SecCertificateCopyData(leaf) as Data
    return SHA256.hash(data: der).map { String(format: "%02X", $0) }.joined(separator: ":")
}

/// Decides each connection's certificate. `pinned` nil means "pairing":
/// anything is let through but its fingerprint is noted, and the pairing
/// answer has to name the same one.
final class Pinner: NSObject, URLSessionDelegate, @unchecked Sendable {
    let pinned: String?
    private let lock = NSLock()
    private var _seen: String?
    var seen: String? { lock.withLock { _seen } }

    init(pinned: String?) { self.pinned = pinned }

    func urlSession(_ session: URLSession, didReceive challenge: URLAuthenticationChallenge) async -> (URLSession.AuthChallengeDisposition, URLCredential?) {
        guard challenge.protectionSpace.authenticationMethod == NSURLAuthenticationMethodServerTrust,
              let trust = challenge.protectionSpace.serverTrust else { return (.performDefaultHandling, nil) }
        let fp = fingerprint(of: trust)
        lock.withLock { _seen = fp }
        if pinned == nil || fp == pinned { return (.useCredential, URLCredential(trust: trust)) }
        // Not ClassDash's own: only a certificate the system trusts (a tunnel's).
        return SecTrustEvaluateWithError(trust, nil) ? (.useCredential, URLCredential(trust: trust)) : (.cancelAuthenticationChallenge, nil)
    }
}

enum LinkError: LocalizedError {
    case http(Int, String)
    case notClassDash(String)
    case changedCertificate

    var errorDescription: String? {
        switch self {
        case .http(_, let why): why
        case .notClassDash(let why): "That address doesn't answer like ClassDash (\(why))."
        case .changedCertificate: "The certificate changed while pairing. Try again, and check you're on your own Wi-Fi."
        }
    }
}

struct Client {
    let base: URL
    let key: String?
    let pinner: Pinner
    private let session: URLSession

    init(base: URL, key: String?, pinned: String?) {
        self.base = base
        self.key = key
        pinner = Pinner(pinned: pinned)
        let config = URLSessionConfiguration.ephemeral
        config.timeoutIntervalForRequest = 15
        session = URLSession(configuration: config, delegate: pinner, delegateQueue: nil)
    }

    func get<T: Decodable>(_ path: String, as: T.Type) async throws -> T {
        try await send(URLRequest(url: base.appending(path: path)), as: T.self)
    }

    func post<T: Decodable>(_ path: String, body: [String: Any], as: T.Type) async throws -> T {
        var req = URLRequest(url: base.appending(path: path))
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = try JSONSerialization.data(withJSONObject: body)
        return try await send(req, as: T.self)
    }

    private func send<T: Decodable>(_ request: URLRequest, as: T.Type) async throws -> T {
        var req = request
        if let key { req.setValue("Bearer \(key)", forHTTPHeaderField: "Authorization") }
        req.setValue("application/json", forHTTPHeaderField: "Accept")
        let (data, response) = try await session.data(for: req)
        let code = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(code) else {
            let why = (try? JSONSerialization.jsonObject(with: data) as? [String: Any])?["error"] as? String
            throw LinkError.http(code, why ?? "The computer answered \(code).")
        }
        do { return try JSONDecoder().decode(T.self, from: data) } catch {
            // What came back, never what's in it (a pairing answer holds the key).
            let type = (response as? HTTPURLResponse)?.value(forHTTPHeaderField: "Content-Type") ?? "no type"
            let why: String
            switch error {
            case DecodingError.keyNotFound(let k, _): why = "no \(k.stringValue)"
            case DecodingError.typeMismatch(_, let c), DecodingError.valueNotFound(_, let c): why = "wrong kind of value at \(c.codingPath.map(\.stringValue).joined(separator: "."))"
            case DecodingError.dataCorrupted: why = "not JSON"
            default: why = "\(error)"
            }
            throw LinkError.notClassDash("\(req.url?.path() ?? ""): \(code), \(type), \(data.count) bytes, \(why)")
        }
    }
}

// MARK: - Keychain (this phone's own, for the pairing key)

enum KeyStore {
    private static let service = "ClassDash pairing"

    static func save(_ key: String) {
        let query: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service]
        SecItemDelete(query as CFDictionary)
        var add = query
        add[kSecValueData as String] = Data(key.utf8)
        add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        SecItemAdd(add as CFDictionary, nil)
    }

    static func load() -> String? {
        let query: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service,
                                    kSecReturnData as String: true, kSecMatchLimit as String: kSecMatchLimitOne]
        var out: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &out) == errSecSuccess, let data = out as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }

    static func remove() {
        SecItemDelete([kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service] as CFDictionary)
    }
}

// MARK: - Finding it on the Wi-Fi

/// A ClassDash announcing itself (src/36-api-discovery.js): "ClassDash on
/// <computer>", with its fingerprint in the TXT record. Announced only while
/// Settings → API → Allow LAN access is on.
struct Found: Identifiable, Hashable {
    var id: String { name }
    let name: String
    let endpoint: NWEndpoint
    let fingerprint: String?
    let role: String?
}

@MainActor @Observable
final class Finder {
    var found: [Found] = []
    private var browser: NWBrowser?

    func start() {
        guard browser == nil else { return }
        let b = NWBrowser(for: .bonjourWithTXTRecord(type: "_classdash._tcp", domain: nil), using: .tcp)
        b.browseResultsChangedHandler = { results, _ in
            let list = results.compactMap { r -> Found? in
                guard case let .service(name, _, _, _) = r.endpoint else { return nil }
                var fp: String?, role: String?
                if case let .bonjour(txt) = r.metadata { fp = txt["fp"]; role = txt["role"] }
                return Found(name: name, endpoint: r.endpoint, fingerprint: fp, role: role)
            }
            Task { @MainActor in self.found = list.sorted { $0.name < $1.name } }
        }
        b.start(queue: .main)
        browser = b
    }

    func stop() { browser?.cancel(); browser = nil }

    /// The address and port behind an announcement: open a connection and see
    /// where it went.
    static func resolve(_ endpoint: NWEndpoint) async throws -> URL {
        try await withCheckedThrowingContinuation { (cont: CheckedContinuation<URL, Error>) in
            let conn = NWConnection(to: endpoint, using: .tcp)
            let once = Once()
            conn.stateUpdateHandler = { state in
                switch state {
                case .ready:
                    if case let .hostPort(host, port) = conn.currentPath?.remoteEndpoint {
                        var h = "\(host)"
                        if let pct = h.firstIndex(of: "%") { h = String(h[..<pct]) } // drop an IPv6 zone
                        if h.contains(":") { h = "[\(h)]" }
                        if once.fire() { cont.resume(returning: URL(string: "https://\(h):\(port.rawValue)")!) }
                    } else if once.fire() { cont.resume(throwing: LinkError.notClassDash("couldn't find its address")) }
                    conn.cancel()
                case .failed(let e):
                    if once.fire() { cont.resume(throwing: e) }
                    conn.cancel()
                default: break
                }
            }
            conn.start(queue: .global())
        }
    }
}

private final class Once: @unchecked Sendable {
    private let lock = NSLock()
    private var done = false
    func fire() -> Bool { lock.withLock { if done { return false }; done = true; return true } }
}

// MARK: - The store the screens read

@MainActor @Observable
final class Store {
    enum Mode: String { case none, demo, live }

    var mode: Mode
    var pairing: Pairing?
    var snapshot: Snapshot?
    var syncing = false
    var lastError: String?

    private static let pairingKey = "pairing"
    private static var copyURL: URL {
        URL.applicationSupportDirectory.appending(path: "last-sync.json")
    }

    init() {
        let d = UserDefaults.standard
        mode = Mode(rawValue: d.string(forKey: "mode") ?? "") ?? .none
        if let data = d.data(forKey: Self.pairingKey) { pairing = try? JSONDecoder().decode(Pairing.self, from: data) }
        if let data = try? Data(contentsOf: Self.copyURL) { snapshot = try? JSONDecoder().decode(Snapshot.self, from: data) }
        if mode == .live && (pairing == nil || KeyStore.load() == nil) { mode = .none }
    }

    var isDemo: Bool { mode == .demo }

    func useDemo() { setMode(.demo) }

    private func setMode(_ m: Mode) {
        mode = m
        UserDefaults.standard.set(m.rawValue, forKey: "mode")
    }

    /// Trades a pairing code (Settings → API → Pair a Device on the computer)
    /// for a key of this phone's own.
    func pair(url: URL, name: String, code: String, announced: String?) async throws {
        let client = Client(base: url, key: nil, pinned: nil)
        struct Answer: Decodable { var key: String; var fingerprint: String? }
        let answer = try await client.post("/api/pair", body: ["code": code, "name": deviceName()], as: Answer.self)
        // The certificate this connection was shown has to be the one the
        // server says it has (and the one it announced, when it was found).
        guard let shown = client.pinner.seen, let fp = answer.fingerprint, fp == shown, announced == nil || announced == fp else {
            throw LinkError.changedCertificate
        }
        KeyStore.save(answer.key)
        pairing = Pairing(name: name, url: url, fingerprint: fp)
        UserDefaults.standard.set(try JSONEncoder().encode(pairing), forKey: Self.pairingKey)
        setMode(.live)
        await sync()
    }

    func forget() {
        KeyStore.remove()
        pairing = nil
        snapshot = nil
        lastError = nil
        UserDefaults.standard.removeObject(forKey: Self.pairingKey)
        try? FileManager.default.removeItem(at: Self.copyURL)
        setMode(.none)
    }

    /// Reads everything the screens show. On failure the last copy stays.
    func sync() async {
        guard mode == .live, let p = pairing, let key = KeyStore.load() else { return }
        syncing = true
        defer { syncing = false }
        let c = Client(base: p.url, key: key, pinned: p.fingerprint)
        do {
            async let status = c.get("/api/status", as: APIStatus.self)
            async let due = c.get("/api/due-soon", as: [APIAssignment].self)
            async let overdue = c.get("/api/overdue", as: [APIAssignment].self)
            async let ahead = c.get("/api/ahead", as: [APIAssignment].self)
            async let grades = c.get("/api/grades", as: APIGrades.self)
            async let schedule = c.get("/api/schedule", as: APISchedule.self)
            async let calendar = c.get("/api/calendar", as: APICalendar.self)
            // Newer than the rest: a computer without it still syncs.
            async let detail = try? c.get("/api/grades/detail", as: APIGradeDetail.self)
            let s = try await Snapshot(at: .now, status: status, dueSoon: due, overdue: overdue, ahead: ahead, grades: grades, schedule: schedule, calendar: calendar, gradeDetail: detail)
            snapshot = s
            lastError = nil
            try? FileManager.default.createDirectory(at: URL.applicationSupportDirectory, withIntermediateDirectories: true)
            try? JSONEncoder().encode(s).write(to: Self.copyURL, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
        } catch LinkError.http(401, _) {
            lastError = "This phone was removed on the computer. Pair it again."
        } catch {
            lastError = error.localizedDescription
        }
    }

    private func deviceName() -> String { "ClassDash on iPhone" }
}

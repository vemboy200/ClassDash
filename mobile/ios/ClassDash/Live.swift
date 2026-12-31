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
    /// False when a Full check is the same as a Quick one (Edpuzzle off).
    /// Missing from computers before this was added: Full check shows.
    var fullCheck: Bool?
    var schoolToday: Bool?
    var scheduleToday: Loose?
    /// Whether the computer's AI can read an announcement for homework (the
    /// AI scan button). Missing from computers before it: no button.
    var aiScan: Bool?
}

/// /api/announcements: a teacher's post on Classroom or Canvas, with its
/// attachments and what the last AI scan of it did.
struct APIAnnouncement: Codable, Identifiable {
    struct Attachment: Codable {
        var kind: String?
        var title: String?
        /// Its web page (Drive, a form, a site); nil for a photo without one.
        var link: String?
        /// A photo the computer saved, as an address on it (/announcement-photos/…).
        var photo: String?
    }
    struct Scan: Codable {
        struct Step: Codable {
            var title: String
            var due: String?
            /// kept, notInText, sameTitle, sameWork or notAdded.
            var outcome: String?
            /// The reminder or assignment it matched, for sameTitle and sameWork.
            var match: String?
        }
        var at: String?
        var kept: Int?
        var error: String?
        var steps: [Step]?
    }
    var id: String
    var `class`: String
    /// Classroom or Canvas; nil from an older computer, which only had Classroom's.
    var platform: String?
    var author: String?
    var date: String?
    var title: String?
    var text: String?
    var link: String?
    /// Brought by the computer's last check.
    var fresh: Bool?
    var attachments: [Attachment]?
    var scan: Scan?
    /// The computer's AI is reading it right now, whoever started that.
    var scanning: Bool?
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
    /// Linked assignments (31-assignment-links.js): null when not linked.
    struct Linked: Codable {
        struct Part: Codable { var id: String }
        var done: Int?; var total: Int?; var parts: [Part]?
    }
    var linked: Linked?
    /// Locked Canvas work: why ("opens", "module", "closed" or "locked"). Closed
    /// work can't be turned in any more, so it can be deleted for good.
    struct Locked: Codable { var why: String? }
    var locked: Locked?
    var isClosed: Bool { locked?.why == "closed" }
    /// No due date from the teacher, so it counts as due "by tomorrow": what Not urgent is for.
    var noDueDate: Bool?
    /// Reminders only: the due date as set, null for none (`due` can be a stand-in).
    var rawDue: String?
    /// Whether the computer sent rawDue at all: older ones don't, and then
    /// `due` is the best there is (a stand-in "tomorrow" can't be told apart).
    var rawDueSent = false

    var isReminder: Bool { platform == "Virtual" }
    /// The due date a reminder really has, nil for none.
    var reminderDue: String? { rawDueSent ? rawDue : due }

    enum CodingKeys: String, CodingKey { case id, title, `class`, platform, due, daysUntilDue, tags, link, linked, locked, noDueDate, rawDue }

    init(id: String, title: String? = nil, class: String? = nil, platform: String? = nil, due: String? = nil, daysUntilDue: Int? = nil,
         tags: [String]? = nil, link: String? = nil, linked: Linked? = nil, locked: Locked? = nil, noDueDate: Bool? = nil, rawDue: String? = nil) {
        self.id = id; self.title = title; self.class = `class`; self.platform = platform; self.due = due; self.daysUntilDue = daysUntilDue
        self.tags = tags; self.link = link; self.linked = linked; self.locked = locked; self.noDueDate = noDueDate; self.rawDue = rawDue; rawDueSent = true
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        title = try c.decodeIfPresent(String.self, forKey: .title)
        self.class = try c.decodeIfPresent(String.self, forKey: .class)
        platform = try c.decodeIfPresent(String.self, forKey: .platform)
        due = try c.decodeIfPresent(String.self, forKey: .due)
        daysUntilDue = try c.decodeIfPresent(Int.self, forKey: .daysUntilDue)
        tags = try c.decodeIfPresent([String].self, forKey: .tags)
        link = try c.decodeIfPresent(String.self, forKey: .link)
        linked = try c.decodeIfPresent(Linked.self, forKey: .linked)
        locked = try c.decodeIfPresent(Locked.self, forKey: .locked)
        noDueDate = try c.decodeIfPresent(Bool.self, forKey: .noDueDate)
        rawDue = try c.decodeIfPresent(String.self, forKey: .rawDue)
        rawDueSent = c.contains(.rawDue)
    }

    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(id, forKey: .id)
        try c.encodeIfPresent(title, forKey: .title)
        try c.encodeIfPresent(self.class, forKey: .class)
        try c.encodeIfPresent(platform, forKey: .platform)
        try c.encodeIfPresent(due, forKey: .due)
        try c.encodeIfPresent(daysUntilDue, forKey: .daysUntilDue)
        try c.encodeIfPresent(tags, forKey: .tags)
        try c.encodeIfPresent(link, forKey: .link)
        try c.encodeIfPresent(linked, forKey: .linked)
        try c.encodeIfPresent(locked, forKey: .locked)
        try c.encodeIfPresent(noDueDate, forKey: .noDueDate)
        // Kept as null in the saved copy, so "none" stays "none" offline.
        if rawDueSent { try c.encode(rawDue, forKey: .rawDue) }
    }
    func tagged(_ t: String) -> Bool { (tags ?? []).contains(t) }
}

struct APIGrades: Codable {
    struct Class: Codable { var source: String?; var period: Loose?; var `class`: String?; var grade: Loose?; var percent: Double?; var term: Loose?
        /// Another source's grade for the same class, one this class doesn't go by
        /// (Q first, then Canvas, then Classroom: ranked in 40-grades.js).
        var superseded: Bool?
        /// A new grade in it is hidden until it's guessed (Guess my grade).
        var guessing: Bool? }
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
        /// The class's scores, where Canvas shares them.
        var stats: GradeStats?
        /// Guess my grade: hidden until guessed, or how close the guess was.
        var guessing: GradeGuessing?
        var guessed: String?
        /// A finished one's key, for letting someone else guess it.
        var guessedKey: String?
    }
    struct Class: Codable { var `class`: String?; var source: String?; var history: [Point]?; var assignments: [Work]?; var guessing: Bool? }
    var classes: [Class]?
    /// Guess my grade's words, while it's on (GradeGame.swift).
    var game: GradeGameInfo?
}

struct APISchedule: Codable {
    struct Day: Codable {
        /// start and end: "HH:MM" from Settings → Schedule → Bell times, when typed in.
        struct Entry: Codable { var `class`: String?; var period: Loose?; var start: String?; var end: String? }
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
    /// The student's own reminders (/api/virtual), done and hidden ones included.
    var reminders: [APIAssignment]? = nil
    /// Marked Not urgent (/api/not-urgent); nil from a computer without it.
    var notUrgent: [APIAssignment]? = nil
    /// Teachers' announcements, newest first; nil when the computer didn't send them.
    var announcements: [APIAnnouncement]? = nil
    /// How each service's last check went (CheckResults.swift).
    var checks: [String: APICheck]? = nil

    /// What the actions change (OfflineQueue.swift).
    var lists: WorkLists {
        get { WorkLists(dueSoon: dueSoon, overdue: overdue, ahead: ahead, reminders: reminders, notUrgent: notUrgent) }
        set { dueSoon = newValue.dueSoon; overdue = newValue.overdue; ahead = newValue.ahead; reminders = newValue.reminders; notUrgent = newValue.notUrgent }
    }
}

/// Where the phone is paired to. The key itself is in the keychain.
struct Pairing: Codable {
    var name: String
    /// The address it was paired at: usually the one at home, or a tunnel's
    /// when it was paired from away.
    var url: URL
    /// A second address for away from home (a tunnel), set in Settings →
    /// Connection. Missing in pairings saved before it existed.
    var remote: URL?
    var fingerprint: String

    var addresses: [URL] { [url] + (remote.map { [$0] } ?? []) }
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
final class Pinner: NSObject, URLSessionTaskDelegate, @unchecked Sendable {
    let pinned: String?
    private let lock = NSLock()
    private var _seen: String?
    private var _seenTrusted = false
    var seen: String? { lock.withLock { _seen } }
    /// Whether the certificate seen is one the system trusts: a tunnel's
    /// public one, not ClassDash's own.
    var seenTrusted: Bool { lock.withLock { _seenTrusted } }

    init(pinned: String?) { self.pinned = pinned }

    func urlSession(_ session: URLSession, didReceive challenge: URLAuthenticationChallenge) async -> (URLSession.AuthChallengeDisposition, URLCredential?) {
        decide(challenge)
    }

    /// A streamed request (bytes(for:)) asks here instead of the session.
    func urlSession(_ session: URLSession, task: URLSessionTask, didReceive challenge: URLAuthenticationChallenge) async -> (URLSession.AuthChallengeDisposition, URLCredential?) {
        decide(challenge)
    }

    private func decide(_ challenge: URLAuthenticationChallenge) -> (URLSession.AuthChallengeDisposition, URLCredential?) {
        guard challenge.protectionSpace.authenticationMethod == NSURLAuthenticationMethodServerTrust,
              let trust = challenge.protectionSpace.serverTrust else { return (.performDefaultHandling, nil) }
        let fp = fingerprint(of: trust)
        let trusted = fp != pinned && SecTrustEvaluateWithError(trust, nil)
        lock.withLock { _seen = fp; _seenTrusted = trusted }
        if pinned == nil || fp == pinned { return (.useCredential, URLCredential(trust: trust)) }
        // Not ClassDash's own: only a certificate the system trusts (a tunnel's).
        // Whose tunnel it is gets checked by what answers (Store.hello).
        return trusted ? (.useCredential, URLCredential(trust: trust)) : (.cancelAuthenticationChallenge, nil)
    }
}

enum LinkError: LocalizedError {
    case http(Int, String)
    case notClassDash(String)
    case changedCertificate
    case otherComputer
    /// A tunnel answered, saying it couldn't reach the computer behind it.
    case noComputer(Int)

    /// What a tunnel or proxy says for a computer that's off: the standard
    /// gateway answers, and Cloudflare's own 520 to 530.
    static func isGateway(_ code: Int) -> Bool { [502, 503, 504].contains(code) || (520...530).contains(code) }

    var errorDescription: String? {
        switch self {
        case .http(_, let why): why
        case .notClassDash(let why): "That address doesn't answer like ClassDash (\(why))."
        case .changedCertificate: "The certificate changed while pairing. Try again, and check you're on your own Wi-Fi."
        case .otherComputer: "A different ClassDash answers at that address."
        case .noComputer(let code): "Your tunnel answered, but your computer didn't (\(code))."
        }
    }
}

struct Client {
    let base: URL
    let key: String?
    let pinner: Pinner
    private let session: URLSession

    init(base: URL, key: String?, pinned: String?, timeout: TimeInterval = 15) {
        self.base = base
        self.key = key
        pinner = Pinner(pinned: pinned)
        let config = URLSessionConfiguration.ephemeral
        config.timeoutIntervalForRequest = timeout
        session = URLSession(configuration: config, delegate: pinner, delegateQueue: nil)
    }

    func get<T: Decodable>(_ path: String, query: [URLQueryItem] = [], as: T.Type) async throws -> T {
        var url = base.appending(path: path)
        if !query.isEmpty { url.append(queryItems: query) }
        return try await send(URLRequest(url: url), as: T.self)
    }

    /// A file the computer serves as it is (an announcement photo).
    func data(_ path: String) async throws -> Data {
        var req = URLRequest(url: base.appending(path: path))
        if let key { req.setValue("Bearer \(key)", forHTTPHeaderField: "Authorization") }
        let (data, response) = try await session.data(for: req)
        let code = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(code) else { throw LinkError.http(code, "The computer answered \(code).") }
        return data
    }

    /// `json` already encoded: a [String: Any] can't cross into the request's task.
    func post<T: Decodable>(_ path: String, json: Data, as: T.Type) async throws -> T {
        var req = URLRequest(url: base.appending(path: path))
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = json
        return try await send(req, as: T.self)
    }

    private func send<T: Decodable>(_ request: URLRequest, as: T.Type) async throws -> T {
        var req = request
        if let key { req.setValue("Bearer \(key)", forHTTPHeaderField: "Authorization") }
        req.setValue("application/json", forHTTPHeaderField: "Accept")
        let (data, response) = try await session.data(for: req)
        let code = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(code) else {
            // A write handle that refuses says `why`, everything else `error`.
            let answer = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
            let why = answer?["error"] as? String ?? answer?["why"] as? String
            if why == nil && LinkError.isGateway(code) { throw LinkError.noComputer(code) }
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

    /// The one store: the app's screens, and LiveDay when iOS wakes the app
    /// in the background to hand over a Live Activity's token.
    static let shared = Store()

    var mode: Mode
    var pairing: Pairing?
    /// What the screens show: the computer's last copy, with the changes that
    /// still wait on top.
    var snapshot: Snapshot?
    var syncing = false
    var lastError: String?
    /// The last sync got no answer from the computer (rather than one it
    /// couldn't use): changes wait instead of being tried first.
    private var unreachable = false

    /// Changes made on the phone that the computer doesn't have yet.
    let queue = OfflineQueue(file: URL.applicationSupportDirectory.appending(path: "waiting-changes.json"))
    /// The computer's own copy, without the waiting changes. This is what's saved.
    @ObservationIgnored private var copy: Snapshot?

    private static let pairingKey = "pairing"
    private static var copyURL: URL {
        URL.applicationSupportDirectory.appending(path: "last-sync.json")
    }

    init() {
        let d = UserDefaults.standard
        mode = Mode(rawValue: d.string(forKey: "mode") ?? "") ?? .none
        if let data = d.data(forKey: Self.pairingKey) { pairing = try? JSONDecoder().decode(Pairing.self, from: data) }
        if let data = try? Data(contentsOf: Self.copyURL) { copy = try? JSONDecoder().decode(Snapshot.self, from: data) }
        if mode == .live && (pairing == nil || KeyStore.load() == nil) { mode = .none }
        if let copy { queue.restore(copy.lists) }
        if let pairing { queue.open(for: pairing.fingerprint) }
        snapshot = copy
        if let shown = queue.shown { snapshot?.lists = shown }
        queue.changed = { [weak self] in self?.publish() }
    }

    /// Saves the computer's copy, and shows it with the waiting changes on
    /// top: on the screens, the widgets and the Live Activity.
    private func publish() {
        guard var s = copy else { return }
        if let lists = queue.computer { s.lists = lists }
        copy = s
        try? FileManager.default.createDirectory(at: URL.applicationSupportDirectory, withIntermediateDirectories: true)
        try? JSONEncoder().encode(s).write(to: Self.copyURL, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
        if let shown = queue.shown { s.lists = shown }
        snapshot = s
        LiveDay.shared.synced(s)
        WidgetFeed.synced(s)
    }

    var isDemo: Bool { mode == .demo }

    /// What went wrong with the last swipe action, shown once.
    var actionError: String?
    /// Sample data's reminders, changed by the swipe actions like real ones would be.
    var demoReminders = Demo.reminders
    var demoMissing = Demo.missing
    var demoDueSoon = Demo.dueToday
    var demoNotUrgent: [APIAssignment] = []

    // MARK: Quick check and Full check, as on the computer's page

    /// Tapped, but the computer hasn't said a check is running yet: the wheel
    /// turns from the tap, like the page's Quick check button.
    private var starting = false
    private var startingTask: Task<Void, Never>?
    /// How the checks before it went.
    @ObservationIgnored private var checksAtStart: [String: APICheck]?
    /// Sample data's pretend check.
    private var demoChecking = false
    private var demoCheckTask: Task<Void, Never>?

    /// A check is running on the computer (or this phone just asked for one).
    /// Not from a copy that couldn't be refreshed: it may have ended since.
    var checking: Bool {
        if isDemo { return demoChecking }
        return starting || (lastError == nil && snapshot?.status.collecting == true)
    }

    /// What went wrong at the computer's last checks, a line each. Not while
    /// one runs, or when the computer can't be asked (lastError says that).
    var checkProblems: [String] {
        isDemo || checking || lastError != nil ? [] : CheckResults.problems(snapshot?.checks)
    }

    /// Whether Full check reads more than Quick check: not with Edpuzzle off,
    /// so Today hides it, like the computer's page. Sample data has it.
    var hasFullCheck: Bool { isDemo || snapshot?.status.fullCheck != false }

    /// Quick check (Classroom and Canvas, about 20 seconds) or Full check
    /// (Edpuzzle too, about a minute). The computer answers right away; the
    /// changes it reports bring the new data.
    func startCheck(full: Bool) async {
        if isDemo {
            demoChecking = true
            demoCheckTask?.cancel()
            demoCheckTask = Task { [weak self] in
                try? await Task.sleep(for: .seconds(full ? 20 : 8))
                if !Task.isCancelled { self?.demoChecking = false }
            }
            return
        }
        checksAtStart = copy?.checks
        starting = true
        startingTask?.cancel()
        // Long enough for the computer to say it's running; after that its own
        // `collecting` keeps the wheel turning.
        startingTask = Task { [weak self] in
            try? await Task.sleep(for: .seconds(15))
            if !Task.isCancelled { self?.starting = false }
        }
        if !(await act(full ? "/api/check" : "/api/reload", [:])) { starting = false; startingTask?.cancel() }
    }

    /// Ends the running check, like the page's Stop button.
    func stopCheck() async {
        if isDemo { demoCheckTask?.cancel(); demoChecking = false; return }
        starting = false
        startingTask?.cancel()
        await act("/api/stop", [:])
    }
    var dueSoon: [APIAssignment] { isDemo ? demoDueSoon : snapshot?.dueSoon ?? [] }
    var notUrgent: [APIAssignment] { isDemo ? demoNotUrgent : snapshot?.notUrgent ?? [] }
    /// Missing work, hidden ones included (tagged "hidden").
    var missing: [APIAssignment] { isDemo ? demoMissing : snapshot?.overdue ?? [] }

    /// The reminders to show: live from the computer, or the sample ones.
    var reminders: [APIAssignment] { isDemo ? demoReminders : snapshot?.reminders ?? [] }

    /// One of the API's write handles (a swipe action or the reminder editor).
    /// The change shows at once. When the computer can't be reached it waits
    /// (OfflineQueue.swift) and goes out once it can; that counts as done here,
    /// so a sheet closes. False only for a no, which actionError explains.
    /// Checks need the computer and never wait. With sample data, reminders
    /// change here instead.
    @discardableResult
    func act(_ path: String, _ body: [String: Any]) async -> Bool {
        if isDemo { demoAct(path, body); return true }
        guard mode == .live, let p = pairing, let key = KeyStore.load() else { return false }
        guard let id = queue.add(path, body, offline: unreachable) else {
            struct Answer: Decodable {}
            do {
                let json = try JSONSerialization.data(withJSONObject: body)
                _ = try await client(p, key, try await findRoute()).post(path, json: json, as: Answer.self)
                // While listening, the computer's `changed` brings the sync a moment
                // later; syncing here too would fetch everything twice.
                if !listening { await sync() }
                return true
            } catch {
                actionError = Self.noAnswer(error)
                    ? "Checks run on your computer, and it can't be reached right now. Try again when it's back."
                    : error.localizedDescription
                return false
            }
        }
        Task {
            await queue.run(fresh: false, post)
            // What couldn't go is tried by the sync, which also looks for the
            // computer at its other addresses.
            if !queue.changes.isEmpty || !listening { syncSoon() }
        }
        // Until it's answered or known to wait. A computer that went to sleep
        // takes the whole timeout to not answer, too long to hold a sheet open
        // for: after 3 seconds it's marked as waiting, though it may still get through.
        let deadline = Date.now.addingTimeInterval(3)
        while queue.changes.contains(where: { $0.id == id && !$0.waited }) {
            if Date.now > deadline { queue.markWaiting(id); break }
            try? await Task.sleep(for: .milliseconds(30))
        }
        if let why = queue.takeRefusal(id) { actionError = why; return false }
        return true
    }

    /// Sends one of the queue's changes to the computer paired now.
    private func post(_ path: String, _ json: Data) async throws -> OfflineQueue.Reply {
        guard mode == .live, let p = pairing, let key = KeyStore.load() else { throw URLError(.cannotConnectToHost) }
        let base: URL
        do { base = try await findRoute() } catch LinkError.http(401, let why) { throw LinkError.http(401, why) } catch {
            // Whatever answered at its addresses, it wasn't the computer.
            throw URLError(.cannotConnectToHost)
        }
        return try await client(p, key, base).post(path, json: json, as: OfflineQueue.Reply.self)
    }

    /// Whether an error means the computer didn't answer, rather than what it answered.
    static func noAnswer(_ error: Error) -> Bool {
        switch error {
        case LinkError.noComputer, LinkError.otherComputer: true
        default: !(error is LinkError)
        }
    }

    /// Whether it was never reached at all, so nothing can be going on there.
    private static func neverReached(_ error: Error) -> Bool {
        if let e = error as? URLError {
            return [.notConnectedToInternet, .cannotConnectToHost, .cannotFindHost, .dnsLookupFailed, .dataNotAllowed, .internationalRoamingOff].contains(e.code)
        }
        return noAnswer(error)
    }

    /// The teacher's instructions for one assignment (nil when none were
    /// saved), from /api/assignment: the lists leave them out.
    func instructions(_ id: String) async throws -> String? {
        if isDemo { return Demo.instructions[id] }
        guard mode == .live, let p = pairing, let key = KeyStore.load() else { return nil }
        struct One: Decodable { var instructions: String? }
        return try await client(p, key, try await findRoute())
            .get("/api/assignment", query: [URLQueryItem(name: "id", value: id)], as: One.self).instructions
    }

    // MARK: Announcements

    var announcements: [APIAnnouncement] { isDemo ? Demo.announcements : snapshot?.announcements ?? [] }
    /// Whether to offer the AI scan button, as the computer's page does.
    var aiScanOn: Bool { isDemo || snapshot?.status.aiScan == true }
    /// Whether the computer sent announcements at all (an older one doesn't).
    var hasAnnouncements: Bool { isDemo || snapshot?.announcements != nil }

    /// Photos already fetched this run, by their address on the computer.
    @ObservationIgnored private var photos: [String: Data] = [:]

    /// An announcement photo from the computer; nil with sample data, offline,
    /// or when it's gone.
    func photo(_ path: String) async -> Data? {
        if let d = photos[path] { return d }
        guard mode == .live, let p = pairing, let key = KeyStore.load(),
              let d = try? await client(p, key, try await findRoute()).data(path) else { return nil }
        photos[path] = d
        return d
    }

    enum ScanResult { case kept([String]), nothing, failed(String) }

    /// The AI scan button: the computer's AI reads one announcement for
    /// homework and adds what it finds as reminders (POST /api/action aiScan,
    /// as the page's button does), then a sync shows what it did.
    func scanAnnouncement(_ id: String) async -> ScanResult {
        if isDemo {
            try? await Task.sleep(for: .seconds(2))
            return .nothing
        }
        guard mode == .live, let p = pairing, let key = KeyStore.load() else { return .failed("Not connected to a computer.") }
        let started = Date.now
        struct Kept: Decodable { var title: String }
        struct Answer: Decodable { var ok: Bool?; var why: String?; var kept: [Kept]?; var failed: Int? }
        do {
            let arg = Data(try JSONSerialization.data(withJSONObject: [id])).base64EncodedString()
                .replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
            let json = try JSONSerialization.data(withJSONObject: ["action": "aiScan", "arg": arg])
            // Its own client: a local model can take minutes, and the computer
            // answers only once it's done.
            let c = Client(base: try await findRoute(), key: key, pinned: p.fingerprint, timeout: 600)
            let answer = try await c.post("/api/action", json: json, as: Answer.self)
            await sync()
            guard answer.ok == true, (answer.failed ?? 0) == 0 else { return .failed(answer.why ?? "The AI didn't read it.") }
            let kept = (answer.kept ?? []).map(\.title)
            return kept.isEmpty ? .nothing : .kept(kept)
        } catch {
            if Self.neverReached(error) {
                return .failed("The AI runs through your computer, and it can't be reached right now. Try again when it's back.")
            }
            // The phone going to sleep drops the connection, but the computer
            // keeps reading and saves what it did: a newer scan of the post
            // than this one's start is that answer.
            await sync()
            if let scan = announcements.first(where: { $0.id == id })?.scan,
               let at = scan.at.flatMap(ISO.date), at >= started.addingTimeInterval(-5) {
                if let why = scan.error { return .failed(why) }
                let kept = (scan.steps ?? []).filter { $0.outcome == "kept" }.map(\.title)
                return kept.isEmpty ? .nothing : .kept(kept)
            }
            if error is URLError {
                return .failed("The connection dropped while the AI was reading, but it keeps going on your computer. Pull down in a minute to see what it added.")
            }
            return .failed(error.localizedDescription)
        }
    }

    /// One move in Guess my grade (GradeGame.swift): POST /api/action
    /// gradeGame, as the computer's page does. The computer has the score and
    /// answers; with sample data the phone makes one up.
    func gradeGame(_ move: [String: Any]) async -> GradeGameReply {
        if isDemo { return DemoGradeGame.shared.play(move) }
        guard mode == .live, let p = pairing, let key = KeyStore.load() else { return GradeGameReply(ok: false, why: "Not connected to a computer.") }
        do {
            let arg = Data(try JSONSerialization.data(withJSONObject: move)).base64EncodedString()
                .replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
            let json = try JSONSerialization.data(withJSONObject: ["action": "gradeGame", "arg": arg])
            // Its own client: a typed question can wait on a local AI.
            let c = Client(base: try await findRoute(), key: key, pinned: p.fingerprint, timeout: 180)
            return try await c.post("/api/action", json: json, as: GradeGameReply.self)
        } catch where Self.neverReached(error) {
            return GradeGameReply(ok: false, why: "Your computer has the score, and it can't be reached right now. Try again when it's back.")
        } catch {
            return GradeGameReply(ok: false, why: error.localizedDescription)
        }
    }

    private func demoAct(_ path: String, _ body: [String: Any]) {
        let id = body["id"] as? String
        let due = (body["due"] as? String).flatMap(ISO.date)
        switch path {
        case "/api/virtual/create":
            demoReminders.append(APIAssignment(id: UUID().uuidString, title: body["title"] as? String, class: body["class"] as? String,
                                               platform: "Virtual", due: due.map { $0.ISO8601Format() }, rawDue: due.map { $0.ISO8601Format() }))
        case "/api/virtual/edit":
            if let i = demoReminders.firstIndex(where: { $0.id == id }) {
                demoReminders[i].title = body["title"] as? String
                demoReminders[i].class = body["class"] as? String
                demoReminders[i].due = due.map { $0.ISO8601Format() }
                demoReminders[i].rawDue = demoReminders[i].due
            }
        case "/api/virtual/done", "/api/virtual/hide":
            if let i = demoReminders.firstIndex(where: { $0.id == id }) {
                demoReminders[i].tags = (demoReminders[i].tags ?? []) + [path.hasSuffix("done") ? "done" : "hidden"]
            }
        case "/api/virtual/delete":
            demoReminders.removeAll { $0.id == id }
        case "/api/hide", "/api/unhide":
            if let i = demoMissing.firstIndex(where: { $0.id == id }) {
                demoMissing[i].tags = path == "/api/hide" ? ["hidden"] : []
            }
        case "/api/delete":
            demoMissing.removeAll { $0.id == id }
        case "/api/mute":
            if let i = demoDueSoon.firstIndex(where: { $0.id == id }) {
                var a = demoDueSoon.remove(at: i)
                a.tags = ["muted"]; a.noDueDate = false; a.due = nil; a.daysUntilDue = nil
                demoNotUrgent.append(a)
            }
        case "/api/unmute":
            if let i = demoNotUrgent.firstIndex(where: { $0.id == id }) {
                var a = demoNotUrgent.remove(at: i)
                a.tags = []; a.noDueDate = true
                a.due = Calendar.current.date(byAdding: .day, value: 1, to: .now)?.ISO8601Format(); a.daysUntilDue = 1
                demoDueSoon.append(a)
            }
        default:
            break
        }
    }

    /// Turns this phone's notifications on (token, key, kinds) or off
    /// ({"off": true}) on the computer (src/68-push.js). Push.swift calls it.
    func setNotifications(_ body: [String: Any]) async throws {
        guard mode == .live, let p = pairing, let key = KeyStore.load() else { throw LinkError.http(401, "Not paired.") }
        struct Answer: Decodable { var on: Bool }
        let json = try JSONSerialization.data(withJSONObject: body)
        _ = try await client(p, key, try await findRoute()).post("/api/push", json: json, as: Answer.self)
    }

    /// The Live Activity's tokens and settings, to the computer
    /// (src/69-live-activity.js). LiveDay.swift calls it.
    func setLive(_ body: [String: Any]) async throws {
        guard mode == .live, let p = pairing, let key = KeyStore.load() else { throw LinkError.http(401, "Not paired.") }
        struct Answer: Decodable { var on: Bool }
        let json = try JSONSerialization.data(withJSONObject: body)
        _ = try await client(p, key, try await findRoute()).post("/api/live", json: json, as: Answer.self)
    }

    func useDemo() { setMode(.demo); WidgetFeed.demo(self) }

    private func setMode(_ m: Mode) {
        mode = m
        UserDefaults.standard.set(m.rawValue, forKey: "mode")
    }

    /// Trades a pairing code (Settings → API → Pair a Device on the computer)
    /// for a key of this phone's own.
    func pair(url: URL, name: String, code: String, announced: String?) async throws {
        let client = Client(base: url, key: nil, pinned: nil)
        struct Answer: Decodable { var key: String; var fingerprint: String? }
        let answer = try await client.post("/api/pair", json: JSONEncoder().encode(["code": code, "name": deviceName()]), as: Answer.self)
        // The certificate this connection was shown has to be the one the
        // server says it has (and the one it announced, when it was found).
        // Through a tunnel it's the tunnel's public one instead, which the
        // system has checked: then the pairing code is what proves it's yours,
        // as with computer-to-computer sync (src/58-sync.js).
        guard let shown = client.pinner.seen, let fp = answer.fingerprint,
              fp == shown || (announced == nil && client.pinner.seenTrusted),
              announced == nil || announced == fp else {
            throw LinkError.changedCertificate
        }
        KeyStore.save(answer.key)
        pairing = Pairing(name: name, url: url, fingerprint: fp)
        // Nothing made for another computer goes to this one.
        queue.open(for: fp)
        unreachable = false
        route = url
        savePairing()
        setMode(.live)
        await sync()
        listen()
        // So the computer can start the Live Activity before the first class.
        await LiveDay.shared.sendSettings()
        await Push.shared.paired(store: self)
    }

    /// Saves (or with nil, removes) the address for away from home, once it
    /// answers as this same computer. Through a tunnel that's checked by the
    /// certificate fingerprint it reports, since its own certificate is the tunnel's.
    func setRemote(_ url: URL?) async throws {
        guard var p = pairing, let key = KeyStore.load() else { return }
        if let url { try await Self.hello(url, key: key, fingerprint: p.fingerprint) }
        p.remote = url
        pairing = p
        savePairing()
        if route != p.url { route = nil }
    }

    /// Changes the home address (the computer got a new one on the Wi-Fi),
    /// once it answers as this same computer. No pairing again: the key and
    /// the certificate stay the same.
    func setHome(_ url: URL) async throws {
        guard var p = pairing, let key = KeyStore.load() else { return }
        try await Self.hello(url, key: key, fingerprint: p.fingerprint)
        p.url = url
        pairing = p
        savePairing()
        route = nil
    }

    private func savePairing() {
        UserDefaults.standard.set(try? JSONEncoder().encode(pairing), forKey: Self.pairingKey)
    }

    func forget() {
        // The computer stops sending notifications here, if it can be reached
        // now; removing this phone there (Settings → API) does it too.
        if Push.shared.on, let p = pairing, let key = KeyStore.load() {
            let c = client(p, key, route ?? p.url)
            let off = (try? JSONSerialization.data(withJSONObject: ["off": true])) ?? Data()
            struct Answer: Decodable {}
            Task { _ = try? await c.post("/api/push", json: off, as: Answer.self) }
        }
        // Nor start the Live Activity here.
        if mode == .live, let p = pairing, let key = KeyStore.load() {
            let c = client(p, key, route ?? p.url)
            let off = (try? JSONSerialization.data(withJSONObject: ["off": true])) ?? Data()
            struct Answer: Decodable {}
            Task { _ = try? await c.post("/api/live", json: off, as: Answer.self) }
        }
        Push.shared.forget()
        stopListening()
        cachedClient = nil
        route = nil
        KeyStore.remove()
        pairing = nil
        snapshot = nil
        copy = nil
        queue.clear()
        unreachable = false
        lastError = nil
        UserDefaults.standard.removeObject(forKey: Self.pairingKey)
        try? FileManager.default.removeItem(at: Self.copyURL)
        WidgetFeed.clear()
        setMode(.none)
    }

    // MARK: Home or away

    /// The address in use: whichever answered last. nil means look again,
    /// which happens on opening the app and whenever it stops answering.
    private(set) var route: URL?
    var usingRemote: Bool { route != nil && route == pairing?.remote }

    /// Whether this address is this computer, by the certificate fingerprint
    /// it reports. At home the pinned certificate has already said so by the
    /// time it answers; through a tunnel this is the check.
    static func hello(_ url: URL, key: String, fingerprint: String, timeout: TimeInterval = 8) async throws {
        struct Hello: Decodable { var fingerprint: String? }
        let hello: Hello
        do {
            hello = try await Client(base: url, key: key, pinned: fingerprint, timeout: timeout).get("/api/sync/hello", as: Hello.self)
        } catch LinkError.http(let code, _) where code != 401 {
            // Something answers there, but not ClassDash (a website, a tunnel
            // pointing somewhere else).
            throw LinkError.notClassDash("answered \(code)")
        }
        if hello.fingerprint != fingerprint { throw LinkError.otherComputer }
    }

    /// The address that answers right now, trying them all at once with the
    /// first (home) a moment ahead, since it's faster when it works. Like the
    /// desktop's follower (src/59-sync-follow.js). Removed-on-the-computer
    /// wins over not answering.
    func findRoute() async throws -> URL {
        guard let p = pairing, let key = KeyStore.load() else { throw LinkError.http(401, "Not paired.") }
        if let route { return route }
        let candidates = p.addresses
        if candidates.count == 1 { route = p.url; return p.url }
        let found: URL = try await withThrowingTaskGroup(of: URL.self) { group in
            for (i, url) in candidates.enumerated() {
                group.addTask {
                    if i > 0 { try await Task.sleep(for: .milliseconds(300)) }
                    try await Self.hello(url, key: key, fingerprint: p.fingerprint)
                    return url
                }
            }
            var errors: [Error] = []
            while let result = await group.nextResult() {
                switch result {
                case .success(let url): group.cancelAll(); return url
                case .failure(let e): errors.append(e)
                }
            }
            throw errors.first { if case LinkError.http(401, _) = $0 { true } else { false } } ?? errors.first ?? URLError(.cannotConnectToHost)
        }
        route = found
        return found
    }

    /// Look again next time: called when the app comes back to the front,
    /// since the phone may have left home or come back meanwhile.
    func forgetRoute() { if pairing?.remote != nil { route = nil } }

    /// The computer found again on the Wi-Fi after its address changed, by the
    /// certificate fingerprint it announces (src/36-api-discovery.js), like the
    /// desktop's follower. Saved as the new home address once it answers as
    /// this computer. Answers whether home moved. Only works while the
    /// computer announces itself (Settings → API → Allow LAN access).
    func refindHome(within seconds: Double = 3) async -> Bool {
        guard let p = pairing else { return false }
        let finder = Finder()
        finder.start()
        defer { finder.stop() }
        let deadline = Date.now.addingTimeInterval(seconds)
        while Date.now < deadline {
            if let f = finder.found.first(where: { $0.fingerprint == p.fingerprint }) {
                guard let url = try? await Finder.resolve(f.endpoint), url != p.url else { return false }
                do { try await setHome(url); return true } catch { return false }
            }
            try? await Task.sleep(for: .milliseconds(250))
        }
        return false
    }

    /// Reads everything the screens show. On failure the last copy stays.
    func sync() async {
        guard mode == .live, let p = pairing, let key = KeyStore.load() else { return }
        syncing = true
        defer { syncing = false }
        do {
            try await read(p, key)
            unreachable = false
        } catch LinkError.http(401, _) {
            lastError = "This \(deviceWord) was removed on the computer. Pair it again."
        } catch where Self.noAnswer(error) {
            // Didn't answer at all: the phone may have left home or come back,
            // or the computer got a new address on the Wi-Fi. Look for both at
            // once, and read from whatever answers.
            route = nil
            async let moved = refindHome()
            _ = try? await findRoute()
            if await moved { route = nil }
            do {
                try await read(pairing ?? p, key)
                unreachable = false
            } catch LinkError.http(401, _) {
                lastError = "This \(deviceWord) was removed on the computer. Pair it again."
            } catch {
                // With no address that works, something else may have answered.
                unreachable = Self.noAnswer(error) || route == nil
                lastError = error.localizedDescription
            }
        } catch {
            unreachable = route == nil
            lastError = error.localizedDescription
        }
        // It answered: what waited goes now, compared with what was just read.
        guard lastError == nil, !unreachable, !queue.changes.isEmpty else { return }
        if await queue.run(fresh: true, post), !listening, let p = pairing {
            // While listening, the computer's `changed` brings the result.
            try? await read(p, key)
        }
    }

    private func read(_ p: Pairing, _ key: String) async throws {
        let c = client(p, key, try await findRoute())
        let asked = Date.now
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
            async let reminders = c.get("/api/virtual", as: [APIAssignment].self)
            async let notUrgent = try? c.get("/api/not-urgent", as: [APIAssignment].self)
            async let announcements = try? c.get("/api/announcements", as: [APIAnnouncement].self)
            async let checks = try? c.get("/api/check-status", as: [String: APICheck].self)
            let s = try await Snapshot(at: .now, status: status, dueSoon: due, overdue: overdue, ahead: ahead, grades: grades, schedule: schedule, calendar: calendar, gradeDetail: detail, reminders: reminders, notUrgent: notUrgent, announcements: announcements, checks: checks)
            // Forgotten meanwhile, or paired with another computer.
            guard pairing?.fingerprint == p.fingerprint else { return }
            lastError = nil
            guard queue.received(s.lists, asked: asked) else { return }
            copy = s
            publish()
            // A check can be over before the computer ever said it was running
            // (no internet, say): the wheel stops then too.
            if starting, s.status.collecting != true, CheckResults.ended(since: checksAtStart, now: s.checks) {
                starting = false
                startingTask?.cancel()
            }
        }
    }

    private func deviceName() -> String { deviceWord == "iPad" ? "ClassDash on iPad" : "ClassDash on iPhone" }

    /// One client for as long as the pairing lasts, so its connection to the
    /// computer stays open between syncs instead of shaking hands every time.
    private var cachedClient: Client?
    private func client(_ p: Pairing, _ key: String, _ base: URL) -> Client {
        if let c = cachedClient, c.base == base, c.key == key, c.pinner.pinned == p.fingerprint { return c }
        let c = Client(base: base, key: key, pinned: p.fingerprint)
        cachedClient = c
        return c
    }

    // MARK: Hearing about changes while open

    /// Whether the computer's change stream is open right now.
    var listening = false
    private var listener: Task<Void, Never>?
    private var pendingSync: Task<Void, Never>?
    private var syncAgain = false

    /// While the app is open, the computer says the moment something changes
    /// (/api/stream?view=changes, no data in it) and the phone syncs then.
    /// iOS doesn't let an app keep this open in the background, so it stops
    /// there; coming back syncs and listens again. A dropped stream (the
    /// computer asleep, a Wi-Fi switch) is tried again, waiting longer each time.
    func listen() {
        guard listener == nil, mode == .live else { return }
        watchForHome()
        listener = Task { [weak self] in
            var failures = 0
            while !Task.isCancelled {
                guard let self, self.mode == .live, let p = self.pairing, let key = KeyStore.load() else { break }
                let opened = Date.now
                do {
                    try await self.readStream(p, key, try await self.findRoute(), reconnected: failures > 0)
                } catch LinkError.http(401, _) {
                    break // removed on the computer; sync says so
                } catch {}
                // Dropped (not stopped on purpose): it may answer somewhere
                // else now, so the next try looks again.
                if !Task.isCancelled { self.forgetRoute() }
                self.listening = false
                if Task.isCancelled { break }
                if Date.now.timeIntervalSince(opened) > 60 { failures = 0 }
                failures += 1
                try? await Task.sleep(for: .seconds([2, 5, 15, 30][min(failures - 1, 3)]))
            }
            self?.listening = false
            self?.listener = nil
        }
    }

    func stopListening() {
        listener?.cancel()
        listener = nil
        homeWatch?.cancel()
        homeWatch = nil
        listening = false
    }

    private var homeWatch: Task<Void, Never>?

    /// While on the tunnel with the app open, home is tried again every
    /// minute (at its last address, then by its announcement on the Wi-Fi in
    /// case it moved), like the desktop's follower. Found, the stream moves
    /// over to it: straight to the computer is faster and doesn't depend on
    /// the tunnel.
    private func watchForHome() {
        guard homeWatch == nil else { return }
        homeWatch = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(60))
                guard let self, !Task.isCancelled, self.mode == .live, self.usingRemote,
                      let p = self.pairing, let key = KeyStore.load() else { continue }
                var home = (try? await Self.hello(p.url, key: key, fingerprint: p.fingerprint, timeout: 4)) != nil
                if !home { home = await self.refindHome() }
                guard home, !Task.isCancelled, let p = self.pairing else { continue }
                self.route = p.url
                // A new stream, now straight to the computer. This task ends
                // with the old one, and listen() starts a new one.
                self.stopListening()
                self.listen()
                self.syncSoon()
                return
            }
        }
    }

    private func readStream(_ p: Pairing, _ key: String, _ base: URL, reconnected: Bool) async throws {
        let config = URLSessionConfiguration.ephemeral
        config.timeoutIntervalForRequest = 50 // the computer pings every 20 seconds
        config.timeoutIntervalForResource = 24 * 60 * 60
        let pinner = Pinner(pinned: p.fingerprint)
        let session = URLSession(configuration: config, delegate: pinner, delegateQueue: nil)
        defer { session.invalidateAndCancel() }
        var req = URLRequest(url: base.appending(path: "/api/stream").appending(queryItems: [URLQueryItem(name: "view", value: "changes")]))
        req.setValue("Bearer \(key)", forHTTPHeaderField: "Authorization")
        req.setValue("text/event-stream", forHTTPHeaderField: "Accept")
        let (bytes, response) = try await session.bytes(for: req, delegate: pinner)
        let code = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard code == 200 else { throw LinkError.http(code, "The computer answered \(code).") }
        listening = true
        // The first event says it's open: hello, or from a computer older than
        // view=changes, the whole snapshot. Only after a dropped stream could
        // something have been missed.
        var first = true
        for try await line in bytes.lines {
            guard line.hasPrefix("event: ") else { continue }
            let name = line.dropFirst(7)
            if name == "ping" { continue }
            if first { first = false; if reconnected || !queue.changes.isEmpty { syncSoon() }; continue }
            if name == "changed" || name == "update" { syncSoon() }
        }
    }

    /// Syncs straight away. Changes that arrive meanwhile (a check reports as
    /// it goes) become one more sync after it, not one each.
    private func syncSoon() {
        if pendingSync != nil { syncAgain = true; return }
        pendingSync = Task { [weak self] in
            repeat {
                self?.syncAgain = false
                await self?.sync()
            } while self?.syncAgain == true
            self?.pendingSync = nil
        }
    }
}

// How the computer's last checks went (/api/check-status, 25-check-status.js),
// for the lines under "Synced from": a sync can work fine while the check
// behind it read nothing, and what's on the phone then is older than it looks.
//
// No SwiftUI and nothing else of the app in here, so test/check-results.test.js
// can compile it by itself.

import Foundation

/// One service's last check: ok, fallback (read another way), problem or
/// unknown (off, or never checked).
struct APICheck: Codable, Equatable {
    var status: String?
    var at: String?
    var detail: String?
    /// The sign-in it's waiting for: "google", or the service itself.
    var waitingFor: String?
}

enum CheckResults {
    private static let names = [("classroom", "Google Classroom"), ("canvas", "Canvas"), ("edpuzzle", "Edpuzzle"), ("q", "Aequitas Q"), ("google", "Google")]

    static func name(_ domain: String) -> String {
        names.first { $0.0 == domain }?.1 ?? domain.replacingOccurrences(of: "_", with: " ").capitalized
    }

    /// What to say about them, a line each; none when all of them worked.
    static func problems(_ checks: [String: APICheck]?) -> [String] {
        let order = names.map(\.0)
        let failed = (checks ?? [:]).filter { $0.value.status == "problem" }
            .sorted { (order.firstIndex(of: $0.key) ?? .max, $0.key) < (order.firstIndex(of: $1.key) ?? .max, $1.key) }
        var lines: [String] = [], unread: [String] = [], signIns: [String] = []
        var offline = false
        for (domain, check) in failed {
            if let who = check.waitingFor {
                if !signIns.contains(who) { signIns.append(who) }
            } else if check.detail?.contains("no internet connection") == true {
                offline = true
            } else {
                unread.append(name(domain))
            }
        }
        if offline { lines.append("Your computer had no internet at its last check.") }
        for who in signIns { lines.append("\(name(who)) needs you to sign in again, on your computer.") }
        if !unread.isEmpty { lines.append("The last check couldn't read \(unread.formatted(.list(type: .and).locale(Locale(identifier: "en_US")))). Your computer says why.") }
        return lines
    }

    /// Whether a check has ended since `before` was read: a service has a new
    /// time on it. By the computer's own times, so its clock doesn't matter.
    static func ended(since before: [String: APICheck]?, now: [String: APICheck]?) -> Bool {
        guard let before, let now else { return false }
        return now.contains { $0.value.at != nil && $0.value.at != before[$0.key]?.at }
    }
}

// Drives the iPhone app's offline queue (mobile/ios/ClassDash/OfflineQueue.swift)
// from test/offline-queue.test.js: one JSON command per line in, one JSON
// answer per line out. Compiled together with the real queue and the real
// models and HTTP client cut out of Live.swift. What it does around them
// (read the lists, hand them over, send what waits) is what Store.sync and
// Store.act do in the app.

import Foundation

// Named by Live.swift's grade models, which this never reads.
struct GradeStats: Codable {}
struct GradeGuessing: Codable {}
struct GradeGameInfo: Codable {}

@MainActor final class Driver {
    let args = CommandLine.arguments // queue file, address, key, fingerprint
    let queue: OfflineQueue
    let client: Client
    var loseReply = false
    var error: String?

    init() {
        queue = OfflineQueue(file: URL(fileURLWithPath: args[1]))
        client = Client(base: URL(string: args[2])!, key: args[3], pinned: args[4], timeout: 5)
        queue.open(for: args[4])
    }

    func read() async throws -> WorkLists {
        WorkLists(dueSoon: try await client.get("/api/due-soon", as: [APIAssignment].self),
                  overdue: try await client.get("/api/overdue", as: [APIAssignment].self),
                  ahead: try await client.get("/api/ahead", as: [APIAssignment].self),
                  reminders: try await client.get("/api/virtual", as: [APIAssignment].self),
                  notUrgent: try await client.get("/api/not-urgent", as: [APIAssignment].self))
    }

    func post(_ path: String, _ json: Data) async throws -> OfflineQueue.Reply {
        let reply = try await client.post(path, json: json, as: OfflineQueue.Reply.self)
        // The computer did it, and the answer never got here.
        if loseReply { loseReply = false; throw URLError(.networkConnectionLost) }
        return reply
    }

    func handle(_ c: [String: Any]) async {
        error = nil
        switch c["do"] as? String {
        case "sync":
            let asked = Date.now
            do {
                let lists = try await read()
                _ = queue.received(lists, asked: asked)
                // hold: look at what's shown before anything is sent.
                if c["hold"] as? Bool != true { await queue.run(fresh: true, post) }
            } catch { self.error = "\(error)" }
        case "act":
            loseReply = c["loseReply"] as? Bool == true
            let id = queue.add(c["path"] as! String, c["body"] as! [String: Any], offline: c["offline"] as? Bool == true)
            await queue.run(fresh: false, post)
            error = id == nil ? "cannot wait" : queue.takeRefusal(id!)
        case "cancel":
            let title = c["title"] as? String, what = c["what"] as? String
            if let one = queue.changes.first(where: { $0.title == title && $0.what == what }) { queue.cancel(one.id) } else { error = "no such change" }
        case "stale":
            // A sync asked for before the last change went out, arriving now.
            _ = queue.received(before!, asked: beforeAsked)
        case "remember": before = queue.computer; beforeAsked = .now
        case "clearDropped": queue.clearDropped()
        case "otherComputer": queue.open(for: "AA:BB")
        case "clear": queue.clear()
        default: break
        }
    }
    var before: WorkLists?
    var beforeAsked = Date.now

    func state() -> [String: Any] {
        let row = { (a: APIAssignment) -> [String: Any] in
            ["id": a.id, "title": a.title ?? "", "class": a.class ?? "", "due": a.rawDue ?? "", "tags": a.tags ?? [], "linked": a.linked != nil, "pending": self.queue.isWaiting(a.id)]
        }
        let s = queue.shown ?? WorkLists()
        return ["error": error as Any? ?? NSNull(),
                "waiting": queue.waiting.map { "\($0.what): \($0.title)" },
                "changes": queue.changes.count,
                "dropped": queue.dropped.map(\.line),
                "dueSoon": s.dueSoon.map(row), "overdue": s.overdue.map(row), "ahead": s.ahead.map(row),
                "reminders": (s.reminders ?? []).map(row), "notUrgent": (s.notUrgent ?? []).map(row)]
    }
}

@main struct Main {
    @MainActor static func main() async {
        let driver = Driver()
        while let line = readLine() {
            let c = (try? JSONSerialization.jsonObject(with: Data(line.utf8))) as? [String: Any] ?? [:]
            await driver.handle(c)
            print(String(data: try! JSONSerialization.data(withJSONObject: driver.state(), options: .sortedKeys), encoding: .utf8)!)
            fflush(stdout)
        }
    }
}

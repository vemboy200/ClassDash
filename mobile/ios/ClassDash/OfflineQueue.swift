// Changes made on the phone (Done, Hide, a new reminder), kept until the
// computer has them. With no signal they wait here, saved to disk, and go out
// in order once it answers again. Store (Live.swift) owns the one queue and
// does the talking; this file decides what is sent, what is shown meanwhile
// and what is dropped.
//
// Nothing in here draws anything or knows the network, so it runs outside the
// app too: test/offline-queue.test.js compiles it with a small driver and runs
// it against a throwaway ClassDash.
//
// ── What the screens show ──
//
// `computer` is the work as the computer last sent it, never touched by a
// change that hasn't arrived there. `shown` is that with every waiting change
// applied on top, worked out anew each time. So a sync that comes in before
// the queue is sent can't make a change flicker away: it only replaces what's
// underneath.
//
// ── The computer wins ──
//
// Each change remembers how its item looked when it was made. Before a change
// that waited is sent, the item is compared with a fresh copy: different or
// gone, the change is dropped and the person is told. Already the way the
// change wanted it (its answer got lost, or the same was done on the
// computer), it's finished without a word.

import Foundation
import Observation

/// The lists a change can touch, as the computer sends them.
struct WorkLists {
    var dueSoon: [APIAssignment] = []
    var overdue: [APIAssignment] = []
    var ahead: [APIAssignment] = []
    var reminders: [APIAssignment]?
    var notUrgent: [APIAssignment]?

    func find(_ id: String) -> APIAssignment? {
        for list in [overdue, dueSoon, ahead, notUrgent ?? [], reminders ?? []] {
            if let a = list.first(where: { $0.id == id }) { return a }
        }
        return nil
    }

    fileprivate mutating func each(_ change: (inout [APIAssignment]) -> Void) {
        change(&dueSoon); change(&overdue); change(&ahead)
        if reminders != nil { change(&reminders!) }
        if notUrgent != nil { change(&notUrgent!) }
    }

    fileprivate mutating func update(_ id: String, _ change: (inout APIAssignment) -> Void) {
        each { list in
            if let i = list.firstIndex(where: { $0.id == id }) { change(&list[i]) }
        }
    }

    fileprivate mutating func remove(_ id: String) { each { $0.removeAll { $0.id == id } } }
}

extension WorkLists {
    /// Just these items, in lists that fit them: for working out one item's changes.
    fileprivate init(only items: [APIAssignment]) {
        self.init(dueSoon: items.filter { !$0.isReminder && !$0.tagged("muted") },
                  reminders: items.filter(\.isReminder),
                  notUrgent: items.filter { !$0.isReminder && $0.tagged("muted") })
    }
}

/// One change: what to send, and what's needed to show it and to tell whether
/// it still applies.
struct WaitingChange: Codable, Identifiable {
    /// By the handle it's sent to. A handle that isn't here (a check) needs the
    /// computer and never waits.
    enum Kind: String, Codable {
        case hide = "/api/hide", unhide = "/api/unhide"
        case mute = "/api/mute", unmute = "/api/unmute"
        case delete = "/api/delete"
        case link = "/api/link", unlink = "/api/unlink"
        case create = "/api/virtual/create", edit = "/api/virtual/edit"
        case done = "/api/virtual/done", hideReminder = "/api/virtual/hide", deleteReminder = "/api/virtual/delete"
    }

    /// A reminder as typed.
    struct Fields: Codable { var title: String; var className: String?; var due: String? }

    /// Also a create's requestId: the computer makes one reminder however
    /// often it's asked with the same one.
    var id = UUID().uuidString
    var kind: Kind
    /// The item's id. For a new reminder a made-up one, until the computer's is known.
    var item: String
    /// Link's second assignment.
    var other: String?
    var fields: Fields?
    /// The item's name when the change was made, to tell which one it was.
    var title: String
    var otherTitle: String?
    var at = Date.now
    /// The item as it looked just before.
    var before: APIAssignment?
    var otherBefore: APIAssignment?
    /// It couldn't be sent right away, so the item is compared before it is.
    var waited = false
    /// Sent at least once: the computer may have it, with only its answer lost.
    var tried = false
    /// The reminders there were when a create was first sent. One that isn't
    /// among them and reads the same is the one it made (for computers that
    /// don't know requestId).
    var known: [String]?

    /// From a write handle and its body; nil for one that can't wait.
    init?(_ path: String, _ body: [String: Any], in lists: WorkLists?) {
        guard let kind = Kind(rawValue: path) else { return nil }
        self.kind = kind
        if kind == .create || kind == .edit {
            fields = Fields(title: body["title"] as? String ?? "", className: body["class"] as? String, due: body["due"] as? String)
        }
        switch kind {
        case .create: item = "local-" + UUID().uuidString
        case .link:
            guard let ids = body["ids"] as? [String], ids.count == 2 else { return nil }
            item = ids[0]; other = ids[1]
        default:
            guard let one = body["id"] as? String else { return nil }
            item = one
        }
        before = lists?.find(item)
        otherBefore = other.flatMap { lists?.find($0) }
        title = before?.title ?? fields?.title ?? "Untitled"
        otherTitle = otherBefore?.title
    }

    /// The change in the words its swipe button uses.
    var what: String {
        switch kind {
        case .hide, .hideReminder: "Hide"
        case .unhide: "Restore"
        case .mute: "Not urgent"
        case .unmute: "Urgent"
        case .delete, .deleteReminder: "Delete"
        case .link: otherTitle.map { "Link with “\($0)”" } ?? "Link"
        case .unlink: "Unlink"
        case .create: "New reminder"
        case .edit: "Edit"
        case .done: "Done"
        }
    }

    var body: [String: Any] {
        var out: [String: Any] = kind == .link ? ["ids": [item, other ?? ""]] : kind == .create ? ["requestId": id] : ["id": item]
        if let f = fields {
            out["title"] = f.title
            out["class"] = f.className as Any? ?? NSNull()
            out["due"] = f.due as Any? ?? NSNull()
        }
        return out
    }

    fileprivate func touches(_ id: String) -> Bool { item == id || other == id }

    // MARK: Showing it

    /// Does to a copy of the lists what the computer will do to its own. Doing
    /// it again to a copy that already has it changes nothing.
    fileprivate func apply(to lists: inout WorkLists) {
        let tag = { (t: String) in { (a: inout APIAssignment) in if !a.tagged(t) { a.tags = (a.tags ?? []) + [t] } } }
        switch kind {
        case .hide, .hideReminder: lists.update(item, tag("hidden"))
        case .done: lists.update(item, tag("done"))
        case .unhide: lists.update(item) { $0.tags?.removeAll { $0 == "hidden" } }
        case .delete, .deleteReminder: lists.remove(item)
        case .mute:
            guard var a = lists.find(item), !a.tagged("muted") else { return }
            lists.remove(item)
            a.tags = (a.tags ?? []) + ["muted"]; a.noDueDate = false; a.due = nil; a.daysUntilDue = nil
            lists.notUrgent = (lists.notUrgent ?? []) + [a]
        case .unmute:
            guard var a = lists.find(item), a.tagged("muted") else { return }
            lists.remove(item)
            // Due "by tomorrow", as the computer counts work without a date.
            a.tags?.removeAll { $0 == "muted" }; a.noDueDate = true
            a.due = Calendar.current.date(byAdding: .day, value: 1, to: .now)?.ISO8601Format(); a.daysUntilDue = 1
            lists.dueSoon.append(a)
        case .link:
            guard let other else { return }
            // The computer shows the two as one card, the first one's.
            lists.update(item) { a in
                if a.linked == nil { a.linked = .init(done: 0, total: 2, parts: [.init(id: item), .init(id: other)]) }
            }
            lists.remove(other)
        case .unlink:
            // The other part comes back with the next sync: only the computer has it.
            lists.update(item) { $0.linked = nil }
        case .create:
            guard let f = fields, lists.find(item) == nil else { return }
            var a = APIAssignment(id: item, platform: "Virtual")
            f.fill(&a)
            lists.reminders = (lists.reminders ?? []) + [a]
        case .edit:
            guard let f = fields else { return }
            lists.update(item, f.fill)
        }
    }

    // MARK: Whether it still applies

    fileprivate enum Verdict { case send, already, made(String), gone, changed }

    /// Compared with a fresh copy of the computer's lists.
    fileprivate func verdict(_ now: WorkLists) -> Verdict {
        if kind == .create { return madeOne(in: now).map { .made($0.id) } ?? .send }
        guard let a = now.find(item) else {
            // Deleted there too is what was wanted.
            return kind == .delete || kind == .deleteReminder ? .already : .gone
        }
        switch kind {
        case .hide, .hideReminder: if a.tagged("hidden") { return .already }
        case .unhide: if !a.tagged("hidden") { return .already }
        case .done: if a.tagged("done") { return .already }
        case .mute: if a.tagged("muted") { return .already }
        case .unmute: if !a.tagged("muted") { return .already }
        case .unlink: if a.linked == nil { return .already }
        case .edit: if let f = fields, f.matches(a) { return .already }
        case .link:
            guard let other else { return .gone }
            let parts = Set((a.linked?.parts ?? []).map(\.id))
            if parts.contains(item) && parts.contains(other) { return .already }
            guard let b = now.find(other) else { return .gone }
            if let otherBefore, Self.differs(otherBefore, b, links: true) { return .changed }
        default: break
        }
        if let before, Self.differs(before, a, links: kind == .link || kind == .unlink) { return .changed }
        return .send
    }

    /// The reminder a create made, when it was sent and its answer never came.
    fileprivate func madeOne(in lists: WorkLists) -> APIAssignment? {
        guard kind == .create, tried, let f = fields, let known else { return nil }
        return lists.reminders?.first { !known.contains($0.id) && f.matches($0) }
    }

    /// Whether somebody changed the item. Not its days left or a stand-in due
    /// date, which move by themselves.
    private static func differs(_ a: APIAssignment, _ b: APIAssignment, links: Bool) -> Bool {
        if tidy(a.title) != tidy(b.title) { return true }
        for t in ["hidden", "muted", "done"] where a.tagged(t) != b.tagged(t) { return true }
        if links, (a.linked == nil) != (b.linked == nil) { return true }
        if a.isReminder {
            if tidy(a.class) != tidy(b.class) { return true }
            // Older computers don't say whether a reminder's date is a stand-in.
            return a.rawDueSent && b.rawDueSent && !sameTime(a.rawDue, b.rawDue)
        }
        if (a.noDueDate == true) != (b.noDueDate == true) { return true }
        if a.noDueDate == true || a.tagged("muted") { return false }
        return !sameTime(a.due, b.due)
    }
}

private func tidy(_ s: String?) -> String { (s ?? "").trimmingCharacters(in: .whitespacesAndNewlines) }

/// The computer writes dates with milliseconds, the phone without.
private func sameTime(_ a: String?, _ b: String?) -> Bool {
    let (x, y) = (a.flatMap(ISO.date), b.flatMap(ISO.date))
    guard let x, let y else { return x == nil && y == nil }
    return abs(x.timeIntervalSince(y)) < 1
}

extension WaitingChange.Fields {
    fileprivate func fill(_ a: inout APIAssignment) {
        a.title = title; a.class = className
        a.due = due; a.rawDue = due; a.rawDueSent = true
        let cal = Calendar.current
        a.daysUntilDue = due.flatMap(ISO.date).flatMap { cal.dateComponents([.day], from: cal.startOfDay(for: .now), to: cal.startOfDay(for: $0)).day }
    }

    fileprivate func matches(_ a: APIAssignment) -> Bool {
        guard tidy(a.title) == tidy(title), tidy(a.class) == tidy(className) else { return false }
        // From an older computer, `due` can be a stand-in: only a real date can be told.
        return a.rawDueSent ? sameTime(a.rawDue, due) : due != nil && sameTime(a.due, due)
    }
}

/// A change that couldn't be applied, kept until the person has seen it.
struct DroppedChange: Codable, Identifiable {
    var id = UUID().uuidString
    var title: String
    var what: String
    var why: String
    var line: String { "“\(title)” (\(what)): \(why)" }
}

@MainActor @Observable
final class OfflineQueue {
    /// What the computer answers to a write handle.
    struct Reply: Decodable {
        struct Entry: Decodable { var id: String? }
        var ok: Bool?
        var why: String?
        var entry: Entry?
        /// A create it had already done; `entry` is missing when the reminder
        /// it made is gone since.
        var repeated: Bool?
    }
    /// Sends one change and answers what the computer said, or throws.
    typealias Post = @MainActor (_ path: String, _ json: Data) async throws -> Reply

    /// Oldest first.
    private(set) var changes: [WaitingChange] = []
    private(set) var dropped: [DroppedChange] = []
    /// The one on its way right now; it can't be cancelled any more.
    private(set) var sending: String?
    /// Saving to the phone's storage failed: the changes are only in memory.
    private(set) var saveError: String?

    /// Those that couldn't go out right away, which the screens mark. One
    /// that's just being sent isn't among them.
    var waiting: [WaitingChange] { changes.filter(\.waited) }
    func isWaiting(_ item: String) -> Bool { changes.contains { $0.waited && $0.touches(item) } }

    /// Called whenever `shown` may have changed.
    @ObservationIgnored var changed: () -> Void = {}

    // MARK: Kept on disk

    private struct Saved: Codable { var computer: String; var changes: [WaitingChange]; var dropped: [DroppedChange] }
    @ObservationIgnored private let file: URL
    /// Whose changes these are: the paired computer's certificate fingerprint.
    @ObservationIgnored private var owner: String?
    @ObservationIgnored private var loaded = false

    init(file: URL) { self.file = file }

    /// Picks up what was waiting when the app last closed. Another computer's
    /// changes are thrown away: they mean nothing here.
    func open(for computer: String) {
        if owner != computer { changes = []; dropped = []; forgetCopy(); loaded = false }
        owner = computer
        load()
    }

    /// Unpaired: nothing waits any more.
    func clear() {
        owner = nil
        changes = []; dropped = []; refused = [:]; saveError = nil; loaded = false
        forgetCopy()
        try? FileManager.default.removeItem(at: file)
    }

    private func forgetCopy() { computer = nil; lastAsked = .distantPast; recent = []; realIDs = [:] }

    /// iOS can start the app in the background before the phone's first
    /// unlock, when the file can't be read yet. So this is tried again on the
    /// next use, and nothing is written over a file that wasn't read.
    private func load() {
        guard !loaded, let owner else { return }
        guard FileManager.default.fileExists(atPath: file.path) else { loaded = true; return }
        guard let data = try? Data(contentsOf: file) else { return }
        loaded = true
        do {
            let saved = try JSONDecoder().decode(Saved.self, from: data)
            guard saved.computer == owner else { return }
            // A change that was on its way when the app closed has waited too.
            changes = saved.changes.map { var c = $0; c.waited = true; return c } + changes
            dropped = saved.dropped + dropped
        } catch {
            dropped.append(DroppedChange(title: "Changes waiting on this device", what: "saved list", why: "it couldn't be read, so they weren't sent."))
        }
    }

    private func save() {
        guard loaded, let owner else { return }
        do {
            if changes.isEmpty && dropped.isEmpty {
                if FileManager.default.fileExists(atPath: file.path) { try FileManager.default.removeItem(at: file) }
            } else {
                try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
                var options: Data.WritingOptions = .atomic
                #if os(iOS)
                options.insert(.completeFileProtectionUntilFirstUserAuthentication)
                #endif
                try JSONEncoder().encode(Saved(computer: owner, changes: changes, dropped: dropped)).write(to: file, options: options)
            }
            saveError = nil
        } catch {
            saveError = "Waiting changes couldn't be saved on this device: \(error.localizedDescription)"
        }
    }

    private func commit() { save(); changed() }

    // MARK: The computer's copy, and what's shown

    @ObservationIgnored private(set) var computer: WorkLists?
    @ObservationIgnored private var lastAsked = Date.distantPast
    /// Changes the computer has taken since a sync that may still be on its
    /// way was asked for: that one can come back without them.
    @ObservationIgnored private var recent: [(change: WaitingChange, at: Date)] = []
    /// Made-up reminder ids and what they became, for a screen still holding the old one.
    @ObservationIgnored private var realIDs: [String: String] = [:]

    /// The saved copy, when the app opens.
    func restore(_ lists: WorkLists) { if computer == nil { computer = lists } }

    /// A sync's lists. `asked` is when the reading began. Answers false for one
    /// overtaken by a newer sync, which is to be thrown away.
    func received(_ lists: WorkLists, asked: Date) -> Bool {
        guard asked >= lastAsked else { return false }
        load()
        lastAsked = asked
        recent.removeAll { $0.at < asked }
        var fresh = lists
        for r in recent { r.change.apply(to: &fresh) }
        computer = fresh
        return true
    }

    /// The computer's copy with the waiting changes on top.
    var shown: WorkLists? {
        guard var lists = computer else { return nil }
        for c in changes {
            // Made already, with the answer lost: one row, under the made-up
            // id the later changes know it by.
            if let made = c.madeOne(in: lists) { lists.update(made.id) { $0.id = c.item } }
            c.apply(to: &lists)
        }
        return lists
    }

    // MARK: Adding and cancelling

    /// Adds a change at the end. Behind others that wait, or with the computer
    /// known to be out of reach, it waits; otherwise it's ready for run().
    /// Answers its id, or nil for a handle that can't wait.
    func add(_ path: String, _ body: [String: Any], offline: Bool) -> String? {
        load()
        var body = body
        if let id = body["id"] as? String, let real = realIDs[id] { body["id"] = real }
        guard var c = WaitingChange(path, body, in: shown) else { return nil }
        c.waited = offline || changes.contains(where: \.waited)
        changes.append(c)
        commit()
        return c.id
    }

    /// It's taking too long to still call it "being sent".
    func markWaiting(_ id: String) {
        guard let i = changes.firstIndex(where: { $0.id == id }), !changes[i].waited else { return }
        for j in i..<changes.count { changes[j].waited = true }
        commit()
    }

    /// Takes a change back before it's sent. A new reminder takes the changes
    /// made to it along; for anything else, later changes to the item stay and
    /// are worked out as if this one had never been. False when it's on its
    /// way already (or gone).
    @discardableResult
    func cancel(_ id: String) -> Bool {
        guard id != sending, let i = changes.firstIndex(where: { $0.id == id }) else { return false }
        let c = changes.remove(at: i)
        if c.kind == .create {
            changes.removeAll { $0.touches(c.item) }
        } else {
            var lists = WorkLists(only: [c.before, c.otherBefore].compactMap { $0 })
            for j in i..<changes.count where changes[j].touches(c.item) || c.other.map(changes[j].touches) == true {
                if let was = lists.find(changes[j].item) { changes[j].before = was }
                if let was = changes[j].other.flatMap({ lists.find($0) }) { changes[j].otherBefore = was }
                changes[j].apply(to: &lists)
            }
        }
        commit()
        return true
    }

    func clearDropped() { dropped = []; commit() }

    // MARK: Sending

    /// Why a change was refused while the person was still looking at it: shown
    /// where they made it, not in the list of dropped ones.
    @ObservationIgnored private var refused: [String: String] = [:]
    func takeRefusal(_ id: String) -> String? { refused.removeValue(forKey: id) }

    @ObservationIgnored private var running = false

    /// Sends what's there, oldest first, until it's empty or the computer
    /// doesn't answer. Changes that waited go only with `fresh`: right after
    /// received(), so there's something to compare them with. Answers whether
    /// anything was sent.
    @discardableResult
    func run(fresh: Bool, _ post: Post) async -> Bool {
        guard !running else { return false }
        running = true
        defer { running = false }
        var sent = false
        while let c = changes.first {
            if c.waited {
                guard fresh, let computer else { break }
                switch c.verdict(computer) {
                case .send: break
                case .already: finish(c); continue
                case .made(let id): finish(c, made: id); continue
                case .gone: drop(c, "it isn't in your lists on the computer any more."); continue
                case .changed: drop(c, "it changed on the computer meanwhile."); continue
                }
            }
            // Written down before it goes: if the app dies now, the next try
            // knows it may be there already.
            if !c.tried {
                changes[0].tried = true
                if c.kind == .create { changes[0].known = (computer?.reminders ?? []).map(\.id) }
                save()
            }
            sending = c.id
            let result: Result<Reply, Error>
            do { result = .success(try await post(c.kind.rawValue, try JSONSerialization.data(withJSONObject: c.body))) } catch { result = .failure(error) }
            sending = nil
            // Unpaired meanwhile: it isn't ours to touch any more.
            guard changes.first?.id == c.id else { break }
            switch result {
            case .success(let r) where r.ok == false:
                refuse(c, r.why ?? "the computer said no.")
            case .success(let r):
                sent = true
                if c.kind == .create, r.repeated == true, r.entry?.id == nil {
                    drop(c, "it was added, then deleted on the computer.")
                } else {
                    finish(c, made: r.entry?.id)
                }
            case .failure(LinkError.http(401, let why)) where !changes[0].waited:
                refuse(c, why)
            case .failure(LinkError.http(let code, let why)) where code != 401:
                refuse(c, why)
            case .failure:
                // No answer, or none from ClassDash. It and everything behind it wait.
                for i in changes.indices { changes[i].waited = true }
                commit()
                return sent
            }
        }
        return sent
    }

    /// The computer has it: from now on it's part of its copy.
    private func finish(_ c: WaitingChange, made: String? = nil) {
        changes.removeFirst()
        var c = c
        if c.kind == .create {
            // Without its real id, nothing later can be sent for it.
            guard let made else { return dropLater(c) }
            realIDs[c.item] = made
            for i in changes.indices where changes[i].item == c.item {
                changes[i].item = made
                changes[i].before?.id = made
            }
            c.item = made
        }
        if computer != nil { c.apply(to: &computer!) }
        recent.append((c, .now))
        commit()
    }

    private func refuse(_ c: WaitingChange, _ why: String) {
        let gone = why == "no such virtual assignment" || why == "no assignment with that id"
        let why = gone ? "It isn't on your computer any more." : why
        if changes[0].waited { return drop(c, why) }
        refused[c.id] = why
        changes.removeFirst()
        dropLater(c)
    }

    private func drop(_ c: WaitingChange, _ why: String) {
        dropped.append(DroppedChange(title: c.title, what: c.what, why: why))
        changes.removeFirst()
        dropLater(c)
    }

    /// Later changes to the same item were made on top of one that isn't there.
    private func dropLater(_ c: WaitingChange) {
        for later in changes where later.touches(c.item) {
            dropped.append(DroppedChange(title: later.title, what: later.what, why: "an earlier change to it wasn't applied."))
        }
        changes.removeAll { $0.touches(c.item) }
        commit()
    }
}

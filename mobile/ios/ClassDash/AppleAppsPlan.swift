// What ClassDash should have in Apple's Reminders and Calendar, and what has
// to change there to get it. Only the deciding: AppleApps.swift does the
// reading and writing through EventKit. No EventKit here, so
// test/apple-apps.test.js can compile this file and run it on a Mac.
//
// Everything ClassDash adds carries a mark: a classdash: address in its URL
// field with what it is and which list it was made for. The mark is how it
// finds its own things again after a reinstall, on a second device with the
// same iCloud, and how it tells them from yours. Something without a mark is
// never changed or removed.

import Foundation

// MARK: - The mark

struct AppleMark: Equatable {
    /// The part of the app a tap on the address opens (QuickActions.tabs).
    enum Kind: String { case work = "today", lesson = "schedule" }
    var kind: Kind
    /// The assignment's id, or the day and period.
    var key: String
    /// The list or calendar it was made for: "<owner>.<random>". Two devices
    /// that each made one see the same two names, so both pick the same one
    /// to keep. The owner part says whose ClassDash it is: someone else in a
    /// family who shares their ClassDash calendar must not have it merged into yours.
    var home: String

    init(kind: Kind, key: String, home: String) { self.kind = kind; self.key = key; self.home = home }

    init?(_ url: URL?) {
        guard let url, url.scheme == "classdash", let c = URLComponents(url: url, resolvingAgainstBaseURL: false),
              let kind = Kind(rawValue: c.host ?? ""),
              let key = c.queryItems?.first(where: { $0.name == "item" })?.value, !key.isEmpty,
              let home = c.queryItems?.first(where: { $0.name == "home" })?.value, !home.isEmpty else { return nil }
        self.init(kind: kind, key: key, home: home)
    }

    var url: URL? {
        var c = URLComponents()
        c.scheme = "classdash"
        c.host = kind.rawValue
        c.queryItems = [URLQueryItem(name: "item", value: key), URLQueryItem(name: "home", value: home)]
        return c.url
    }
}

// MARK: - Which list or calendar is ClassDash's

/// A list or calendar on the phone, by what's in it.
struct AppleHome: Equatable {
    var id: String
    /// The homes its marked things name.
    var marks: [String]
    /// How many things in it aren't ClassDash's.
    var others: Int

    func own(_ owner: String) -> [String] { marks.filter { $0.hasPrefix(owner + ".") } }
    func name(owner: String) -> String? { own(owner).min() }
    /// Nothing in it but this student's: it can go when they do.
    func onlyOwn(_ owner: String) -> Bool { others == 0 && own(owner).count == marks.count }

    /// The one to use, and others of ClassDash's own to fold into it. The
    /// saved identifier says which one this phone made; without it (a
    /// reinstall, the other device's) one counts as ClassDash's only when most
    /// of what's in it is, so a reminder moved to a list of your own doesn't
    /// turn that list into ClassDash's. Its title never counts.
    static func pick(_ homes: [AppleHome], stored: String?, owner: String) -> (use: AppleHome, merge: [AppleHome])? {
        let own = homes.filter { h in
            let mine = h.own(owner).count
            return h.id == stored || mine > h.marks.count - mine + h.others
        }
        // The lowest name wins on every device. One with nothing in it yet has
        // no name anyone else can see, so it goes last.
        let sorted = own.sorted { ($0.name(owner: owner) ?? "~", $0.id) < ($1.name(owner: owner) ?? "~", $1.id) }
        guard let first = sorted.first else { return nil }
        return (first, Array(sorted.dropFirst()))
    }
}

/// What this phone remembers about one of the two switches.
struct AppleState: Codable, Equatable {
    var on = false
    /// The list's or calendar's identifier.
    var container: String?
    var home: String?
    /// What was in it at the last update: something here that's gone was
    /// deleted by the user, and isn't put back.
    var known: Set<String> = []
    /// Reminders both sides agreed were done, and since when. Open in
    /// ClassDash after that means it was brought back there, not that the tick
    /// still has to be sent.
    var settled: [String: Date] = [:]
    /// Why ClassDash switched it off by itself, kept until the switch is used
    /// again: it can happen long before anyone looks at the page.
    var offBecause: String?
}

// MARK: - Reminders

struct AppleWork: Equatable {
    var key: String
    var title: String
    /// Class and platform, then the link. Apple's Reminders doesn't show the
    /// URL field, which holds the mark, so the link has to be here.
    var notes: String
    var due: Date?
    /// The student's own reminder: the only kind ClassDash can mark done.
    var student: Bool
}

struct FoundWork: Equatable {
    var id: String
    /// The same on every device, to pick the same one of two copies.
    var shared: String
    var mark: AppleMark
    var title: String
    var notes: String
    var due: Date?
    var completed: Bool
}

/// The work in the last sync, sorted for Reminders.
struct AppleWorkWants: Equatable {
    var open: [AppleWork] = []
    /// The student's own reminders marked done.
    var done: Set<String> = []
    var hidden: Set<String> = []
    /// Of the open ones: not written while the class's grade is hidden.
    var held: Set<String> = []

    init() {}

    /// Nil from a copy without the student's reminders: they'd look deleted.
    init?(_ s: Snapshot) {
        guard let reminders = s.reminders else { return nil }
        let guessing = hiddenClasses(s)
        var seen = Set<String>()
        for a in s.overdue + s.dueSoon + s.ahead + (s.notUrgent ?? []) + reminders where seen.insert(a.id).inserted {
            if a.tagged("done") { done.insert(a.id); continue }
            // Closed work can't be turned in any more, so there's nothing left to do.
            if a.tagged("hidden") || a.tagged("removed") || a.isClosed { hidden.insert(a.id); continue }
            // ClassDash's stand-in "tomorrow" isn't a date anyone set.
            let real = a.isReminder ? a.reminderDue : a.noDueDate == true || a.tagged("muted") ? nil : a.due
            let link = a.link.flatMap { l in l.hasPrefix("https://") || l.hasPrefix("http://") ? l : nil }
            let from = [a.class, a.isReminder ? nil : a.platform].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " · ")
            open.append(AppleWork(key: a.id, title: tidy(a.title) ?? "Untitled",
                                  notes: [from, link ?? ""].filter { !$0.isEmpty }.joined(separator: "\n"),
                                  due: real.flatMap(ISO.date), student: a.isReminder))
            if let c = a.class, guessing.contains(c) { held.insert(a.id) }
        }
    }
}

/// Classes whose grade is hidden right now (Guess my grade).
private func hiddenClasses(_ s: Snapshot) -> Set<String> {
    Set((s.grades.classes ?? []).filter { $0.guessing == true }.compactMap(\.class)
        + (s.gradeDetail?.classes ?? []).filter { $0.guessing == true }.compactMap(\.class))
}

/// One line without stray spaces: kept any other way, it would look changed every time.
private func tidy(_ s: String?) -> String? {
    let t = (s ?? "").split(whereSeparator: \.isWhitespace).joined(separator: " ")
    return t.isEmpty ? nil : t
}

private func sameMinute(_ a: Date?, _ b: Date?) -> Bool {
    let minute = { (d: Date) in Int((d.timeIntervalSince1970 / 60).rounded(.down)) }
    return a.map(minute) == b.map(minute)
}

struct ReminderPlan: Equatable {
    struct Add: Equatable { var work: AppleWork; var completed: Bool }
    struct Change: Equatable { var id: String; var work: AppleWork }
    var add: [Add] = []
    var change: [Change] = []
    var complete: [String] = []
    var reopen: [String] = []
    var remove: [String] = []
    /// Ticked in Apple's Reminders: to mark done in ClassDash.
    var tellDone: [String] = []
    /// Some are in none of the lists any more, and only the computer's list
    /// of done work says whether they were turned in or taken away. Read it
    /// and plan again; until then they stay as they are.
    var needsDone = false
    var state: AppleState

    /// `merging` is what's in another list of ClassDash's that is going away,
    /// `turnedIn` the computer's done work (nil: not asked), and `at` when the
    /// sync asked the computer.
    static func make(_ want: AppleWorkWants, found: [FoundWork], merging: [FoundWork] = [], state: AppleState, home: String,
                     turnedIn: Set<String>? = nil, at: Date) -> ReminderPlan {
        var p = ReminderPlan(state: state)
        let here = Dictionary(grouping: found, by: \.mark.key), leaving = Dictionary(grouping: merging, by: \.mark.key)
        // Two devices can each add the same work before iCloud shows them the
        // other's. One stays, ticked if any was.
        var keep: [String: FoundWork] = [:]
        var ticked = Set<String>()
        for (key, copies) in here {
            let sorted = copies.sorted { ($0.shared, $0.id) < ($1.shared, $1.id) }
            keep[key] = sorted[0]
            p.remove += sorted.dropFirst().map(\.id)
            if (copies + (leaving[key] ?? [])).contains(where: \.completed) { ticked.insert(key) }
        }
        for (key, copies) in leaving where here[key] == nil && copies.contains(where: \.completed) { ticked.insert(key) }

        let openKeys = Set(want.open.map(\.key))
        for w in want.open {
            let tick = ticked.contains(w.key)
            var reopened = false
            if tick {
                if let since = state.settled[w.key] {
                    // Brought back in ClassDash. A sync that asked before the
                    // tick was sent still says open, and means nothing.
                    if at > since { reopened = true; p.state.settled[w.key] = nil }
                } else if w.student { p.tellDone.append(w.key) }
            } else { p.state.settled[w.key] = nil }

            if want.held.contains(w.key) { continue }
            if let k = keep[w.key] {
                if k.title != w.title || k.notes != w.notes || !sameMinute(k.due, w.due) || k.mark.home != home {
                    p.change.append(.init(id: k.id, work: w))
                }
                if reopened && k.completed { p.reopen.append(k.id) }
                if tick && !reopened && !k.completed { p.complete.append(k.id) }
            } else if leaving[w.key] != nil || !state.known.contains(w.key) {
                p.add.append(.init(work: w, completed: tick && !reopened))
            }
        }

        for (key, k) in keep where !openKeys.contains(key) {
            if want.hidden.contains(key) { p.remove.append(k.id) }
            else if want.done.contains(key) || turnedIn?.contains(key) == true {
                if !k.completed { p.complete.append(k.id) }
                if p.state.settled[key] == nil { p.state.settled[key] = at }
            }
            else if ticked.contains(key) { if !k.completed { p.complete.append(k.id) } } // done, by the user's own word
            else if turnedIn == nil { p.needsDone = true }
            else { p.remove.append(k.id) }
        }

        let gone = Set(p.remove)
        let present = Set(keep.filter { !gone.contains($0.value.id) }.keys)
        p.state.known = state.known.intersection(openKeys).union(present).union(p.add.map(\.work.key))
        p.state.settled = p.state.settled.filter { present.contains($0.key) || p.state.known.contains($0.key) }
        p.remove.sort(); p.complete.sort(); p.reopen.sort()
        return p
    }
}

// MARK: - Calendar

struct AppleLesson: Equatable {
    var key: String
    var title: String
    var notes: String
    var start: Date
    var end: Date
    var allDay: Bool
}

struct FoundLesson: Equatable {
    var id: String
    var shared: String
    var mark: AppleMark
    var title: String
    var notes: String
    var start: Date
    var end: Date
    var allDay: Bool
}

struct AppleLessonWants: Equatable {
    /// The start of the computer's today: anything before it is over and left alone.
    var from: Date
    var lessons: [AppleLesson] = []
    var held: Set<String> = []

    /// Today and the next school day (all the computer sends), and the days
    /// off it knows of. Nil without a schedule in the sync.
    init?(_ s: Snapshot, calendar cal: Calendar = .current) {
        // Gregorian, whatever calendar the phone shows.
        var g = Calendar(identifier: .gregorian)
        g.timeZone = cal.timeZone
        let cal = g
        guard let today = s.schedule.today?.date, let from = Self.day(today, cal) else { return nil }
        self.from = from
        let guessing = hiddenClasses(s)
        var dates = Set<String>()
        for d in [s.schedule.today, s.schedule.nextSchoolDay].compactMap({ $0 }) {
            guard let date = d.date, let midnight = Self.day(date, cal), d.schoolDay != false, dates.insert(date).inserted else { continue }
            if let label = tidy(d.label?.description) {
                lessons.append(.init(key: "\(date)/day", title: "\(label) day", notes: "", start: midnight, end: midnight, allDay: true))
            }
            var used: [String: Int] = [:]
            for c in d.classes ?? [] {
                guard let name = tidy(c.class), let start = Self.moment(midnight, c.start, cal), let end = Self.moment(midnight, c.end, cal), start < end else { continue }
                // By period, so new bell times move the event instead of replacing it.
                let slot = c.period.map { "p\($0)" } ?? "t"
                let n = (used[slot] ?? 0) + 1
                used[slot] = n
                let key = "\(date)/\(slot)" + (n > 1 ? "-\(n)" : "")
                lessons.append(.init(key: key, title: name, notes: c.period.map { "Period \($0)" } ?? "", start: start, end: end, allDay: false))
                if guessing.contains(name) { held.insert(key) }
            }
        }
        // One a day rather than one over the whole break: the computer only
        // says what's left of it, within two weeks, so a long one would shrink
        // and grow every day.
        for span in s.calendar.upcoming ?? [] where span.kind == "noSchool" {
            guard var d = span.from.flatMap({ Self.day($0, cal) }), let last = span.to.flatMap({ Self.day($0, cal) }) else { continue }
            while d <= last {
                let c = cal.dateComponents([.year, .month, .day], from: d)
                let date = String(format: "%04d-%02d-%02d", c.year ?? 0, c.month ?? 0, c.day ?? 0)
                if !cal.isDateInWeekend(d), d >= from {
                    lessons.append(.init(key: "\(date)/off", title: tidy(span.label) ?? "No school", notes: "", start: d, end: d, allDay: true))
                }
                guard let next = cal.date(byAdding: .day, value: 1, to: d) else { break }
                d = next
            }
        }
    }

    private static func day(_ s: String, _ cal: Calendar) -> Date? {
        let p = s.split(separator: "-").compactMap { Int($0) }
        guard p.count == 3 else { return nil }
        return cal.date(from: DateComponents(year: p[0], month: p[1], day: p[2]))
    }

    /// "HH:MM" on that day: by the clock, not by adding, for the days it changes.
    private static func moment(_ midnight: Date, _ hm: String?, _ cal: Calendar) -> Date? {
        let t = (hm ?? "").split(separator: ":").compactMap { Int($0) }
        guard t.count == 2 else { return nil }
        return cal.date(bySettingHour: t[0], minute: t[1], second: 0, of: midnight)
    }
}

struct CalendarPlan: Equatable {
    struct Change: Equatable { var id: String; var lesson: AppleLesson }
    var add: [AppleLesson] = []
    var change: [Change] = []
    var remove: [String] = []
    var state: AppleState

    static func make(_ want: AppleLessonWants, found: [FoundLesson], state: AppleState, home: String, calendar cal: Calendar = .current) -> CalendarPlan {
        var p = CalendarPlan(state: state)
        var keep: [String: FoundLesson] = [:]
        // Days that are over stay as they were.
        for (key, copies) in Dictionary(grouping: found.filter { $0.start >= want.from }, by: \.mark.key) {
            let sorted = copies.sorted { ($0.shared, $0.id) < ($1.shared, $1.id) }
            keep[key] = sorted[0]
            p.remove += sorted.dropFirst().map(\.id)
        }
        let keys = Set(want.lessons.map(\.key))
        for w in want.lessons where !want.held.contains(w.key) {
            guard let k = keep[w.key] else {
                if !state.known.contains(w.key) { p.add.append(w) }
                continue
            }
            // An all-day event comes back ending at 23:59:59, so its day is what counts.
            let sameTime = w.allDay ? cal.isDate(k.start, inSameDayAs: w.start) && cal.isDate(k.end, inSameDayAs: w.end)
                : sameMinute(k.start, w.start) && sameMinute(k.end, w.end)
            if k.title != w.title || k.notes != w.notes || k.allDay != w.allDay || !sameTime || k.mark.home != home {
                p.change.append(.init(id: k.id, lesson: w))
            }
        }
        for (key, k) in keep where !keys.contains(key) { p.remove.append(k.id) }
        p.state.known = state.known.intersection(keys).union(keep.keys.filter(keys.contains)).union(p.add.map(\.key))
        p.remove.sort()
        return p
    }
}

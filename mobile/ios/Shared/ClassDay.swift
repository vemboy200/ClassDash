// The school day as a Live Activity: the class you're in and how long until
// the bell, then the next one, on the Lock Screen and in the Dynamic Island.
// Shared by the app (which starts and updates it) and ClassLive (which draws it).
//
// Bell times come from the computer (Settings → Schedule → Bell times,
// /api/schedule). Class names and the work due in them never go through the
// push relay: a Live Activity push can't be sealed, since iOS hands its
// content straight to the Live Activity. So a pushed update only says which
// period and when, and the names come from the DayPlan the app saved on this
// phone at its last sync. One started from the app carries the names itself
// until the first bell's push.

#if os(iOS)
import ActivityKit
#endif
import Foundation
import Security

// The watch has no Live Activities of its own.
#if os(iOS)
struct ClassDayAttributes: ActivityAttributes {
    /// The school day, "YYYY-MM-DD".
    var date: String

    struct ContentState: Codable, Hashable {
        /// The period now, or the next one while waiting for it (before
        /// school, between classes).
        var period: Int?
        /// When that period starts and ends.
        var start: Date
        var end: Date
        /// In it now; false while waiting for it to start.
        var inClass: Bool
        /// The one after it, if any.
        var nextPeriod: Int?
        var nextStart: Date?
        /// Only when started on the phone, never pushed.
        var name: String?
        var nextName: String?
        var due: [DayPlan.Due]?
        /// The phone's "count in minutes over an hour" setting.
        var minutesOnly: Bool?
        /// The phone's "add branding" setting: the ClassDash icon in place of the clock.
        var branded: Bool?

        /// When it counts as out of date: two minutes after the next bell, if
        /// nothing has moved it on by then (the computer's push comes within
        /// seconds of the bell). ClassLive then says to tap it, which opens
        /// the app, which moves it on. Same as the relay's stale-date.
        var staleDate: Date { (inClass ? end : start).addingTimeInterval(120) }

        init(period: Int?, start: Date, end: Date, inClass: Bool, nextPeriod: Int?, nextStart: Date?,
             name: String? = nil, nextName: String? = nil, due: [DayPlan.Due]? = nil, minutesOnly: Bool? = nil, branded: Bool? = nil) {
            self.period = period; self.start = start; self.end = end; self.inClass = inClass
            self.nextPeriod = nextPeriod; self.nextStart = nextStart
            self.name = name; self.nextName = nextName; self.due = due; self.minutesOnly = minutesOnly; self.branded = branded
        }

        // The times as Unix seconds, written out here rather than left to
        // the decoder: a pushed one comes from the computer
        // (src/69-live-activity.js), and how ActivityKit's own decoder reads a
        // Date isn't something Apple documents.
        enum CodingKeys: String, CodingKey { case period, start, end, inClass, nextPeriod, nextStart, name, nextName, due, minutesOnly, branded }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            let at = { (k: CodingKeys) throws -> Date? in try c.decodeIfPresent(Double.self, forKey: k).map { Date(timeIntervalSince1970: $0) } }
            period = try c.decodeIfPresent(Int.self, forKey: .period)
            guard let s = try at(.start), let e = try at(.end) else {
                throw DecodingError.dataCorrupted(.init(codingPath: c.codingPath, debugDescription: "no start or end"))
            }
            start = s; end = e
            inClass = try c.decodeIfPresent(Bool.self, forKey: .inClass) ?? false
            nextPeriod = try c.decodeIfPresent(Int.self, forKey: .nextPeriod)
            nextStart = try at(.nextStart)
            name = try c.decodeIfPresent(String.self, forKey: .name)
            nextName = try c.decodeIfPresent(String.self, forKey: .nextName)
            due = try c.decodeIfPresent([DayPlan.Due].self, forKey: .due)
            minutesOnly = try c.decodeIfPresent(Bool.self, forKey: .minutesOnly)
            branded = try c.decodeIfPresent(Bool.self, forKey: .branded)
        }

        func encode(to encoder: Encoder) throws {
            var c = encoder.container(keyedBy: CodingKeys.self)
            try c.encodeIfPresent(period, forKey: .period)
            try c.encode(start.timeIntervalSince1970, forKey: .start)
            try c.encode(end.timeIntervalSince1970, forKey: .end)
            try c.encode(inClass, forKey: .inClass)
            try c.encodeIfPresent(nextPeriod, forKey: .nextPeriod)
            try c.encodeIfPresent(nextStart?.timeIntervalSince1970, forKey: .nextStart)
            try c.encodeIfPresent(name, forKey: .name)
            try c.encodeIfPresent(nextName, forKey: .nextName)
            try c.encodeIfPresent(due, forKey: .due)
            try c.encodeIfPresent(minutesOnly, forKey: .minutesOnly)
            try c.encodeIfPresent(branded, forKey: .branded)
        }
    }
}
#endif

/// What this phone knows about today's and the next school day's classes,
/// saved where the Live Activity can read it.
struct DayPlan: Codable, Equatable {
    struct Due: Codable, Hashable {
        var title: String
        /// Days until it's due: 0 today, 1 tomorrow, negative overdue.
        var days: Int?
    }
    struct Entry: Codable, Hashable {
        var period: Int?
        var name: String
        /// "HH:MM", the computer's clock.
        var start: String
        var end: String
        var due: [Due]
    }
    /// By date, "YYYY-MM-DD".
    var days: [String: [Entry]]

    func entry(on date: String, period: Int?) -> Entry? {
        guard let period else { return nil }
        return days[date]?.first { $0.period == period }
    }

    /// A date and an "HH:MM" as a moment, on this phone's clock.
    static func moment(_ date: String, _ hm: String) -> Date? {
        let d = date.split(separator: "-").compactMap { Int($0) }, t = hm.split(separator: ":").compactMap { Int($0) }
        guard d.count == 3, t.count == 2 else { return nil }
        return Calendar.current.date(from: DateComponents(year: d[0], month: d[1], day: d[2], hour: t[0], minute: t[1]))
    }

    static func key(_ date: Date) -> String {
        let c = Calendar.current.dateComponents([.year, .month, .day], from: date)
        return String(format: "%04d-%02d-%02d", c.year ?? 0, c.month ?? 0, c.day ?? 0)
    }

    #if os(iOS)
    /// Where the day is at `now`: in a class, or waiting for the next one.
    /// Nil once the last class is over, or on a day without bell times.
    func state(on date: String, at now: Date, names: Bool) -> ClassDayAttributes.ContentState? {
        let timed = (days[date] ?? []).compactMap { e -> (Entry, Date, Date)? in
            guard let s = Self.moment(date, e.start), let f = Self.moment(date, e.end), s < f else { return nil }
            return (e, s, f)
        }.sorted { $0.1 < $1.1 }
        guard let i = timed.firstIndex(where: { now < $0.2 }) else { return nil }
        let (e, s, f) = timed[i]
        let next = i + 1 < timed.count ? timed[i + 1] : nil
        return .init(period: e.period, start: s, end: f, inClass: now >= s, nextPeriod: next?.0.period, nextStart: next?.1,
                     name: names ? e.name : nil, nextName: names ? next?.0.name : nil, due: names ? e.due : nil)
    }
    #endif
}

extension DayPlan {
    /// Sample data's day: the made-up school's classes (sample-school.json),
    /// moved so the one Today calls next is on now. Used by the app's sample
    /// data and the widget gallery's previews.
    static func sample(now: Date = .now) -> DayPlan {
        let school = SampleSchool.shared
        let cal = Calendar.current
        let current = school.classes.firstIndex { $0.period == school.nextPeriod } ?? 0
        let first = cal.date(byAdding: .minute, value: -(current * 55 + 20), to: now) ?? now
        let hm: (Date) -> String = { d in let c = cal.dateComponents([.hour, .minute], from: d); return String(format: "%02d:%02d", c.hour ?? 0, c.minute ?? 0) }
        let work = school.dueSoon(now: now)
        let entries = school.classes.enumerated().map { i, c -> DayPlan.Entry in
            let s = first.addingTimeInterval(Double(i) * 55 * 60), e = s.addingTimeInterval(50 * 60)
            let due = work.filter { $0.work.class == c.name }.prefix(2).map { DayPlan.Due(title: $0.work.title, days: $0.days) }
            return DayPlan.Entry(period: c.period, name: c.name, start: hm(s), end: hm(e), due: Array(due))
        }
        return DayPlan(days: [DayPlan.key(now): entries])
    }
}

/// The DayPlan in the App Group folder the app shares with its extensions,
/// readable after the first unlock (the Lock Screen draws it). Not the
/// keychain: the Live Activity's extension gets no keychain at all
/// (errSecNotAvailable) when a push from the computer wakes it to draw.
enum PlanStore {
    static let group = "group.com.clottie.classdash"

    static var file: URL? {
        FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)?.appendingPathComponent("day-plan.json")
    }

    static func save(_ plan: DayPlan) {
        guard var url = file, let data = try? JSONEncoder().encode(plan) else { return }
        try? data.write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
        // Rebuilt from the computer at every sync, so it stays on this phone.
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try? url.setResourceValues(values)
        // Where builds before this one kept it.
        SecItemDelete([kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "ClassDash day plan"] as CFDictionary)
    }

    static func load() -> DayPlan? {
        guard let url = file, let data = try? Data(contentsOf: url) else { return nil }
        return try? JSONDecoder().decode(DayPlan.self, from: data)
    }
}

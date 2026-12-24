// The made-up school in sample-school.json, for sample data, the widget
// gallery and the Live Activity's sample day. The computer's demo project
// (test/demo-project.js) is made from the same file, so the two show the
// same classes, work and grades side by side.
//
// Work is sorted into lists by the computer's rules (sortIntoBuckets in
// src/05-playwright-draft.js): sample data has no computer to do it.
// test/sample-school.test.js compiles this file on its own and compares its
// answers with the demo project's API, so it uses nothing but Foundation.

import Foundation

struct SampleSchool: Decodable, Sendable {
    /// A day counted from the one it's shown on, and a time on this phone's clock.
    struct When: Decodable, Sendable { var days: Int; var time: String }

    struct NoSchool: Decodable, Sendable { var weekdaysAhead: Int; var label: String }

    struct Point: Decodable, Sendable { var daysAgo: Int; var percent: Double; var letter: String }
    struct Stats: Decodable, Sendable { var min: Double; var max: Double; var mean: Double; var lowerQ: Double?; var median: Double?; var upperQ: Double? }
    struct Graded: Decodable, Sendable {
        var id: String; var title: String; var daysAgo: Int; var score: Double?; var possible: Double; var category: String
        var missing: Bool?; var late: Bool?; var stats: Stats?
        /// Hidden until it's guessed (Guess my grade).
        var toGuess: Bool?
        /// Already guessed: what the student said, after how many questions.
        var guess: Guess?
    }
    struct Guess: Decodable, Sendable { var percent: Double; var questions: Int }
    struct Class: Decodable, Sendable {
        var name: String; var period: Int; var room: String; var start: String; var end: String
        var percent: Double; var letter: String; var history: [Point]; var work: [Graded]
    }

    struct Work: Decodable, Sendable {
        var id: String; var title: String; var `class`: String; var platform: String
        var due: When?
        /// When it stopped taking answers (Canvas's "available until").
        var closed: When?
        /// "Material" for something to read; nil for something to turn in.
        var type: String?
        var instructions: String?
    }
    struct Reminder: Decodable, Sendable { var id: String; var title: String; var `class`: String; var due: When? }

    struct Post: Decodable, Sendable {
        struct Attachment: Decodable, Sendable { var kind: String; var title: String }
        struct Step: Decodable, Sendable { var title: String; var due: When?; var outcome: String }
        struct Scan: Decodable, Sendable { var hoursAgo: Double; var steps: [Step] }
        var id: String; var `class`: String; var author: String; var daysAgo: Int; var text: String
        var fresh: Bool?; var attachments: [Attachment]?; var scan: Scan?
    }

    /// The A/B day of today, or of the next school day on a weekend.
    var firstDay: String
    /// The class Today says is next, and the Live Activity's sample is in.
    var nextPeriod: Int
    var noSchool: NoSchool
    var classes: [Class]
    var assignments: [Work]
    var reminders: [Reminder]
    var announcements: [Post]

    static func read(_ url: URL) throws -> SampleSchool { try JSONDecoder().decode(Self.self, from: Data(contentsOf: url)) }

    /// The copy in this app or widget. The app's Store reads it at every
    /// launch, sample data or not, so a missing or broken file stops a debug
    /// build but only leaves a released app's sample empty.
    static let shared: SampleSchool = {
        do {
            guard let url = Bundle.main.url(forResource: "sample-school", withExtension: "json") else { throw CocoaError(.fileNoSuchFile) }
            return try read(url)
        } catch {
            assertionFailure("sample-school.json: \(error)")
            return SampleSchool(firstDay: "A", nextPeriod: 0, noSchool: .init(weekdaysAhead: 0, label: ""), classes: [], assignments: [], reminders: [], announcements: [])
        }
    }()
}

// MARK: - Dates

extension SampleSchool {
    static func moment(_ w: When, now: Date) -> Date { moment(w.days, w.time, now: now) }

    static func moment(_ days: Int, _ time: String, now: Date) -> Date {
        let cal = Calendar.current
        let hm = time.split(separator: ":").compactMap { Int($0) }
        let day = cal.date(byAdding: .day, value: days, to: cal.startOfDay(for: now)) ?? now
        return cal.date(bySettingHour: hm.first ?? 0, minute: hm.last ?? 0, second: 0, of: day) ?? day
    }

    /// "Nov 18", the way Classroom dates a post.
    static func postDate(_ daysAgo: Int, now: Date) -> String {
        let c = Calendar.current.dateComponents([.month, .day], from: moment(-daysAgo, "12:00", now: now))
        let months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
        return "\(months[(c.month ?? 1) - 1]) \(c.day ?? 1)"
    }

    private static func days(from: Date, to: Date) -> Int {
        let cal = Calendar.current
        return cal.dateComponents([.day], from: cal.startOfDay(for: from), to: cal.startOfDay(for: to)).day ?? 0
    }
}

// MARK: - The school's days

extension SampleSchool {
    private func weekday(_ d: Date) -> Bool { !Calendar.current.isDateInWeekend(d) }

    /// The school's day off: always the same number of weekdays away.
    func dayOff(now: Date) -> Date {
        var d = Calendar.current.startOfDay(for: now), left = noSchool.weekdaysAhead
        while left > 0 {
            d = Self.moment(1, "00:00", now: d)
            if weekday(d) { left -= 1 }
        }
        return d
    }

    func isSchoolDay(_ d: Date, now: Date) -> Bool {
        weekday(d) && !Calendar.current.isDate(d, inSameDayAs: dayOff(now: now))
    }

    func nextSchoolDay(now: Date) -> Date {
        var d = Self.moment(1, "00:00", now: now)
        while !isSchoolDay(d, now: now) { d = Self.moment(1, "00:00", now: d) }
        return d
    }

    /// A or B for today and the next school day; nil when today has no school.
    func labels(now: Date) -> (today: String?, next: String) {
        let other = firstDay == "A" ? "B" : "A"
        return isSchoolDay(now, now: now) ? (firstDay, other) : (nil, firstDay)
    }
}

// MARK: - The work, in the computer's lists

extension SampleSchool {
    struct Dated: Sendable {
        var work: Work
        var due: Date
        var days: Int
        /// The teacher gave no due date: it counts as due the next school day.
        var undated = false
    }

    private func dated(now: Date) -> [Dated] {
        assignments.filter { $0.type != "Material" }.map { w in
            guard let when = w.due else {
                let hm = Calendar.current.dateComponents([.hour, .minute], from: now)
                let due = Self.moment(0, "\(hm.hour ?? 0):\(hm.minute ?? 0)", now: nextSchoolDay(now: now))
                return Dated(work: w, due: due, days: Self.days(from: now, to: due), undated: true)
            }
            let due = Self.moment(when, now: now)
            return Dated(work: w, due: due, days: Self.days(from: now, to: due))
        }
    }

    /// Due within a week, the soonest first.
    func dueSoon(now: Date) -> [Dated] {
        dated(now: now).filter { $0.due >= now && $0.due.timeIntervalSince(now) <= 7 * 86400 }.sorted { $0.due < $1.due }
    }

    /// Due after that.
    func ahead(now: Date) -> [Dated] {
        dated(now: now).filter { $0.due.timeIntervalSince(now) > 7 * 86400 }.sorted { $0.due < $1.due }
    }

    /// Past due, the most recent first.
    func overdue(now: Date) -> [Dated] {
        dated(now: now).filter { $0.due < now }.sorted { $0.due > $1.due }
    }
}

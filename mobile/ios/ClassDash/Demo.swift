// Sample data: the made-up school in Shared/sample-school.json, in the shapes
// the home API's answers come in, so the screens draw it like a real
// computer's. Nothing here is real. The computer's demo project
// (test/demo-project.js) is the same school: change the JSON, not this file.

import Foundation

enum Service: String {
    case canvas, classroom, edpuzzle, q

    var name: String {
        switch self {
        case .canvas: "Canvas"
        case .classroom: "Google Classroom"
        case .edpuzzle: "Edpuzzle"
        case .q: "Q"
        }
    }
}

struct Assignment: Identifiable {
    let id = UUID()
    let title: String
    let className: String
    /// nil for one of the student's own reminders.
    let service: Service?
    let due: String
    var missing = false
}

struct ClassGrade: Identifiable {
    let id = UUID()
    let name: String
    let percent: Double
    let letter: String
    /// The grade over time, a point per change, oldest first.
    let history: [GradePoint]
    /// Graded work, shown when the card is open.
    var work: [GradeWork] = []
}

private extension Loose {
    init(_ text: String) { description = text }
}

enum Demo {
    private static let school = SampleSchool.shared

    private static func iso(_ w: SampleSchool.When?) -> String? { w.map { SampleSchool.moment($0, now: .now).ISO8601Format() } }

    // MARK: Today

    /// Under Today's title: "Thursday · B day".
    static var day: String {
        let day = Date.now.formatted(.dateTime.weekday(.wide))
        return school.labels(now: .now).today.map { "\(day) · \($0) day" } ?? "\(day) · no school"
    }

    /// The class Today's card says is next; nil on a day without school.
    static var nextClass: SampleSchool.Class? {
        school.isSchoolDay(.now, now: .now) ? school.classes.first { $0.period == school.nextPeriod } : nil
    }

    /// The student's own reminders, shaped like /api/virtual's.
    static let reminders = school.reminders.map {
        APIAssignment(id: $0.id, title: $0.title, class: $0.class, platform: "Virtual", due: iso($0.due), rawDue: iso($0.due))
    }

    private static func work(_ d: SampleSchool.Dated) -> APIAssignment {
        APIAssignment(id: d.work.id, title: d.work.title, class: d.work.class, platform: d.work.platform,
                      due: d.due.ISO8601Format(), daysUntilDue: d.days,
                      locked: d.work.closed == nil ? nil : .init(why: "closed"), noDueDate: d.undated)
    }

    /// Shaped like /api/due-soon's (the next 7 days, like the computer's), so
    /// the swipes and the instructions sheet work on them as on real ones.
    /// One has no due date, for Not urgent.
    static let dueToday = school.dueSoon(now: .now).map(work)
    /// Shaped like /api/overdue's, so the swipes (Hide, Restore, Delete for
    /// closed work) work on them as on real ones.
    static let missing = school.overdue(now: .now).map(work)
    /// Shaped like /api/ahead's: Coming up.
    static let ahead = school.ahead(now: .now).map(work)
    static let instructions = Dictionary(uniqueKeysWithValues: school.assignments.compactMap { a in a.instructions.map { (a.id, $0) } })

    // MARK: Grades

    static let grades = school.classes.map { c in
        ClassGrade(name: c.name, percent: c.percent, letter: c.letter,
                   history: c.history.map { GradePoint(at: .now.addingTimeInterval(-Double($0.daysAgo) * 86400 - 3600), value: $0.percent, grade: $0.letter) },
                   work: c.work.map(graded))
    }

    private static func graded(_ w: SampleSchool.Graded) -> GradeWork {
        // Guess my grade: hidden until it's guessed (GradeGame.swift).
        let hidden = w.toGuess == true
        return GradeWork(title: w.title, due: SampleSchool.moment(-w.daysAgo, "23:59", now: .now), score: hidden ? nil : w.score, possible: w.possible,
                         scoreText: nil, category: w.category, missing: w.missing ?? false, late: w.late ?? false,
                         stats: w.stats.map { GradeStats(min: $0.min, max: $0.max, mean: $0.mean, lowerQ: $0.lowerQ, median: $0.median, upperQ: $0.upperQ) },
                         guessing: hidden ? GradeGuessing(key: DemoGradeGame.key, questions: []) : nil,
                         guessed: w.guess == nil ? nil : DemoGradeGame.friendPast, guessedKey: w.guess == nil ? nil : DemoGradeGame.friendKey)
    }

    // MARK: Schedule

    /// Shaped like /api/schedule's and /api/calendar's, and drawn by the same
    /// code as a real one: the sample mustn't promise more than the tab has.
    static var schedule: APISchedule {
        let labels = school.labels(now: .now)
        let classes = school.classes.map { APISchedule.Day.Entry(class: $0.name, period: Loose(String($0.period)), start: $0.start, end: $0.end) }
        let day = { (d: Date, label: String?) in
            APISchedule.Day(date: DayPlan.key(d), schoolDay: label != nil, day: label.map(Loose.init), label: label.map(Loose.init), classes: label == nil ? [] : classes)
        }
        return APISchedule(type: "ab", today: day(.now, labels.today), nextSchoolDay: day(school.nextSchoolDay(now: .now), labels.next))
    }

    static var calendar: APICalendar {
        let off = DayPlan.key(school.dayOff(now: .now))
        return APICalendar(available: true, upcoming: [.init(from: off, to: off, kind: "noSchool", label: school.noSchool.label)])
    }

    // MARK: Announcements

    /// Shaped like /api/announcements', newest first. No links: Open does
    /// nothing on sample data.
    static let announcements = school.announcements.map { p in
        APIAnnouncement(id: p.id, class: p.class, author: p.author, date: SampleSchool.postDate(p.daysAgo, now: .now),
                        text: p.text, fresh: p.fresh,
                        attachments: p.attachments.map { $0.map { .init(kind: $0.kind, title: $0.title) } },
                        scan: p.scan.map { s in
                            .init(at: Date.now.addingTimeInterval(-s.hoursAgo * 3600).ISO8601Format(), kept: s.steps.filter { $0.outcome == "kept" }.count,
                                  steps: s.steps.map { .init(title: $0.title, due: iso($0.due), outcome: $0.outcome) })
                        })
    }
}

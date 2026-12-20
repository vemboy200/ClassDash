// Made-up school data for the prototype. Nothing here is real: the phone app
// will get this from the home API of the ClassDash on your computer, the same
// JSON the Home Assistant integration reads.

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
    /// The last six weeks, oldest first, as bar heights out of 12.
    let weeks: [Int]
    /// Graded work, shown when the card is open.
    var work: [GradeWork] = []
}

struct Period: Identifiable {
    let id = UUID()
    let number: String
    let name: String
    let start: String
    let end: String
    var room = ""
    var done = false
    var next = false
    var due = 0
}

enum Demo {
    static let computer = "MacBook"
    static let synced = "4 min ago"
    static let day = "Thursday · B day"

    /// The student's own reminders, shaped like /api/virtual's.
    static let reminders = [
        APIAssignment(id: "demo-r1", title: "Bring the permission slip", class: "Chemistry", platform: "Virtual",
                      due: Date.now.addingTimeInterval(86400).ISO8601Format(), rawDue: Date.now.addingTimeInterval(86400).ISO8601Format()),
        APIAssignment(id: "demo-r2", title: "Ask about the essay rubric", class: "English 11", platform: "Virtual"),
    ]

    /// Today (or tomorrow) at a clock time, as the API's ISO date.
    private static func at(_ hour: Int, _ minute: Int, days: Int = 0) -> String {
        let day = Calendar.current.date(byAdding: .day, value: days, to: .now) ?? .now
        return (Calendar.current.date(bySettingHour: hour, minute: minute, second: 0, of: day) ?? day).ISO8601Format()
    }

    /// Shaped like /api/due-soon's, so the swipes and the instructions sheet
    /// work on them as on real ones. The last has no due date, for Not urgent.
    static let dueToday = [
        APIAssignment(id: "demo-d1", title: "Lab report: reaction rates", class: "Chemistry", platform: "Canvas", due: at(23, 59), daysUntilDue: 0),
        APIAssignment(id: "demo-d2", title: "Chapter 7 vocab quiz", class: "Spanish II", platform: "Google Classroom", due: at(15, 0), daysUntilDue: 0),
        APIAssignment(id: "demo-d3", title: "Video: causes of WWI", class: "US History", platform: "Edpuzzle", due: at(23, 59), daysUntilDue: 0),
        APIAssignment(id: "demo-d4", title: "Reading log", class: "English 11", platform: "Google Classroom", due: at(23, 59, days: 1), daysUntilDue: 1, noDueDate: true),
    ]
    /// Shaped like /api/overdue's, so the swipes (Hide, Restore, Delete for
    /// closed work) work on them as on real ones.
    static let missing = [
        APIAssignment(id: "demo-m1", title: "Essay outline", class: "English 11", platform: "Canvas", daysUntilDue: -2),
        APIAssignment(id: "demo-m2", title: "Lab safety quiz", class: "Chemistry", platform: "Canvas", daysUntilDue: -9,
                      locked: .init(why: "closed")),
    ]
    static let instructions = [
        "demo-d1": "Write up Tuesday's lab using the template in Files → Labs.\n\nInclude:\n• Your data table and the graph of rate against concentration\n• A conclusion of one paragraph\n• Two sources of error\n\nThe rubric is at https://example.com/rubric. Submit one PDF.",
        "demo-d2": "20 questions on the chapter 7 vocabulary list. You have one try, and it closes at 3:00.",
        "demo-d4": "Log what you read each night this unit. No due date: it's checked at the end of the unit.",
        "demo-m1": "Outline your argument essay: a thesis, three body paragraphs with one piece of evidence each, and a counterargument.",
        "demo-m2": "10 questions on the lab safety rules. This quiz closed on Friday.",
    ]
    static let tomorrow = [
        APIAssignment(id: "demo-t1", title: "Worksheet 4.3", class: "Algebra II", platform: "Google Classroom", due: at(8, 0, days: 1), daysUntilDue: 1),
        APIAssignment(id: "demo-t2", title: "Read pages 112–130", class: "English 11", platform: "Canvas", due: at(23, 59, days: 1), daysUntilDue: 1),
    ]

    private static func ago(_ days: Int) -> Date { .now.addingTimeInterval(-Double(days) * 86400) }
    private static func w(_ title: String, _ days: Int, _ score: Double?, _ possible: Double, _ category: String? = nil, missing: Bool = false, late: Bool = false, stats: GradeStats? = nil, guessing: GradeGuessing? = nil) -> GradeWork {
        GradeWork(title: title, due: ago(days), score: guessing == nil ? score : nil, possible: possible, scoreText: nil, category: category, missing: missing, late: late, stats: stats, guessing: guessing)
    }

    static let grades = [
        ClassGrade(name: "Spanish II", percent: 96.1, letter: "A", weeks: [9, 10, 10, 11, 11, 12], work: [
            w("Vocabulario: la comida", 2, 19, 20, "Homework"), w("Quiz: el pretérito", 6, 47, 50, "Quizzes", stats: GradeStats(min: 22, max: 50, mean: 39.4, lowerQ: 34, median: 41, upperQ: 45)),
            w("Presentación oral", 12, 25, 25, "Projects"), w("Cuaderno p. 42", 15, 10, 10, "Homework"),
        ]),
        ClassGrade(name: "English 11", percent: 94.2, letter: "A", weeks: [11, 10, 11, 11, 12, 11], work: [
            w("Reading journal: Of Mice and Men ch. 3", 3, 9, 10, "Classwork"), w("Essay draft", 9, 46, 50, "Writing", stats: GradeStats(min: 28, max: 49, mean: 40.2)),
            w("Vocabulary set 7", 10, 18, 20, "Homework", late: true), w("Socratic seminar", 16, 20, 20, "Participation"),
        ]),
        ClassGrade(name: "Chemistry", percent: 91.4, letter: "A-", weeks: [8, 9, 11, 10, 10, 11], work: [
            // Guess my grade: a new test, hidden until it's guessed (GradeGame.swift).
            w("Unit 4 test", 1, nil, 100, "Tests", stats: GradeStats(min: 48, max: 99, mean: DemoGradeGame.mean), guessing: GradeGuessing(key: DemoGradeGame.key, questions: [])),
            w("Lab: Reaction rates", 4, 27, 30, "Labs"), w("Unit 3 test", 8, 88, 100, "Tests"),
            w("Stoichiometry practice", 11, 15, 15, "Homework"), w("Lab: Titration", 18, 26, 30, "Labs"),
        ]),
        ClassGrade(name: "US History", percent: 88.0, letter: "B+", weeks: [10, 9, 9, 8, 9, 9], work: [
            w("Primary source analysis", 2, 17, 20, "Classwork"), w("Chapter 9 quiz", 7, 21, 25, "Quizzes"),
            w("Reconstruction DBQ", 13, 41, 50, "Writing"),
        ]),
        ClassGrade(name: "Algebra II", percent: 79.5, letter: "C+", weeks: [10, 9, 8, 7, 8, 7], work: [
            w("Problem Set 4.2", 1, nil, 20, "Homework", missing: true), w("Quiz 4A", 5, 14, 20, "Quizzes"),
            w("Problem Set 4.1", 8, 17, 20, "Homework"), w("Unit 3 test", 14, 71, 100, "Tests"),
        ]),
        ClassGrade(name: "PE", percent: 100, letter: "A+", weeks: [12, 12, 12, 12, 12, 12], work: [
            w("Mile run", 3, 10, 10, "Activity"), w("Dress out: week 12", 5, 5, 5, "Participation"),
        ]),
    ]

    static let periods = [
        Period(number: "1", name: "Spanish II", start: "7:45", end: "8:35", room: "108", done: true),
        Period(number: "2", name: "Algebra II", start: "8:41", end: "9:31", room: "220", done: true),
        Period(number: "3", name: "US History", start: "9:37", end: "10:27", room: "131", done: true),
        Period(number: "", name: "Lunch", start: "10:27", end: "10:52", done: true),
        Period(number: "4", name: "Chemistry", start: "10:52", end: "11:40", room: "214", next: true, due: 1),
        Period(number: "5", name: "English 11", start: "11:46", end: "12:34", room: "305"),
        Period(number: "6", name: "PE", start: "12:40", end: "1:30", room: "Gym"),
    ]

    /// Monday to Friday of this made-up week: weekday letter, date, A/B day.
    static let week: [(String, String, String)] = [("M", "23", "A"), ("T", "24", "B"), ("W", "25", "A"), ("T", "26", "B"), ("F", "27", "–")]
    static let today = 3

    /// Shaped like /api/announcements', newest first. Their links go nowhere
    /// real: Open does nothing on sample data.
    static let announcements = [
        APIAnnouncement(id: "demo-a1", class: "Spanish II", author: "Made-up Teacher", date: "Today",
                        text: "Quiz on the chapter 7 vocab is moved to Friday. Study the list on page 214, and bring a pencil.", fresh: true,
                        attachments: [.init(kind: "pdf", title: "Chapter 7 vocab list.pdf")]),
        APIAnnouncement(id: "demo-a2", class: "Chemistry", author: "Made-up Teacher", date: "Yesterday",
                        text: "Reminder: goggles every lab day. If you lost yours, there are spares in the back, but you'll need to bring a new pair by next week.\n\nAlso, the lab report template is up in the Labs folder.",
                        attachments: [.init(kind: "doc", title: "Lab report template"), .init(kind: "link", title: "Lab safety rules")],
                        scan: .init(at: Date.now.addingTimeInterval(-80000).ISO8601Format(), kept: 1,
                                    steps: [.init(title: "Bring new goggles", due: Date.now.addingTimeInterval(5 * 86400).ISO8601Format(), outcome: "kept")])),
        APIAnnouncement(id: "demo-a3", class: "US History", author: "Made-up Teacher", date: "Mon",
                        text: "No class on Thursday: we're at the assembly in the gym. Sit with your class."),
    ]
}

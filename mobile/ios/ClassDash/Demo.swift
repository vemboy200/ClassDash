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

    static let dueToday = [
        Assignment(title: "Lab report: reaction rates", className: "Chemistry", service: .canvas, due: "11:59 PM"),
        Assignment(title: "Chapter 7 vocab quiz", className: "Spanish II", service: .classroom, due: "3:00 PM"),
        Assignment(title: "Video: causes of WWI", className: "US History", service: .edpuzzle, due: "11:59 PM"),
    ]
    static let missing = [
        Assignment(title: "Essay outline", className: "English 11", service: .canvas, due: "2 days late", missing: true),
    ]
    static let tomorrow = [
        Assignment(title: "Worksheet 4.3", className: "Algebra II", service: .classroom, due: "8:00 AM"),
        Assignment(title: "Read pages 112–130", className: "English 11", service: .canvas, due: "11:59 PM"),
    ]

    static let grades = [
        ClassGrade(name: "Spanish II", percent: 96.1, letter: "A", weeks: [9, 10, 10, 11, 11, 12]),
        ClassGrade(name: "English 11", percent: 94.2, letter: "A", weeks: [11, 10, 11, 11, 12, 11]),
        ClassGrade(name: "Chemistry", percent: 91.4, letter: "A-", weeks: [8, 9, 11, 10, 10, 11]),
        ClassGrade(name: "US History", percent: 88.0, letter: "B+", weeks: [10, 9, 9, 8, 9, 9]),
        ClassGrade(name: "Algebra II", percent: 79.5, letter: "C+", weeks: [10, 9, 8, 7, 8, 7]),
        ClassGrade(name: "PE", percent: 100, letter: "A+", weeks: [12, 12, 12, 12, 12, 12]),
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
}

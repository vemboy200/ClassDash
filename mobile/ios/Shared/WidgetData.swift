// What the Home Screen and Lock Screen widgets show (ClassLive/Widgets.swift),
// saved by the app at every sync (ClassDash/WidgetFeed.swift) where the
// widget extension can read it. The widgets never reach the computer
// themselves: they draw the phone's last copy, like the app does offline.
//
// The schedule widget reads the DayPlan the Live Activity already uses
// (ClassDay.swift, PlanStore); this has the rest: the work due, the grades
// and the announcements, cut down to what a widget has room for.

import Foundation

struct WidgetData: Codable {
    /// When the app last synced with the computer (or picked sample data).
    var at: Date
    var demo = false

    struct Work: Codable, Hashable {
        var title: String
        var className: String?
        /// The day it's due, at midnight on this phone's clock, so the
        /// widget can say "today" or "tomorrow" as the days pass without a sync.
        var day: Date?
        /// The time it's due, when the teacher set one.
        var time: Date?
        var missing = false
        /// The teacher gave no due date; ClassDash counts it as due tomorrow.
        var noDueDate = false

        /// Days from `now` until it's due: 0 today, 1 tomorrow, negative overdue.
        func days(from now: Date) -> Int? {
            guard let day else { return nil }
            let cal = Calendar.current
            return cal.dateComponents([.day], from: cal.startOfDay(for: now), to: cal.startOfDay(for: day)).day
        }
    }
    /// Missing work first, then what's due soonest.
    var due: [Work] = []

    struct Grade: Codable, Hashable {
        var className: String
        var letter: String
        var percent: Double?
    }
    var grades: [Grade] = []

    struct Post: Codable, Hashable {
        var className: String
        var text: String
        var author: String?
        /// As the computer wrote it ("Today", "Mon", a date).
        var date: String?
        /// Brought by the computer's last check.
        var fresh = false
    }
    /// Newest first.
    var posts: [Post] = []

    /// Sample data's day, since the real one is in PlanStore.
    var plan: DayPlan?
    /// Today's A/B day label from the computer, if it has one.
    var dayLabel: String?

    /// Settings → Grades on the phone, which the widgets can't read
    /// themselves: guess a letter (with a *) where only a percent came, and
    /// each letter's color ("A": "#1f9d55"), nil while Color letter grades is
    /// off. Optional, so a copy saved before these existed still reads.
    var guessLetters: Bool?
    var letterColors: [String: String]?
}

/// The widgets' copy in the App Group folder, next to the DayPlan.
enum WidgetStore {
    static var file: URL? {
        FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: PlanStore.group)?.appendingPathComponent("widgets.json")
    }

    static func save(_ data: WidgetData) {
        guard var url = file, let json = try? JSONEncoder().encode(data) else { return }
        // Readable after the first unlock, like the DayPlan: the Lock Screen
        // widgets draw before the phone is unlocked again.
        try? json.write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try? url.setResourceValues(values)
    }

    static func load() -> WidgetData? {
        guard let url = file, let json = try? Data(contentsOf: url) else { return nil }
        return try? JSONDecoder().decode(WidgetData.self, from: json)
    }

    static func remove() {
        guard let url = file else { return }
        try? FileManager.default.removeItem(at: url)
    }
}

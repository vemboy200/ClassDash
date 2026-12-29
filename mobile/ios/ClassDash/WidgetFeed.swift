// Hands the widgets (ClassLive/Widgets.swift) what they show: after every
// sync, on picking sample data, and cleared on unpairing. Then asks iOS to
// redraw them, which it does on its own schedule. An Apple Watch gets the same
// copy (WatchLink.swift).

import Foundation
import WidgetKit

@MainActor
enum WidgetFeed {
    /// After a sync with the computer.
    static func synced(_ s: Snapshot) {
        let cal = Calendar.current
        let today = cal.startOfDay(for: s.at)
        let shown = { (a: APIAssignment) in !a.tagged("hidden") && !a.tagged("done") }
        let work = { (a: APIAssignment, missing: Bool) -> WidgetData.Work in
            let day = a.daysUntilDue.flatMap { cal.date(byAdding: .day, value: $0, to: today) }
            let time = a.noDueDate == true ? nil : a.due.flatMap(ISO.date)
            return .init(title: a.title ?? "Untitled", className: a.class, day: day, time: time, missing: missing, noDueDate: a.noDueDate == true)
        }
        var seen = Set<String>()
        var due: [WidgetData.Work] = []
        for a in s.overdue where shown(a) && seen.insert(a.id).inserted { due.append(work(a, true)) }
        for a in s.dueSoon where shown(a) && seen.insert(a.id).inserted { due.append(work(a, false)) }
        // The student's own reminders due by tomorrow, as on Today.
        for a in s.reminders ?? [] where shown(a) && (a.daysUntilDue ?? 99) <= 1 && seen.insert(a.id).inserted {
            due.append(work(a, (a.daysUntilDue ?? 0) < 0))
        }
        let grades = (s.grades.classes ?? []).filter { $0.superseded != true }.compactMap { c -> WidgetData.Grade? in
            guard let name = c.class, !name.isEmpty else { return nil }
            return .init(className: name, letter: c.grade?.description ?? "", percent: c.percent)
        }
        var data = WidgetData(at: s.at)
        data.due = sorted(due)
        data.grades = grades
        data.posts = posts(s.announcements ?? [])
        data.dayLabel = s.schedule.today?.schoolDay == true ? s.schedule.today?.label?.description : nil
        look(&data)
        WidgetStore.save(data)
        WatchLink.shared.send()
        WidgetCenter.shared.reloadAllTimelines()
    }

    /// On picking sample data: the same made-up school as the app's.
    static func demo(_ store: Store) {
        let cal = Calendar.current
        let today = cal.startOfDay(for: .now)
        let work = { (a: APIAssignment, missing: Bool) -> WidgetData.Work in
            .init(title: a.title ?? "Untitled", className: a.class, day: a.daysUntilDue.flatMap { cal.date(byAdding: .day, value: $0, to: today) },
                  time: a.noDueDate == true ? nil : a.due.flatMap(ISO.date), missing: missing, noDueDate: a.noDueDate == true)
        }
        var data = WidgetData(at: .now, demo: true)
        data.due = sorted(store.demoMissing.map { work($0, true) } + store.demoDueSoon.map { work($0, false) })
        // The class with a test to guess keeps its grade to itself, as a real one does.
        let hidden = Set(SampleSchool.shared.classes.filter { $0.work.contains { $0.toGuess == true } }.map(\.name))
        data.grades = Demo.grades.map { hidden.contains($0.name) ? .init(className: $0.name, letter: "", percent: nil) : .init(className: $0.name, letter: $0.letter, percent: $0.percent) }
        data.posts = posts(Demo.announcements)
        data.plan = LiveDay.samplePlan()
        data.dayLabel = SampleSchool.shared.firstDay
        look(&data)
        WidgetStore.save(data)
        WatchLink.shared.send()
        WidgetCenter.shared.reloadAllTimelines()
    }

    /// Settings → Grades (GradeCards.swift GradeLook), as the Grades tab has them.
    private static func look(_ data: inout WidgetData) {
        let d = UserDefaults.standard
        data.guessLetters = d.object(forKey: GradeLook.guessKey) as? Bool ?? true
        data.letterColors = d.bool(forKey: GradeLook.colorsKey)
            ? Dictionary(uniqueKeysWithValues: GradeLook.letters.map { ($0, d.string(forKey: GradeLook.colorKey($0)) ?? GradeLook.defaults[$0]!) })
            : nil
    }

    /// After a change in Settings → Grades: the saved copy gets it, and the
    /// Grades widgets redraw.
    static func lookChanged() {
        guard var data = WidgetStore.load() else { return }
        look(&data)
        WidgetStore.save(data)
        WatchLink.shared.send()
        WidgetCenter.shared.reloadTimelines(ofKind: "grades")
    }

    /// On unpairing: the widgets say to open the app.
    static func clear() {
        WidgetStore.remove()
        WatchLink.shared.send()
        WidgetCenter.shared.reloadAllTimelines()
    }

    /// Missing work first (the longest missing first), then by due date and time.
    private static func sorted(_ due: [WidgetData.Work]) -> [WidgetData.Work] {
        let key = { (w: WidgetData.Work) in (w.missing ? 0 : 1, w.day ?? .distantFuture, w.time ?? .distantFuture) }
        return Array(due.sorted { key($0) < key($1) }.prefix(16))
    }

    private static func posts(_ list: [APIAnnouncement]) -> [WidgetData.Post] {
        list.prefix(12).compactMap { a in
            // The whole text, as the Posts tab shows it: the computer's title
            // is only the text's first line, so leading with it cut posts short.
            let words = (a.text?.isEmpty == false ? a.text : a.title) ?? ""
            let text = words.split(whereSeparator: \.isWhitespace).joined(separator: " ")
            guard !text.isEmpty else { return nil }
            return .init(className: a.class, text: String(text.prefix(400)), author: a.author, date: a.date, fresh: a.fresh == true)
        }
    }
}

// Hands the widgets (ClassLive/Widgets.swift) what they show: after every
// sync, on picking sample data, and cleared on unpairing. Then asks iOS to
// redraw them, which it does on its own schedule.

import Foundation
import WidgetKit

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
        WidgetStore.save(data)
        WidgetCenter.shared.reloadAllTimelines()
    }

    /// On picking sample data: the same made-up school as the app's.
    @MainActor static func demo(_ store: Store) {
        let cal = Calendar.current
        let today = cal.startOfDay(for: .now)
        let work = { (a: APIAssignment, missing: Bool) -> WidgetData.Work in
            .init(title: a.title ?? "Untitled", className: a.class, day: a.daysUntilDue.flatMap { cal.date(byAdding: .day, value: $0, to: today) },
                  time: a.noDueDate == true ? nil : a.due.flatMap(ISO.date), missing: missing, noDueDate: a.noDueDate == true)
        }
        var data = WidgetData(at: .now, demo: true)
        data.due = sorted(store.demoMissing.map { work($0, true) } + store.demoDueSoon.map { work($0, false) } + Demo.tomorrow.map { work($0, false) })
        data.grades = Demo.grades.map { .init(className: $0.name, letter: $0.letter, percent: $0.percent) }
        data.posts = posts(Demo.announcements)
        data.plan = LiveDay.samplePlan()
        data.dayLabel = "B"
        WidgetStore.save(data)
        WidgetCenter.shared.reloadAllTimelines()
    }

    /// On unpairing: the widgets say to open the app.
    static func clear() {
        WidgetStore.remove()
        WidgetCenter.shared.reloadAllTimelines()
    }

    /// Missing work first (the longest missing first), then by due date and time.
    private static func sorted(_ due: [WidgetData.Work]) -> [WidgetData.Work] {
        let key = { (w: WidgetData.Work) in (w.missing ? 0 : 1, w.day ?? .distantFuture, w.time ?? .distantFuture) }
        return Array(due.sorted { key($0) < key($1) }.prefix(16))
    }

    private static func posts(_ list: [APIAnnouncement]) -> [WidgetData.Post] {
        list.prefix(6).compactMap { a in
            let words = (a.title?.isEmpty == false ? a.title : a.text) ?? ""
            let text = words.split(whereSeparator: \.isWhitespace).joined(separator: " ")
            guard !text.isEmpty else { return nil }
            return .init(className: a.class, text: String(text.prefix(200)), author: a.author, date: a.date, fresh: a.fresh == true)
        }
    }
}

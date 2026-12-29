// What the iPhone's widgets (ClassLive/Widgets.swift), the watch app (Watch)
// and the watch's complications (WatchFaces) all work out from the saved copy
// (WidgetData and DayPlan): where the school day is, what's late, how a due
// date reads, and when a widget's picture changes.

import SwiftUI
import WidgetKit

// MARK: - The timeline

struct SchoolEntry: TimelineEntry {
    let date: Date
    let data: WidgetData?
    let plan: DayPlan?
}

struct SchoolProvider: TimelineProvider {
    func placeholder(in context: Context) -> SchoolEntry { .sample(.now) }

    func getSnapshot(in context: Context, completion: @escaping (SchoolEntry) -> Void) {
        completion(context.isPreview ? .sample(.now) : Self.entry(at: .now))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<SchoolEntry>) -> Void) {
        let now = Date.now
        let first = Self.entry(at: now)
        let cal = Calendar.current
        var times: Set<Date> = [cal.startOfDay(for: now.addingTimeInterval(86400))]
        for (date, classes) in first.plan?.days ?? [:] {
            for c in classes {
                for hm in [c.start, c.end] {
                    if let at = DayPlan.moment(date, hm), at > now, at < now.addingTimeInterval(2 * 86400) { times.insert(at) }
                }
            }
        }
        let later = times.sorted().prefix(40).map { SchoolEntry(date: $0, data: first.data, plan: first.plan) }
        completion(Timeline(entries: [first] + later, policy: .atEnd))
    }

    static func entry(at date: Date) -> SchoolEntry {
        let data = WidgetStore.load()
        // No copy means not paired (or unpaired since): no old classes either.
        return SchoolEntry(date: date, data: data, plan: data.flatMap { $0.plan ?? PlanStore.load() })
    }
}

extension SchoolEntry {
    /// The widget gallery's preview: the app's made-up school.
    static func sample(_ now: Date) -> SchoolEntry {
        let school = SampleSchool.shared
        let work = { (w: SampleSchool.Dated, missing: Bool) in
            WidgetData.Work(title: w.work.title, className: w.work.class, day: Calendar.current.startOfDay(for: w.due), missing: missing, noDueDate: w.undated)
        }
        var d = WidgetData(at: now, demo: true)
        d.due = school.overdue(now: now).reversed().map { work($0, true) } + school.dueSoon(now: now).map { work($0, false) }
        d.grades = school.classes.map { .init(className: $0.name, letter: $0.letter, percent: $0.percent) }
        d.posts = school.announcements.map {
            .init(className: $0.class, text: $0.text.split(whereSeparator: \.isWhitespace).joined(separator: " "),
                  date: SampleSchool.postDate($0.daysAgo, now: now), fresh: $0.fresh == true)
        }
        d.plan = DayPlan.sample(now: now)
        d.dayLabel = school.firstDay
        return SchoolEntry(date: now, data: d, plan: d.plan)
    }
}

// MARK: - Where the day is

/// Where the day is at the entry's time: the date shown, its classes, and
/// which one is on (or next).
struct DayNow {
    var date: String
    var classes: [(entry: DayPlan.Entry, start: Date, end: Date)]
    var current: Int?
    /// Today, or the next day with classes once today's are over.
    var isToday: Bool

    init?(_ plan: DayPlan?, at now: Date) {
        guard let plan else { return nil }
        let today = DayPlan.key(now)
        let timed = { (date: String) in
            (plan.days[date] ?? []).compactMap { e -> (entry: DayPlan.Entry, start: Date, end: Date)? in
                guard let s = DayPlan.moment(date, e.start), let f = DayPlan.moment(date, e.end), s < f else { return nil }
                return (e, s, f)
            }.sorted { $0.start < $1.start }
        }
        if let i = timed(today).firstIndex(where: { now < $0.end }) {
            date = today; classes = timed(today); current = i; isToday = true
        } else if let next = plan.days.keys.filter({ $0 > today }).sorted().first(where: { !timed($0).isEmpty }) {
            date = next; classes = timed(next); current = 0; isToday = false
        } else if !timed(today).isEmpty {
            date = today; classes = timed(today); current = nil; isToday = true
        } else {
            return nil
        }
    }

    /// "Mon", or "1/11" when it's further off: for a round complication.
    var shortName: String {
        guard let d = DayPlan.moment(date, "12:00") else { return "" }
        return d.timeIntervalSinceNow < 6 * 86400 ? d.formatted(.dateTime.weekday(.abbreviated)) : d.formatted(.dateTime.month(.defaultDigits).day())
    }

    var dayName: String {
        if isToday { return "Today" }
        guard let d = DayPlan.moment(date, "12:00") else { return "Next" }
        if Calendar.current.isDateInTomorrow(d) { return "Tomorrow" }
        // A weekday alone would read as this week's: after a break it's the date.
        return d.timeIntervalSinceNow < 6 * 86400 ? d.formatted(.dateTime.weekday(.wide)) : d.formatted(.dateTime.month(.abbreviated).day())
    }
}

func clock(_ d: Date) -> String { d.formatted(date: .omitted, time: .shortened) }
func periodName(_ e: DayPlan.Entry) -> String { e.period.map { "P\($0)" } ?? "·" }

// MARK: - Work and badges

/// "today", "tomorrow", "Fri", or "2 days late", from the day it's due.
func dueText(_ w: WidgetData.Work, at now: Date) -> String {
    if w.noDueDate { return "no date" }
    guard let days = w.days(from: now) else { return w.missing ? "missing" : "" }
    switch days {
    case ..<(-1): return "\(-days) days late"
    case -1: return w.missing ? "1 day late" : "yesterday"
    case 0:
        if let t = w.time, t > now { return t.formatted(date: .omitted, time: .shortened) }
        return "today"
    case 1: return "tomorrow"
    case 2...6: return w.day.map { $0.formatted(.dateTime.weekday(.abbreviated)) } ?? "in \(days) days"
    default: return w.day.map { $0.formatted(.dateTime.month(.abbreviated).day()) } ?? "in \(days) days"
    }
}

/// Late work: marked missing, or a due day that has passed since the sync.
func isLate(_ w: WidgetData.Work, at now: Date) -> Bool { w.missing || (w.days(from: now) ?? 0) < 0 }

/// A small badge in a stepped frame: a period number, a letter grade, "NEW".
struct PixelBadge: View {
    let text: String
    var fill = Theme.new
    var ink = Theme.onnew

    var body: some View {
        Text(text).font(.system(size: 11, weight: .heavy)).foregroundStyle(ink).lineLimit(1).fixedSize()
            .padding(.horizontal, 6).padding(.vertical, 1)
            .pixelFrame(Corner.pill, edge: fill, fill: fill)
    }
}

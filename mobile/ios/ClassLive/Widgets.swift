// The Home Screen and Lock Screen widgets: what's due, today's classes, the
// grades and the latest announcements. They draw the copy the app saved at
// its last sync (Shared/WidgetData.swift and the Live Activity's DayPlan),
// so they never reach the computer themselves and work offline.
//
// iOS decides when a widget redraws. The app asks it to after every sync;
// on top of that each timeline has an entry at every bell and at midnight,
// so "now" and "next", and "today" and "tomorrow", move on by themselves.
//
// A tap opens the app on the matching tab (classdash://grades and so on).
// Grades are marked privacy sensitive, so iOS can blank them on a locked
// phone (StandBy, for example).

import AppIntents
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
        let today = Calendar.current.startOfDay(for: now)
        let day = { (n: Int) in Calendar.current.date(byAdding: .day, value: n, to: today) }
        var d = WidgetData(at: now, demo: true)
        d.due = [
            .init(title: "Essay outline", className: "English 11", day: day(-2), missing: true),
            .init(title: "Lab report: reaction rates", className: "Chemistry", day: day(0)),
            .init(title: "Chapter 7 vocab quiz", className: "Spanish II", day: day(0)),
            .init(title: "Video: causes of WWI", className: "US History", day: day(0)),
            .init(title: "Worksheet 4.3", className: "Algebra II", day: day(1)),
        ]
        d.grades = [("Spanish II", "A", 96.1), ("English 11", "A", 94.2), ("Chemistry", "A-", 91.4),
                    ("US History", "B+", 88.0), ("Algebra II", "C+", 79.5), ("PE", "A+", 100)]
            .map { .init(className: $0.0, letter: $0.1, percent: $0.2) }
        d.posts = [
            .init(className: "Spanish II", text: "Quiz on the chapter 7 vocab is moved to Friday. Study the list on page 214, and bring a pencil.", date: "Today", fresh: true),
            .init(className: "Chemistry", text: "Reminder: goggles every lab day. If you lost yours, there are spares in the back.", date: "Yesterday"),
            .init(className: "US History", text: "No class on Thursday: we're at the assembly in the gym.", date: "Mon"),
        ]
        d.plan = DayPlan.sample(now: now)
        d.dayLabel = "B"
        return SchoolEntry(date: now, data: d, plan: d.plan)
    }
}

// MARK: - Pieces

/// The icon and name along the top, in the accent, like the app's headings.
struct WidgetHeader: View {
    let icon: String
    let title: String
    var trailing: String? = nil

    var body: some View {
        HStack(spacing: 5) {
            // 16pt: the 32px icons land on whole device pixels at 3x.
            Image(icon).renderingMode(.template).interpolation(.none).resizable().frame(width: 16, height: 16)
            Text(title.uppercased()).font(.system(size: 11, weight: .heavy)).tracking(0.6).lineLimit(1)
            Spacer(minLength: 4)
            if let trailing {
                Text(trailing).font(.system(size: 11, weight: .heavy)).foregroundStyle(Theme.dim).lineLimit(1)
            }
        }
        .foregroundStyle(Theme.new)
        .widgetAccentable()
    }
}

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

/// Shown until the phone is paired (or after it's unpaired).
struct NotPaired: View {
    let icon: String
    let title: String
    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            WidgetHeader(icon: icon, title: title)
            Spacer(minLength: 0)
            Text("Open ClassDash to pair it with your computer.").font(.system(size: 13)).foregroundStyle(Theme.dim)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }
}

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

extension WidgetFamily {
    /// The Lock Screen's: drawn by the system in its own colours, no background.
    var isAccessory: Bool { self == .accessoryInline || self == .accessoryCircular || self == .accessoryRectangular }
    /// iOS 27's extra large size on iPhone, as tall as two large ones.
    var isTall: Bool {
        if #available(iOS 27, *) { return self == .systemExtraLargePortrait }
        return false
    }
    /// Large or taller: room for the synced line and more rows.
    var isBig: Bool { self == .systemLarge || isTall }
}

/// The sizes a widget offers, plus the tall extra large one where iOS has it.
func withTall(_ families: [WidgetFamily]) -> [WidgetFamily] {
    if #available(iOS 27, *) { return families + [.systemExtraLargePortrait] }
    return families
}

/// Nobody has more than 10 classes, so the class and grade lists are cut
/// there, and the room a big widget has left goes to bigger rows and the
/// gaps between them rather than to rows nobody has.
let maxClasses = 10

/// Rows top to bottom, with the height left over spread into the gaps (up
/// to `maxGap`), so 6 classes fill a large widget instead of its top half.
/// Asked for its own size (ViewThatFits), it gives the tight one.
struct SpreadRows: Layout {
    var minGap: CGFloat = 4
    var maxGap: CGFloat = 18

    private func heights(_ subviews: Subviews, width: CGFloat?) -> [CGFloat] {
        subviews.map { $0.sizeThatFits(.init(width: width, height: nil)).height }
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let tight = heights(subviews, width: proposal.width).reduce(0, +) + minGap * CGFloat(max(subviews.count - 1, 0))
        // Asked how tall it wants to be (nil or unlimited, as stacks and
        // ViewThatFits ask): the tight height, never the whole offer.
        // Its own width (asked with nil): the widest row's, whole names and
        // all, so ViewThatFits can tell when names would be cut.
        let width = proposal.width ?? subviews.map { $0.sizeThatFits(.unspecified).width }.max() ?? 0
        guard let offered = proposal.height, offered.isFinite else { return CGSize(width: width, height: tight) }
        return CGSize(width: width, height: max(tight, offered))
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        let h = heights(subviews, width: bounds.width)
        let gaps = CGFloat(max(subviews.count - 1, 1))
        let gap = min(max((bounds.height - h.reduce(0, +)) / gaps, minGap), maxGap)
        var y = bounds.minY
        for (i, v) in subviews.enumerated() {
            v.place(at: CGPoint(x: bounds.minX, y: y), proposal: .init(width: bounds.width, height: h[i]))
            y += h[i] + gap
        }
    }
}

/// Posts top to bottom while they fit: each at its own height, the one that
/// reaches the bottom squeezed into the room left (its text cut short), and
/// any after that, or one without room for a line of text, left out.
struct FillPosts: Layout {
    var spacing: CGFloat = 8
    /// The least a post is shown at: its class line and one line of text.
    var least: CGFloat = 30

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let width = proposal.width ?? 300
        if let h = proposal.height, h.isFinite { return CGSize(width: width, height: h) }
        let all = subviews.map { $0.sizeThatFits(.init(width: width, height: nil)).height }
        return CGSize(width: width, height: all.reduce(0, +) + spacing * CGFloat(max(all.count - 1, 0)))
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var y = bounds.minY
        var full = false
        for v in subviews {
            let room = bounds.maxY - y
            let h = v.sizeThatFits(.init(width: bounds.width, height: nil)).height
            if full || room < min(h, least) {
                // Out of sight, past the widget's edge.
                full = true
                v.place(at: CGPoint(x: bounds.minX, y: bounds.maxY + 2000), proposal: .zero)
                continue
            }
            let height = min(h, room)
            v.place(at: CGPoint(x: bounds.minX, y: y), proposal: .init(width: bounds.width, height: height))
            y += height + spacing
            if h > room { full = true }
        }
    }
}

/// The background every home screen widget gets: the app's card colour.
extension View {
    func schoolBackground() -> some View { containerBackground(Theme.card, for: .widget) }
}

// MARK: - Due soon

struct DueWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "due", provider: SchoolProvider()) { DueView(entry: $0) }
            .configurationDisplayName("Due soon")
            .description("What's due next, with missing work first.")
            .supportedFamilies(withTall([.systemSmall, .systemMedium, .systemLarge, .accessoryRectangular, .accessoryCircular, .accessoryInline]))
    }
}

struct DueView: View {
    let entry: SchoolEntry
    @Environment(\.widgetFamily) private var family

    var body: some View {
        content
            .containerBackground(for: .widget) { family.isAccessory ? Color.clear : Theme.card }
            .widgetURL(URL(string: "classdash://today"))
    }

    @ViewBuilder private var content: some View {
        if let data = entry.data {
            let now = entry.date
            let late = data.due.filter { isLate($0, at: now) }
            let soon = data.due.filter { !isLate($0, at: now) }
            switch family {
            case .accessoryInline:
                Text(late.isEmpty ? "\(soon.count) due soon" : "\(soon.count) due · \(late.count) late")
            case .accessoryCircular:
                ZStack {
                    AccessoryWidgetBackground()
                    VStack(spacing: -2) {
                        Text("\(soon.count)").font(.system(size: 22, weight: .heavy))
                        Text("DUE").font(.system(size: 9, weight: .heavy))
                    }
                }
            case .accessoryRectangular:
                VStack(alignment: .leading, spacing: 1) {
                    Text(late.isEmpty ? "\(soon.count) DUE SOON" : "\(soon.count) DUE · \(late.count) LATE").font(.system(size: 12, weight: .heavy)).widgetAccentable()
                    ForEach(Array(data.due.prefix(2).enumerated()), id: \.offset) { _, w in
                        Text(w.title).font(.system(size: 13)).lineLimit(1)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            case .systemSmall:
                VStack(alignment: .leading, spacing: 4) {
                    WidgetHeader(icon: "dashboard", title: "Due")
                    HStack(alignment: .firstTextBaseline, spacing: 4) {
                        Text("\(soon.count)").font(.system(size: 34, weight: .heavy)).foregroundStyle(Theme.text)
                        if !late.isEmpty { Text("+\(late.count) late").font(.system(size: 12, weight: .heavy)).foregroundStyle(Theme.hot) }
                    }
                    Spacer(minLength: 0)
                    ForEach(Array(data.due.prefix(2).enumerated()), id: \.offset) { _, w in
                        Text(w.title).font(.system(size: 12, weight: .semibold)).lineLimit(1)
                            .foregroundStyle(isLate(w, at: now) ? Theme.hot : Theme.text)
                    }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            default:
                let rows = family.isTall ? 16 : family == .systemLarge ? 8 : 3
                VStack(alignment: .leading, spacing: family.isBig ? 7 : 5) {
                    WidgetHeader(icon: "dashboard", title: "Due soon", trailing: late.isEmpty ? "\(soon.count)" : "\(soon.count) · \(late.count) LATE")
                    if data.due.isEmpty {
                        Spacer(minLength: 0)
                        Text("Nothing due soon.").font(.system(size: 14)).foregroundStyle(Theme.dim)
                    }
                    ForEach(Array(data.due.prefix(rows).enumerated()), id: \.offset) { _, w in DueRow(work: w, now: now) }
                    Spacer(minLength: 0)
                    if family.isBig { SyncedLine(data: data) }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            }
        } else {
            switch family {
            case .accessoryInline: Text("ClassDash: not paired")
            case .accessoryCircular, .accessoryRectangular:
                Text("Open ClassDash").font(.system(size: 12, weight: .semibold))
            default: NotPaired(icon: "dashboard", title: "Due soon")
            }
        }
    }
}

struct DueRow: View {
    let work: WidgetData.Work
    let now: Date
    var body: some View {
        let late = isLate(work, at: now)
        HStack(alignment: .firstTextBaseline, spacing: 6) {
            VStack(alignment: .leading, spacing: 0) {
                Text(work.title).font(.system(size: 13, weight: .semibold)).foregroundStyle(Theme.text).lineLimit(1)
                if let c = work.className, !c.isEmpty { Text(c).font(.system(size: 11)).foregroundStyle(Theme.dim).lineLimit(1) }
            }
            Spacer(minLength: 4)
            Text(late && work.missing ? "MISSING" : dueText(work, at: now))
                .font(.system(size: 11, weight: .heavy)).foregroundStyle(late ? Theme.hot : Theme.dim).lineLimit(1).fixedSize()
        }
    }
}

/// "Synced 5 min ago" at the bottom of the large ones, or that it's sample data.
struct SyncedLine: View {
    let data: WidgetData
    var body: some View {
        Group {
            // A clock time rather than "5 min ago": the widget is only
            // redrawn now and then, and a time stays true in between.
            if data.demo { Text("Sample data") }
            else if Calendar.current.isDateInToday(data.at) { Text("Synced at \(clock(data.at))") }
            else { Text("Synced \(data.at.formatted(.dateTime.weekday(.abbreviated))) \(clock(data.at))") }
        }
        .font(.system(size: 10, weight: .semibold)).foregroundStyle(Theme.dim).lineLimit(1)
    }
}

// MARK: - Classes

struct ClassesWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "classes", provider: SchoolProvider()) { ClassesView(entry: $0) }
            .configurationDisplayName("Classes")
            .description("The class you're in and what's next, from the bell times on your computer.")
            .supportedFamilies(withTall([.systemSmall, .systemMedium, .systemLarge, .accessoryRectangular, .accessoryInline]))
    }
}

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

    var dayName: String {
        if isToday { return "Today" }
        guard let d = DayPlan.moment(date, "12:00") else { return "Next" }
        return Calendar.current.isDateInTomorrow(d) ? "Tomorrow" : d.formatted(.dateTime.weekday(.wide))
    }
}

func clock(_ d: Date) -> String { d.formatted(date: .omitted, time: .shortened) }
func periodName(_ e: DayPlan.Entry) -> String { e.period.map { "P\($0)" } ?? "·" }

struct ClassesView: View {
    let entry: SchoolEntry
    @Environment(\.widgetFamily) private var family

    var body: some View {
        content
            .containerBackground(for: .widget) { family.isAccessory ? Color.clear : Theme.card }
            .widgetURL(URL(string: "classdash://schedule"))
    }

    @ViewBuilder private var content: some View {
        let now = entry.date
        let label = entry.data?.dayLabel.map { "\($0) DAY" }
        if entry.data == nil {
            switch family {
            case .accessoryInline: Text("ClassDash: not paired")
            case .accessoryRectangular: Text("Open ClassDash").font(.system(size: 12, weight: .semibold))
            default: NotPaired(icon: "schedule", title: "Classes")
            }
        } else if let day = DayNow(entry.plan, at: now) {
            let cur = day.current.map { day.classes[$0] }
            let inClass = cur.map { day.isToday && now >= $0.start } ?? false
            switch family {
            case .accessoryInline:
                if let cur { Text(inClass ? "\(cur.entry.name) until \(clock(cur.end))" : "\(cur.entry.name) at \(clock(cur.start))") }
                else { Text("Classes are over") }
            case .accessoryRectangular:
                VStack(alignment: .leading, spacing: 1) {
                    if let cur {
                        Text(inClass ? "NOW · \(periodName(cur.entry))" : day.isToday ? "NEXT · \(periodName(cur.entry))" : "\(day.dayName.uppercased()) · \(periodName(cur.entry))")
                            .font(.system(size: 12, weight: .heavy)).widgetAccentable()
                        Text(cur.entry.name).font(.system(size: 15, weight: .semibold)).lineLimit(1)
                        Text(inClass ? "until \(clock(cur.end))" : "at \(clock(cur.start))").font(.system(size: 12)).lineLimit(1)
                    } else {
                        Text("CLASSES").font(.system(size: 12, weight: .heavy)).widgetAccentable()
                        Text("Over for today").font(.system(size: 14, weight: .semibold))
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            case .systemSmall:
                VStack(alignment: .leading, spacing: 3) {
                    WidgetHeader(icon: "schedule", title: day.isToday ? (label ?? "Today") : day.dayName)
                    Spacer(minLength: 0)
                    if let cur, let i = day.current {
                        Text(inClass ? "NOW" : "NEXT").font(.system(size: 11, weight: .heavy)).foregroundStyle(Theme.dim)
                        Text(cur.entry.name).font(.system(size: 18, weight: .bold)).foregroundStyle(Theme.text).lineLimit(2).minimumScaleFactor(0.8)
                        Text(inClass ? "until \(clock(cur.end))" : "at \(clock(cur.start))").font(.system(size: 12, weight: .semibold)).foregroundStyle(Theme.new)
                        if i + 1 < day.classes.count {
                            Text("Then \(day.classes[i + 1].entry.name)").font(.system(size: 11)).foregroundStyle(Theme.dim).lineLimit(1).padding(.top, 2)
                        }
                    } else {
                        Text("Classes are over for today.").font(.system(size: 13)).foregroundStyle(Theme.dim)
                    }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            case .systemMedium:
                // From the class on now: as many as fit.
                let from = day.current ?? day.classes.count
                let shown = Array(day.classes.enumerated()).dropFirst(from).prefix(4)
                VStack(alignment: .leading, spacing: 5) {
                    WidgetHeader(icon: "schedule", title: day.isToday ? "Classes today" : "Classes \(day.dayName.lowercased())", trailing: label)
                    if shown.isEmpty { Spacer(minLength: 0); Text("Classes are over for today.").font(.system(size: 13)).foregroundStyle(Theme.dim) }
                    ForEach(Array(shown), id: \.offset) { i, c in
                        ClassRow(entry: c.entry, start: c.start, now: i == day.current && inClass)
                    }
                    Spacer(minLength: 0)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            default:
                VStack(alignment: .leading, spacing: family.isTall ? 12 : 8) {
                    WidgetHeader(icon: "schedule", title: day.isToday ? "Classes today" : "Classes \(day.dayName.lowercased())", trailing: label)
                    // The most that fits: bigger rows with two things due
                    // on the tall one, down to one line each for 10 classes.
                    ViewThatFits(in: .vertical) {
                        if family.isTall {
                            classList(day, now: now, inClass: inClass, big: true, dues: 2)
                            classList(day, now: now, inClass: inClass, big: true, dues: 1)
                        }
                        classList(day, now: now, inClass: inClass, big: false, dues: 1)
                        classList(day, now: now, inClass: inClass, big: false, dues: 0)
                    }
                    .frame(maxHeight: .infinity, alignment: .top)
                    if let data = entry.data { SyncedLine(data: data) }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            }
        } else {
            switch family {
            case .accessoryInline: Text("No classes")
            case .accessoryRectangular:
                VStack(alignment: .leading) {
                    Text("CLASSES").font(.system(size: 12, weight: .heavy)).widgetAccentable()
                    Text("No bell times").font(.system(size: 14, weight: .semibold))
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            default:
                VStack(alignment: .leading, spacing: 6) {
                    WidgetHeader(icon: "schedule", title: "Classes")
                    Spacer(minLength: 0)
                    Text("No classes with bell times. Add them on your computer: Settings → Schedule → Bell times.")
                        .font(.system(size: 12)).foregroundStyle(Theme.dim)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            }
        }
    }

    /// The day's classes (up to 10) for the large and tall sizes.
    private func classList(_ day: DayNow, now: Date, inClass: Bool, big: Bool, dues: Int) -> some View {
        SpreadRows(minGap: big ? 8 : 5, maxGap: big ? 56 : 30) {
            ForEach(Array(day.classes.prefix(maxClasses).enumerated()), id: \.offset) { i, c in
                ClassRow(entry: c.entry, start: c.start, end: c.end, now: i == day.current && inClass,
                         done: day.isToday && now >= c.end, dues: dues, big: big)
            }
        }
    }
}

struct ClassRow: View {
    let entry: DayPlan.Entry
    let start: Date
    var end: Date? = nil
    var now = false
    var done = false
    /// How many things due in it to list under the name.
    var dues = 0
    /// The tall widget's: bigger, with the bell it ends at.
    var big = false

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            Group {
                if now { PixelBadge(text: periodName(entry)) }
                else { Text(periodName(entry)).font(.system(size: big ? 13 : 11, weight: .heavy, design: .monospaced)).foregroundStyle(Theme.dim).frame(minWidth: big ? 28 : 24) }
            }
            VStack(alignment: .leading, spacing: big ? 1 : 0) {
                Text(entry.name).font(.system(size: big ? 16 : 13, weight: now ? .bold : .semibold)).foregroundStyle(Theme.text).lineLimit(1)
                if !done {
                    ForEach(Array(entry.due.prefix(dues).enumerated()), id: \.offset) { _, d in
                        Text("Due: \(d.title)").font(.system(size: big ? 12 : 11)).foregroundStyle((d.days ?? 1) <= 0 ? Theme.hot : Theme.dim).lineLimit(1)
                    }
                }
            }
            Spacer(minLength: 4)
            VStack(alignment: .trailing, spacing: 1) {
                Text(clock(start)).font(.system(size: big ? 13 : 11, weight: .semibold)).foregroundStyle(Theme.dim).monospacedDigit()
                if big, let end {
                    Text("to \(clock(end))").font(.system(size: 11)).foregroundStyle(Theme.dim).monospacedDigit()
                }
            }
        }
        .opacity(done ? 0.45 : 1)
    }
}

// MARK: - Grades

/// What each class's grade shows as, picked per widget (Edit Widget).
enum GradeShow: String, AppEnum {
    case letter, number, both

    static let typeDisplayRepresentation: TypeDisplayRepresentation = "Grade"
    static let caseDisplayRepresentations: [GradeShow: DisplayRepresentation] = [
        .letter: "Letter", .number: "Number", .both: "Letter and number",
    ]
}

struct GradesIntent: WidgetConfigurationIntent {
    static let title: LocalizedStringResource = "Grades"
    static let description = IntentDescription("Your grade in each class.")

    @Parameter(title: "Show", default: .letter)
    var show: GradeShow
}

struct GradesEntry: TimelineEntry {
    let date: Date
    let data: WidgetData?
    let show: GradeShow
}

/// Grades only change at a sync, and the app redraws the widgets then.
struct GradesProvider: AppIntentTimelineProvider {
    func placeholder(in context: Context) -> GradesEntry { .init(date: .now, data: SchoolEntry.sample(.now).data, show: .letter) }

    func snapshot(for config: GradesIntent, in context: Context) async -> GradesEntry {
        .init(date: .now, data: context.isPreview ? SchoolEntry.sample(.now).data : WidgetStore.load(), show: config.show)
    }

    func timeline(for config: GradesIntent, in context: Context) async -> Timeline<GradesEntry> {
        Timeline(entries: [.init(date: .now, data: WidgetStore.load(), show: config.show)], policy: .never)
    }
}

struct GradesWidget: Widget {
    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: "grades", intent: GradesIntent.self, provider: GradesProvider()) { GradesWidgetView(entry: $0) }
            .configurationDisplayName("Grades")
            .description("Your grade in each class: the letter, the number or both.")
            .supportedFamilies(withTall([.systemSmall, .systemMedium, .systemLarge]))
    }
}

struct GradesWidgetView: View {
    let entry: GradesEntry
    @Environment(\.widgetFamily) private var family

    var body: some View {
        Group {
            if let data = entry.data {
                let grades = Array(data.grades.prefix(maxClasses))
                VStack(alignment: .leading, spacing: family.isTall ? 12 : family.isBig ? 8 : 5) {
                    WidgetHeader(icon: "grades", title: "Grades")
                    if grades.isEmpty {
                        Spacer(minLength: 0)
                        Text("No grades yet.").font(.system(size: 13)).foregroundStyle(Theme.dim)
                    } else if family == .systemMedium {
                        // Two columns, up to five in each, as big as fits: 6
                        // classes get bars and bigger text, 10 the plain rows.
                        // Checked across too, so long class names (AP Language
                        // and Composition) aren't cut to a few letters: then one
                        // list across the whole widget, or as a last resort the
                        // two columns cut short.
                        ViewThatFits(in: [.horizontal, .vertical]) {
                            columns(grades, big: true, bars: true)
                            columns(grades, big: false, bars: true)
                            columns(grades, big: true, bars: false)
                            columns(grades, big: false, bars: false)
                            list(grades, big: false, bars: true)
                            if grades.count <= 6 { list(grades, big: false, bars: false) }
                            else { columns(grades, big: false, bars: false) }
                        }
                        .frame(maxHeight: .infinity, alignment: .top)
                    } else if family == .systemSmall {
                        ViewThatFits(in: .vertical) {
                            list(Array(grades.prefix(5)), big: false, bars: false)
                            list(Array(grades.prefix(4)), big: false, bars: false)
                        }
                        .frame(maxHeight: .infinity, alignment: .top)
                    } else {
                        // Each with a bar for its percent, where there's room.
                        ViewThatFits(in: .vertical) {
                            if family.isTall { list(grades, big: true, bars: true) }
                            list(grades, big: false, bars: true)
                            list(grades, big: false, bars: false)
                        }
                        .frame(maxHeight: .infinity, alignment: .top)
                    }
                    if family.isBig { SyncedLine(data: data) }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            } else {
                NotPaired(icon: "grades", title: "Grades")
            }
        }
        .schoolBackground()
        .widgetURL(URL(string: "classdash://grades"))
    }

    private func list(_ grades: [WidgetData.Grade], big: Bool, bars: Bool) -> some View {
        SpreadRows(minGap: big ? 8 : 5, maxGap: big ? 56 : 30) {
            ForEach(Array(grades.enumerated()), id: \.offset) { _, g in GradeRow(grade: g, show: entry.show, bar: bars, big: big, guess: entry.data?.guessLetters ?? true, colors: entry.data?.letterColors) }
        }
    }

    private func columns(_ grades: [WidgetData.Grade], big: Bool, bars: Bool) -> some View {
        let half = (grades.count + 1) / 2
        let column = { (part: ArraySlice<WidgetData.Grade>) in
            SpreadRows(minGap: 3, maxGap: 24) { ForEach(Array(part.enumerated()), id: \.offset) { _, g in GradeRow(grade: g, show: entry.show, bar: bars, big: big, guess: entry.data?.guessLetters ?? true, colors: entry.data?.letterColors) } }
        }
        return HStack(alignment: .top, spacing: 16) {
            column(grades.prefix(half))
            column(grades.dropFirst(half))
        }
    }
}

struct GradeRow: View {
    let grade: WidgetData.Grade
    var show = GradeShow.letter
    /// A bar under it for the percent (when the school gives one).
    var bar = false
    var big = false
    /// Settings → Grades in the app (WidgetData.guessLetters, letterColors).
    var guess = true
    var colors: [String: String]? = nil

    var body: some View {
        VStack(alignment: .leading, spacing: big ? 5 : 3) {
            line
            if bar, let p = grade.percent {
                // Square ends and whole points, like the app's pixel bars.
                GeometryReader { g in
                    ZStack(alignment: .leading) {
                        Rectangle().fill(Theme.line)
                        Rectangle().fill(barColor).frame(width: (g.size.width * min(max(p, 0), 100) / 100).rounded())
                    }
                }
                .frame(height: big ? 6 : 4)
                .privacySensitive()
            } else if bar {
                // A letter only: the bar's room kept, so the rows line up.
                Color.clear.frame(height: big ? 6 : 4)
            }
        }
    }

    @ViewBuilder private var line: some View {
        // The school's letter, or one guessed from the percent with a *,
        // like the Grades tab (GradeLetter).
        let letter = grade.letter.isEmpty ? (guess ? guessed.map { $0 + "*" } : nil) : grade.letter
        let number = grade.percent.map { $0.formatted(.number.precision(.fractionLength(0...1))) + "%" }
        // As the school gives it (79.5%, not rounded to 80% next to a C+).
        // What the setting asks for, or whatever there is: a teacher who
        // only gives letters (or only numbers) still shows a grade.
        let main = show == .number ? (number ?? letter) : (letter ?? number)
        let extra = show == .both && letter != nil ? number : nil
        HStack(alignment: .firstTextBaseline, spacing: 6) {
            Text(grade.className).font(.system(size: big ? 16 : 13, weight: .semibold)).foregroundStyle(Theme.text).lineLimit(1).minimumScaleFactor(0.85)
            Spacer(minLength: 4)
            Group {
                if let extra {
                    Text(extra).font(.system(size: big ? 14 : 12, weight: .semibold)).foregroundStyle(Theme.dim).monospacedDigit().lineLimit(1).fixedSize()
                }
                Text(main ?? "–").font(.system(size: big ? 16 : 13, weight: .heavy)).foregroundStyle(letterColor).monospacedDigit()
                    .lineLimit(1).fixedSize().frame(minWidth: 22, alignment: .trailing)
            }
            .privacySensitive()
        }
    }

    /// A letter for a percent alone, on the plain scale, as GradeLook.guess.
    private var guessed: String? {
        grade.percent.map { $0 >= 90 ? "A" : $0 >= 80 ? "B" : $0 >= 70 ? "C" : $0 >= 60 ? "D" : "F" }
    }

    /// As the Grades tab colors letters (GradeLetter): each letter's own
    /// color when Color letter grades is on (A+ and A− take A's), otherwise
    /// red for a C, D or F. A percent alone goes by its guessed letter.
    private var letterColor: Color {
        let l = (grade.letter.isEmpty ? guessed ?? "" : grade.letter).trimmingCharacters(in: .whitespaces).uppercased()
        if let colors, let base = l.first.map(String.init), let hex = colors[base], let c = Self.color(hex) { return c }
        return l.hasPrefix("C") || l.hasPrefix("D") || l.hasPrefix("F") ? Theme.hot : Theme.text
    }

    /// The bar: the letter's color, but the accent rather than black for
    /// an A or B while letters aren't colored.
    private var barColor: Color {
        let c = letterColor
        return colors == nil && c == Theme.text ? Theme.new : c
    }

    /// "#rrggbb", the way the app keeps the letter colors.
    private static func color(_ hex: String) -> Color? {
        let h = hex.hasPrefix("#") ? String(hex.dropFirst()) : hex
        guard h.count == 6, let n = Int(h, radix: 16) else { return nil }
        return Color(red: Double((n >> 16) & 255) / 255, green: Double((n >> 8) & 255) / 255, blue: Double(n & 255) / 255)
    }
}

// MARK: - Announcements

struct AnnouncementsWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "announcements", provider: SchoolProvider()) { PostsView(entry: $0) }
            .configurationDisplayName("Announcements")
            .description("The latest posts from your teachers on Google Classroom.")
            .supportedFamilies(withTall([.systemMedium, .systemLarge]))
    }
}

struct PostsView: View {
    let entry: SchoolEntry
    @Environment(\.widgetFamily) private var family

    var body: some View {
        Group {
            if let data = entry.data {
                let fresh = data.posts.filter(\.fresh).count
                VStack(alignment: .leading, spacing: family.isBig ? 10 : 6) {
                    WidgetHeader(icon: "tab-announcements", title: "Announcements", trailing: fresh > 0 ? "\(fresh) NEW" : nil)
                    if data.posts.isEmpty {
                        Spacer(minLength: 0)
                        Text("No announcements.").font(.system(size: 13)).foregroundStyle(Theme.dim)
                        Spacer(minLength: 0)
                    } else {
                        // Posts differ in length, so as many as fit: each
                        // as long as it is (up to a few lines), the last
                        // one cut to the room left.
                        FillPosts(spacing: family.isBig ? 10 : 6) {
                            ForEach(Array(data.posts.enumerated()), id: \.offset) { _, p in
                                VStack(alignment: .leading, spacing: 1) {
                                    HStack(spacing: 5) {
                                        Text(p.className).font(.system(size: 12, weight: .heavy)).foregroundStyle(Theme.text).lineLimit(1)
                                        if p.fresh { PixelBadge(text: "NEW") }
                                        Spacer(minLength: 4)
                                        if let d = p.date { Text(d).font(.system(size: 11)).foregroundStyle(Theme.dim).lineLimit(1) }
                                    }
                                    Text(p.text).font(.system(size: 12)).foregroundStyle(Theme.text)
                                        .lineLimit(family.isTall ? 8 : family == .systemLarge ? 5 : 3)
                                }
                            }
                        }
                        .frame(maxHeight: .infinity, alignment: .top)
                    }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            } else {
                NotPaired(icon: "tab-announcements", title: "Announcements")
            }
        }
        .schoolBackground()
        .widgetURL(URL(string: "classdash://announcements"))
    }
}

// MARK: - Previews

#Preview("Due", as: .systemMedium) { DueWidget() } timeline: { SchoolEntry.sample(.now) }
#Preview("Classes", as: .systemLarge) { ClassesWidget() } timeline: { SchoolEntry.sample(.now) }
#Preview("Grades", as: .systemMedium) { GradesWidget() } timeline: { GradesEntry(date: .now, data: SchoolEntry.sample(.now).data, show: .both) }
#Preview("Announcements", as: .systemLarge) { AnnouncementsWidget() } timeline: { SchoolEntry.sample(.now) }

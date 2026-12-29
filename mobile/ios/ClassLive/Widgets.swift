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

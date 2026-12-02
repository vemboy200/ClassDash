// Draws the school day's Live Activity (Shared/ClassDay.swift): the class
// you're in with a countdown to the bell and a bar, the work due in it, and
// what's next. The countdown and the bar move on their own; the class
// changes when the app or the computer updates it.

import ActivityKit
import SwiftUI
import WidgetKit

@main
struct ClassLiveBundle: WidgetBundle {
    var body: some Widget { ClassDayLive() }
}

/// The state with the names filled in: from the state when the app started
/// it, otherwise from the plan saved at the last sync, otherwise "Period 3".
struct Shown {
    var title: String
    var next: String?
    var due: [DayPlan.Due]

    init(_ date: String, _ s: ClassDayAttributes.ContentState) {
        let plan = (s.name == nil) ? PlanStore.load() : nil
        let entry = plan?.entry(on: date, period: s.period)
        title = s.name ?? entry?.name ?? s.period.map { "Period \($0)" } ?? "Class"
        if s.nextStart != nil {
            next = s.nextName ?? plan?.entry(on: date, period: s.nextPeriod)?.name ?? s.nextPeriod.map { "Period \($0)" } ?? "Next class"
        }
        due = s.due ?? entry?.due ?? []
    }
}

func dueWord(_ days: Int?) -> String {
    switch days {
    case nil: return ""
    case let d? where d < 0: return "overdue"
    case 0: return "today"
    case 1: return "tomorrow"
    case let d?: return "in \(d) days"
    }
}

/// Counting down to the bell (or to the start, while waiting).
struct Countdown: View {
    let s: ClassDayAttributes.ContentState
    var body: some View {
        let to = s.inClass ? s.end : s.start
        Text(timerInterval: min(Date.now, to)...to, countsDown: true)
            .monospacedDigit()
    }
}

struct ClassDayLive: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: ClassDayAttributes.self) { context in
            LockScreen(date: context.attributes.date, s: context.state)
        } dynamicIsland: { context in
            let s = context.state
            let shown = Shown(context.attributes.date, s)
            return DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    HStack(spacing: 6) {
                        Image("schedule").renderingMode(.template).interpolation(.none).resizable().frame(width: 20, height: 20)
                            .foregroundStyle(Theme.new)
                        if let p = s.period { Text("P\(p)").font(.system(size: 13, weight: .heavy)).foregroundStyle(Theme.new) }
                    }
                }
                DynamicIslandExpandedRegion(.trailing) {
                    Countdown(s: s).font(.system(size: 17, weight: .heavy)).frame(maxWidth: 70, alignment: .trailing)
                }
                DynamicIslandExpandedRegion(.center) {
                    Text(s.inClass ? shown.title : "Next: \(shown.title)").font(.system(size: 15, weight: .semibold)).lineLimit(1)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    VStack(alignment: .leading, spacing: 6) {
                        if s.inClass { ProgressView(timerInterval: s.start...s.end, countsDown: false) { EmptyView() } currentValueLabel: { EmptyView() }.tint(Theme.new) }
                        if let d = shown.due.first {
                            Text("Due \(dueWord(d.days)): \(d.title)").font(.system(size: 12)).lineLimit(1)
                        } else if let n = shown.next, s.inClass {
                            Text("Then \(n)").font(.system(size: 12)).foregroundStyle(.secondary).lineLimit(1)
                        }
                    }
                    .padding(.horizontal, 8)
                }
            } compactLeading: {
                HStack(spacing: 3) {
                    Image("schedule").renderingMode(.template).interpolation(.none).resizable().frame(width: 16, height: 16)
                    if let p = s.period { Text("\(p)").font(.system(size: 13, weight: .heavy)) }
                }
                .foregroundStyle(Theme.new)
            } compactTrailing: {
                Countdown(s: s).font(.system(size: 13, weight: .heavy)).frame(maxWidth: 46)
            } minimal: {
                Image("schedule").renderingMode(.template).interpolation(.none).resizable().frame(width: 16, height: 16)
                    .foregroundStyle(Theme.new)
            }
        }
    }
}

/// The page's colours as fixed values: on the Lock Screen, the phone's
/// light/dark colours didn't follow its look (light text on a white card),
/// so the card picks them itself from the Lock Screen's appearance.
struct Palette {
    let card, text, dim, accent, hot: Color
    init(_ scheme: ColorScheme) {
        let dark = scheme == .dark
        card = Color(uiColor: UIColor(hex: dark ? 0x1c1c1e : 0xffffff))
        text = Color(uiColor: UIColor(hex: dark ? 0xe8eaed : 0x1a1c1e))
        dim = Color(uiColor: UIColor(hex: dark ? 0x9aa0a6 : 0x6b7280))
        accent = Color(uiColor: UIColor(hex: dark ? 0x00ffff : 0x0004ff))
        hot = Color(uiColor: UIColor(hex: dark ? 0xff6b6b : 0xd40000))
    }
}

struct LockScreen: View {
    let date: String
    let s: ClassDayAttributes.ContentState
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        let shown = Shown(date, s)
        let c = Palette(scheme)
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .firstTextBaseline) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(s.inClass ? (s.period.map { "PERIOD \($0)" } ?? "NOW") : "NEXT UP")
                        .font(.system(size: 11, weight: .heavy)).foregroundStyle(c.accent)
                    Text(shown.title).font(.system(size: 18, weight: .bold)).foregroundStyle(c.text).lineLimit(1)
                }
                Spacer()
                VStack(alignment: .trailing, spacing: 2) {
                    Text(s.inClass ? "BELL IN" : "STARTS IN").font(.system(size: 11, weight: .heavy)).foregroundStyle(c.dim)
                    Countdown(s: s).font(.system(size: 22, weight: .heavy)).foregroundStyle(c.text)
                        .multilineTextAlignment(.trailing).frame(maxWidth: 110, alignment: .trailing)
                }
            }
            if s.inClass {
                ProgressView(timerInterval: s.start...s.end, countsDown: false) { EmptyView() } currentValueLabel: { EmptyView() }
                    .tint(c.accent)
            }
            ForEach(Array(shown.due.prefix(2).enumerated()), id: \.offset) { _, d in
                HStack(spacing: 6) {
                    Text(d.days.map { $0 < 0 } == true ? "MISSING" : "DUE").font(.system(size: 10, weight: .heavy))
                        .foregroundStyle(d.days.map { $0 <= 0 } == true ? c.hot : c.dim)
                    Text(d.title).font(.system(size: 13)).foregroundStyle(c.text).lineLimit(1)
                    Spacer(minLength: 4)
                    Text(dueWord(d.days)).font(.system(size: 12)).foregroundStyle(c.dim)
                }
            }
            if let n = shown.next, let at = s.nextStart, s.inClass {
                Text("Then \(n) at \(at.formatted(date: .omitted, time: .shortened))").font(.system(size: 12)).foregroundStyle(c.dim).lineLimit(1)
            }
        }
        .padding(16)
        .activityBackgroundTint(c.card)
        .activitySystemActionForegroundColor(c.text)
    }
}

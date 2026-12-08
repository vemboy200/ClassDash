// Draws the school day's Live Activity (Shared/ClassDay.swift): the class
// you're in with a countdown to the bell and a bar, the work due in it, and
// what's next. The countdown and the bar move on their own; the class
// changes when the app or the computer updates it.
//
// If the bell's update doesn't come (the computer off or offline, the relay
// or Apple holding it back), it's out of date two minutes after the bell
// (ContentState.staleDate): rather than a clock stuck at 0:00 it says to
// tap it. Tapping opens the app, which moves it on itself.

// The Home Screen and Lock Screen widgets are in the same extension
// (Widgets.swift), in the bundle below.

import ActivityKit
import SwiftUI
import WidgetKit

@main
struct ClassLiveBundle: WidgetBundle {
    var body: some Widget {
        ClassDayLive()
        // The Home Screen and Lock Screen widgets (Widgets.swift).
        DueWidget()
        ClassesWidget()
        GradesWidget()
        AnnouncementsWidget()
    }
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

/// The clock, or with "add branding" on, the ClassDash icon (without its
/// cyan tile).
struct Mark: View {
    let s: ClassDayAttributes.ContentState
    let size: CGFloat
    var body: some View {
        if s.branded == true {
            Image("brand").interpolation(.none).resizable().frame(width: size, height: size)
        } else {
            Image("schedule").renderingMode(.template).interpolation(.none).resizable().frame(width: size, height: size)
                .foregroundStyle(Theme.new)
        }
    }
}

/// Counting down to the bell (or to the start, while waiting).
/// A timer text fills all the width it's offered, so in the Dynamic Island
/// it gets a fixed width: wider while an hour or more is left (1:05:00),
/// since the view is only redrawn when the activity is updated. The lock
/// screen has room, so it passes no widths and lines the digits up on the
/// right edge under its label instead (a fixed width there moved them off it).
struct Countdown: View {
    let s: ClassDayAttributes.ContentState
    var short: CGFloat? = nil, long: CGFloat? = nil
    var body: some View {
        let to = s.inClass ? s.end : s.start
        // Wider for 1:05:00, or for 100:00 and up when counting in minutes.
        let wide = to.timeIntervalSinceNow >= (s.minutesOnly == true ? 6000 : 3600)
        // In minutes, 92:00 rather than 1:32:00, keeps it as narrow as 59:59.
        // (A live clock can't drop just the seconds: without them iOS
        // writes "1 hour, 32 minutes".)
        Text(timerInterval: min(Date.now, to)...to, countsDown: true, showsHours: s.minutesOnly != true)
            .monospacedDigit().lineLimit(1)
            .frame(width: wide ? long : short, alignment: .trailing)
    }
}

/// What an out-of-date one says, in place of the clock.
struct TapWord: View {
    var body: some View { Text("Tap").foregroundStyle(Theme.hot).lineLimit(1).fixedSize() }
}

let staleWords = "The bell's update didn't arrive. Tap to open ClassDash and catch up."

struct ClassDayLive: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: ClassDayAttributes.self) { context in
            LockScreen(date: context.attributes.date, s: context.state, stale: context.isStale)
        } dynamicIsland: { context in
            let s = context.state
            let shown = Shown(context.attributes.date, s)
            let stale = context.isStale
            return DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    HStack(spacing: 6) {
                        Mark(s: s, size: 20)
                        if let p = s.period { Text("P\(p)").font(.system(size: 13, weight: .heavy)).foregroundStyle(Theme.new) }
                    }
                    .fixedSize()
                    .padding(.leading, 6)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    Group {
                        if stale { TapWord() } else { Countdown(s: s, short: 56, long: 76) }
                    }
                    .font(.system(size: 17, weight: .heavy))
                    .frame(maxWidth: .infinity, alignment: .trailing)
                }
                DynamicIslandExpandedRegion(.center) {
                    Text(s.inClass ? shown.title : "Next: \(shown.title)").font(.system(size: 15, weight: .semibold))
                        .lineLimit(2).multilineTextAlignment(.center).minimumScaleFactor(0.85)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    VStack(alignment: .leading, spacing: 6) {
                        if stale {
                            Text(staleWords).font(.system(size: 12)).foregroundStyle(.secondary).lineLimit(2)
                        } else if s.inClass { ProgressView(timerInterval: s.start...s.end, countsDown: false) { EmptyView() } currentValueLabel: { EmptyView() }.tint(Theme.new) }
                        if let d = shown.due.first {
                            Text(d.days.map { $0 < 0 } == true ? "Overdue: \(d.title)" : "Due \(dueWord(d.days)): \(d.title)").font(.system(size: 12)).lineLimit(1)
                        } else if let n = shown.next, s.inClass {
                            Text("Then \(n)").font(.system(size: 12)).foregroundStyle(.secondary).lineLimit(1)
                        }
                    }
                    .padding(.horizontal, 8)
                }
            } compactLeading: {
                HStack(spacing: 3) {
                    Mark(s: s, size: 16)
                    if let p = s.period { Text("\(p)").font(.system(size: 13, weight: .heavy)).foregroundStyle(Theme.new) }
                }
            } compactTrailing: {
                Group {
                    if stale { TapWord() } else { Countdown(s: s, short: 42, long: 58) }
                }
                .font(.system(size: 13, weight: .heavy))
            } minimal: {
                Mark(s: s, size: 16)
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
    var stale = false
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        let shown = Shown(date, s)
        let c = Palette(scheme)
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .top) {
                if s.branded == true {
                    Image("brand").interpolation(.none).resizable().frame(width: 30, height: 30)
                }
                VStack(alignment: .leading, spacing: 2) {
                    let label = stale ? "OUT OF DATE" : s.inClass ? (s.period.map { "PERIOD \($0)" } ?? "NOW") : "NEXT UP"
                    Text(s.branded == true ? "CLASSDASH - \(label)" : label)
                        .font(.system(size: 11, weight: .heavy)).foregroundStyle(stale ? c.hot : c.accent)
                    Text(shown.title).font(.system(size: 18, weight: .bold)).foregroundStyle(c.text).lineLimit(2).minimumScaleFactor(0.85)
                }
                Spacer()
                VStack(alignment: .trailing, spacing: 2) {
                    if stale {
                        Text("OPEN TO UPDATE").font(.system(size: 11, weight: .heavy)).foregroundStyle(c.dim)
                        Text("Tap").font(.system(size: 22, weight: .heavy)).foregroundStyle(c.hot)
                    } else {
                        Text(s.inClass ? "BELL IN" : "STARTS IN").font(.system(size: 11, weight: .heavy)).foregroundStyle(c.dim)
                        Countdown(s: s).font(.system(size: 22, weight: .heavy)).foregroundStyle(c.text)
                            .multilineTextAlignment(.trailing).frame(maxWidth: 110, alignment: .trailing)
                    }
                }
            }
            if stale {
                Text(staleWords).font(.system(size: 12)).foregroundStyle(c.dim).lineLimit(2)
            } else if s.inClass {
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
            if let n = shown.next, let at = s.nextStart, s.inClass, !stale {
                Text("Then \(n) at \(at.formatted(date: .omitted, time: .shortened))").font(.system(size: 12)).foregroundStyle(c.dim).lineLimit(1)
            }
        }
        .padding(16)
        // The card paints itself too: on iOS 27 the tint alone left a white
        // card under the dark palette's light text.
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .background(c.card)
        .activityBackgroundTint(c.card)
        .activitySystemActionForegroundColor(c.text)
    }
}

// The Apple Watch complications, also offered in the Smart Stack: the class
// you're in or what's next, and what's due. They draw the copy the watch app
// saved (Watch/PhoneLink.swift), with an entry at every bell and at midnight,
// like the iPhone's Lock Screen widgets (ClassLive/Widgets.swift).
//
// No grades here: a watch face is in view of everyone around you.

import SwiftUI
import WidgetKit

@main
struct Faces: WidgetBundle {
    var body: some Widget {
        ClassFace()
        DueFace()
    }
}

// MARK: - Class

struct ClassFace: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "watch-class", provider: SchoolProvider()) { ClassFaceView(entry: $0) }
            .configurationDisplayName("Class")
            .description("The class you're in and what's next.")
            .supportedFamilies([.accessoryRectangular, .accessoryCircular, .accessoryCorner, .accessoryInline])
    }
}

struct ClassFaceView: View {
    let entry: SchoolEntry
    @Environment(\.widgetFamily) private var family

    var body: some View {
        content
            .containerBackground(Color.black, for: .widget)
            .widgetURL(URL(string: "classdash://now"))
    }

    @ViewBuilder private var content: some View {
        let now = entry.date
        if entry.data == nil {
            Small(family: family, icon: "schedule", line: "Open ClassDash")
        } else if let day = DayNow(entry.plan, at: now), let i = day.current {
            let c = day.classes[i]
            let inClass = day.isToday && now >= c.start
            let when = inClass ? "until \(clock(c.end))" : day.isToday ? "at \(clock(c.start))" : "\(day.dayName) \(clock(c.start))"
            switch family {
            case .accessoryInline:
                Text("\(c.entry.name) \(when)")
            case .accessoryCircular:
                if inClass {
                    // The ring runs down to the bell by itself.
                    ProgressView(timerInterval: c.start...c.end, countsDown: true) { EmptyView() } currentValueLabel: {
                        Text(periodName(c.entry)).font(.system(size: 15, weight: .heavy))
                    }
                    .progressViewStyle(.circular).tint(Theme.new)
                } else {
                    ZStack {
                        AccessoryWidgetBackground()
                        VStack(spacing: -1) {
                            Text(periodName(c.entry)).font(.system(size: 15, weight: .heavy)).widgetAccentable()
                            Text(day.isToday ? clock(c.start) : day.shortName).font(.system(size: 10, weight: .semibold)).minimumScaleFactor(0.6).lineLimit(1)
                        }
                        .padding(3)
                    }
                }
            case .accessoryCorner:
                Text(periodName(c.entry)).font(.system(size: 20, weight: .heavy)).foregroundStyle(Theme.new).widgetAccentable()
                    .widgetLabel("\(c.entry.name) \(when)")
            default:
                VStack(alignment: .leading, spacing: 1) {
                    Text("\(inClass ? "NOW" : day.isToday ? "NEXT" : day.dayName.uppercased()) · \(periodName(c.entry))")
                        .font(.system(size: 12, weight: .heavy)).foregroundStyle(Theme.new).widgetAccentable()
                    Text(c.entry.name).font(.system(size: 16, weight: .semibold)).lineLimit(1).minimumScaleFactor(0.8)
                    if inClass {
                        ProgressView(timerInterval: c.start...c.end, countsDown: false) { EmptyView() } currentValueLabel: { EmptyView() }
                            .tint(Theme.new)
                    }
                    Text(inClass ? "until \(clock(c.end))" : "at \(clock(c.start))").font(.system(size: 12)).foregroundStyle(.secondary).lineLimit(1)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
        } else {
            Small(family: family, icon: "schedule", line: DayNow(entry.plan, at: now) == nil ? "No classes" : "Classes are over")
        }
    }
}

// MARK: - Due

struct DueFace: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "watch-due", provider: SchoolProvider()) { DueFaceView(entry: $0) }
            .configurationDisplayName("Due soon")
            .description("How much is due soon, and what's first.")
            .supportedFamilies([.accessoryRectangular, .accessoryCircular, .accessoryCorner, .accessoryInline])
    }
}

struct DueFaceView: View {
    let entry: SchoolEntry
    @Environment(\.widgetFamily) private var family

    var body: some View {
        content
            .containerBackground(Color.black, for: .widget)
            .widgetURL(URL(string: "classdash://due"))
    }

    @ViewBuilder private var content: some View {
        if let data = entry.data {
            let late = data.due.filter { isLate($0, at: entry.date) }.count
            let soon = data.due.count - late
            let line = late == 0 ? "\(soon) due soon" : "\(soon) due · \(late) late"
            switch family {
            case .accessoryInline: Text(line)
            case .accessoryCircular:
                ZStack {
                    AccessoryWidgetBackground()
                    VStack(spacing: -2) {
                        Text("\(soon)").font(.system(size: 20, weight: .heavy)).widgetAccentable()
                        Text("DUE").font(.system(size: 9, weight: .heavy))
                    }
                }
            case .accessoryCorner:
                Text("\(soon)").font(.system(size: 24, weight: .heavy)).foregroundStyle(Theme.new).widgetAccentable().widgetLabel(line)
            default:
                VStack(alignment: .leading, spacing: 1) {
                    Text(line.uppercased()).font(.system(size: 12, weight: .heavy)).foregroundStyle(Theme.new).widgetAccentable()
                    ForEach(Array(data.due.prefix(2).enumerated()), id: \.offset) { _, w in
                        Text(w.title).font(.system(size: 14)).lineLimit(1)
                    }
                    if data.due.isEmpty { Text("Nothing due").font(.system(size: 14)) }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
        } else {
            Small(family: family, icon: "dashboard", line: "Open ClassDash")
        }
    }
}

/// With nothing to show: the icon where there's no room for words.
struct Small: View {
    let family: WidgetFamily
    let icon: String
    let line: String

    private var picture: some View {
        Image(icon).renderingMode(.template).interpolation(.none).resizable().frame(width: 16, height: 16)
    }

    var body: some View {
        switch family {
        case .accessoryCircular: ZStack { AccessoryWidgetBackground(); picture }.accessibilityLabel(line)
        case .accessoryCorner: picture.widgetLabel(line)
        case .accessoryInline: Text(line)
        default: Text(line).font(.system(size: 14, weight: .semibold)).frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

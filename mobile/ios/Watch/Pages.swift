// The watch app's pages (WatchApp.swift).

import SwiftUI

/// Each page: its rows in a list that scrolls when there are many, with its
/// name beside the clock.
struct WatchPage<Content: View>: View {
    let title: String
    @ViewBuilder let content: Content

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 6) { content }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.leading, 4)
                // Clear of the page dots and the scroll bar.
                .padding(.trailing, 12)
        }
        .navigationTitle { Text(title).foregroundStyle(Theme.new) }
        .containerBackground(Color.black, for: .tabView)
    }
}

private struct Quiet: View {
    let text: String
    init(_ text: String) { self.text = text }
    var body: some View { Text(text).font(.system(size: 14)).foregroundStyle(Theme.dim).padding(.top, 4) }
}

// MARK: - Now

struct NowPage: View {
    let data: WidgetData

    var body: some View {
        WatchPage(title: "Now") {
            // Every second, so the bell moves it on by itself.
            TimelineView(.periodic(from: .now, by: 1)) { context in
                if let day = DayNow(data.plan, at: context.date) { today(day, now: context.date) }
                else if data.plan?.days.isEmpty == false { Quiet("Your next classes come with a sync.") }
                else { Quiet("No classes with bell times.") }
            }
            SyncLine(data: data)
        }
    }

    @ViewBuilder private func today(_ day: DayNow, now: Date) -> some View {
        if let i = day.current {
            let c = day.classes[i]
            let inClass = day.isToday && now >= c.start
            VStack(alignment: .leading, spacing: 5) {
                HStack(spacing: 5) {
                    Text(inClass ? "NOW" : day.isToday ? "NEXT" : day.dayName.uppercased())
                        .font(.system(size: 12, weight: .heavy)).foregroundStyle(Theme.dim)
                    if c.entry.period != nil { PixelBadge(text: periodName(c.entry)) }
                }
                Text(c.entry.name).font(.system(size: 19, weight: .bold)).foregroundStyle(Theme.text).lineLimit(2).minimumScaleFactor(0.8)
                if day.isToday {
                    let bell = inClass ? c.end : c.start
                    HStack(alignment: .firstTextBaseline, spacing: 5) {
                        Text(timerInterval: now...max(now, bell), countsDown: true)
                            .font(.system(size: 26, weight: .heavy, design: .monospaced)).foregroundStyle(Theme.new)
                            .lineLimit(1).minimumScaleFactor(0.6)
                        Text(inClass ? "left" : "to go").font(.system(size: 12, weight: .semibold)).foregroundStyle(Theme.dim)
                    }
                    if inClass { PixelBar(part: now.timeIntervalSince(c.start) / c.end.timeIntervalSince(c.start)) }
                } else {
                    Text("at \(clock(c.start))").font(.system(size: 15, weight: .semibold)).foregroundStyle(Theme.new)
                }
                ForEach(Array(c.entry.due.enumerated()), id: \.offset) { _, d in
                    Text("Due: \(d.title)").font(.system(size: 12)).foregroundStyle((d.days ?? 1) <= 0 ? Theme.hot : Theme.dim).lineLimit(2)
                }
            }
            .pixelCard()
            if i + 1 < day.classes.count {
                let next = day.classes[i + 1]
                Text("Then \(next.entry.name) at \(clock(next.start))").font(.system(size: 13)).foregroundStyle(Theme.dim).lineLimit(2).padding(.horizontal, 4)
            }
        } else {
            Quiet("Classes are over for today.")
        }
    }
}

/// How much of the class is over, in whole cells like the app's bars.
struct PixelBar: View {
    let part: Double
    private let cells = 16

    var body: some View {
        HStack(spacing: 2) {
            ForEach(0..<cells, id: \.self) { i in
                Rectangle().fill(Double(i) < (part * Double(cells)).rounded() ? Theme.new : Theme.line)
            }
        }
        .frame(height: 6)
        .accessibilityHidden(true)
    }
}

/// When the copy is from, and a button for a new one.
struct SyncLine: View {
    let data: WidgetData
    @State private var link = PhoneLink.shared

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Group {
                if let problem = link.problem { Text(problem).foregroundStyle(Theme.hot) }
                if data.demo { Text("Sample data") }
                else if Calendar.current.isDateInToday(data.at) { Text("Synced at \(clock(data.at))") }
                else { Text("Synced \(data.at.formatted(.dateTime.month(.abbreviated).day())), \(clock(data.at))") }
            }
            .font(.system(size: 12, weight: .semibold)).foregroundStyle(Theme.dim)
            Button { link.ask() } label: {
                if link.asking { PixelSpinner(size: 18) } else { Text("Refresh") }
            }
            .buttonStyle(PixelButtonStyle())
            .disabled(link.asking)
        }
        .padding(.top, 6)
        .padding(.horizontal, 4)
        .padding(.bottom, 4)
    }
}

// MARK: - Due

struct DuePage: View {
    let data: WidgetData

    var body: some View {
        WatchPage(title: "Due") {
            if data.due.isEmpty { Quiet("Nothing due soon.") }
            // By the minute, so "today" and "late" stay true.
            TimelineView(.everyMinute) { context in
                VStack(spacing: 6) {
                    ForEach(Array(data.due.enumerated()), id: \.offset) { _, w in
                        let late = isLate(w, at: context.date)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(w.title).font(.system(size: 15, weight: .semibold)).foregroundStyle(Theme.text).lineLimit(3)
                            if let c = w.className, !c.isEmpty { Text(c).font(.system(size: 12)).foregroundStyle(Theme.dim).lineLimit(1) }
                            Text(late && w.missing ? "MISSING" : dueText(w, at: context.date).uppercased())
                                .font(.system(size: 12, weight: .heavy)).foregroundStyle(late ? Theme.hot : Theme.new)
                        }
                        .pixelCard(edge: late ? Theme.hot : Theme.ink, fill: late ? Theme.hotbg : Theme.card)
                    }
                }
            }
        }
    }
}

// MARK: - Classes

struct ClassesPage: View {
    let data: WidgetData

    var body: some View {
        TimelineView(.everyMinute) { context in
            let now = context.date
            let day = DayNow(data.plan, at: now)
            WatchPage(title: day.map { $0.isToday ? "Today" : $0.dayName } ?? "Classes") {
                if let day {
                    if day.isToday, let label = data.dayLabel { PixelBadge(text: "\(label) DAY") }
                    ForEach(Array(day.classes.enumerated()), id: \.offset) { _, c in
                        let on = now >= c.start && now < c.end
                        HStack(alignment: .firstTextBaseline, spacing: 6) {
                            if on { PixelBadge(text: periodName(c.entry)) }
                            else { Text(periodName(c.entry)).font(.system(size: 12, weight: .heavy, design: .monospaced)).foregroundStyle(Theme.dim).frame(minWidth: 26) }
                            Text(c.entry.name).font(.system(size: 14, weight: on ? .bold : .semibold)).foregroundStyle(Theme.text).lineLimit(2)
                            Spacer(minLength: 4)
                            Text(clock(c.start)).font(.system(size: 11, weight: .semibold)).foregroundStyle(Theme.dim).monospacedDigit().fixedSize()
                        }
                        .padding(.vertical, 3)
                        .opacity(now >= c.end ? 0.45 : 1)
                    }
                } else if data.plan?.days.isEmpty == false {
                    Quiet("Your next classes come with a sync.")
                } else {
                    Quiet("No classes with bell times. Add them on your computer: Settings → Schedule → Bell times.")
                }
            }
        }
    }
}

// MARK: - Grades

struct GradesPage: View {
    let data: WidgetData

    var body: some View {
        WatchPage(title: "Grades") {
            if data.grades.isEmpty { Quiet("No grades yet.") }
            ForEach(Array(data.grades.enumerated()), id: \.offset) { _, g in
                GradeRow(grade: g, show: .both, bar: true, guess: data.guessLetters ?? true, colors: data.letterColors).padding(.vertical, 3)
            }
        }
    }
}

// MARK: - Nothing yet

struct EmptyPage: View {
    @State private var link = PhoneLink.shared

    var body: some View {
        ScrollView {
            VStack(spacing: 8) {
                Image("app-icon-pixel").interpolation(.none).resizable().frame(width: 48, height: 48)
                if link.asking { PixelSpinner() }
                else {
                    Text("Open ClassDash on your iPhone to connect it to your computer.")
                        .font(.system(size: 14)).foregroundStyle(Theme.dim).multilineTextAlignment(.center)
                    if let p = link.problem { Text(p).font(.system(size: 12, weight: .semibold)).foregroundStyle(Theme.hot).multilineTextAlignment(.center) }
                    Button("Try again") { link.ask() }.buttonStyle(PixelButtonStyle())
                }
            }
            .padding(.horizontal, 8)
        }
    }
}

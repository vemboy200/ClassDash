// The four tabs: Today, Grades, Schedule, Settings. Each is a navigation
// stack, so the title and toolbar buttons get the system's Liquid Glass and
// the content underneath is drawn in pixels. Each shows the paired
// computer's data, or the made-up sample data (Demo.swift).

import SwiftUI

/// A scrolling page of cards, kept to a readable width on an iPad or an
/// unfolded iPhone Duo. Pulling down syncs.
struct Page<Content: View>: View {
    @Environment(Store.self) private var store
    @ViewBuilder var content: Content

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 8) { content }
                .frame(maxWidth: 640)
                .padding(.horizontal, 16)
                .padding(.bottom, 24)
                .frame(maxWidth: .infinity)
        }
        .background(Theme.bg)
        .refreshable { await store.sync() }
    }
}

// MARK: - Turning API answers into rows

extension Assignment {
    init(_ a: APIAssignment, late: Bool = false) {
        let p = (a.platform ?? "").lowercased()
        let service: Service? = p.contains("canvas") ? .canvas : p.contains("edpuzzle") ? .edpuzzle : p.contains("classroom") ? .classroom : nil
        var due = ""
        if late, let d = a.daysUntilDue, d < 0 {
            due = d == -1 ? "1 day late" : "\(-d) days late"
        } else if let s = a.due, let date = ISO.date(s) {
            due = Calendar.current.isDateInToday(date) ? date.formatted(date: .omitted, time: .shortened)
                : Calendar.current.isDateInTomorrow(date) ? "Tomorrow " + date.formatted(date: .omitted, time: .shortened)
                : date.formatted(.dateTime.weekday(.abbreviated).month(.abbreviated).day())
        } else {
            due = "No due date"
        }
        self.init(title: a.title ?? "Untitled", className: a.class ?? "", service: service, due: due, missing: late)
    }
}

enum ISO {
    static func date(_ s: String) -> Date? {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f.date(from: s) ?? ISO8601DateFormatter().date(from: s)
    }
}

/// "Synced from MacBook · 4 min ago", or what went wrong.
struct SyncLine: View {
    @Environment(Store.self) private var store

    var body: some View {
        HStack(spacing: 6) {
            if store.lastError != nil {
                PixelIcon("warning", size: 16).foregroundStyle(Theme.hot)
                Text(store.lastError ?? "").foregroundStyle(Theme.hot)
            } else if store.isDemo {
                PixelIcon("cloud-ok", size: 16)
                Text("Sample data · nothing here is real")
            } else if let s = store.snapshot, let p = store.pairing {
                PixelIcon("cloud-ok", size: 16)
                Text("Synced from **\(p.name)** · \(s.at.formatted(.relative(presentation: .named)))")
            } else {
                PixelSpinner(size: 16)
                Text("Getting your data…")
            }
        }
        .font(.system(size: 12))
        .foregroundStyle(Theme.dim)
    }
}

struct EmptyCard: View {
    let text: String
    var body: some View {
        Text(text).font(.system(size: 14)).foregroundStyle(Theme.dim).pixelCard()
    }
}

// MARK: - Today

struct TodayView: View {
    @Environment(Store.self) private var store

    var body: some View {
        NavigationStack {
            Page {
                SyncLine()
                if store.isDemo { demo } else { live }
            }
            .navigationTitle("Today")
            .navigationSubtitle(subtitle)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button { Task { await store.sync() } } label: {
                        if store.syncing { PixelSpinner(size: 22) } else { PixelIcon("refresh", size: 22) }
                    }
                    .accessibilityLabel("Sync now")
                    .disabled(store.isDemo)
                }
            }
        }
    }

    private var subtitle: String {
        let day = Date.now.formatted(.dateTime.weekday(.wide))
        if store.isDemo { return Demo.day }
        guard let st = store.snapshot?.status else { return day }
        if st.schoolToday == false { return "\(day) · no school" }
        if let label = st.scheduleToday { return "\(day) · \(label) day" }
        return day
    }

    @ViewBuilder private var live: some View {
        if let s = store.snapshot {
            let overdue = s.overdue.filter { !($0.tags ?? []).contains("hidden") }
            todayClasses(s.schedule)
            SectionTitle(text: "Due soon", count: s.dueSoon.count)
            if s.dueSoon.isEmpty { EmptyCard(text: "Nothing due soon.") }
            ForEach(s.dueSoon) { AssignmentRow(item: Assignment($0)) }
            if !overdue.isEmpty {
                SectionTitle(text: "Missing", count: overdue.count)
                ForEach(overdue) { AssignmentRow(item: Assignment($0, late: true)) }
            }
            if !s.ahead.isEmpty {
                SectionTitle(text: "Coming up", count: s.ahead.count)
                ForEach(s.ahead.prefix(10)) { AssignmentRow(item: Assignment($0)) }
            }
        }
    }

    @ViewBuilder private func todayClasses(_ sched: APISchedule) -> some View {
        if let today = sched.today, today.schoolDay == true, let classes = today.classes, !classes.isEmpty {
            VStack(alignment: .leading, spacing: 4) {
                Text(today.label.map { "TODAY · \($0.description.uppercased()) DAY" } ?? "TODAY").font(.system(size: 11, weight: .semibold)).tracking(0.6).foregroundStyle(Theme.dim)
                ForEach(classes.indices, id: \.self) { i in
                    HStack(spacing: 10) {
                        Text(classes[i].period?.description ?? "·").font(.system(size: 13, weight: .heavy, design: .monospaced)).frame(width: 22)
                        Text(classes[i].class ?? "").font(.system(size: 15, weight: .semibold))
                    }
                }
            }
            .pixelCard(edge: Theme.new)
            .padding(.top, 4)
        }
    }

    @ViewBuilder private var demo: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text("NEXT CLASS · IN 12 MIN").font(.system(size: 11, weight: .semibold)).tracking(0.6).foregroundStyle(Theme.dim)
            HStack {
                Text("Chemistry").font(.system(size: 22, weight: .bold))
                Spacer()
                Text("P4").font(.system(size: 12, weight: .bold)).foregroundStyle(Theme.onnew)
                    .padding(.horizontal, 8).padding(.vertical, 2)
                    .pixelFrame(Corner.pill, fill: Theme.new)
            }
            Text("Room 214 · 10:52–11:40").font(.system(size: 13)).foregroundStyle(Theme.dim)
            PixelProgress(value: 0.7).padding(.top, 6)
        }
        .pixelCard(edge: Theme.new)
        .padding(.top, 4)
        SectionTitle(text: "Due today", count: Demo.dueToday.count)
        ForEach(Demo.dueToday) { AssignmentRow(item: $0) }
        SectionTitle(text: "Missing", count: Demo.missing.count)
        ForEach(Demo.missing) { AssignmentRow(item: $0) }
        SectionTitle(text: "Tomorrow")
        ForEach(Demo.tomorrow) { AssignmentRow(item: $0) }
    }
}

// MARK: - Grades

struct GradesView: View {
    @Environment(Store.self) private var store

    var body: some View {
        NavigationStack {
            Page {
                SyncLine()
                if store.isDemo {
                    ForEach(Demo.grades) { g in row(name: g.name, percent: g.percent, letter: g.letter, weeks: g.weeks) }
                } else if let g = store.snapshot?.grades {
                    let classes = (g.classes ?? []).filter { $0.superseded != true }
                    if classes.isEmpty { EmptyCard(text: "No grades yet. Turn on a grade source in ClassDash on your computer.") }
                    ForEach(classes.indices, id: \.self) { i in
                        let c = classes[i]
                        row(name: c.class ?? "", percent: c.percent, letter: c.grade?.description ?? "", weeks: nil)
                    }
                }
            }
            .navigationTitle("Grades")
            .navigationSubtitle(store.isDemo ? "Semester 1 · from Q" : "")
        }
    }

    private func row(name: String, percent: Double?, letter: String, weeks: [Int]?) -> some View {
        HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                Text(name).font(.system(size: 15, weight: .semibold))
                if let percent { Text(String(format: "%.1f%%", percent)).font(.system(size: 12)).foregroundStyle(Theme.dim) }
            }
            Spacer()
            if let weeks { GradeBars(weeks: weeks) }
            Text(letter)
                .font(.system(size: 17, weight: .heavy, design: .monospaced))
                .foregroundStyle(letter.hasPrefix("D") || letter.hasPrefix("F") || letter.hasPrefix("C") ? Theme.hot : Theme.text)
                .frame(minWidth: 34, alignment: .trailing)
        }
        .pixelCard()
    }
}

// MARK: - Schedule

struct ScheduleView: View {
    @Environment(Store.self) private var store
    @State private var day = Demo.today

    var body: some View {
        NavigationStack {
            Page {
                SyncLine()
                if store.isDemo { demo } else if let s = store.snapshot { live(s) }
            }
            .navigationTitle("Schedule")
        }
    }

    @ViewBuilder private func live(_ s: Snapshot) -> some View {
        if let today = s.schedule.today { dayCard("Today", today) }
        if let next = s.schedule.nextSchoolDay, next.date != s.schedule.today?.date { dayCard("Next school day", next) }
        let spans = s.calendar.upcoming ?? []
        if !spans.isEmpty {
            SectionTitle(text: "Coming up")
            ForEach(spans.indices, id: \.self) { i in
                let sp = spans[i]
                VStack(alignment: .leading, spacing: 2) {
                    Text(sp.label ?? sp.kind ?? "").font(.system(size: 15, weight: .semibold))
                    Text(sp.from == sp.to ? sp.from ?? "" : "\(sp.from ?? "") – \(sp.to ?? "")").font(.system(size: 12)).foregroundStyle(Theme.dim)
                }
                .pixelCard()
            }
        }
    }

    @ViewBuilder private func dayCard(_ title: String, _ d: APISchedule.Day) -> some View {
        SectionTitle(text: d.label.map { "\(title) · \($0) day" } ?? title)
        if d.schoolDay == false {
            EmptyCard(text: "No school")
        } else if let classes = d.classes, !classes.isEmpty {
            ForEach(classes.indices, id: \.self) { i in
                HStack(spacing: 12) {
                    Text(classes[i].period?.description ?? "·").font(.system(size: 15, weight: .heavy, design: .monospaced)).frame(width: 22)
                    Text(classes[i].class ?? "").font(.system(size: 15, weight: .semibold))
                    Spacer()
                }
                .pixelCard()
            }
        } else {
            EmptyCard(text: "No class schedule saved. Set one in ClassDash → Settings → Schedule.")
        }
    }

    @ViewBuilder private var demo: some View {
        HStack(spacing: 6) {
            ForEach(Demo.week.indices, id: \.self) { i in
                let (letter, date, ab) = Demo.week[i]
                let lit = i == day
                Button { day = i } label: {
                    VStack(spacing: 0) {
                        Text(letter).font(.system(size: 11))
                        Text(date).font(.system(size: 16, weight: .bold))
                        Text(ab).font(.system(size: 10, weight: .semibold))
                    }
                    .foregroundStyle(lit ? Theme.onnew : Theme.text)
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 4)
                    .pixelFrame(Corner.medium, fill: lit ? Theme.new : Theme.card)
                }
                .buttonStyle(.plain)
            }
        }
        .padding(.vertical, 4)

        if day == 4 {
            EmptyCard(text: "No school · Thanksgiving break")
        } else {
            ForEach(Demo.periods) { p in
                let showPast = day == Demo.today
                HStack(spacing: 12) {
                    Text(p.number.isEmpty ? "·" : p.number)
                        .font(.system(size: 15, weight: .heavy, design: .monospaced))
                        .frame(width: 22)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(p.name).font(.system(size: 15, weight: .semibold))
                        Text(p.room.isEmpty ? "\(p.start)–\(p.end)" : "\(p.start)–\(p.end) · Room \(p.room)")
                            .font(.system(size: 12)).foregroundStyle(Theme.dim)
                    }
                    Spacer()
                    if p.due > 0 {
                        Rectangle().fill(Theme.hot).frame(width: 8, height: 8)
                        Text("\(p.due) due").font(.system(size: 12)).foregroundStyle(Theme.dim)
                    }
                }
                .pixelCard(edge: showPast && p.next ? Theme.new : Theme.ink)
                .opacity(showPast && p.done ? 0.5 : 1)
            }
        }
    }
}

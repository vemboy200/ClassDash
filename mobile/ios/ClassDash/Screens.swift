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
    @State private var pull = PullToSync()

    var body: some View {
        ScrollView {
            VStack(spacing: 0) {
                // Zero high until a sync holds it open; the ring hangs above it in the pulled-down gap.
                Color.clear
                    .frame(height: pull.holding ? PullToSync.room : 0)
                    .overlay(alignment: .bottom) {
                        PullToSyncMark(state: pull).frame(height: PullToSync.room)
                    }
                VStack(alignment: .leading, spacing: 8) { content }
                    .frame(maxWidth: 640)
                    .padding(.horizontal, 16)
                    .padding(.bottom, 24)
                    .frame(maxWidth: .infinity)
            }
        }
        .background(Theme.bg)
        .pullToSync(pull) {
            // Sample data has nothing to fetch; take long enough to watch the spinner.
            if store.isDemo { try? await Task.sleep(for: .seconds(10)) }
            await store.sync()
            return store.lastError == nil
        }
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
        } else if (a.isReminder && a.reminderDue == nil) || a.noDueDate == true || a.tagged("muted") {
            // Its `due` is the computer's stand-in "tomorrow", not a date anyone set
            // (a muted one has none at all).
            due = "No due date"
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
        VStack(alignment: .leading, spacing: 6) {
            line
            WaitingLine()
        }
        .font(.system(size: 12))
        .foregroundStyle(Theme.dim)
    }

    private var line: some View {
        HStack(spacing: 6) {
            if store.lastError != nil {
                PixelIcon("warning", size: 16).foregroundStyle(Theme.hot)
                Text(store.lastError ?? "").foregroundStyle(Theme.hot)
            } else if store.checking {
                PixelSpinner(size: 16)
                Text("Checking for new work…")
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
    @Environment(\.openURL) private var openURL
    /// The row whose swipe actions are showing.
    @State private var openRow: String?
    @State private var editing: Editing?
    @State private var linking: APIAssignment?
    @State private var deleting: APIAssignment?
    @State private var opened: Opened?
    @State private var deletingWork: APIAssignment?
    @State private var showHidden = false
    /// The store's checking and hasFullCheck, copied here inside withAnimation
    /// so the toolbar's glass morphs between one button and two (and Full
    /// check into Stop) instead of snapping, whatever changed them: a tap, a
    /// sync or the stream.
    @State private var checking = false
    @State private var hasFullCheck = true

    /// The reminder sheet: a new reminder, or one to edit.
    struct Editing: Identifiable { let id = UUID(); let reminder: APIAssignment? }

    var body: some View {
        @Bindable var store = store
        NavigationStack {
            Page {
                SyncLine()
                if store.isDemo { demo } else { live }
            }
            .navigationTitle("Today")
            .subtitle(subtitle)
            .toolbar {
                // Quick check and Full check, as on the computer's page: while one
                // runs, the wheel in Quick check's place and Full check is Stop.
                // Both stay buttons throughout, so an unfolded Duo keeps them
                // together in its side rail. The turning wheel is in the sync line
                // instead: a view that redraws all the time breaks the rail's glass.
                ToolbarItemGroup(placement: .topBarTrailing) {
                    Button { Task { await store.startCheck(full: false) } } label: { PixelIcon("refresh", size: 20) }
                        .disabled(checking)
                        .accessibilityLabel("Quick check")
                        .accessibilityHint("Classroom and Canvas")
                    // With Edpuzzle off a Full check is a Quick one, so it's only
                    // there as Stop while a check runs, like the page's.
                    if hasFullCheck || checking {
                        Button { Task { checking ? await store.stopCheck() : await store.startCheck(full: true) } } label: {
                            if checking { PixelIcon("stop", size: 20).foregroundStyle(Theme.hot) } else { PixelIcon("freshcheck", size: 20) }
                        }
                        .accessibilityLabel(checking ? "Stop checking" : "Full check")
                        .accessibilityHint(checking ? "" : "Edpuzzle too")
                    }
                }
                if #available(iOS 26, *) {
                    ToolbarSpacer(.fixed, placement: .topBarTrailing)
                }
                ToolbarItem(placement: .topBarTrailing) {
                    Button { editing = Editing(reminder: nil) } label: { PixelGlyph(kind: .plus, size: 20) }
                        .accessibilityLabel("New reminder")
                }
            }
        }
        .onAppear { checking = store.checking; hasFullCheck = store.hasFullCheck }
        .onChange(of: store.checking) { _, now in withAnimation(.snappy) { checking = now } }
        .onChange(of: store.hasFullCheck) { _, now in withAnimation(.snappy) { hasFullCheck = now } }
        .sheet(item: $editing) { e in ReminderSheet(existing: e.reminder, classes: knownClasses).environment(store) }
        .sheet(item: $linking) { a in LinkSheet(item: a, candidates: linkable(a)).environment(store) }
        .sheet(item: $opened) { o in InstructionsSheet(opened: o).environment(store) }
        .alert("That didn't work", isPresented: Binding(get: { store.actionError != nil }, set: { if !$0 { store.actionError = nil } })) {
            Button("OK") {}
        } message: { Text(store.actionError ?? "") }
    }

    // MARK: Swipe actions, as on the computer's page

    /// A reminder: Done and Edit to the left, Hide and Delete to the right.
    /// A full swipe right marks it done, a full swipe left asks to delete it.
    private func reminderRow(_ r: APIAssignment) -> some View {
        SwipeRow(id: r.id, open: $openRow,
                 leading: [
                    SwipeAction(title: "Done", glyph: .check, color: Theme.new, ink: Theme.onnew) { Task { await store.act("/api/virtual/done", ["id": r.id]) } },
                    SwipeAction(title: "Edit", glyph: .edit) { editing = Editing(reminder: r) },
                 ],
                 trailing: [
                    SwipeAction(title: "Hide", glyph: .hide) { Task { await store.act("/api/virtual/hide", ["id": r.id]) } },
                    SwipeAction(title: "Delete", glyph: .trash, color: Theme.hot, ink: .white) { deleting = r },
                 ]) {
            AssignmentRow(item: Assignment(r), pending: pending(r))
        }
        // On the row, so the question pops up next to the reminder rather
        // than at the bottom of the page.
        .confirmationDialog("Delete this reminder for good?", isPresented: Binding(get: { deleting?.id == r.id }, set: { if !$0 { deleting = nil } }), titleVisibility: .visible) {
            Button("Delete", role: .destructive) { Task { await store.act("/api/virtual/delete", ["id": r.id]) } }
        } message: { Text("It can't be brought back, unlike Hide.") }
    }

    /// A real assignment. Swipe right for Open and Link (or Unlink); swipe
    /// left for Not urgent, or Hide (Restore once hidden) and Delete on
    /// missing work. A full swipe right opens it on its platform (in the
    /// Canvas or Classroom app when that's installed, Safari otherwise); a tap
    /// shows the instructions, with the same Open at the bottom.
    private func assignmentRow(_ a: APIAssignment, late: Bool = false) -> some View {
        let url = webLink(a)
        let link = a.linked != nil
            ? SwipeAction(title: "Unlink", glyph: .unlink) { Task { await store.act("/api/unlink", ["id": a.id]) } }
            : SwipeAction(title: "Link", glyph: .link) { linking = a }
        // Swipe right: Open and Link. Open stays on the outside, so a full
        // swipe right opens it on its platform.
        var leading = [link]
        // Sample data has no real pages: its Open is there to see, and does nothing.
        if url != nil || store.isDemo {
            let service = Assignment(a).service
            leading.insert(SwipeAction(title: "Open", glyph: .open, color: Theme.new, ink: Theme.onnew) { if let url { openURL.platform(url, service: service) } }, at: 0)
        }
        // Swipe left: putting it away.
        var trailing: [SwipeAction] = []
        if late {
            // Like the page: only closed work, which can't be turned in any more.
            if a.isClosed { trailing.append(SwipeAction(title: "Delete", glyph: .trash, color: Theme.hot, ink: .white) { deletingWork = a }) }
            trailing.append(a.tagged("hidden")
                ? SwipeAction(title: "Restore", glyph: .show) { Task { await store.act("/api/unhide", ["id": a.id]) } }
                : SwipeAction(title: "Hide", glyph: .hide) { Task { await store.act("/api/hide", ["id": a.id]) } })
        }
        // Like the page: Not urgent only for work the teacher gave no due date
        // (never missing work, so it doesn't share the side with Hide).
        if a.tagged("muted") {
            trailing.append(SwipeAction(title: "Urgent", glyph: .urgent) { Task { await store.act("/api/unmute", ["id": a.id]) } })
        } else if a.noDueDate == true && !late {
            trailing.append(SwipeAction(title: "Not urgent", glyph: .snooze) { Task { await store.act("/api/mute", ["id": a.id]) } })
        }
        let item = Assignment(a, late: late)
        return SwipeRow(id: a.id, open: $openRow, leading: leading, trailing: trailing) {
            tappable(item, pending: pending(a)) { opened = Opened(item: item, apiID: a.id, link: url) }
                .opacity(a.tagged("hidden") || a.tagged("muted") ? 0.55 : 1)
        }
        .confirmationDialog("Delete this closed assignment for good?", isPresented: Binding(get: { deletingWork?.id == a.id }, set: { if !$0 { deletingWork = nil } }), titleVisibility: .visible) {
            Button("Delete", role: .destructive) { Task { await store.act("/api/delete", ["id": a.id]) } }
        } message: { Text("It's closed, so it can't be turned in any more. It leaves ClassDash everywhere, with no undo. Hide keeps it, and can be undone.") }
    }

    private func pending(_ a: APIAssignment) -> Bool { !store.isDemo && store.queue.isWaiting(a.id) }

    /// Missing work: what isn't hidden, and the hidden ones behind a button, to restore.
    @ViewBuilder private var missingSection: some View {
        let all = store.missing
        let shown = all.filter { !$0.tagged("hidden") }
        let hidden = all.filter { $0.tagged("hidden") }
        if !all.isEmpty {
            SectionTitle(text: "Missing", count: shown.count)
            if shown.isEmpty { EmptyCard(text: "All hidden.") }
            ForEach(shown) { assignmentRow($0, late: true) }
            if !hidden.isEmpty {
                Button(showHidden ? "Put the hidden ones away" : "Show \(hidden.count) hidden") {
                    withAnimation(.snappy) { showHidden.toggle() }
                }
                .font(.system(size: 13, weight: .semibold))
                .foregroundStyle(Theme.dim)
                .padding(.vertical, 4)
                if showHidden { ForEach(hidden) { assignmentRow($0, late: true) } }
            }
        }
    }

    /// A card a tap opens: the instructions sheet.
    private func tappable(_ item: Assignment, pending: Bool, _ open: @escaping () -> Void) -> some View {
        AssignmentRow(item: item, pending: pending)
            .contentShape(Rectangle())
            .onTapGesture(perform: open)
            .accessibilityAddTraits(.isButton)
            .accessibilityAction(named: "Instructions", open)
    }

    /// Assignments with no due date marked Not urgent: out of due soon, faded,
    /// a swipe away from being urgent again.
    @ViewBuilder private var notUrgentSection: some View {
        let list = store.notUrgent
        if !list.isEmpty {
            SectionTitle(text: "Not urgent", count: list.count)
            ForEach(list) { assignmentRow($0) }
        }
    }

    /// The assignment's page on its platform, when the computer sent one.
    private func webLink(_ a: APIAssignment) -> URL? {
        guard let s = a.link, let url = URL(string: s), ["https", "http"].contains(url.scheme?.lowercased() ?? "") else { return nil }
        return url
    }

    /// Reminders that are neither done nor hidden, soonest first, ones without a date last.
    private var activeReminders: [APIAssignment] {
        store.reminders.filter { !$0.tagged("done") && !$0.tagged("hidden") }
            .sorted { ($0.reminderDue.flatMap(ISO.date) ?? .distantFuture) < ($1.reminderDue.flatMap(ISO.date) ?? .distantFuture) }
    }

    @ViewBuilder private var remindersSection: some View {
        let list = activeReminders
        SectionTitle(text: "Reminders", count: list.count)
        if list.isEmpty { EmptyCard(text: "None. Tap + to write one down.") }
        ForEach(list) { reminderRow($0) }
    }

    private var everything: [APIAssignment] {
        guard let s = store.snapshot else { return [] }
        return s.dueSoon + s.overdue + s.ahead
    }

    /// What an assignment can be linked with: others in its class, not already linked.
    private func linkable(_ a: APIAssignment) -> [APIAssignment] {
        var seen = Set<String>()
        return everything.filter { $0.id != a.id && $0.class == a.class && $0.linked == nil && !$0.isReminder && seen.insert($0.id).inserted }
    }

    private var knownClasses: [String] {
        let fromWork = everything.compactMap(\.class)
        let fromGrades = (store.snapshot?.grades.classes ?? []).compactMap(\.class)
        let demo = store.isDemo ? Demo.grades.map(\.name) : []
        return Array(Set(fromWork + fromGrades + demo)).filter { !$0.isEmpty }.sorted()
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
            todayClasses(s.schedule)
            SectionTitle(text: "Due soon", count: s.dueSoon.count)
            if s.dueSoon.isEmpty { EmptyCard(text: "Nothing due soon.") }
            ForEach(s.dueSoon) { assignmentRow($0) }
            missingSection
            remindersSection
            if !s.ahead.isEmpty {
                SectionTitle(text: "Coming up", count: s.ahead.count)
                ForEach(s.ahead.prefix(10)) { assignmentRow($0) }
            }
            notUrgentSection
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
        SectionTitle(text: "Due soon", count: store.dueSoon.count)
        ForEach(store.dueSoon) { assignmentRow($0) }
        missingSection
        remindersSection
        SectionTitle(text: "Tomorrow")
        ForEach(Demo.tomorrow) { assignmentRow($0) }
        notUrgentSection
    }
}

// MARK: - Grades

struct GradesView: View {
    @Environment(Store.self) private var store
    @State private var open: Set<String> = []

    var body: some View {
        NavigationStack {
            Page {
                SyncLine()
                let cards = store.isDemo ? Demo.grades.map(GradeCardData.demo)
                    : store.snapshot.map { GradeCardData.live($0.grades, $0.gradeDetail) } ?? []
                if !store.isDemo && store.snapshot != nil && cards.isEmpty {
                    EmptyCard(text: "No grades yet. Turn on a grade source in ClassDash on your computer.")
                }
                ForEach(cards) { c in
                    GradeCard(data: c, open: Binding(
                        get: { open.contains(c.name) },
                        set: { if $0 { open.insert(c.name) } else { open.remove(c.name) } }))
                }
            }
            .navigationTitle("Grades")
            .subtitle(store.isDemo ? "Semester 1 · from Q" : "")
        }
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

extension View {
    /// The small line under a page's title. iOS 18 has no place for it, so
    /// there the page shows just its title.
    @ViewBuilder func subtitle(_ text: String) -> some View {
        if #available(iOS 26, *) { navigationSubtitle(text) } else { self }
    }
}

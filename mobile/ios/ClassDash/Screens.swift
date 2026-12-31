// The four tabs: Today, Grades, Schedule, Settings. Each is a navigation
// stack, so the title and toolbar buttons get the system's Liquid Glass and
// the content underneath is drawn in pixels. Each shows the paired
// computer's data, or the made-up sample data (Demo.swift).

import SwiftUI

/// A scrolling page of cards, kept to a readable width on an iPad or an
/// unfolded iPhone Duo, or in two columns there when the page has them
/// (Halves and CardColumns, Wide.swift). Pulling down syncs.
struct Page<Content: View>: View {
    @Environment(Store.self) private var store
    @Environment(\.horizontalSizeClass) private var sizeClass
    /// The page can use two columns.
    var columns = false
    @State private var width: CGFloat = 0
    @ViewBuilder var content: Content
    @State private var pull = PullToSync()

    var body: some View {
        // An iPad mini held upright (744) still fits two; each is about a phone wide.
        let two = columns && sizeClass == .regular && width >= 700
        ScrollView {
            VStack(spacing: 0) {
                // Zero high until a sync holds it open; the ring hangs above it in the pulled-down gap.
                Color.clear
                    .frame(height: pull.holding ? PullToSync.room : 0)
                    .overlay(alignment: .bottom) {
                        PullToSyncMark(state: pull).frame(height: PullToSync.room)
                    }
                VStack(alignment: .leading, spacing: 8) { content }
                    .environment(\.twoColumns, two)
                    .frame(maxWidth: two ? 1100 : 640)
                    .padding(.horizontal, 16)
                    .padding(.bottom, 24)
                    .frame(maxWidth: .infinity)
            }
        }
        .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width = $0 }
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
    private static let fractions = Date.ISO8601FormatStyle(includingFractionalSeconds: true), whole = Date.ISO8601FormatStyle()
    static func date(_ s: String) -> Date? { (try? fractions.parse(s)) ?? (try? whole.parse(s)) }
}

/// "Synced from MacBook · 4 min ago", or what went wrong.
struct SyncLine: View {
    @Environment(Store.self) private var store

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            line
            ForEach(store.checkProblems, id: \.self) { problem in
                HStack(alignment: .top, spacing: 6) {
                    PixelIcon("warning", size: 16)
                    Text(problem).fixedSize(horizontal: false, vertical: true)
                }
                .foregroundStyle(Theme.hot)
                .accessibilityElement(children: .combine)
            }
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
    @Environment(\.tabBarPlacement) private var tabBar
    private var quick: QuickActions { .shared }

    /// The reminder sheet: a new reminder, or one to edit.
    struct Editing: Identifiable { let id = UUID(); let reminder: APIAssignment? }

    var body: some View {
        @Bindable var store = store
        NavigationStack {
            Page(columns: true) {
                SyncLine()
                if store.isDemo { demo } else { live }
            }
            .navigationTitle("Today")
            .subtitle(subtitle)
            .toolbar {
                // The names are for the "…" menu an upright iPad mini puts what
                // doesn't fit in: without them it's empty and doesn't open.
                // Quick check and Full check, as on the computer's page: while one
                // runs, the wheel in Quick check's place and Full check is Stop.
                // Both stay buttons throughout, so an unfolded Duo keeps them
                // together in its side rail. The turning wheel is in the sync line
                // instead: a view that redraws all the time breaks the rail's glass.
                // With an iPad's sidebar open they're at its bottom (SidebarButtons).
                if tabBar != .sidebar {
                    ToolbarItemGroup(placement: .topBarTrailing) {
                        Button { Task { await store.startCheck(full: false) } } label: { BarLabel(name: "Quick check", icon: .asset("refresh")) }
                            .disabled(checking)
                            .accessibilityLabel("Quick check")
                            .accessibilityHint("Classroom and Canvas")
                        // With Edpuzzle off a Full check is a Quick one, so it's only
                        // there as Stop while a check runs, like the page's.
                        if hasFullCheck || checking {
                            Button { Task { checking ? await store.stopCheck() : await store.startCheck(full: true) } } label: {
                                BarLabel(name: checking ? "Stop checking" : "Full check", icon: .asset(checking ? "stop" : "freshcheck"))
                            }
                            .tint(checking ? Theme.hot : Theme.new)
                            .accessibilityLabel(checking ? "Stop checking" : "Full check")
                            .accessibilityHint(checking ? "" : "Edpuzzle too")
                        }
                    }
                    if #available(iOS 26, *) {
                        ToolbarSpacer(.fixed, placement: .topBarTrailing)
                    }
                    ToolbarItem(placement: .topBarTrailing) {
                        Button { editing = Editing(reminder: nil) } label: { BarLabel(name: "New reminder", icon: .plus) }
                            .accessibilityLabel("New reminder")
                    }
                }
            }
        }
        .onAppear { checking = store.checking; hasFullCheck = store.hasFullCheck }
        .onChange(of: store.checking) { _, now in withAnimation(.snappy) { checking = now } }
        .onChange(of: store.hasFullCheck) { _, now in withAnimation(.snappy) { hasFullCheck = now } }
        .onChange(of: quick.newReminder, initial: true) {
            if quick.newReminder { quick.newReminder = false; editing = Editing(reminder: nil) }
        }
        .sheet(item: $editing) { e in ReminderSheet(existing: e.reminder, classes: knownClasses).environment(store) }
        .sheet(item: $linking) { a in LinkSheet(item: a, candidates: linkable(a)).environment(store) }
        .sheet(item: $opened) { o in InstructionsSheet(opened: o).environment(store) }
        .alert("That didn't work", isPresented: Binding(get: { store.actionError != nil }, set: { if !$0 { store.actionError = nil } })) {
            Button("OK") {}
        } message: { Text(store.actionError ?? "") }
    }

    // MARK: Swipe actions, as on the computer's page

    /// A reminder: normally Done and Edit on a swipe right, Hide and Delete on
    /// a swipe left. A full swipe right marks it done, a full swipe left asks
    /// to delete it. Settings → Swipes can change all of that.
    private func reminderRow(_ r: APIAssignment) -> some View {
        SwipeRow(id: r.id, open: $openRow, kind: .reminder, actions: [
            .done: SwipeAction(title: "Done", glyph: .check, color: Theme.new, ink: Theme.onnew) { Task { await store.act("/api/virtual/done", ["id": r.id]) } },
            .edit: SwipeAction(title: "Edit", glyph: .edit) { editing = Editing(reminder: r) },
            .hide: SwipeAction(title: "Hide", glyph: .hide) { Task { await store.act("/api/virtual/hide", ["id": r.id]) } },
            .delete: SwipeAction(title: "Delete", glyph: .trash, color: Theme.hot, ink: .white) { deleting = r },
        ]) {
            AssignmentRow(item: Assignment(r), pending: pending(r))
        }
        // On the row, so the question pops up next to the reminder rather
        // than at the bottom of the page.
        .confirmationDialog("Delete this reminder for good?", isPresented: Binding(get: { deleting?.id == r.id }, set: { if !$0 { deleting = nil } }), titleVisibility: .visible) {
            Button("Delete", role: .destructive) { Task { await store.act("/api/virtual/delete", ["id": r.id]) } }
        } message: { Text("It can't be brought back, unlike Hide.") }
    }

    /// A real assignment. What it offers is here; which side each is on is
    /// Settings → Swipes'. Normally a swipe right has Open and Link (or
    /// Unlink), and a swipe left Not urgent, or Hide (Restore once hidden) and
    /// Delete on missing work. A full swipe right opens it on its platform (in
    /// the Canvas or Classroom app when that's installed, Safari otherwise); a
    /// tap shows the instructions, with the same Open at the bottom.
    private func assignmentRow(_ a: APIAssignment, late: Bool = false) -> some View {
        let url = webLink(a)
        var actions: [SwipeVerb: SwipeAction] = [:]
        // Sample data has no real pages: its Open is there to see, and does nothing.
        if url != nil || store.isDemo {
            let service = Assignment(a).service
            actions[.open] = SwipeAction(title: "Open", glyph: .open, color: Theme.new, ink: Theme.onnew) { if let url { openURL.platform(url, service: service) } }
        }
        actions[.link] = a.linked != nil
            ? SwipeAction(title: "Unlink", glyph: .unlink, opposite: true) { Task { await store.act("/api/unlink", ["id": a.id]) } }
            : SwipeAction(title: "Link", glyph: .link) { linking = a }
        if late {
            // Like the page: only closed work, which can't be turned in any more.
            if a.isClosed { actions[.delete] = SwipeAction(title: "Delete", glyph: .trash, color: Theme.hot, ink: .white) { deletingWork = a } }
            actions[.hide] = a.tagged("hidden")
                ? SwipeAction(title: "Restore", glyph: .show, opposite: true) { Task { await store.act("/api/unhide", ["id": a.id]) } }
                : SwipeAction(title: "Hide", glyph: .hide) { Task { await store.act("/api/hide", ["id": a.id]) } }
        }
        // Like the page: Not urgent only for work the teacher gave no due date
        // (never missing work, so that kind of card doesn't have it).
        if a.tagged("muted") {
            actions[.urgent] = SwipeAction(title: "Urgent", glyph: .urgent, opposite: true) { Task { await store.act("/api/unmute", ["id": a.id]) } }
        } else if a.noDueDate == true && !late {
            actions[.urgent] = SwipeAction(title: "Not urgent", glyph: .snooze) { Task { await store.act("/api/mute", ["id": a.id]) } }
        }
        let item = Assignment(a, late: late)
        return SwipeRow(id: a.id, open: $openRow, kind: late ? .missing : .due, actions: actions) {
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
            Halves {
                todayClasses(s.schedule)
                SectionTitle(text: "Due soon", count: s.dueSoon.count)
                if s.dueSoon.isEmpty { EmptyCard(text: "Nothing due soon.") }
                ForEach(s.dueSoon) { assignmentRow($0) }
                missingSection
            } right: {
                remindersSection
                if !s.ahead.isEmpty {
                    SectionTitle(text: "Coming up", count: s.ahead.count)
                    ForEach(s.ahead.prefix(10)) { assignmentRow($0) }
                }
                notUrgentSection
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

    private var demo: some View {
        Halves { demoLeft } right: {
            remindersSection
            SectionTitle(text: "Coming up", count: Demo.ahead.count)
            ForEach(Demo.ahead) { assignmentRow($0) }
            notUrgentSection
        }
    }

    @ViewBuilder private var demoLeft: some View {
        if let c = Demo.nextClass {
            VStack(alignment: .leading, spacing: 4) {
                Text("NEXT CLASS · IN 12 MIN").font(.system(size: 11, weight: .semibold)).tracking(0.6).foregroundStyle(Theme.dim)
                HStack {
                    Text(c.name).font(.system(size: 22, weight: .bold))
                    Spacer()
                    Text("P\(c.period)").font(.system(size: 12, weight: .bold)).foregroundStyle(Theme.onnew)
                        .padding(.horizontal, 8).padding(.vertical, 2)
                        .pixelFrame(Corner.pill, fill: Theme.new)
                }
                Text("Room \(c.room) · \(c.start)–\(c.end)").font(.system(size: 13)).foregroundStyle(Theme.dim)
                PixelProgress(value: 0.7).padding(.top, 6)
            }
            .pixelCard(edge: Theme.new)
            .padding(.top, 4)
        }
        SectionTitle(text: "Due soon", count: store.dueSoon.count)
        ForEach(store.dueSoon) { assignmentRow($0) }
        missingSection
    }
}

// MARK: - Grades

struct GradesView: View {
    @Environment(Store.self) private var store
    @State private var open: Set<String> = []

    var body: some View {
        NavigationStack {
            Page(columns: true) {
                SyncLine()
                let cards = store.isDemo ? Demo.grades.map(GradeCardData.demo)
                    : store.snapshot.map { GradeCardData.live($0.grades, $0.gradeDetail) } ?? []
                if !store.isDemo && store.snapshot != nil && cards.isEmpty {
                    EmptyCard(text: "No grades yet. Turn on a grade source in ClassDash on your computer.")
                }
                CardColumns {
                    ForEach(cards) { c in
                        GradeCard(data: c, open: Binding(
                            get: { open.contains(c.name) },
                            set: { if $0 { open.insert(c.name) } else { open.remove(c.name) } }))
                    }
                }
            }
            .navigationTitle("Grades")
            .subtitle(store.isDemo ? "Semester 1 · from Canvas" : "")
        }
    }
}

// MARK: - Schedule

struct ScheduleView: View {
    @Environment(Store.self) private var store

    var body: some View {
        NavigationStack {
            Page(columns: true) {
                SyncLine()
                // The sample goes through the same drawing as a real schedule, so
                // it can't show more than the tab does.
                if store.isDemo { days(Demo.schedule, Demo.calendar) } else if let s = store.snapshot { days(s.schedule, s.calendar) }
            }
            .navigationTitle("Schedule")
        }
    }

    @ViewBuilder private func days(_ schedule: APISchedule, _ calendar: APICalendar) -> some View {
        Halves {
            if let today = schedule.today { dayCard("Today", today) }
        } right: {
            if let next = schedule.nextSchoolDay, next.date != schedule.today?.date { dayCard("Next school day", next) }
        }
        let spans = calendar.upcoming ?? []
        if !spans.isEmpty {
            SectionTitle(text: "Coming up")
            CardColumns {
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
}

extension View {
    /// The small line under a page's title. iOS 18 has no place for it, so
    /// there the page shows just its title.
    @ViewBuilder func subtitle(_ text: String) -> some View {
        if #available(iOS 26, *) { navigationSubtitle(text) } else { self }
    }
}

// Schoolwork in Apple's Reminders and the school schedule in Apple's
// Calendar: Settings → Reminders and Calendar, two switches, both off until
// turned on. What to add, change and remove is decided in AppleAppsPlan.swift;
// this reads and writes it through EventKit.
//
// Both need iOS's full access. Reminders has no other kind. For Calendar
// there's "add only", but with it an app can't make a calendar of its own or
// see the events it added, so it could never move a class when the bell times
// change, or tell that it's already there.
//
// It runs after each sync (LiveDay.synced), so while the app is open or being
// opened. The app has no background mode, so nothing happens while it's closed.

import CryptoKit
import EventKit
import SwiftUI

@MainActor @Observable
final class AppleApps {
    static let shared = AppleApps()

    enum Kind: String, CaseIterable, Identifiable {
        case reminders, calendar
        var id: String { rawValue }
        var entity: EKEntityType { self == .reminders ? .reminder : .event }
        var app: String { self == .reminders ? "Reminders" : "Calendar" }
        /// What ClassDash's own is called there.
        var thing: String { self == .reminders ? "list" : "calendar" }
        var mark: AppleMark.Kind { self == .reminders ? .work : .lesson }
        var key: String { "appleApps." + rawValue }
    }

    private var states: [Kind: AppleState] = [:]
    /// Why the last change or update didn't happen.
    private var problems: [Kind: String] = [:]
    /// iOS said no to it.
    private(set) var denied: Set<Kind> = []
    /// The one being turned on or off.
    private(set) var working: Kind?

    /// The list's and calendar's title. Only what it's called: never how it's found.
    private static let title = "ClassDash"
    @ObservationIgnored private lazy var events = EKEventStore()
    @ObservationIgnored private var busy = false
    @ObservationIgnored private var waiting: Snapshot?

    private init() {
        for kind in Kind.allCases {
            states[kind] = UserDefaults.standard.data(forKey: kind.key).flatMap { try? JSONDecoder().decode(AppleState.self, from: $0) } ?? AppleState()
        }
    }

    func on(_ kind: Kind) -> Bool { state(kind).on }
    /// What went wrong, or why it was switched off.
    func problem(_ kind: Kind) -> String? { problems[kind] ?? state(kind).offBecause }
    private func state(_ kind: Kind) -> AppleState { states[kind] ?? AppleState() }

    private func save(_ kind: Kind, _ state: AppleState) {
        guard states[kind] != state else { return }
        states[kind] = state
        UserDefaults.standard.set(try? JSONEncoder().encode(state), forKey: kind.key)
    }

    /// Whose ClassDash this is, the same on every phone paired with the same
    /// computer: from its certificate, which nobody can be known by from this.
    private var owner: String? {
        Store.shared.pairing.map { p in SHA256.hash(data: Data(p.fingerprint.utf8)).prefix(6).map { String(format: "%02x", $0) }.joined() }
    }

    // MARK: Turning on and off

    /// One at a time: an update waits for iOS and the computer in places, and
    /// two at once would each add what the other just did.
    private func alone(_ work: () async -> Void) async {
        while busy { try? await Task.sleep(for: .milliseconds(50)) }
        busy = true
        await work()
        busy = false
        next()
    }

    func turnOn(_ kind: Kind) async {
        guard working == nil, let owner else { return }
        working = kind
        defer { working = nil }
        problems[kind] = nil
        await alone {
            do {
                // Asks the first time; after a no, iOS only answers no again.
                _ = kind == .reminders ? try await events.requestFullAccessToReminders() : try await events.requestFullAccessToEvents()
                guard allowed(kind) else { return }
                var s = state(kind)
                // Kept from before, from before a reinstall, or made by another
                // device: used again, not added twice.
                let found = try await look(kind, stored: s.container, owner: owner, everywhere: true)
                s.container = try found?.use.id ?? make(kind).calendarIdentifier
                s.home = found?.use.name(owner: owner) ?? "\(owner).\(UUID().uuidString.prefix(8))"
                s.known = []
                s.settled = [:]
                s.offBecause = nil
                s.on = true
                save(kind, s)
            } catch {
                problems[kind] = "Not turned on: \(error.localizedDescription)"
            }
        }
        guard on(kind) else { return }
        await Store.shared.sync()
        if Store.shared.lastError != nil { problems[kind] = "On, but your computer can't be reached. It fills in at the next sync." }
    }

    func turnOff(_ kind: Kind, removing: Bool) async {
        guard working == nil else { return }
        working = kind
        defer { working = nil }
        problems[kind] = nil
        await alone {
            var s = state(kind)
            if removing {
                guard allowed(kind) else { return }
                do {
                    if let c = container(kind, s.container) { try await clear(kind, c) }
                    s.container = nil
                    s.home = nil
                } catch {
                    events.reset()
                    problems[kind] = "Not removed: \(error.localizedDescription)"
                    return
                }
            }
            s.on = false
            s.offBecause = nil
            s.known = []
            s.settled = [:]
            save(kind, s)
        }
    }

    /// Whether iOS lets the app in, saying so when it doesn't.
    @discardableResult
    private func allowed(_ kind: Kind) -> Bool {
        if EKEventStore.authorizationStatus(for: kind.entity) == .fullAccess { denied.remove(kind); return true }
        denied.insert(kind)
        problems[kind] = kind == .reminders
            ? "ClassDash isn't allowed to use Reminders. In the \(deviceWord)'s Settings, turn on Reminders for ClassDash."
            : "ClassDash isn't allowed to use Calendar. In the \(deviceWord)'s Settings, set Calendars for ClassDash to Full Access: with less it can't update the classes it added."
        return false
    }

    /// The page is showing: the phone's Settings may have changed since.
    func recheck() {
        for kind in Kind.allCases where on(kind) || denied.contains(kind) {
            if denied.contains(kind), EKEventStore.authorizationStatus(for: kind.entity) == .fullAccess { denied.remove(kind); problems[kind] = nil }
            else if on(kind) { allowed(kind) }
        }
    }

    // MARK: After a sync

    func synced(_ s: Snapshot) {
        guard Kind.allCases.contains(where: on), Store.shared.mode == .live else { return }
        // An old copy shown again says nothing new, and another device may
        // have written something newer.
        guard Date.now.timeIntervalSince(s.at) < 600 else { return }
        waiting = s
        next()
    }

    private func next() {
        guard !busy, let s = waiting else { return }
        waiting = nil
        busy = true
        Task {
            for kind in Kind.allCases where on(kind) && Store.shared.mode == .live {
                guard allowed(kind) else { continue }
                do {
                    try await update(kind, s)
                } catch {
                    // Nothing half done stays behind to go out with the next save.
                    events.reset()
                    problems[kind] = "Not updated: \(error.localizedDescription)"
                }
            }
            busy = false
            next()
        }
    }

    private func update(_ kind: Kind, _ s: Snapshot) async throws {
        guard let owner else { return }
        var state = state(kind)
        guard let found = try await look(kind, stored: state.container, owner: owner, everywhere: false) else {
            // Deleted by the user, here or on another device: they don't want it.
            state = AppleState()
            state.offBecause = "The ClassDash \(kind.thing) isn't on this \(deviceWord) any more, so this was switched off. Turn it on again to make a new one."
            save(kind, state)
            return
        }
        guard let use = container(kind, found.use.id) else { return }
        if state.container != found.use.id {
            // The other device's is the one to keep. What's in it is what's known.
            state.container = found.use.id
            state.known = []
        }
        let home = found.use.name(owner: owner) ?? (state.home?.hasPrefix(owner + ".") == true ? state.home! : "\(owner).\(UUID().uuidString.prefix(8))")
        state.home = home
        let merging = found.merge.compactMap { container(kind, $0.id) }
        // A list folded into this one goes whole, unless something else is in it.
        let dropping = Set(found.merge.filter { $0.onlyOwn(owner) }.map(\.id))

        switch kind {
        case .reminders:
            guard let want = AppleWorkWants(s) else { return }
            let here = marked(try await reminders([use]), .work), leaving = marked(try await reminders(merging), .work).filter { $0.mark.home.hasPrefix(owner + ".") }
            var plan = ReminderPlan.make(want, found: here.map(\.found), merging: leaving.map(\.found), state: state, home: home, at: s.at)
            if plan.needsDone, let done = await turnedIn() {
                plan = ReminderPlan.make(want, found: here.map(\.found), merging: leaving.map(\.found), state: state, home: home, turnedIn: done, at: s.at)
            }
            let byID = Dictionary(here.map { ($0.found.id, $0.item) }, uniquingKeysWith: { a, _ in a })
            for a in plan.add {
                let r = EKReminder(eventStore: events)
                r.calendar = use
                fill(r, a.work, home)
                r.isCompleted = a.completed
                try events.save(r, commit: false)
            }
            for c in plan.change { if let r = byID[c.id] { fill(r, c.work, home); try events.save(r, commit: false) } }
            for id in plan.complete { if let r = byID[id] { r.isCompleted = true; try events.save(r, commit: false) } }
            for id in plan.reopen { if let r = byID[id] { r.isCompleted = false; try events.save(r, commit: false) } }
            for id in plan.remove { if let r = byID[id] { try events.remove(r, commit: false) } }
            for l in leaving where !dropping.contains(l.item.calendar.calendarIdentifier) { try events.remove(l.item, commit: false) }
            for c in merging where dropping.contains(c.calendarIdentifier) { try events.removeCalendar(c, commit: false) }
            try events.commit()
            save(kind, plan.state)
            problems[kind] = nil
            for key in plan.tellDone where await Store.shared.act("/api/virtual/done", ["id": key]) {
                plan.state.settled[key] = .now
                save(kind, plan.state)
            }
        case .calendar:
            guard let want = AppleLessonWants(s) else { return }
            let here = marked(lessons([use]), .lesson), leaving = marked(lessons(merging), .lesson).filter { $0.mark.home.hasPrefix(owner + ".") }
            let plan = CalendarPlan.make(want, found: here.map(\.found), state: state, home: home)
            let byID = Dictionary(here.map { ($0.found.id, $0.item) }, uniquingKeysWith: { a, _ in a })
            for a in plan.add {
                let e = EKEvent(eventStore: events)
                e.calendar = use
                fill(e, a, home)
                try events.save(e, span: .thisEvent, commit: false)
            }
            for c in plan.change { if let e = byID[c.id] { fill(e, c.lesson, home); try events.save(e, span: .thisEvent, commit: false) } }
            for id in plan.remove { if let e = byID[id] { try events.remove(e, span: .thisEvent, commit: false) } }
            for l in leaving where !dropping.contains(l.item.calendar.calendarIdentifier) { try events.remove(l.item, span: .thisEvent, commit: false) }
            for c in merging where dropping.contains(c.calendarIdentifier) { try events.removeCalendar(c, commit: false) }
            try events.commit()
            save(kind, plan.state)
            problems[kind] = nil
        }
    }

    /// The computer's turned-in work, asked for only when something written
    /// here is in none of the lists any more: the list can be years long. Nil
    /// when it couldn't be read, so nothing is decided from that.
    private func turnedIn() async -> Set<String>? {
        guard let p = Store.shared.pairing, let key = KeyStore.load(), let route = try? await Store.shared.findRoute() else { return nil }
        guard let done = try? await Client(base: route, key: key, pinned: p.fingerprint).get("/api/done", as: [APIAssignment].self) else { return nil }
        return Set(done.map(\.id))
    }

    // MARK: Finding ClassDash's own

    private func container(_ kind: Kind, _ id: String?) -> EKCalendar? {
        id.flatMap { id in events.calendars(for: kind.entity).first { $0.calendarIdentifier == id } }
    }

    /// The list or calendar to use, if there is one. Usually only the saved
    /// one is read, and any other called ClassDash, in case a second device
    /// made one before iCloud showed it this one. All of them only when
    /// turning on, or when the saved one is gone: another device may have
    /// folded it into its own.
    private func look(_ kind: Kind, stored: String?, owner: String, everywhere: Bool) async throws -> (use: AppleHome, merge: [AppleHome])? {
        let all = events.calendars(for: kind.entity).filter(\.allowsContentModifications)
        let near = all.filter { $0.calendarIdentifier == stored || $0.title == Self.title }
        if !everywhere, near.contains(where: { $0.calendarIdentifier == stored }) {
            return AppleHome.pick(try await homes(kind, near), stored: stored, owner: owner)
        }
        return AppleHome.pick(try await homes(kind, all), stored: stored, owner: owner)
    }

    private func homes(_ kind: Kind, _ calendars: [EKCalendar]) async throws -> [AppleHome] {
        let items: [EKCalendarItem] = kind == .reminders ? try await reminders(calendars) : lessons(calendars)
        let byCalendar = Dictionary(grouping: items) { $0.calendar?.calendarIdentifier ?? "" }
        return calendars.map { c in
            let inside = byCalendar[c.calendarIdentifier] ?? []
            let marks = inside.compactMap { i in AppleMark(i.url).flatMap { $0.kind == kind.mark ? $0.home : nil } }
            return AppleHome(id: c.calendarIdentifier, marks: marks, others: inside.count - marks.count)
        }
    }

    private struct ReadFailed: LocalizedError { var errorDescription: String? { "Reminders couldn't be read." } }
    /// EventKit hands reminders over on a queue of its own; they're only used here, on the main one.
    private struct Handed: @unchecked Sendable { let items: [EKReminder]? }

    private func reminders(_ calendars: [EKCalendar]) async throws -> [EKReminder] {
        // An empty list of calendars could be taken as "all of them".
        guard !calendars.isEmpty else { return [] }
        let all = events.predicateForReminders(in: calendars)
        let handed = await withCheckedContinuation { (c: CheckedContinuation<Handed, Never>) in
            events.fetchReminders(matching: all) { @Sendable items in c.resume(returning: Handed(items: items)) }
        }
        // Not read isn't the same as empty.
        guard let items = handed.items else { throw ReadFailed() }
        return items
    }

    /// Four years back and four ahead, in two questions: EventKit answers at most four years at a time.
    private func lessons(_ calendars: [EKCalendar]) -> [EKEvent] {
        guard !calendars.isEmpty else { return [] }
        let year = 365.0 * 86400, now = Date.now
        var seen = Set<String>()
        return [(-4.0, 0.0), (0.0, 4.0)].flatMap { from, to in
            events.events(matching: events.predicateForEvents(withStart: now.addingTimeInterval(from * year), end: now.addingTimeInterval(to * year), calendars: calendars))
        }.filter { seen.insert($0.calendarItemIdentifier).inserted }
    }

    private func marked(_ items: [EKReminder], _ kind: AppleMark.Kind) -> [(item: EKReminder, mark: AppleMark, found: FoundWork)] {
        items.compactMap { r in
            guard let mark = AppleMark(r.url), mark.kind == kind else { return nil }
            var g = Calendar(identifier: .gregorian)
            if let zone = r.dueDateComponents?.timeZone { g.timeZone = zone }
            return (r, mark, FoundWork(id: r.calendarItemIdentifier, shared: r.calendarItemExternalIdentifier ?? "", mark: mark, title: r.title ?? "", notes: r.notes ?? "",
                                       due: r.dueDateComponents.flatMap { g.date(from: $0) }, completed: r.isCompleted))
        }
    }

    private func marked(_ items: [EKEvent], _ kind: AppleMark.Kind) -> [(item: EKEvent, mark: AppleMark, found: FoundLesson)] {
        items.compactMap { e in
            guard let mark = AppleMark(e.url), mark.kind == kind, let start = e.startDate, let end = e.endDate else { return nil }
            return (e, mark, FoundLesson(id: e.calendarItemIdentifier, shared: e.calendarItemExternalIdentifier ?? "", mark: mark, title: e.title ?? "", notes: e.notes ?? "",
                                         start: start, end: end, allDay: e.isAllDay))
        }
    }

    // MARK: Writing

    /// Title, notes, date and mark. Alarms, priority and flags stay the user's.
    private func fill(_ r: EKReminder, _ w: AppleWork, _ home: String) {
        r.title = w.title
        r.notes = w.notes.isEmpty ? nil : w.notes
        r.url = AppleMark(kind: .work, key: w.key, home: home).url
        let due = w.due.map { d in
            var g = Calendar(identifier: .gregorian) // EventKit raises an exception for any other
            g.timeZone = .current
            var c = g.dateComponents([.year, .month, .day, .hour, .minute], from: d)
            c.calendar = g
            c.timeZone = .current
            return c
        }
        // EKReminder.h: on iOS one with a due date needs a start date too, or it isn't saved.
        r.startDateComponents = due
        r.dueDateComponents = due
    }

    private func fill(_ e: EKEvent, _ l: AppleLesson, _ home: String) {
        e.title = l.title
        e.notes = l.notes.isEmpty ? nil : l.notes
        e.url = AppleMark(kind: .lesson, key: l.key, home: home).url
        e.isAllDay = l.allDay
        e.startDate = l.start
        e.endDate = l.end
        // "A day" or a day off is a label, not a day that's taken.
        if l.allDay { e.availability = .free }
    }

    private struct NoAccount: LocalizedError {
        let kind: Kind
        var errorDescription: String? { "There's nowhere to keep a \(kind.thing) for ClassDash. Turn on \(kind == .reminders ? "Reminders" : "Calendars") for iCloud in the Settings app, then try again." }
    }

    /// A new list or calendar, in iCloud, or on the phone without iCloud. Not
    /// in another account, even if it's the default: that can be the school's own.
    private func make(_ kind: Kind) throws -> EKCalendar {
        let places = events.sources.filter { $0.sourceType == .calDAV && $0.title == "iCloud" } + events.sources.filter { $0.sourceType == .local }
        var why: Error = NoAccount(kind: kind)
        for place in places {
            let c = EKCalendar(for: kind.entity, eventStore: events)
            c.title = Self.title
            c.source = place
            c.cgColor = UIColor(Theme.new).resolvedColor(with: UITraitCollection(userInterfaceStyle: .light)).cgColor
            do { try events.saveCalendar(c, commit: true); return c } catch { why = error }
        }
        throw why
    }

    /// Takes out what ClassDash added, and the list or calendar with it unless
    /// the user put something of their own in.
    private func clear(_ kind: Kind, _ c: EKCalendar) async throws {
        if try await homes(kind, [c]).first?.others == 0 {
            try events.removeCalendar(c, commit: true)
            return
        }
        switch kind {
        case .reminders: for r in marked(try await reminders([c]), .work) { try events.remove(r.item, commit: false) }
        case .calendar: for e in marked(lessons([c]), .lesson) { try events.remove(e.item, span: .thisEvent, commit: false) }
        }
        try events.commit()
    }
}

// MARK: - Settings → Reminders and Calendar

struct AppleAppsPage: View {
    @Environment(Store.self) private var store
    @Environment(\.scenePhase) private var phase
    private var apps: AppleApps { AppleApps.shared }
    /// The switch being turned off: what to do with what it added.
    @State private var leaving: AppleApps.Kind?

    static var line: String {
        if AppleApps.Kind.allCases.contains(where: { AppleApps.shared.problem($0) != nil }) { return "Needs a look" }
        let on = AppleApps.Kind.allCases.filter(AppleApps.shared.on)
        return on.isEmpty ? "Schoolwork in Apple's own apps" : on.map(\.app).joined(separator: ", ")
    }

    var body: some View {
        Page {
            if store.mode != .live {
                EmptyCard(text: "This uses your own schoolwork, from ClassDash on your computer. Connect to it first.")
            }
            // With sample data, only a way to turn off what's on.
            ForEach(AppleApps.Kind.allCases.filter { store.mode == .live || apps.on($0) }) { kind in
                Toggle(isOn: Binding(get: { apps.on(kind) }, set: { v in
                    if v { Task { await apps.turnOn(kind) } } else { leaving = kind }
                })) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(kind == .reminders ? "Work in Reminders" : "Schedule in Calendar").font(.system(size: 15, weight: .semibold))
                        Text(kind == .reminders
                             ? "A ClassDash list with everything still to do: the class, when it's due and its link. Ticking off one of your own ClassDash reminders there marks it done here too. Other work leaves when it's turned in."
                             : "A ClassDash calendar with today's and the next school day's classes at their bell times, A/B days and days off.")
                            .font(.system(size: 13)).foregroundStyle(Theme.dim)
                    }
                }
                .tint(Theme.new)
                .disabled(apps.working != nil)
                .pixelCard()
                .confirmationDialog("Remove what ClassDash added to \(kind.app) too?", isPresented: Binding(get: { leaving == kind }, set: { if !$0 { leaving = nil } }), titleVisibility: .visible) {
                    Button("Turn off and remove it", role: .destructive) { Task { await apps.turnOff(kind, removing: true) } }
                    Button("Turn off and keep it") { Task { await apps.turnOff(kind, removing: false) } }
                } message: { Text("Removing also takes it off your other devices with the same iCloud. Anything you put in the \(kind.thing) yourself stays. What you keep isn't updated any more.") }
                if let p = apps.problem(kind) {
                    Text(p).font(.system(size: 13, weight: .semibold)).foregroundStyle(Theme.hot)
                }
            }
            if !apps.denied.isEmpty {
                Button("Open the \(deviceWord)'s Settings") {
                    if let url = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(url) }
                }
                .buttonStyle(PixelButtonStyle())
            }
            Text("Updated when you open ClassDash and each time it syncs while open, not while it's closed. Bell times come from your computer: Settings → Schedule → Bell times.")
                .font(.system(size: 12)).foregroundStyle(Theme.dim)
            Text("iOS asks for full access because ClassDash has to find what it added to update it. It only changes and removes what it added itself. Grades are never put there. Apple syncs both through your iCloud, and anyone you share the list or calendar with sees what's in it.")
                .font(.system(size: 12)).foregroundStyle(Theme.dim)
        }
        .onAppear { apps.recheck() }
        .onChange(of: phase) { if phase == .active { apps.recheck() } }
        .navigationTitle("Reminders and Calendar")
        .navigationBarTitleDisplayMode(.inline)
    }
}

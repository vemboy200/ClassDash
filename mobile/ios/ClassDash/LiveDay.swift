// The school day on the Lock Screen (Shared/ClassDay.swift draws it in
// ClassLive): after each sync the phone saves today's and the next school
// day's classes, bell times and work due, and keeps a running Live
// Activity up to date.
//
// The computer starts it a set time before the first class (30 minutes by
// default) and moves it on at each bell (src/69-live-activity.js), with
// pushes through the relay: iOS only lets a push start one while the app is
// closed. So this hands the computer the push-to-start token, each running
// one's own token, and the settings. It can also be started from Settings →
// Live Activity.

import ActivityKit
import Foundation
import Observation
import SwiftUI

@MainActor @Observable
final class LiveDay {
    static let shared = LiveDay()

    var problem: String?
    var running: Bool { !Activity<ClassDayAttributes>.activities.isEmpty }
    /// Set when sample data is shown, so the activity can be tried without a computer.
    private var sample: DayPlan?
    private var watching = false
    private var startToken: String?
    /// The activities whose tokens are being watched.
    private var watched: Set<String> = []

    #if DEBUG
    // Built from Xcode: Apple's test push service.
    private static let sandbox = true
    #else
    private static let sandbox = false
    #endif

    private static func hex(_ d: Data) -> String { d.map { String(format: "%02x", $0) }.joined() }

    /// From launch on (also a launch in the background): the tokens iOS
    /// hands over go to the computer.
    func watch() {
        guard !watching else { return }
        watching = true
        Task {
            for await token in Activity<ClassDayAttributes>.pushToStartTokenUpdates {
                startToken = Self.hex(token)
                await sendSettings()
            }
        }
        Task {
            for await activity in Activity<ClassDayAttributes>.activityUpdates { follow(activity) }
        }
        for activity in Activity<ClassDayAttributes>.activities { follow(activity) }
    }

    private func follow(_ activity: Activity<ClassDayAttributes>) {
        guard !watched.contains(activity.id) else { return }
        watched.insert(activity.id)
        Task {
            for await token in activity.pushTokenUpdates {
                try? await Store.shared.setLive(["activity": ["date": activity.attributes.date, "token": Self.hex(token)], "sandbox": Self.sandbox])
            }
        }
    }

    private var pending: Task<Void, Never>?
    /// For the minutes stepper: sent once it's been still for a second, so
    /// stepping 30 → 10 doesn't start it on the way past 25.
    func sendSettingsSoon() {
        pending?.cancel()
        pending = Task {
            try? await Task.sleep(for: .seconds(1))
            if !Task.isCancelled { await sendSettings() }
        }
    }

    /// The settings (and the push-to-start token, once iOS has given one) to
    /// the computer. Quietly: it's sent again on the next launch.
    func sendSettings() async {
        guard Store.shared.mode == .live else { return }
        var body: [String: Any] = ["auto": Self.auto, "lead": Self.lead, "minutesOnly": Self.minutesOnly, "branded": Self.branded, "sandbox": Self.sandbox]
        if let startToken { body["startToken"] = startToken }
        try? await Store.shared.setLive(body)
    }

    /// After a sync: what the Live Activity reads, and the running one moved on.
    func synced(_ s: Snapshot) {
        let plan = Self.plan(from: s)
        PlanStore.save(plan)
        Task { await update(plan) }
    }

    /// Today's and the next school day's classes with bell times, and up to
    /// two things due (or missing) in each, soonest first.
    static func plan(from s: Snapshot) -> DayPlan {
        var days: [String: [DayPlan.Entry]] = [:]
        let work = s.overdue + s.dueSoon
        for day in [s.schedule.today, s.schedule.nextSchoolDay].compactMap({ $0 }) {
            guard let date = day.date, day.schoolDay != false else { continue }
            days[date] = (day.classes ?? []).compactMap { c in
                guard let name = c.class, let start = c.start, let end = c.end else { return nil }
                let due = work.filter { $0.class == name }
                    .sorted { ($0.daysUntilDue ?? 99) < ($1.daysUntilDue ?? 99) }
                    .prefix(2).map { DayPlan.Due(title: $0.title ?? "Untitled", days: $0.daysUntilDue) }
                return DayPlan.Entry(period: c.period.flatMap { Int($0.description) }, name: name, start: start, end: end, due: Array(due))
            }
        }
        return DayPlan(days: days)
    }

    /// Sample data's day: six made-up classes, the second one on now.
    static func samplePlan(now: Date = .now) -> DayPlan {
        let names = ["Algebra II", "Chemistry", "English 11", "US History", "Spanish II", "Art"]
        let cal = Calendar.current
        let first = cal.date(byAdding: .minute, value: -75, to: now) ?? now
        let hm: (Date) -> String = { d in let c = cal.dateComponents([.hour, .minute], from: d); return String(format: "%02d:%02d", c.hour ?? 0, c.minute ?? 0) }
        let entries = names.enumerated().map { i, name -> DayPlan.Entry in
            let s = first.addingTimeInterval(Double(i) * 55 * 60), e = s.addingTimeInterval(50 * 60)
            let due: [DayPlan.Due] = name == "Chemistry" ? [.init(title: "Lab report: reaction rates", days: 1)] : []
            return DayPlan.Entry(period: i + 1, name: name, start: hm(s), end: hm(e), due: due)
        }
        return DayPlan(days: [DayPlan.key(now): entries])
    }

    /// Starts today's, from the last sync (or sample data).
    func start(store: Store) async {
        problem = nil
        guard ActivityAuthorizationInfo().areActivitiesEnabled else {
            problem = "Live Activities are off for ClassDash in the phone's Settings."
            return
        }
        let plan: DayPlan
        if store.isDemo { plan = Self.samplePlan(); sample = plan }
        else if let s = store.snapshot { plan = Self.plan(from: s); sample = nil }
        else { problem = "Sync with your computer first."; return }
        let today = DayPlan.key(.now)
        guard var state = plan.state(on: today, at: .now, names: true) else {
            problem = (plan.days[today] ?? []).isEmpty
                ? "No classes with bell times today. Add bell times on your computer: Settings → Schedule → Bell times."
                : "Today's classes are over."
            return
        }
        state.minutesOnly = Self.minutesOnly
        state.branded = Self.branded
        await stop()
        do {
            _ = try Activity.request(attributes: ClassDayAttributes(date: today),
                                     content: .init(state: state, staleDate: state.inClass ? state.end : state.start),
                                     // Its own token goes to the computer (watch), which moves
                                     // it on at each bell. Not with sample data: no computer.
                                     pushType: store.isDemo ? nil : .token)
        } catch {
            problem = "Couldn't start it: \(error.localizedDescription)"
        }
    }

    /// Moves the running one on: to the class that's on now, or ends it after the last.
    func update(_ plan: DayPlan? = nil) async {
        for activity in Activity<ClassDayAttributes>.activities {
            guard let plan = plan ?? sample ?? PlanStore.load() else { continue }
            let use = sample ?? plan
            if var state = use.state(on: activity.attributes.date, at: .now, names: true) {
                state.minutesOnly = Self.minutesOnly
                state.branded = Self.branded
                await activity.update(.init(state: state, staleDate: state.inClass ? state.end : state.start))
            } else {
                await activity.end(nil, dismissalPolicy: .immediate)
            }
        }
    }

    /// Count in minutes while an hour or more is left, 65:00 rather than
    /// 1:05:00 (on by default: the wider clock pushes the status icons out
    /// of the way of the Dynamic Island).
    static let minutesOnlyKey = "liveActivityMinutesOnly"
    static var minutesOnly: Bool { UserDefaults.standard.object(forKey: minutesOnlyKey) as? Bool ?? true }

    /// The ClassDash icon in place of the clock, and on the Lock Screen (off by default).
    static let brandedKey = "liveActivityBranding"
    static var branded: Bool { UserDefaults.standard.bool(forKey: brandedKey) }

    /// Started by the computer before the first class (on by default).
    static let autoKey = "liveActivityAuto"
    static var auto: Bool { UserDefaults.standard.object(forKey: autoKey) as? Bool ?? true }

    /// How many minutes before the first class.
    static let leadKey = "liveActivityLead"
    static var lead: Int { UserDefaults.standard.object(forKey: leadKey) as? Int ?? 30 }

    func stop() async {
        for activity in Activity<ClassDayAttributes>.activities { await activity.end(nil, dismissalPolicy: .immediate) }
    }
}

struct LiveActivityPage: View {
    @Environment(Store.self) private var store
    @State private var live = LiveDay.shared
    @State private var tick = 0
    @AppStorage(LiveDay.minutesOnlyKey) private var minutesOnly = true
    @AppStorage(LiveDay.brandedKey) private var branded = false
    @AppStorage(LiveDay.autoKey) private var auto = true
    @AppStorage(LiveDay.leadKey) private var lead = 30

    var body: some View {
        Page {
            Text("The class you're in and how long until the bell, the work due in it, and what's next, on the Lock Screen and in the Dynamic Island.")
                .font(.system(size: 13)).foregroundStyle(Theme.dim)
            if store.mode == .none {
                EmptyCard(text: "Connect to your computer first, or try sample data.")
            } else {
                if !store.isDemo {
                    Toggle(isOn: $auto) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text("Start on its own").font(.system(size: 15, weight: .semibold))
                            Text("Your computer starts it before your first class, moves it on at each bell and ends it after the last one. Until then nothing shows.")
                                .font(.system(size: 13)).foregroundStyle(Theme.dim)
                        }
                    }
                    .tint(Theme.new)
                    .pixelCard()
                    .onChange(of: auto) { Task { await live.sendSettings() } }
                    if auto {
                        Stepper(value: $lead, in: 5...120, step: 5) {
                            VStack(alignment: .leading, spacing: 2) {
                                Text("\(lead) minutes before").font(.system(size: 15, weight: .semibold))
                                Text("How long before the first class it shows up.")
                                    .font(.system(size: 13)).foregroundStyle(Theme.dim)
                            }
                        }
                        .pixelCard()
                        .onChange(of: lead) { live.sendSettingsSoon() }
                    }
                }
                Button(live.running ? "Restart today's" : "Show today's") { Task { await live.start(store: store); tick += 1 } }
                    .buttonStyle(PixelButtonStyle())
                if live.running {
                    Button("Stop") { Task { await live.stop(); tick += 1 } }.buttonStyle(PixelButtonStyle())
                }
                Toggle(isOn: $minutesOnly) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Count in minutes over an hour").font(.system(size: 15, weight: .semibold))
                        Text("Shows 65:00 instead of 1:05:00, so the Dynamic Island stays narrow.")
                            .font(.system(size: 13)).foregroundStyle(Theme.dim)
                    }
                }
                .tint(Theme.new)
                .pixelCard()
                .onChange(of: minutesOnly) { Task { await live.update(); await live.sendSettings() } }
                Toggle(isOn: $branded) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Add branding").font(.system(size: 15, weight: .semibold))
                        Text("The ClassDash icon in place of the clock in the Dynamic Island, and in the top left on the Lock Screen.")
                            .font(.system(size: 13)).foregroundStyle(Theme.dim)
                    }
                }
                .tint(Theme.new)
                .pixelCard()
                .onChange(of: branded) { Task { await live.update(); await live.sendSettings() } }
                if let p = live.problem {
                    Text(p).font(.system(size: 13, weight: .semibold)).foregroundStyle(Theme.hot)
                }
                Text(store.isDemo
                     ? "With sample data it shows a made-up day."
                     : "Bell times come from your computer: Settings → Schedule → Bell times. Your computer has to be on (or wake up) to start it and move it on. The pushes go through ClassDash's push relay and Apple with only period numbers and times; class names stay on this phone.")
                    .font(.system(size: 12)).foregroundStyle(Theme.dim)
            }
        }
        .id(tick)
        .navigationTitle("Live Activity")
        .navigationBarTitleDisplayMode(.inline)
    }
}

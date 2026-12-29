// The watch's end of ClassDash/WatchLink.swift: keeps the copy the iPhone
// sends where the complications can read it too, and asks for a fresh one when
// the app opens.

import Foundation
import Observation
import WatchConnectivity
import WidgetKit

@MainActor @Observable
final class PhoneLink: NSObject {
    static let shared = PhoneLink()

    private(set) var data = WidgetStore.load()
    /// Waiting for the iPhone (and the computer behind it).
    private(set) var asking = false
    private(set) var problem: String?
    /// Opened before the connection was ready: ask once it is.
    @ObservationIgnored private var askWhenReady = false
    @ObservationIgnored private var asked = 0

    func start() {
        WCSession.default.delegate = self
        WCSession.default.activate()
    }

    /// The app came up. A copy from the last minute is new enough.
    func opened() {
        problem = nil
        if let at = data?.at, data?.demo != true, Date.now.timeIntervalSince(at) < 60 { return }
        ask()
    }

    func ask() {
        guard !asking else { return }
        let session = WCSession.default
        guard session.activationState == .activated else { askWhenReady = true; return }
        guard session.isReachable else {
            // Becoming reachable takes a moment after opening.
            askWhenReady = true
            problem = "Your iPhone isn't connected."
            return
        }
        askWhenReady = false
        problem = nil
        asking = true
        Self.request()
        // The iPhone answers within 20 seconds, unless iOS closed ClassDash
        // meanwhile: WatchConnectivity itself would wait for minutes.
        asked += 1
        let mine = asked
        Task {
            try? await Task.sleep(for: .seconds(30))
            if asking, asked == mine { asking = false; problem = "Your iPhone didn't answer." }
        }
    }

    /// Outside the main actor: WatchConnectivity answers on its own thread.
    private nonisolated static func request() {
        WCSession.default.sendMessage(["fresh": true], replyHandler: { message in
            let m = Message(message)
            Task { @MainActor in shared.asking = false; shared.problem = m.problem; shared.receive(m) }
        }, errorHandler: { _ in
            Task { @MainActor in 
                shared.asking = false
                shared.problem = "Your iPhone didn't answer."
                // The connection often drops for a moment just after opening.
                if !WCSession.default.isReachable { shared.askWhenReady = true }
            }
        })
    }

    /// What the iPhone sends, taken out of its dictionary.
    private struct Message: Sendable {
        var copy: Data?
        var none: Bool
        var problem: String?
        init(_ m: [String: Any]) { copy = m["copy"] as? Data; none = m["none"] as? Bool == true; problem = m["problem"] as? String }
    }

    private func receive(_ m: Message) {
        if m.none {
            guard data != nil else { return }
            data = nil
            WidgetStore.remove()
        } else {
            guard let json = m.copy, let new = try? JSONDecoder().decode(WidgetData.self, from: json) else { return }
            // Copies come by three roads, so an older one can turn up last.
            if let at = data?.at, new.at < at { return }
            let same = data.map { Self.content($0) == Self.content(new) } ?? false
            data = new
            WidgetStore.save(new)
            // Nothing a complication shows changed: watchOS only allows so many redraws.
            if same { return }
        }
        WidgetCenter.shared.reloadAllTimelines()
    }

    private static func content(_ data: WidgetData) -> Data? {
        var d = data
        d.at = .distantPast
        let encoder = JSONEncoder()
        encoder.outputFormatting = .sortedKeys
        return try? encoder.encode(d)
    }

    /// In the background: until everything that arrived is saved.
    func settle() async {
        for _ in 0..<20 {
            if WCSession.default.activationState == .activated, !WCSession.default.hasContentPending { break }
            try? await Task.sleep(for: .milliseconds(500))
        }
        try? await Task.sleep(for: .milliseconds(200))
    }
}

extension PhoneLink: WCSessionDelegate {
    nonisolated func session(_ session: WCSession, activationDidCompleteWith state: WCSessionActivationState, error: (any Error)?) {
        // What came while the app was closed.
        let m = Message(session.receivedApplicationContext)
        Task { @MainActor in
            self.receive(m)
            if self.askWhenReady { self.ask() }
        }
    }

    nonisolated func sessionReachabilityDidChange(_ session: WCSession) {
        Task { @MainActor in if self.askWhenReady { self.ask() } }
    }

    nonisolated func session(_ session: WCSession, didReceiveApplicationContext context: [String: Any]) {
        let m = Message(context)
        Task { @MainActor in self.receive(m) }
    }

    nonisolated func session(_ session: WCSession, didReceiveUserInfo info: [String: Any]) {
        let m = Message(info)
        Task { @MainActor in self.receive(m) }
    }
}

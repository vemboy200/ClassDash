// The Apple Watch app's supply line. The watch never talks to the computer:
// it gets the copy the widgets draw (Shared/WidgetData.swift), with the day's
// classes in it and without the announcements, which it doesn't show.
//
// The latest copy goes over after every sync, and the watch takes it when it
// can. When the watch app opens it asks for a fresh one: iOS then wakes this
// app in the background, which syncs with the computer and answers.

import CryptoKit
import UIKit
import WatchConnectivity

@MainActor
final class WatchLink: NSObject {
    static let shared = WatchLink()

    /// The last copy pushed to the complications, so one with nothing new in
    /// it doesn't use up the day's allowance (50, set by watchOS).
    private static let sentKey = "watchFaceCopy"

    /// From launch on, also one in the background.
    func start() {
        guard WCSession.isSupported() else { return }
        WCSession.default.delegate = self
        WCSession.default.activate()
    }

    /// The saved copy to the watch, or word that there's none (unpaired).
    func send() {
        guard WCSession.isSupported() else { return }
        let session = WCSession.default
        guard session.activationState == .activated, session.isPaired, session.isWatchAppInstalled else { return }
        let message = Self.message()
        try? session.updateApplicationContext(message)
        let print = Self.fingerprint()
        if session.isComplicationEnabled, print != UserDefaults.standard.string(forKey: Self.sentKey) {
            session.transferCurrentComplicationUserInfo(message)
            UserDefaults.standard.set(print, forKey: Self.sentKey)
        }
    }

    private static func copy() -> WidgetData? {
        guard var data = WidgetStore.load() else { return nil }
        data.plan = data.plan ?? PlanStore.load()
        data.posts = []
        return data
    }

    private static func message() -> [String: Any] {
        guard let data = copy(), let json = try? JSONEncoder().encode(data) else { return ["none": true] }
        return ["copy": json]
    }

    /// The copy without its sync time, which changes every time.
    private static func fingerprint() -> String {
        guard var data = copy() else { return "none" }
        data.at = .distantPast
        let encoder = JSONEncoder()
        encoder.outputFormatting = .sortedKeys
        return SHA256.hash(data: (try? encoder.encode(data)) ?? Data()).map { String(format: "%02x", $0) }.joined()
    }

    /// The watch asked: sync, then answer with the copy. A computer that
    /// takes long is answered for after 20 seconds; what it says after that
    /// goes over like any other sync.
    private func answer(_ reply: Reply) async {
        let store = Store.shared
        let background = UIApplication.shared.beginBackgroundTask(withName: "Apple Watch")
        defer { UIApplication.shared.endBackgroundTask(background) }
        if store.isDemo {
            WidgetFeed.demo(store)
        } else {
            // What there is already goes ahead, so a watch with nothing yet
            // doesn't wait for the computer.
            send()
            let sync = Task { await store.sync() }
            let limit = Task { try? await Task.sleep(for: .seconds(20)) }
            Task { await sync.value; limit.cancel() }
            await limit.value
        }
        var message = Self.message()
        if store.mode == .live, store.lastError != nil || store.syncing { message["problem"] = "Your computer didn't answer." }
        reply.send(message)
    }

    /// WatchConnectivity's reply block, callable from any thread.
    private struct Reply: @unchecked Sendable { let send: ([String: Any]) -> Void }
}

extension WatchLink: WCSessionDelegate {
    nonisolated func session(_ session: WCSession, activationDidCompleteWith state: WCSessionActivationState, error: (any Error)?) {
        Task { @MainActor in self.send() }
    }

    /// The watch app was just installed, or a complication added.
    nonisolated func sessionWatchStateDidChange(_ session: WCSession) {
        Task { @MainActor in self.send() }
    }

    nonisolated func session(_ session: WCSession, didReceiveMessage message: [String: Any], replyHandler: @escaping ([String: Any]) -> Void) {
        let reply = Reply(send: replyHandler)
        Task { @MainActor in await self.answer(reply) }
    }

    nonisolated func sessionDidBecomeInactive(_ session: WCSession) {}
    /// Another watch was put on.
    nonisolated func sessionDidDeactivate(_ session: WCSession) { session.activate() }
}

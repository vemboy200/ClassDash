// Holding the app icon on the Home Screen: Today, Posts, Grades and Schedule
// above iOS's own Edit and Remove, each opening the app on that tab. Set
// from the app (not Info.plist) so they follow Settings → Display's
// Announcements name, and so there are none before the phone is connected.

import SwiftUI
import UIKit

@MainActor @Observable final class QuickActions {
    static let shared = QuickActions()
    /// A tab asked for from the Home Screen, which RootView switches to.
    var tab: Int?
    /// The iPad sidebar's New reminder was tapped: Today opens the sheet.
    var newReminder = false

    /// The tabs by name, for these and for a widget tap (classdash://grades).
    static let tabs = ["today": 0, "announcements": 1, "grades": 2, "schedule": 3]

    static func set(connected: Bool, longName: Bool) {
        let item = { (type: String, title: String, icon: String) in
            UIApplicationShortcutItem(type: type, localizedTitle: title, localizedSubtitle: nil,
                                      icon: UIApplicationShortcutIcon(templateImageName: icon), userInfo: nil)
        }
        UIApplication.shared.shortcutItems = connected ? [
            item("today", "Today", "tab-dashboard"),
            item("announcements", announcementsName(longName), "tab-announcements"),
            item("grades", "Grades", "tab-grades"),
            item("schedule", "Schedule", "tab-schedule"),
        ] : []
    }

    func open(_ item: UIApplicationShortcutItem) -> Bool {
        guard let n = Self.tabs[item.type] else { return false }
        tab = n
        return true
    }
}

/// Where iOS hands over the one picked: at launch, or with the app already
/// running in the background. AppDelegate (Push.swift) names this class.
final class QuickActionScene: NSObject, UIWindowSceneDelegate {
    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
        guard let item = options.shortcutItem else { return }
        Task { @MainActor in _ = QuickActions.shared.open(item) }
    }

    func windowScene(_ windowScene: UIWindowScene, performActionFor shortcutItem: UIApplicationShortcutItem) async -> Bool {
        await QuickActions.shared.open(shortcutItem)
    }
}

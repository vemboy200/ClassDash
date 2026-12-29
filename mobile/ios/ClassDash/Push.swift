// Notifications while the app is closed: the computer tells this phone when
// a check finds something (src/68-push.js), through ClassDash's push relay
// (relay/push-relay.js) and Apple.
//
// Turning them on asks iOS for permission and a push token, makes a key, and
// hands both to the computer over the paired connection (POST /api/push).
// The computer seals each notification with that key; the relay and Apple
// only ever see the sealed box. The notification extension (NotifyService/)
// opens it with the same key, which is why the key is kept where the
// extension can read it too (a shared keychain group).

import SwiftUI
import UserNotifications
import CryptoKit

@MainActor @Observable
final class Push {
    static let shared = Push()

    /// The kinds the computer sends, each with its own switch.
    enum Kind: String, CaseIterable, Identifiable {
        case new, due, grades
        var id: String { rawValue }
        var title: String {
            switch self {
            case .new: "New work"
            case .due: "Due soon"
            case .grades: "Grades"
            }
        }
        var detail: String {
            switch self {
            case .new: "New assignments, courses and teacher posts, after a check"
            case .due: "What's due soon, at the computer's summary hours"
            case .grades: "A grade posted or changed (as set in Settings → Grades there)"
            }
        }
    }

    /// Whether this phone has asked for notifications (the computer has its
    /// own copy of that, and is the one that sends).
    private(set) var on: Bool
    private(set) var kinds: Set<Kind>
    /// Waiting for iOS or the computer.
    private(set) var working = false
    /// Why the last change didn't happen.
    private(set) var problem: String?
    /// iOS said no (or the person turned it off in the phone's Settings since).
    private(set) var denied = false

    private var refreshed = false
    private var waiter: CheckedContinuation<Data, Error>?

    private init() {
        let d = UserDefaults.standard
        on = d.bool(forKey: "notificationsOn")
        let saved = d.stringArray(forKey: "notificationKinds") ?? Kind.allCases.map(\.rawValue)
        kinds = Set(saved.compactMap(Kind.init(rawValue:)))
    }

    private func save() {
        UserDefaults.standard.set(on, forKey: "notificationsOn")
        UserDefaults.standard.set(Kind.allCases.filter(kinds.contains).map(\.rawValue), forKey: "notificationKinds")
    }

    // MARK: The token, from the app delegate

    func gotToken(_ token: Data) { waiter?.resume(returning: token); waiter = nil }
    func noToken(_ error: Error) { waiter?.resume(throwing: error); waiter = nil }

    private func askForToken() async throws -> Data {
        waiter?.resume(throwing: CancellationError())
        return try await withCheckedThrowingContinuation { c in
            waiter = c
            UIApplication.shared.registerForRemoteNotifications()
        }
    }

    // MARK: Turning on and off

    func setOn(_ wanted: Bool, store: Store) async {
        problem = nil
        working = true
        defer { working = false }
        do {
            if wanted {
                let center = UNUserNotificationCenter.current()
                let granted = try await center.requestAuthorization(options: [.alert, .sound, .badge])
                denied = !granted
                guard granted else { problem = "Notifications are off for ClassDash in the \(deviceWord)'s Settings."; return }
                try await register(store)
                on = true
            } else {
                try await store.setNotifications(["off": true])
                on = false
            }
            save()
        } catch {
            problem = "Not changed: \(error.localizedDescription)"
        }
    }

    func setKind(_ kind: Kind, _ wanted: Bool, store: Store) async {
        let before = kinds
        if wanted { kinds.insert(kind) } else { kinds.remove(kind) }
        guard on else { save(); return }
        problem = nil
        working = true
        defer { working = false }
        do { try await register(store); save() } catch {
            kinds = before
            problem = "Not changed: \(error.localizedDescription)"
        }
    }

    /// Once per launch while on: the token can change (a restore, a reinstall),
    /// so the computer gets the current one. Quietly: nothing to show if the
    /// computer can't be reached right now.
    func refresh(store: Store) async {
        guard on, !refreshed, store.mode == .live else { return }
        let settings = await UNUserNotificationCenter.current().notificationSettings()
        denied = settings.authorizationStatus == .denied
        guard !denied else { return }
        do { try await register(store); refreshed = true } catch { /* next launch */ }
    }

    private func register(_ store: Store) async throws {
        let token = try await askForToken()
        #if DEBUG
        // Built from Xcode: Apple's test push service. TestFlight and the App
        // Store use the real one.
        let sandbox = true
        #else
        let sandbox = false
        #endif
        try await store.setNotifications([
            "token": token.map { String(format: "%02x", $0) }.joined(),
            "key": SealKey.loadOrMake(),
            "sandbox": sandbox,
            "kinds": Kind.allCases.filter(kinds.contains).map(\.rawValue),
        ])
    }

    /// Forgetting the computer: it's told to stop (if it can be reached), and
    /// the key goes, so a new pairing starts with a new one. Whether they were
    /// on is kept, so pairing again (often the same computer, to fix the
    /// connection) turns them back on instead of leaving them quietly off.
    func forget() {
        UserDefaults.standard.set(on, forKey: Self.onAgainKey)
        on = false
        refreshed = false
        save()
        SealKey.remove()
    }

    private static let onAgainKey = "notificationsOnAgain"

    /// Just paired: on again if they were on before the last Forget. iOS
    /// already said yes once, so there's no prompt; if it's been turned off
    /// in the phone's Settings since, the Notifications page says so.
    func paired(store: Store) async {
        let d = UserDefaults.standard
        guard d.bool(forKey: Self.onAgainKey) else { return }
        d.removeObject(forKey: Self.onAgainKey)
        await setOn(true, store: store)
    }
}

// MARK: - The key notifications are sealed with

/// 32 random bytes, base64, in the keychain group this app shares with its
/// notification extension. Readable after the first unlock, since a
/// notification can come in while the phone is locked.
enum SealKey {
    static let service = "ClassDash notifications"

    /// "<team>.com.clottie.classdash.shared", from Info.plist, where the
    /// build fills in the team.
    private static var group: String? {
        guard let g = Bundle.main.object(forInfoDictionaryKey: "ClassDashSharedKeychain") as? String, !g.hasPrefix(".") else { return nil }
        return g
    }

    static func loadOrMake() -> String {
        if let key = load() { return key }
        let key = SymmetricKey(size: .bits256).withUnsafeBytes { Data($0) }.base64EncodedString()
        var add: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecValueData as String: Data(key.utf8),
            kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
        ]
        if let group { add[kSecAttrAccessGroup as String] = group }
        if SecItemAdd(add as CFDictionary, nil) != errSecSuccess, group != nil {
            // No shared group in this build (the simulator without a team):
            // the app's own, so it still works apart from the extension.
            add.removeValue(forKey: kSecAttrAccessGroup as String)
            SecItemAdd(add as CFDictionary, nil)
        }
        return key
    }

    static func load() -> String? {
        let query: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service,
                                    kSecReturnData as String: true, kSecMatchLimit as String: kSecMatchLimitOne]
        var out: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &out) == errSecSuccess, let data = out as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }

    static func remove() {
        SecItemDelete([kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service] as CFDictionary)
    }
}

// MARK: - The app delegate: where iOS hands over the token

final class AppDelegate: NSObject, UIApplicationDelegate, UNUserNotificationCenterDelegate {
    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        UNUserNotificationCenter.current().delegate = self
        // Also on a launch in the background: iOS wakes the app when the
        // computer starts the Live Activity, for its token.
        Task { @MainActor in LiveDay.shared.watch() }
        // And when the Apple Watch asks for a fresh copy (WatchLink.swift).
        WatchLink.shared.start()
        return true
    }

    /// Hands the window a delegate that hears the Home Screen quick actions
    /// (QuickActions.swift); SwiftUI still draws everything in it.
    func application(_ application: UIApplication, configurationForConnecting session: UISceneSession, options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let config = UISceneConfiguration(name: nil, sessionRole: session.role)
        config.delegateClass = QuickActionScene.self
        return config
    }

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        Push.shared.gotToken(deviceToken)
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        Push.shared.noToken(error)
    }

    /// One arriving while the app is open still shows (the lists update on
    /// their own, but a new grade is worth a banner).
    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification) async -> UNNotificationPresentationOptions {
        [.banner, .list, .sound]
    }
}

// MARK: - Settings → Notifications

struct NotificationsPage: View {
    @Environment(Store.self) private var store
    private var push: Push { Push.shared }

    var body: some View {
        Page {
            if store.mode != .live {
                EmptyCard(text: "Notifications come from ClassDash on your computer. Connect to it first.")
            } else {
                Toggle("Notifications", isOn: Binding(get: { push.on }, set: { v in Task { await push.setOn(v, store: store) } }))
                    .font(.system(size: 15, weight: .semibold))
                    .tint(Theme.new)
                    .disabled(push.working)
                    .pixelCard()
                if push.on {
                    ForEach(Push.Kind.allCases) { kind in
                        Toggle(isOn: Binding(get: { push.kinds.contains(kind) }, set: { v in Task { await push.setKind(kind, v, store: store) } })) {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(kind.title).font(.system(size: 15, weight: .semibold))
                                Text(kind.detail).font(.system(size: 12)).foregroundStyle(Theme.dim)
                            }
                        }
                        .tint(Theme.new)
                        .disabled(push.working)
                        .pixelCard()
                    }
                }
                if let problem = push.problem {
                    Text(problem).font(.system(size: 13, weight: .semibold)).foregroundStyle(Theme.hot)
                }
                if push.denied {
                    Button("Open the \(deviceWord)'s Settings") {
                        if let url = URL(string: UIApplication.openNotificationSettingsURLString) { UIApplication.shared.open(url) }
                    }
                    .buttonStyle(PixelButtonStyle())
                }
                Text("They come from your computer when a check finds something, so it has to be on. They go through ClassDash's push relay and Apple, sealed with a key only your computer and this \(deviceWord) have: neither can read them.")
                    .font(.system(size: 12)).foregroundStyle(Theme.dim)
            }
        }
        .navigationTitle("Notifications")
        .navigationBarTitleDisplayMode(.inline)
    }
}

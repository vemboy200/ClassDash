// Opens a ClassDash notification. The computer sealed it (src/68-push.js)
// with a key this phone made and keeps in the keychain group it shares with
// the app (Push.swift, SealKey); Apple brings the sealed box in the
// notification's "e". Opened, its words replace the stand-in ones the relay
// put on the outside. If it can't be opened (no key, a key from an earlier
// pairing), the stand-in shows: "Something new. Open ClassDash to see it."

import UserNotifications
import CryptoKit
import Security

final class NotificationService: UNNotificationServiceExtension {
    /// What the computer put in the box: kind, title, subtitle, body.
    private struct Message: Decodable { var k: String?; var t: String?; var s: String?; var b: String? }

    override func didReceive(_ request: UNNotificationRequest, withContentHandler contentHandler: @escaping (UNNotificationContent) -> Void) {
        guard let content = request.content.mutableCopy() as? UNMutableNotificationContent else { return contentHandler(request.content) }
        if let sealed = request.content.userInfo["e"] as? String, let m = Self.open(sealed) {
            if let t = m.t, !t.isEmpty { content.title = t }
            content.subtitle = m.s ?? ""
            if let b = m.b, !b.isEmpty { content.body = b }
            // Grouped by kind in Notification Center: new work, due soon, grades.
            if let k = m.k { content.threadIdentifier = k }
        }
        contentHandler(content)
    }

    // Opening is quick and done before didReceive returns, so there's nothing
    // left to hurry when time runs out.
    override func serviceExtensionTimeWillExpire() {}

    private static func open(_ sealed: String) -> Message? {
        guard let data = Data(base64Encoded: sealed), let keyText = key(), let keyData = Data(base64Encoded: keyText),
              let box = try? AES.GCM.SealedBox(combined: data),
              let plain = try? AES.GCM.open(box, using: SymmetricKey(data: keyData)) else { return nil }
        return try? JSONDecoder().decode(Message.self, from: plain)
    }

    private static func key() -> String? {
        let query: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "ClassDash notifications",
                                    kSecReturnData as String: true, kSecMatchLimit as String: kSecMatchLimitOne]
        var out: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &out) == errSecSuccess, let data = out as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }
}

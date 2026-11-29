// Settings: what belongs to this phone, then the computer's own settings
// that a paired device is allowed to change. Sign-ins and keys stay on the
// computer and are never sent to the phone.
//
// The phone's own switches (notifications, widgets) don't do anything yet:
// those features aren't built. "Your computer" only shows the rows so far.

import SwiftUI

struct SettingsView: View {
    @Environment(Store.self) private var store
    @AppStorage("notifyGrades") private var notifyGrades = true
    @AppStorage("notifyDue") private var notifyDue = true
    @AppStorage("notifyMissing") private var notifyMissing = true
    @AppStorage("notifyAnnouncements") private var notifyAnnouncements = false
    @AppStorage("liveActivity") private var liveActivity = true
    @AppStorage("bootSound") private var bootSound = false

    var body: some View {
        NavigationStack {
            Page {
                SectionTitle(text: "This phone")
                NavigationLink { ConnectionPage() } label: { row("server", "Connection", connectionLine) }
                NavigationLink {
                    TogglePage(title: "Notifications", toggles: [
                        ("New grades", $notifyGrades), ("Due soon", $notifyDue),
                        ("Missing work", $notifyMissing), ("Announcements", $notifyAnnouncements),
                    ])
                } label: { row("bell", "Notifications", "Not built yet") }
                NavigationLink {
                    TogglePage(title: "Widgets", toggles: [("Next class on the Lock Screen", $liveActivity)])
                } label: { row("dashboard", "Widgets & Live Activity", "Not built yet") }
                NavigationLink {
                    TogglePage(title: "Display", toggles: [("Boot sound", $bootSound)])
                } label: { row("display", "Display", "Follows the phone") }

                SectionTitle(text: "Your computer")
                Text("Changing these from the phone isn't built yet. Use ClassDash on your computer for now.")
                    .font(.system(size: 12)).foregroundStyle(Theme.dim)
                row("cloud-ok", "Services", "Canvas, Classroom, Edpuzzle, Q", chevron: false)
                row("schedule", "Schedule", "Classes and A/B days", chevron: false)
                row("calendar", "Calendar", "School calendar feed", chevron: false)
                HStack(spacing: 12) {
                    PixelIcon("api", size: 32).foregroundStyle(Theme.dim)
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Sign-ins and keys").font(.system(size: 15, weight: .semibold)).foregroundStyle(Theme.dim)
                        Text("Only on your computer, never sent to the phone").font(.system(size: 12)).foregroundStyle(Theme.dim)
                    }
                    Spacer()
                }
                .pixelCard()

                SectionTitle(text: "About")
                row("app-icon-pixel", "ClassDash", "Early build", tinted: false, chevron: false)
            }
            .navigationTitle("Settings")
        }
    }

    private var connectionLine: String {
        if store.isDemo { return "Sample data" }
        guard let p = store.pairing else { return "Not connected" }
        return p.name + (store.snapshot.map { " · synced " + $0.at.formatted(.relative(presentation: .named)) } ?? "")
    }

    private func row(_ icon: String, _ title: String, _ detail: String, tinted: Bool = true, chevron: Bool = true) -> some View {
        HStack(spacing: 12) {
            if tinted { PixelIcon(icon).foregroundStyle(Theme.text) } else { Image(icon).interpolation(.none).resizable().frame(width: 32, height: 32) }
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(.system(size: 15, weight: .semibold)).foregroundStyle(Theme.text)
                Text(detail).font(.system(size: 12)).foregroundStyle(Theme.dim).lineLimit(1)
            }
            Spacer()
            if chevron { Image(systemName: "chevron.right").font(.system(size: 13, weight: .semibold)).foregroundStyle(Theme.dim) }
        }
        .pixelCard()
    }
}

struct TogglePage: View {
    let title: String
    let toggles: [(String, Binding<Bool>)]

    var body: some View {
        Page {
            ForEach(toggles.indices, id: \.self) { i in
                Toggle(toggles[i].0, isOn: toggles[i].1)
                    .font(.system(size: 15, weight: .semibold))
                    .tint(Theme.new)
                    .pixelCard()
            }
        }
        .navigationTitle(title)
        .navigationBarTitleDisplayMode(.inline)
    }
}

struct ConnectionPage: View {
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        Page {
            if store.isDemo {
                EmptyCard(text: "Showing made-up sample data. Connect to see your own.")
                Button("Connect to my computer") { store.forget() }.buttonStyle(PixelButtonStyle(primary: true))
            } else if let p = store.pairing {
                VStack(alignment: .leading, spacing: 4) {
                    Text(p.name).font(.system(size: 17, weight: .bold))
                    Text(p.url.absoluteString).font(.system(size: 13, design: .monospaced)).foregroundStyle(Theme.dim)
                    if let s = store.snapshot { Text("Last synced \(s.at.formatted(.relative(presentation: .named)))").font(.system(size: 13)).foregroundStyle(Theme.dim) }
                    Text(store.listening ? "Live: changes show as they happen" : "Not live: syncs when you open the app or pull down").font(.system(size: 13)).foregroundStyle(store.listening ? Theme.new : Theme.dim)
                    Text("Certificate \(p.fingerprint.prefix(23))…").font(.system(size: 11, design: .monospaced)).foregroundStyle(Theme.dim)
                }
                .pixelCard()
                if let e = store.lastError { Text(e).font(.system(size: 13)).foregroundStyle(Theme.hot) }
                Button { Task { await store.sync() } } label: {
                    if store.syncing { PixelSpinner(size: 20) } else { Text("Sync now") }
                }
                .buttonStyle(PixelButtonStyle(primary: true))
                Button("Forget this computer") { store.forget() }.buttonStyle(PixelButtonStyle())
                Text("Forgetting removes the key from this phone. To cut it off on the computer too, remove it under Settings → API → Devices there.")
                    .font(.system(size: 12)).foregroundStyle(Theme.dim)
            }
        }
        .navigationTitle("Connection")
        .navigationBarTitleDisplayMode(.inline)
    }
}

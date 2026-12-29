// Settings: what belongs to this phone, then the computer's own settings
// that a paired device is allowed to change. Sign-ins and keys stay on the
// computer and are never sent to the phone.
//
// Widgets aren't built, so their row is left out until they are (TogglePage
// below is for them). "Your computer" only shows the rows so far.

import SwiftUI

struct SettingsView: View {
    @Environment(Store.self) private var store

    var body: some View {
        NavigationStack {
            Page(columns: true) {
                Halves {
                    SectionTitle(text: "This \(deviceWord)")
                    NavigationLink { ConnectionPage().pixelBack() } label: { row("server", "Connection", connectionLine) }
                    if store.mode == .live {
                        NavigationLink { WaitingPage().pixelBack() } label: { waitingRow }
                    }
                    NavigationLink { NotificationsPage().pixelBack() } label: { row("bell", "Notifications", notificationsLine) }
                    NavigationLink { LiveActivityPage().pixelBack() } label: { row("schedule", "Live Activity", LiveDay.shared.running ? "On" : "Today's classes on the Lock Screen") }
                    NavigationLink { AppleAppsPage().pixelBack() } label: { row("calendar", "Reminders and Calendar", AppleAppsPage.line) }
                    NavigationLink { GradesSettingsPage().pixelBack() } label: { row("grades", "Grades", "Graphs and letters") }
                    NavigationLink {
                        Page { TabToggles(); BootSoundToggle() }.navigationTitle("Display").navigationBarTitleDisplayMode(.inline).pixelBack()
                    } label: { row("display", "Display", "Follows the \(deviceWord)") }
                    NavigationLink { SwipesPage().pixelBack() } label: { swipesRow }
                } right: {
                    SectionTitle(text: "Your computer")
                    Text("Changing these from the \(deviceWord) isn't built yet. Use ClassDash on your computer for now.")
                        .font(.system(size: 12)).foregroundStyle(Theme.dim)
                    row("cloud-ok", "Services", "Canvas, Classroom, Edpuzzle, Q", chevron: false)
                    row("schedule", "Schedule", "Classes and A/B days", chevron: false)
                    row("calendar", "Calendar", "School calendar feed", chevron: false)
                    HStack(spacing: 12) {
                        PixelIcon("api", size: 32).foregroundStyle(Theme.dim)
                        VStack(alignment: .leading, spacing: 2) {
                            Text("Sign-ins and keys").font(.system(size: 15, weight: .semibold)).foregroundStyle(Theme.dim)
                            Text("Only on your computer, never sent to the \(deviceWord)").font(.system(size: 12)).foregroundStyle(Theme.dim)
                        }
                        Spacer()
                    }
                    .pixelCard()

                    SectionTitle(text: "About")
                    row("app-icon-pixel", "ClassDash", version, tinted: false, chevron: false)
                }
            }
            .navigationTitle("Settings")
        }
    }

    /// "Version 3.0.0 (4)": the version, and the build TestFlight shows.
    private var version: String {
        let info = Bundle.main.infoDictionary ?? [:]
        let short = info["CFBundleShortVersionString"] as? String ?? "?"
        let build = info["CFBundleVersion"] as? String ?? "?"
        return "Version \(short) (\(build))"
    }

    private var notificationsLine: String {
        let push = Push.shared
        if store.mode != .live { return "After connecting" }
        guard push.on else { return "Off" }
        let on = Push.Kind.allCases.filter(push.kinds.contains).map(\.title)
        return on.isEmpty ? "On, but every kind is off" : on.joined(separator: ", ")
    }

    /// Its icon is the hourglass the pending cards have, at the other rows' size.
    private var waitingRow: some View {
        let text = WaitingLine.text(waiting: store.queue.waiting.count, dropped: store.queue.dropped.count)
        return HStack(spacing: 12) {
            PixelGlyph(kind: .wait, size: 24).foregroundStyle(Theme.text).frame(width: 32, height: 32)
            VStack(alignment: .leading, spacing: 2) {
                Text("Changes waiting").font(.system(size: 15, weight: .semibold)).foregroundStyle(Theme.text)
                Text(text.isEmpty ? "None" : text).font(.system(size: 12)).foregroundStyle(store.queue.dropped.isEmpty ? Theme.dim : Theme.hot).lineLimit(1)
            }
            Spacer()
            Image("open").renderingMode(.template).interpolation(.none).foregroundStyle(Theme.dim)
        }
        .pixelCard()
    }

    private var swipesRow: some View {
        HStack(spacing: 12) {
            PixelGlyph(kind: .swipe, size: 24).foregroundStyle(Theme.text).frame(width: 32, height: 32)
            VStack(alignment: .leading, spacing: 2) {
                Text("Swipes").font(.system(size: 15, weight: .semibold)).foregroundStyle(Theme.text)
                Text("What swiping a card does").font(.system(size: 12)).foregroundStyle(Theme.dim).lineLimit(1)
            }
            Spacer()
            Image("open").renderingMode(.template).interpolation(.none).foregroundStyle(Theme.dim)
        }
        .pixelCard()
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
            // The Back chevron turned around, smaller: this row opens a page.
            if chevron { Image("open").renderingMode(.template).interpolation(.none).foregroundStyle(Theme.dim) }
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
                    if p.remote != nil {
                        Text(store.route == nil ? "Looking for it…" : store.usingRemote ? "Away: through your tunnel" : "At home: straight to the computer")
                            .font(.system(size: 13)).foregroundStyle(Theme.dim)
                    }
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

                AddressSection(title: "At home", current: p.url,
                               hint: "The computer's address on your Wi-Fi, like 192.168.1.20. Change it here if the computer gets a new one, instead of pairing again.",
                               placeholder: "192.168.1.20") { try await store.setHome($0!) }
                AddressSection(title: "Away from home", current: p.remote,
                               hint: "Your tunnel's address, like classdash.example.com. The \(deviceWord) uses it when the home address doesn't answer.",
                               placeholder: "classdash.example.com", removable: true) { try await store.setRemote($0) }

                Button("Forget this computer") { store.forget() }.buttonStyle(PixelButtonStyle())
                Text("Forgetting removes the key from this \(deviceWord). To cut it off on the computer too, remove it under Settings → API → Devices there.")
                    .font(.system(size: 12)).foregroundStyle(Theme.dim)
            }
        }
        .navigationTitle("Connection")
        .navigationBarTitleDisplayMode(.inline)
    }
}

/// One of the computer's addresses: shown, then changed (or for the
/// optional one, added and removed). A new address is saved only once it
/// answers as this same computer (Store.hello).
struct AddressSection: View {
    let title: String
    let current: URL?
    let hint: String
    let placeholder: String
    var removable = false
    let save: (URL?) async throws -> Void

    @State private var editing = false
    @State private var typed = ""
    @State private var saving = false
    @State private var error: String?
    @FocusState private var focused: Bool

    var body: some View {
        PixelHeading(title).frame(maxWidth: .infinity, alignment: .leading)
        if let current, !editing {
            HStack(spacing: 12) {
                Text(current.absoluteString).font(.system(size: 13, design: .monospaced)).lineLimit(1).truncationMode(.middle)
                Spacer()
                Button("Change") { typed = ""; error = nil; editing = true; focused = true }
                    .font(.system(size: 14, weight: .semibold))
                if removable {
                    Button("Remove") { Task { try? await save(nil) } }
                        .font(.system(size: 14, weight: .semibold)).foregroundStyle(Theme.hot)
                }
            }
            .pixelCard()
        } else {
            Text(hint).font(.system(size: 12)).foregroundStyle(Theme.dim).frame(maxWidth: .infinity, alignment: .leading)
            TextField(placeholder, text: $typed)
                .keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
                .focused($focused)
                .onSubmit { Task { await submit() } }
                .pixelField(focused: focused)
            if let error {
                Text(error).font(.system(size: 13, weight: .semibold)).foregroundStyle(Theme.hot)
            }
            HStack(spacing: 10) {
                if current != nil { Button("Cancel") { editing = false; error = nil }.buttonStyle(PixelButtonStyle()) }
                Button { Task { await submit() } } label: {
                    if saving { PixelSpinner(size: 20) } else { Text("Save") }
                }
                .buttonStyle(PixelButtonStyle(primary: current != nil))
                .disabled(saving || typed.trimmingCharacters(in: .whitespaces).isEmpty)
            }
        }
    }

    private func submit() async {
        focused = false
        error = nil
        guard let url = ConnectView.address(typed) else { error = "That doesn't look like an address."; return }
        saving = true
        defer { saving = false }
        do {
            try await save(url)
            typed = ""
            editing = false
        } catch {
            self.error = "Not saved: \(error.localizedDescription)"
        }
    }
}

/// Settings → Display: what the Announcements tab is called, and whether the
/// tabs have words under their icons. "Announcements" is long enough that
/// iOS squeezes every tab to fit it, so it's "Posts" unless chosen.
let announcementsNameKey = "announcementsName"
let tabLabelsKey = "tabLabels"
/// An iPad's top bar shows either names or icons, never both, and an upright
/// iPad mini only fits all five as icons.
@MainActor let tabLabelsNormally = deviceWord != "iPad"

/// The Announcements tab's name, from Settings → Display.
func announcementsName(_ long: Bool) -> String { long ? "Announcements" : "Posts" }

struct TabToggles: View {
    @AppStorage(announcementsNameKey) private var longName = false
    @AppStorage(tabLabelsKey) private var labels = tabLabelsNormally

    var body: some View {
        toggle($longName, "Call it Announcements", "The Posts tab's name. Announcements is longer, so the tabs get narrower.")
        toggle($labels, "Tab names", deviceWord == "iPad" ? "Words instead of icons in the bar at the top. The sidebar always has both." : "Words under the icons in the tab bar.")
    }

    private func toggle(_ on: Binding<Bool>, _ title: String, _ hint: String) -> some View {
        Toggle(isOn: on) {
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(.system(size: 15, weight: .semibold))
                Text(hint).font(.system(size: 13)).foregroundStyle(Theme.dim)
            }
        }
        .tint(Theme.new)
        .pixelCard()
    }
}

// ClassDash for iPhone and iPad. A client of the ClassDash on your computer:
// the computer does the checking, the phone reads its home API (Live.swift)
// and keeps a copy for when there's no signal. Or, without a computer, the
// made-up sample data in Demo.swift.
//
// One app for every screen size: a tab bar on an iPhone, a sidebar on an
// iPad or an unfolded iPhone Duo (.sidebarAdaptable).

import SwiftUI

@main
struct ClassDashApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) private var delegate
    @State private var store = Store.shared
    @State private var booting = true
    @Environment(\.scenePhase) private var phase

    init() {
        // A chunky pixel chevron (the desktop sidebar fold's shape, on a
        // coarser grid) instead of the system one, in every Back button. Settings is
        // where pages get pushed.
        let back = UIImage(named: "back")?.withRenderingMode(.alwaysTemplate)
        UINavigationBar.appearance().backIndicatorImage = back
        UINavigationBar.appearance().backIndicatorTransitionMaskImage = back
    }

    var body: some Scene {
        WindowGroup {
            // The Clottie logo first (Boot.swift); the store syncs underneath it.
            if booting {
                BootView { booting = false }
            } else {
                RootView()
                    .environment(store)
                    .tint(Theme.new)
            }
        }
        .onChange(of: phase) {
            if phase == .active {
                store.forgetRoute()
                // The Live Activity moves on to the class that's on now, even
                // before (or without) a sync.
                Task { await LiveDay.shared.update() }
                // Sample data's widgets follow the made-up day to today's clock.
                if store.isDemo { WidgetFeed.demo(store) }
                Task { await store.sync(); await Push.shared.refresh(store: store); await LiveDay.shared.sendSettings() }
                store.listen()
            }
            else if phase == .background { store.stopListening() }
        }
    }
}

struct RootView: View {
    @Environment(Store.self) private var store
    @AppStorage(announcementsNameKey) private var longName = false
    @AppStorage(tabLabelsKey) private var labels = tabLabelsNormally
    /// An iPad's sidebar is showing, which has room for icons and names.
    @State private var sidebar = false
    @Environment(\.colorScheme) private var scheme
    @State private var tab = 0
    @State private var quick = QuickActions.shared
    /// Waited changes the computer didn't take, told once (they stay listed in
    /// Settings → Changes waiting until cleared).
    @State private var notApplied: String?

    /// A tab's icon, with its name under it unless Settings → Display turned
    /// the names off. Its name stays its accessibility label either way.
    @ViewBuilder private func tabLabel(_ name: String, _ icon: String) -> some View {
        let names = labels || sidebar
        Label { Text(name) } icon: { if names { Image(icon) } else { TabIcon(name: icon) } }.labelStyle(TabLabelStyle(names: names, name: name))
    }

    var body: some View {
        Group { content }
            // Holding the app icon (QuickActions.swift): only once connected,
            // named as the tabs are.
            .onChange(of: store.mode == .none, initial: true) { QuickActions.set(connected: store.mode != .none, longName: longName) }
            .onChange(of: longName) { QuickActions.set(connected: store.mode != .none, longName: longName) }
            .onChange(of: quick.tab, initial: true) {
                if let t = quick.tab { tab = t; quick.tab = nil }
            }
            .onChange(of: store.queue.dropped.count) { was, now in
                if now > was { notApplied = ([notApplied].compactMap { $0 } + store.queue.dropped.suffix(now - was).map(\.line)).joined(separator: "\n\n") }
            }
            .alert("Not changed on your computer", isPresented: Binding(get: { notApplied != nil }, set: { if !$0 { notApplied = nil } })) {
                Button("OK") {}
            } message: { Text(notApplied ?? "") }
    }

    @ViewBuilder private var content: some View {
        if store.mode == .none {
            ConnectView()
        } else {
            TabView(selection: $tab) {
                Tab(value: 0) { TodayView().sidebarShown($sidebar) } label: { tabLabel("Today", "tab-dashboard") }
                Tab(value: 1) { AnnouncementsView().sidebarShown($sidebar) } label: { tabLabel(announcementsName(longName), "tab-announcements") }
                Tab(value: 2) { GradesView().sidebarShown($sidebar) } label: { tabLabel("Grades", "tab-grades") }
                Tab(value: 3) { ScheduleView().sidebarShown($sidebar) } label: { tabLabel("Schedule", "tab-schedule") }
                Tab(value: 4) { SettingsView().sidebarShown($sidebar) } label: { tabLabel("Settings", "tab-settings") }
            }
            .tabViewStyle(.sidebarAdaptable)
            // It doesn't follow a change between light and dark by itself.
            .tabViewSidebarBottomBar { SidebarButtons().environment(\.colorScheme, scheme) }
            // A tap on a widget: classdash://grades and so on (ClassLive/Widgets.swift).
            .onOpenURL { url in
                guard url.scheme == "classdash" else { return }
                if let n = QuickActions.tabs[url.host() ?? ""] { tab = n }
            }
            // The tab bar keeps a name once it's shown, so turning the names
            // off makes a new one (on the same tab).
            .id(labels)
        }
    }
}

/// First launch: pick the computer found on this Wi-Fi (or type its
/// address), then the pairing code from its Settings → API → Pair a Device.
struct ConnectView: View {
    @Environment(Store.self) private var store
    @State private var finder = Finder()
    @State private var chosen: Found?
    @State private var typedAddress = ""
    @State private var code = ""
    @State private var working = false
    @State private var error: String?
    @FocusState private var focus: Field?
    enum Field { case address, code }

    var body: some View {
        ScrollView {
            VStack(spacing: 14) {
                Image("app-icon-pixel").interpolation(.none).resizable().frame(width: 96, height: 96).padding(.top, 48)
                Text("Connect to ClassDash").font(.system(size: 24, weight: .bold))
                Text("The app on your computer does the checking. Your \(deviceWord) keeps a copy, so it still opens with no signal.")
                    .font(.system(size: 14)).foregroundStyle(Theme.dim).multilineTextAlignment(.center)

                PixelHeading("On this Wi-Fi").frame(maxWidth: .infinity, alignment: .leading)
                if finder.found.isEmpty {
                    HStack(spacing: 10) {
                        PixelSpinner(size: 24)
                        Text("Looking… In ClassDash on your computer, turn on Settings → API → Allow LAN access.")
                            .font(.system(size: 13)).foregroundStyle(Theme.dim)
                    }
                    .pixelCard()
                }
                ForEach(finder.found) { f in
                    Button { chosen = f; typedAddress = ""; focus = .code } label: {
                        HStack(spacing: 12) {
                            PixelIcon("server")
                            VStack(alignment: .leading, spacing: 2) {
                                Text(f.name.replacingOccurrences(of: "ClassDash on ", with: "")).font(.system(size: 15, weight: .semibold))
                                Text(f.role == "follower" ? "Follows another computer" : "Found on this Wi-Fi").font(.system(size: 12)).foregroundStyle(Theme.dim)
                            }
                            Spacer()
                            if chosen == f { Image(systemName: "checkmark").font(.system(size: 15, weight: .bold)).foregroundStyle(Theme.new) }
                        }
                        .foregroundStyle(Theme.text)
                        .pixelCard(edge: chosen == f ? Theme.new : Theme.ink)
                    }
                    .buttonStyle(.plain)
                }

                PixelHeading("Or type its address").frame(maxWidth: .infinity, alignment: .leading)
                TextField("192.168.1.20:8734 or your tunnel's address", text: $typedAddress)
                    .keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
                    .focused($focus, equals: .address)
                    .onChange(of: typedAddress) { if !typedAddress.isEmpty { chosen = nil } }
                    .pixelField(focused: focus == .address)

                PixelHeading("Pairing code").frame(maxWidth: .infinity, alignment: .leading)
                Text("On your computer: ClassDash → Settings → API → Pair a Device. On a server without the app, run npm run pair in ClassDash's folder.")
                    .font(.system(size: 12)).foregroundStyle(Theme.dim).frame(maxWidth: .infinity, alignment: .leading)
                TextField("K7M-4QX", text: $code)
                    .textInputAutocapitalization(.characters).autocorrectionDisabled()
                    .font(.system(size: 22, weight: .bold, design: .monospaced))
                    .multilineTextAlignment(.center)
                    .focused($focus, equals: .code)
                    .pixelField(focused: focus == .code)

                if let error {
                    Text(error).font(.system(size: 13, weight: .semibold)).foregroundStyle(Theme.hot).multilineTextAlignment(.center)
                }

                Button { Task { await pair() } } label: {
                    if working { PixelSpinner(size: 20) } else { Text("Connect") }
                }
                .buttonStyle(PixelButtonStyle(primary: true))
                .disabled(working || code.filter { $0.isLetter || $0.isNumber }.count < 6 || (chosen == nil && typedAddress.isEmpty))

                Button("Try it with sample data") { store.useDemo() }
                    .font(.system(size: 14, weight: .semibold)).padding(.top, 8)
            }
            .frame(maxWidth: 420)
            .padding(.horizontal, 24)
            .padding(.bottom, 40)
            .frame(maxWidth: .infinity)
        }
        .background(Theme.bg)
        .onAppear { finder.start() }
        .onDisappear { finder.stop() }
    }

    private func pair() async {
        focus = nil
        working = true
        error = nil
        defer { working = false }
        do {
            let url: URL, name: String, announced: String?
            if let chosen {
                url = try await Finder.resolve(chosen.endpoint)
                name = chosen.name.replacingOccurrences(of: "ClassDash on ", with: "")
                announced = chosen.fingerprint
            } else {
                guard let u = Self.address(typedAddress) else { error = "That doesn't look like an address."; return }
                url = u
                name = u.host() ?? "your computer"
                announced = nil
            }
            try await store.pair(url: url, name: name, code: code, announced: announced)
        } catch {
            self.error = error.localizedDescription
        }
    }

    /// An address as typed: a bare name or IP gets ClassDash's port, anything
    /// with a dot and no port that isn't an IP is a site (a tunnel) on 443,
    /// the same rule sync uses (src/58-sync.js).
    static func address(_ typed: String) -> URL? {
        var t = typed.trimmingCharacters(in: .whitespaces)
        if t.isEmpty { return nil }
        if !t.contains("://") { t = "https://" + t }
        guard var c = URLComponents(string: t), let host = c.host, !host.isEmpty else { return nil }
        c.scheme = "https"
        let isIP = host.allSatisfy { $0.isNumber || $0 == "." } || host.contains(":")
        let isSite = host.contains(".") && !isIP && !host.hasSuffix(".local")
        if c.port == nil && !isSite { c.port = 8734 }
        c.path = ""
        return c.url
    }
}

/// Draws a tab's name under its icon, or just the icon.
struct TabLabelStyle: LabelStyle {
    let names: Bool
    /// For VoiceOver, which would otherwise read the icon's file name.
    let name: String
    func makeBody(configuration: Configuration) -> some View {
        if names { Label(configuration) }
        // An empty name, not none: an iPad's bar keeps the old one otherwise when its sidebar folds.
        else if deviceWord == "iPad" { Label { Text(verbatim: "") } icon: { configuration.icon }.accessibilityLabel(name) }
        else { configuration.icon.accessibilityLabel(name) }
    }
}

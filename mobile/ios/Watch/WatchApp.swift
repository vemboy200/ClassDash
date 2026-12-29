// ClassDash on Apple Watch: the class you're in and how long until the bell,
// what's due, the day's classes and your grades. Four pages, turned with the
// Digital Crown. To look at, not to change things: it shows the last copy the
// iPhone sent (PhoneLink.swift), so it also works away from the iPhone.

import SwiftUI

@main
struct WatchApp: App {
    @WKApplicationDelegateAdaptor(WatchDelegate.self) private var delegate
    @Environment(\.scenePhase) private var phase

    var body: some Scene {
        WindowGroup { RootPages().tint(Theme.new) }
            .onChange(of: phase, initial: true) { if phase == .active { PhoneLink.shared.opened() } }
    }
}

final class WatchDelegate: NSObject, WKApplicationDelegate {
    func applicationDidFinishLaunching() { PhoneLink.shared.start() }

    /// watchOS woke the app because the iPhone sent something: stay up until
    /// it's all been handed over, so the complications get it.
    func handle(_ tasks: Set<WKRefreshBackgroundTask>) {
        for task in tasks {
            guard task is WKWatchConnectivityRefreshBackgroundTask else { task.setTaskCompletedWithSnapshot(false); continue }
            Task { @MainActor in
                await PhoneLink.shared.settle()
                task.setTaskCompletedWithSnapshot(false)
            }
        }
    }
}

struct RootPages: View {
    @State private var link = PhoneLink.shared
    @State private var page = "now"

    var body: some View {
        Group {
            if let data = link.data {
                NavigationStack {
                    TabView(selection: $page) {
                        NowPage(data: data).tag("now")
                        DuePage(data: data).tag("due")
                        ClassesPage(data: data).tag("classes")
                        GradesPage(data: data).tag("grades")
                    }
                    .tabViewStyle(.verticalPage)
                }
            } else {
                EmptyPage()
            }
        }
        .background(Color.black)
        #if DEBUG
        // For pictures from the simulator: simctl launch … -page grades
        .onAppear { if let p = UserDefaults.standard.string(forKey: "page") { page = p } }
        #endif
        // A tap on a complication: classdash://due and so on (WatchFaces/Faces.swift).
        .onOpenURL { url in if url.scheme == "classdash", let host = url.host() { page = host } }
    }
}

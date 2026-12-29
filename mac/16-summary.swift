// "Summary" — a real window for the school digest. Not a browser.
//
// ── Why not Chrome ──
//
// The simpler option was tried first: Chrome can open a page in app mode
// (the --app flag) — a window with no tabs and no address bar.
// Didn't work: when Chrome is already running, a second launch doesn't
// create a new browser, it hands the address to the one already open —
// and command-line flags get DROPPED in the process. You end up with an
// ordinary tab.
//
// That is, behavior depends on whether Chrome happens to be open already.
// That's not something to keep in a system: working half the time means
// not working.
//
// Here the window is drawn by the program itself (WKWebView — the same
// engine Safari uses). Chrome isn't needed at all, and there are no tabs
// by definition.
//
// ── Building it ──
//     swiftc -O -o Summary.app/Contents/MacOS/Summary 16-summary.swift
//     codesign --force -s - Summary.app
// Full details — see 02-что-выяснили.md, the section on the standalone window.

import Cocoa
import WebKit
import UserNotifications
import IOKit.ps
import CryptoKit
import ServiceManagement
#if canImport(FoundationModels)
import FoundationModels
#endif

// THE PROJECT PATH ISN'T HARDCODED.
//
// The notifier finds its own folder easily -- it lives right inside it.
// Summary can't do that: its copy lives in /Applications, so Quick
// Actions can list it and a keyboard shortcut can be bound to it.
//
// So the path gets written into Info.plist at build time (see
// `build.sh`), and only read here. The source keeps no trace of anyone's
// home folder or username -- the project can be published as-is.
//
// FOUR ATTEMPTS NOW, NOT THREE -- A RELEASE BUILD BREAKS THE FIRST TWO.
//
// A build done locally (`npm run build`) bakes in the machine's own real
// path, and that's still the fast path for anyone building from source.
// But a release build (release.sh, RELEASE=1 in build.sh) bakes in no
// path at all, since the builder's own folder would be meaningless on the
// machine that eventually downloads it -- and "next to
// the app" only helps if the app was never moved into /Applications,
// which is exactly where every downloader is expected to put it. Neither
// passive check can work for that case; there's nothing on disk yet that
// says where the project actually lives. So a fourth source, a path
// chosen once and remembered, closes the gap -- see
// promptForProjectFolder() below, and applicationDidFinishLaunching's own
// call to it, for where that actually gets asked.
let projectPathDefaultsKey = "ProjectFolderPath"

func resolveProjectDir() -> (path: String, valid: Bool) {
    // 1. Whatever the build script wrote in.
    if let fromPlist = Bundle.main.object(forInfoDictionaryKey: "ProjectPath") as? String,
       !fromPlist.isEmpty,
       FileManager.default.fileExists(atPath: fromPlist + "/summary.html") {
        return (fromPlist, true)
    }

    // 2. Next to the app itself -- in case it wasn't copied to /Applications.
    let nextToApp = Bundle.main.bundleURL.deletingLastPathComponent().path
    if FileManager.default.fileExists(atPath: nextToApp + "/summary.html") {
        return (nextToApp, true)
    }

    // 3. Chosen once, in a previous launch, via promptForProjectFolder().
    if let saved = UserDefaults.standard.string(forKey: projectPathDefaultsKey),
       FileManager.default.fileExists(atPath: saved + "/summary.html") {
        return (saved, true)
    }

    // 4. Not found by any of the above. Falls back to "next to the app" --
    //    the window will show a blank page unless applicationDidFinishLaunching's
    //    prompt fixes that first, and a blank page is more honest than
    //    opening someone else's summary from a guessed path.
    return (nextToApp, false)
}

var (projectDir, hasValidProjectDir) = resolveProjectDir()
var pagePath: String { projectDir + "/summary.html" }

// BEGIN Swap in app
// Puts a new copy of the app where the old one is. The new one is copied beside
// it first, and the old one is only moved out of the way once that worked, so a
// full disk or a copy that breaks off leaves the installed app as it was.
func swapInApp(from new: String, to destination: String) throws {
    let files = FileManager.default
    let incoming = destination + ".new", old = destination + ".old"
    // Left by an update that was cut off. If only the old one is there, it's the app.
    if !files.fileExists(atPath: destination), files.fileExists(atPath: old) { try files.moveItem(atPath: old, toPath: destination) }
    try? files.removeItem(atPath: incoming)
    try? files.removeItem(atPath: old)
    do { try files.copyItem(atPath: new, toPath: incoming) } catch {
        try? files.removeItem(atPath: incoming)
        throw error
    }
    let had = files.fileExists(atPath: destination)
    if had { try files.moveItem(atPath: destination, toPath: old) }
    do { try files.moveItem(atPath: incoming, toPath: destination) } catch {
        if had { try? files.moveItem(atPath: old, toPath: destination) }
        try? files.removeItem(atPath: incoming)
        throw error
    }
    try? files.removeItem(atPath: old)
}
// END Swap in app

/// Records what the window did with a link, next to the notifier's own log.
///
/// THE WINDOW IS AS SILENT AS THE NOTIFIER WAS.
///
/// Launched from the Dock or Finder, this app has nowhere to print: any
/// error it hits goes into a void. The gap that mattered was the
/// handoff itself -- the page asks for a napominalka:// URL, this code
/// passes it to macOS, and whether macOS actually did anything with it
/// was never recorded. When it silently refused, the result was a
/// button that did nothing, with every visible part of the chain
/// looking perfectly healthy.
//
// BEGIN Window log (test/window-log.test.js compiles this part on its own)
func logWindow(_ text: String) {
    let line = "\(ISO8601DateFormatter().string(from: Date()))  \(text)\n"
    windowLogLock.lock()
    defer { windowLogLock.unlock() }
    // Appends if it can, creates if it can't, and gives up quietly
    // rather than letting logging be the thing that breaks a click.
    // Created readable by this user only.
    let fd = open(projectDir + "/window-log.txt", O_WRONLY | O_APPEND | O_CREAT, 0o600)
    guard fd >= 0 else { return }
    let handle = FileHandle(fileDescriptor: fd, closeOnDealloc: true)
    try? handle.write(contentsOf: Data(line.utf8))
}

// Held for each line, and while cleanWindowLog() swaps the file, so a line
// can't land in the copy that's about to go.
let windowLogLock = NSLock()

// The actions whose argument may be in the log: an id, a version or a word that
// helps work out what a click did. For every other action the log says only that
// there was one. The list is of what MAY be written, not of what mustn't: until
// 3.1.2 it was the other way round, saving the Q password wasn't on it, and the
// password was written here as base64. 21-notifier-actions.js has the same list
// for its own log.
let LOGGED_WITH_ARG: Set<String> = [
    "hide", "unhide", "quiet", "unquiet", "deleteAssignment", "linkAssignments", "unlinkAssignment",
    "virtualDone", "virtualUndone", "virtualHide", "virtualUnhide", "virtualDelete",
    "dismissHeadsUp", "dismissUpdate", "noteVersion", "setupSignIn", "signIn", "discover", "ignoreFound",
    "aiTest", "revokeDevice", "workspaceRemove", "workspaceChat", "workspaceChatClear", "workspaceChatHints", "liveDebug",
]
func actionForLog(_ action: String, _ arg: String) -> String {
    arg.isEmpty || LOGGED_WITH_ARG.contains(action) ? "\(action) \(arg)" : "\(action) (payload not logged)"
}

// A line an older version wrote, without the argument it shouldn't have
// logged. Nil when there's nothing to take out: the line stays as it is, byte
// for byte.
func withoutPayload(_ line: Data) -> Data? {
    for start in ["bridge: ", "napominalka:// (browser-tab fallback): "] {
        // After the time, "2026-10-10T08:00:00Z" and two spaces.
        guard line.count > 22, line.dropFirst(22).starts(with: start.utf8) else { continue }
        let head = line.startIndex + 22 + start.utf8.count
        guard let space = line[head...].firstIndex(of: UInt8(ascii: " ")), space + 1 < line.endIndex else { return nil }
        let action = String(decoding: line[head..<space], as: UTF8.self)
        let arg = line[(space + 1)...]
        if LOGGED_WITH_ARG.contains(action) || arg.elementsEqual("with an unexpected shape, ignored".utf8) { return nil }
        // Already says "(payload not logged)", or was cleaned before.
        if arg.first == UInt8(ascii: "("), arg.last == UInt8(ascii: ")") { return nil }
        return line[..<space] + Data(" (payload removed)".utf8)
    }
    return nil
}

/// Takes the payloads older versions logged out of an existing window log, and
/// answers how many lines had one. Throws with the log as it was if anything
/// goes wrong. Reads it a piece at a time, since the log is never cut short, and
/// holds windowLogLock only for the lines written meanwhile and the swap.
func cleanWindowLog(_ path: String) throws -> Int {
    // A log that's a link to a file elsewhere: that file is the one to clean.
    let file = URL(fileURLWithPath: path).resolvingSymlinksInPath().path
    let old = try FileHandle(forReadingFrom: URL(fileURLWithPath: file))
    defer { try? old.close() }
    let temp = file + ".cleaning"
    // One left by a run that was cut off has only cleaned lines in it.
    unlink(temp)
    let fd = open(temp, O_WRONLY | O_CREAT | O_EXCL, 0o600)
    guard fd >= 0 else { throw POSIXError(POSIXErrorCode(rawValue: errno) ?? .EIO) }
    let new = FileHandle(fileDescriptor: fd, closeOnDealloc: true)
    var swapped = false
    defer { if !swapped { unlink(temp) } }

    var cleaned = 0
    var rest = Data()
    func copyLines() throws {
        var more = true
        while more {
            try autoreleasepool {
                guard let piece = try old.read(upToCount: 1 << 20), !piece.isEmpty else { more = false; return }
                rest.append(piece)
                guard let end = rest.lastIndex(of: 10) else { return }
                var out = Data()
                var from = rest.startIndex
                while from <= end {
                    let newline = rest[from...].firstIndex(of: 10)!
                    let line = rest[from..<newline]
                    if let without = withoutPayload(line) { cleaned += 1; out.append(without) } else { out.append(line) }
                    out.append(10)
                    from = newline + 1
                }
                try new.write(contentsOf: out)
                rest = Data(rest[from...])
            }
        }
    }
    try copyLines()
    windowLogLock.lock()
    defer { windowLogLock.unlock() }
    try copyLines()
    // A last line cut off before its end. Ended if it's cleaned, so the next
    // one written doesn't run on from it.
    if !rest.isEmpty {
        if let without = withoutPayload(rest) { cleaned += 1; rest = without + [10] }
        try new.write(contentsOf: rest)
    }
    if cleaned == 0 {
        // Nothing to take out: the same file, only made private.
        chmod(file, 0o600)
        return 0
    }
    try new.synchronize()
    guard rename(temp, file) == 0 else { throw POSIXError(POSIXErrorCode(rawValue: errno) ?? .EIO) }
    swapped = true
    return cleaned
}

/// At launch, in the background: cleans this project's log once. A try that
/// didn't work is made again at the next launch.
func cleanWindowLogOnce(_ dir: String, isDone: () -> Bool, setDone: () -> Void) {
    let path = dir + "/window-log.txt"
    guard !isDone(), FileManager.default.fileExists(atPath: path) else { return }
    do {
        let cleaned = try cleanWindowLog(path)
        setDone()
        if cleaned > 0 { logWindow("window log: took the payloads out of \(cleaned) older lines") }
    } catch {
        logWindow("window log: couldn't be cleaned, trying again at the next launch: \(error.localizedDescription)")
    }
}
// END Window log

// ── Notifications ──
//
// This used to be a SEPARATE app's job (SHREK Notifier.app, briefly,
// and Напоминалка.app before that), launched fresh every time something
// needed to appear. Now it's this app, one of two ways depending on
// whether this app is already running -- see notify() in
// 05-playwright-draft.js for why there have to be two:
//
//   - NOT running: launched fresh as `ClassDash --notify`
//     (see the bottom of this file), which sets .accessory and calls
//     runNotifyMode() below before any window gets created.
//   - ALREADY running (the window is open): reached via a
//     napominalka://notify open, the same Apple-Event path everything
//     else in the browser-tab fallback uses -- see handleGetURL. macOS
//     does NOT deliver a fresh set of command-line arguments to an
//     already-running single-instance app (confirmed directly: `open -a
//     ... --args --notify` against an already-running instance did
//     nothing at all, silently -- the file was never even read), so
//     --notify alone would make every notification fail exactly when
//     the summary window is left open, which is common. An Apple Event
//     reaches the existing process instead of trying to start a new one.
//
// Both paths call the same postPendingNotification() below -- reads
// уведомление.txt (three lines: title/subtitle/message), posts it, and
// deletes the file right after, same contract as always. Only what
// happens once it's done differs: --notify mode exits the process;
// already-running mode just lets the app carry on exactly as it was.
func postPendingNotification(onDone: @escaping () -> Void) {
    let notifyPath = projectDir + "/уведомление.txt"
    let content = (try? String(contentsOfFile: notifyPath, encoding: .utf8)) ?? ""
    // Deleted right away, same as before -- see the comment on
    // NOTIFY_FILE in 05-playwright-draft.js: leaving it around risks
    // the same text getting shown twice.
    try? FileManager.default.removeItem(atPath: notifyPath)

    guard !content.isEmpty else {
        // Nothing waiting to be shown -- not an error, the collector
        // calls this speculatively and there's often nothing to say.
        onDone()
        return
    }
    let lines = content.components(separatedBy: "\n")
    let title = lines[0]
    let subtitle = lines.count > 1 ? lines[1] : ""
    let body = lines.count > 2 ? lines[2] : ""

    let center = UNUserNotificationCenter.current()

    func post() {
        let notification = UNMutableNotificationContent()
        notification.title = title
        if !subtitle.isEmpty { notification.subtitle = subtitle }
        notification.body = body
        notification.sound = .default
        let request = UNNotificationRequest(identifier: UUID().uuidString,
                                             content: notification, trigger: nil)
        center.add(request) { _ in onDone() }
    }

    // ASKS FOR PERMISSION THE FIRST TIME, RATHER THAN ASSUMING IT AND
    // POSTING INTO THE VOID.
    //
    // `display notification` (the old AppleScript path) never checked
    // at all -- it silently defaulted to "off" the moment the app got
    // renamed, with no indication anything had failed. requestAuthorization
    // is the correct call to make here regardless, but confirmed live:
    // it did NOT surface a visible system prompt in testing -- the
    // first real notification here still needed a manual "Allow
    // notifications" toggle in System Settings -> Notifications, same
    // as before. Whatever the reason (a background-launched, windowless
    // process may not be a context macOS shows that prompt in), that's
    // the honest state of this today: still a manual first grant, not a
    // solved problem, just no longer routed through an app whose PATH
    // silently swallowed the request that got this far in the first
    // place.
    center.getNotificationSettings { settings in
        switch settings.authorizationStatus {
        case .authorized, .provisional:
            post()
        case .notDetermined:
            center.requestAuthorization(options: [.alert, .sound, .badge]) { granted, _ in
                if granted { post() } else { onDone() }
            }
        default:
            // Denied, or some other non-postable state -- nothing to
            // show, and not this process's job to explain why; System
            // Settings already does that if the user goes looking.
            onDone()
        }
    }
}

// The --notify entry point: window-less, one-shot, exits itself once
// postPendingNotification's async work actually finishes.
func runNotifyMode() -> Never {
    postPendingNotification { exit(0) }
    // postPendingNotification is entirely asynchronous, and this
    // function has to return Never -- so the run loop keeps this
    // process alive long enough for its completion handler to actually
    // fire and exit() itself. Without this the process would just quit
    // immediately, before a notification was ever scheduled.
    RunLoop.current.run()
    exit(0) // unreachable in practice; satisfies the Never return type
}

// The --ai-respond entry point: Apple's on-device model for 37-ai.js,
// which can't load Apple's framework from Node. Reads {instructions,
// prompt} (or {check: true}) as JSON on stdin and prints one JSON line,
// {ok, text} or {ok: false, why}, then exits. Window-less like --notify. Nothing it reads or
// answers is logged: it's class text.
//
// Built only with an SDK that has FoundationModels (Xcode 26+); otherwise,
// and before macOS 26, it says so instead. build.sh links the framework
// weakly, so the app still opens on older macOS.
func runAIMode() -> Never {
    func answer(_ object: [String: Any]) -> Never {
        let data = (try? JSONSerialization.data(withJSONObject: object)) ?? Data("{\"ok\":false}".utf8)
        FileHandle.standardOutput.write(data)
        FileHandle.standardOutput.write(Data("\n".utf8))
        exit(0)
    }
    let input = FileHandle.standardInput.readDataToEndOfFile()
    let request = (try? JSONSerialization.jsonObject(with: input)) as? [String: Any] ?? [:]
    let instructions = request["instructions"] as? String ?? ""
    // {"check": true} only asks whether the model can be used (Settings →
    // AI shows it as found), without asking it anything.
    let checkOnly = request["check"] as? Bool ?? false
    let prompt = request["prompt"] as? String ?? ""
    if !checkOnly && prompt.isEmpty { answer(["ok": false, "why": "nothing to ask"]) }
    #if canImport(FoundationModels)
    if #available(macOS 26.0, *) {
        switch SystemLanguageModel.default.availability {
        case .available:
            break
        case .unavailable(.deviceNotEligible):
            answer(["ok": false, "why": "this Mac can't run Apple Intelligence"])
        case .unavailable(.appleIntelligenceNotEnabled):
            answer(["ok": false, "why": "Apple Intelligence is off (turn it on in System Settings)"])
        case .unavailable(.modelNotReady):
            answer(["ok": false, "why": "Apple Intelligence is still downloading, try again later"])
        case .unavailable:
            answer(["ok": false, "why": "Apple Intelligence isn't available"])
        }
        if checkOnly { answer(["ok": true]) }
        Task {
            do {
                let session = instructions.isEmpty
                    ? LanguageModelSession()
                    : LanguageModelSession(instructions: instructions)
                // Greedy: the most likely answer every time, not a sampled
                // one. Reading an announcement wants the same answer twice,
                // not a creative one (the small model invents work otherwise).
                let response = try await session.respond(to: prompt, options: GenerationOptions(sampling: .greedy))
                answer(["ok": true, "text": response.content])
            } catch {
                answer(["ok": false, "why": "Apple Intelligence: \(error.localizedDescription)"])
            }
        }
        RunLoop.current.run()
        exit(0)
    }
    answer(["ok": false, "why": "Apple Intelligence needs macOS 26 or later"])
    #else
    answer(["ok": false, "why": "this ClassDash was built without Apple Intelligence"])
    #endif
}

// Asked for ONLY when resolveProjectDir() found nothing on its own --
// see that function's own comment for the release-build case this
// exists to cover. NEVER called from runNotifyMode(): a background
// notification attempt that can't find its data should just quietly do
// nothing, the same as it already does when уведомление.txt itself is
// missing, not surface a dialog nobody asked for in that moment.
//
// Declines gracefully: if the person cancels, or picks a folder that
// doesn't actually have summary.html in it, this returns nil and the
// caller proceeds exactly as it always did without one -- a blank
// window, not a forced retry loop. It'll ask again next launch.
func promptForProjectFolder() -> String? {
    let panel = NSOpenPanel()
    panel.title = "Locate the ClassDash project folder"
    panel.message = "Choose the folder that has summary.html in it -- " +
        "the one \"npm install\" and \"npm start\" were run inside."
    panel.prompt = "Choose"
    panel.canChooseFiles = false
    panel.canChooseDirectories = true
    panel.allowsMultipleSelection = false
    panel.directoryURL = FileManager.default.homeDirectoryForCurrentUser

    guard panel.runModal() == .OK, let chosen = panel.url?.path else { return nil }

    guard FileManager.default.fileExists(atPath: chosen + "/summary.html") else {
        let alert = NSAlert()
        alert.messageText = "That doesn't look like the right folder"
        alert.informativeText = "No summary.html in there. Run \"npm start\" " +
            "at least once in the actual project folder, then try again."
        alert.runModal()
        return nil
    }

    UserDefaults.standard.set(chosen, forKey: projectPathDefaultsKey)
    return chosen
}

// THE ALTERNATIVE TO promptForProjectFolder() ABOVE: creates a new
// project folder instead of locating an existing one, so a first-time
// setup never needs git or npm run by hand.
//
// Copies the pristine template build.sh bundles into
// Contents/Resources/ProjectTemplate (see its own comment there — no git
// history, no generated data, node_modules included) into wherever the
// user picks, then runs one collection-less --redraw pass so there's a
// real summary.html to load before anything's actually been collected.
// Verified this works against a fully empty project before writing this.
// Everything AFTER the folder is created (browser setup, settings,
// login) happens later, in continueNewProjectSetupIfNeeded() below —
// this function's only job is getting a loadable project folder to
// exist at all.
func setUpNewProject() -> String? {
    let panel = NSOpenPanel()
    panel.title = "Set Up a New ClassDash Project"
    panel.message = "Choose where to create your ClassDash project folder — pick an " +
        "empty folder, or use \"New Folder\" to make one."
    panel.prompt = "Choose"
    panel.canChooseFiles = false
    panel.canChooseDirectories = true
    panel.canCreateDirectories = true
    panel.allowsMultipleSelection = false
    panel.directoryURL = FileManager.default.homeDirectoryForCurrentUser

    guard panel.runModal() == .OK, let chosen = panel.url?.path else { return nil }

    // Only a build.sh-built app has this — a plain `swiftc` compile of
    // just this one file (e.g. for quick local testing) never bundles
    // Contents/Resources at all. Failing here with a clear message is
    // better than copying nothing and leaving a broken half-empty folder.
    guard let resourcePath = Bundle.main.resourcePath else { return nil }
    let templateDir = resourcePath + "/ProjectTemplate"
    guard FileManager.default.fileExists(atPath: templateDir) else {
        let alert = NSAlert()
        alert.messageText = "Can't set up a new project from this copy"
        alert.informativeText = "This build doesn't have the project template bundled in " +
            "it. Use \"I Already Have a Project Folder\" instead, or build ClassDash with " +
            "build.sh, which bundles one."
        alert.alertStyle = .warning
        alert.runModal()
        return nil
    }

    do {
        for item in try FileManager.default.contentsOfDirectory(atPath: templateDir) {
            let dst = chosen + "/" + item
            if FileManager.default.fileExists(atPath: dst) {
                try FileManager.default.removeItem(atPath: dst)
            }
            try FileManager.default.copyItem(atPath: templateDir + "/" + item, toPath: dst)
        }
        try FileManager.default.copyItem(atPath: chosen + "/settings.example.json",
                                          toPath: chosen + "/settings.json")

        // settings.example.json's own canvas field is a fake-but-valid-
        // looking URL ("https://your-school.instructure.com"), not an
        // empty string — and 05-playwright-draft.js's CANVAS_ENABLED
        // check treats ANY non-empty value as "yes, read this", not just
        // a real one. Left as-is, a fresh setup would try to actually
        // read that fake domain and fail, instead of correctly starting
        // in the already-supported "Canvas off" state (an empty string)
        // until the user provides a real one or leaves it blank on
        // purpose — not everyone's school even uses Canvas.
        let settingsPath = chosen + "/settings.json"
        if let data = FileManager.default.contents(atPath: settingsPath),
           var obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
            obj["canvas"] = ""
            if let out = try? JSONSerialization.data(withJSONObject: obj, options: [.prettyPrinted]) {
                try? out.write(to: URL(fileURLWithPath: settingsPath))
            }
        }
    } catch {
        let alert = NSAlert()
        alert.messageText = "Couldn't set up the project folder"
        alert.informativeText = error.localizedDescription
        alert.alertStyle = .warning
        alert.runModal()
        return nil
    }

    runNodeScriptSync("05-playwright-draft.js", args: ["--redraw"], in: chosen)

    UserDefaults.standard.set(chosen, forKey: projectPathDefaultsKey)
    return chosen
}

// The project's settings.json as a dictionary — for the wizard, which needs
// to read a couple of values and write a couple of others without going
// through the settings panel. (Empty if the file is missing or unreadable.)
func readSettingsFile(in dir: String) -> [String: Any] {
    guard let data = FileManager.default.contents(atPath: dir + "/settings.json"),
          let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
    else { return [:] }
    return obj
}

// Read-modify-write, so everything else in the file is left as it was.
func updateSettingsFile(in dir: String, _ changes: [String: Any]) {
    var obj = readSettingsFile(in: dir)
    for (key, value) in changes { obj[key] = value }
    if let out = try? JSONSerialization.data(withJSONObject: obj, options: [.prettyPrinted]) {
        try? out.write(to: URL(fileURLWithPath: dir + "/settings.json"))
    }
}

// Where a project script actually is: flat in the project folder for a
// real, deployed project (ProjectTemplate copied there by the wizard,
// scripts sitting right at the top level — the normal case, everyone but
// this app's own developer). src/ underneath it for the one exception —
// this app's own source checkout pointed at itself as its project folder,
// where the scripts live in src/ and nothing else does (see
// 00-project-root.js's own comment on the Node side of this same split).
// Checked by asking the disk, not by guessing from the folder's shape —
// simplest thing that's actually correct either way.
func scriptPath(_ script: String, in dir: String) -> String {
    let flat = dir + "/" + script
    if FileManager.default.fileExists(atPath: flat) { return flat }
    return dir + "/src/" + script
}

// Which Node runs the scripts: the copy build.sh puts inside the app
// (Contents/Helpers/node), so nobody has to install Node themselves.
// Falls back to a `node` on PATH (via /usr/bin/env, with Homebrew's and
// nodejs.org's folders added by the callers) for an app built without it.
func setNodeCommand(_ process: Process, _ arguments: [String]) {
    let bundled = Bundle.main.bundlePath + "/Contents/Helpers/node"
    if FileManager.default.isExecutableFile(atPath: bundled) {
        process.executableURL = URL(fileURLWithPath: bundled)
        process.arguments = arguments
    } else {
        process.executableURL = URL(fileURLWithPath: "/usr/bin/env")
        process.arguments = ["node"] + arguments
    }
}

// Runs a node script from the given project folder, blocking until it
// exits — for one-shot setup steps (the --redraw pass above, installing
// Brave below) where the next step genuinely can't start until this one
// has actually finished. Same PATH fix runAction() (in Delegate, below)
// already needs: a Dock/Finder-launched app inherits a minimal PATH that
// doesn't include Homebrew's node.
func runNodeScriptSync(_ script: String, args: [String], in dir: String) {
    let process = Process()
    setNodeCommand(process, [scriptPath(script, in: dir)] + args)
    var env = ProcessInfo.processInfo.environment
    let existingPath = env["PATH"] ?? "/usr/bin:/bin:/usr/sbin:/sbin"
    env["PATH"] = "/opt/homebrew/bin:/usr/local/bin:" + existingPath
    // Where Node finds this app to ask Apple Intelligence (37-ai.js).
    env["CLASSDASH_APP_BINARY"] = Bundle.main.executablePath ?? ""
    process.environment = env
    try? process.run()
    process.waitUntilExit()
}

// Like runNodeScriptSync, but hands back what the script printed — for one that
// answers with a result (the template sync below).
func runNodeScriptCapture(_ script: String, args: [String], in dir: String) -> String {
    let process = Process()
    setNodeCommand(process, [scriptPath(script, in: dir)] + args)
    var env = ProcessInfo.processInfo.environment
    let existingPath = env["PATH"] ?? "/usr/bin:/bin:/usr/sbin:/sbin"
    env["PATH"] = "/opt/homebrew/bin:/usr/local/bin:" + existingPath
    // Where Node finds this app to ask Apple Intelligence (37-ai.js).
    env["CLASSDASH_APP_BINARY"] = Bundle.main.executablePath ?? ""
    process.environment = env
    let pipe = Pipe()
    process.standardOutput = pipe
    process.standardError = FileHandle.nullDevice
    do { try process.run() } catch { return "" }
    // Read before waiting: a script that prints more than the pipe holds
    // would otherwise block on writing and never exit.
    let data = pipe.fileHandleForReading.readDataToEndOfFile()
    process.waitUntilExit()
    return String(data: data, encoding: .utf8) ?? ""
}

// Keeps the project folder's scripts in step with this app. The app ships a
// copy of the project and the wizard copies it into the person's folder, but
// nothing ever refreshed that copy: a newer app replaced the old one and left
// the page, the collector and everything else as they were the day the folder
// was made. 30-template-sync.js does the copying (and knows what to leave
// alone — settings, data, and any git checkout, which is what a locally built
// app's project is); it's run from the BUNDLED template because the project
// may be too old to have it. When something actually changed the page is
// redrawn from the new scripts and a running home API server (still the old
// code, in memory) is restarted. A failure here must not stop the app from
// opening, and the sync retries on the next launch.
func syncProjectScripts(from templateDir: String, into projectDir: String) {
    guard FileManager.default.fileExists(atPath: templateDir + "/30-template-sync.js") else { return }
    let output = runNodeScriptCapture("30-template-sync.js", args: [templateDir, projectDir], in: templateDir)
    guard let line = output.split(separator: "\n").last,
          let data = String(line).data(using: .utf8),
          let result = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
          (result["action"] as? String) == "synced" else { return }
    let changed = (result["changed"] as? [Any])?.count ?? 0
    let modules = (result["refreshedModules"] as? Bool) ?? false
    guard changed > 0 || modules else { return }
    NSLog("ClassDash: refreshed %d project scripts from the app's bundled copy", changed)
    runNodeScriptSync("05-playwright-draft.js", args: ["--redraw"], in: projectDir)
    runNodeScriptSync("21-notifier-actions.js", args: ["restartApi"], in: projectDir)
}

// Same, but genuinely fire-and-forget — for --login below, which needs
// to keep running (and its real, visible browser window needs to keep
// existing) for as long as the user takes to actually log in, completely
// independent of anything else happening in this app. Same "started, not
// finished" contract fullCheck() in 21-notifier-actions.js already uses
// for a real collection pass.
//
// UNLIKE fullCheck()'s own fire-and-forget, this reports back whether it
// crashed almost immediately — found the hard way testing this wizard: a
// machine with neither Brave nor a real Chrome install makes login()'s
// own chromium.launchPersistentContext() throw right away, and with no
// feedback at all that silently looked exactly like nothing had
// happened. checkAfter gives it a few seconds (a real login run keeps
// the process alive far longer than that, waiting on the browser window
// closing) before checking process.isRunning — long enough to catch a
// launch failure, short enough not to meaningfully delay the normal case.
// onExit (optional) fires exactly once, the moment the process actually
// terminates — whenever that turns out to be, not just at the fixed
// checkAfter deadline. Added for attemptLogin()'s own Done button,
// which needs to know the real moment --login's browser window has
// actually closed, not just whether it survived the first few seconds.
func runNodeScriptDetached(_ script: String, args: [String], in dir: String,
                            checkAfter: TimeInterval = 3, completion: @escaping (_ crashed: Bool) -> Void,
                            onExit: (() -> Void)? = nil) {
    let process = Process()
    setNodeCommand(process, [scriptPath(script, in: dir)] + args)
    var env = ProcessInfo.processInfo.environment
    let existingPath = env["PATH"] ?? "/usr/bin:/bin:/usr/sbin:/sbin"
    env["PATH"] = "/opt/homebrew/bin:/usr/local/bin:" + existingPath
    // Where Node finds this app to ask Apple Intelligence (37-ai.js).
    env["CLASSDASH_APP_BINARY"] = Bundle.main.executablePath ?? ""
    process.environment = env

    // NOT process.isRunning, checked after the fact — found live testing
    // this: a genuinely still-running login() (independently confirmed
    // via `ps` — a real Brave window was open and working) got reported
    // as crashed anyway. isRunning reads unreliably unless something
    // actually registers to observe the real exit first; a
    // terminationHandler does that, so this tracks the exit directly
    // instead of trusting a poll. Both sides touch hasExited only on the
    // main queue — terminationHandler itself runs on an arbitrary one.
    var hasExited = false
    process.terminationHandler = { _ in
        DispatchQueue.main.async {
            if !hasExited {
                hasExited = true
                onExit?()
            }
        }
    }

    do {
        try process.run()
    } catch {
        DispatchQueue.main.async { completion(true) }
        return
    }
    DispatchQueue.main.asyncAfter(deadline: .now() + checkAfter) {
        completion(hasExited)
    }
}

// BEGIN LiveStatePusher (extracted verbatim by the test harness — keep it self-contained)
/// Pushes the collector's progress, and "a newer page exists", into the page.
///
/// A page opened from disk can't hold a connection or watch a file, so on
/// its own it would have to poll. This app can watch, and can call into the
/// page, so it does the listening: 28-live-state.js leaves small JSON
/// files in `live/`, and whenever anything in that folder changes this reads
/// them and hands the page both as one call to window.classdashLiveChanged
/// (see "Live updates" in 08-page.js). It also pushes once as each page
/// finishes loading, because a page that has just loaded missed everything
/// that was pushed before it existed.
///
/// The FOLDER is watched, not the files: they're replaced by renaming a
/// temp file over them, which a watch on the old file's inode never sees.
/// Each change is debounced — one write is several events, and there are
/// two files — so the page gets one call, not five.
///
/// What gets pushed is re-serialized JSON, never the file's text run as
/// script: a file that isn't valid JSON becomes `null` ("no news"), not
/// something the page executes.
final class LiveStatePusher {
    private let dir: String
    private let evaluate: (String) -> Void
    private var source: DispatchSourceFileSystemObject?
    private var pending = false

    init(projectDir: String, evaluate: @escaping (String) -> Void) {
        self.dir = projectDir + "/live"
        self.evaluate = evaluate
    }

    func start() {
        stop()
        try? FileManager.default.createDirectory(atPath: dir, withIntermediateDirectories: true)
        let fd = open(dir, O_EVTONLY)
        if fd < 0 {
            logWindow("live watcher: couldn't open \(dir)")
            return
        }
        let src = DispatchSource.makeFileSystemObjectSource(
            fileDescriptor: fd, eventMask: [.write, .extend, .delete, .rename], queue: .main)
        src.setEventHandler { [weak self, weak src] in
            guard let self = self, let src = src else { return }
            self.schedulePush()
            // The folder itself was removed or replaced (a project reset):
            // this watch is on the old one, so start over on whatever's there.
            if src.data.contains(.delete) || src.data.contains(.rename) {
                DispatchQueue.main.asyncAfter(deadline: .now() + 1) { self.start() }
            }
        }
        src.setCancelHandler { close(fd) }
        src.resume()
        source = src
    }

    func stop() {
        source?.cancel()
        source = nil
    }

    private func schedulePush() {
        if pending { return }
        pending = true
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.05) { [weak self] in
            self?.pending = false
            self?.push()
        }
    }

    func push() {
        func read(_ name: String) -> String {
            guard let data = FileManager.default.contents(atPath: dir + "/" + name),
                  let object = try? JSONSerialization.jsonObject(with: data, options: [.fragmentsAllowed]),
                  let clean = try? JSONSerialization.data(withJSONObject: object, options: [.fragmentsAllowed]),
                  let text = String(data: clean, encoding: .utf8) else { return "null" }
            return text
        }
        evaluate("window.classdashLiveChanged && window.classdashLiveChanged({run: \(read("check-run.json")), version: \(read("page-version.json")), scan: \(read("ai-scan.json"))});")
    }
}
// END LiveStatePusher

// MARK: - PDF workspace (46-workspace.js)

// THE WORKSPACE'S OWN ADDRESS, classdash-ws://app/.
//
// The workspace is a panel over the main page, like the Grades center, but
// its page sits in a frame of its own: it loads PDF.js as a module, starts
// its worker and fetch()es the PDF and what was written on it, and WebKit
// allows none of that from a file:// page. Served from an address of its
// own, all of it just works. The frame talks to the main page, which
// passes its messages on through the bridge (see 46-workspace.js). It answers only these, never any other file in the project:
//   /workspace.html                the desk (written by 50-desk.js)
//   /workspace-pdf.html            a PDF pane's page (46-workspace.js)
//   /pdf-lib.min.js                pdf-lib, for Export
//   /pdfjs/pdf.min.mjs, /pdfjs/pdf.worker.min.mjs
//   /doc/<id>/source.pdf | meta.json | ink.json
let workspaceScheme = "classdash-ws"

final class WorkspaceSchemeHandler: NSObject, WKURLSchemeHandler {
    static func file(for path: String) -> (String, String)? {
        let pdfjs = projectDir + "/node_modules/pdfjs-dist/legacy/build/"
        switch path {
        case "/workspace.html": return (projectDir + "/workspace.html", "text/html; charset=utf-8")
        case "/workspace-pdf.html": return (projectDir + "/workspace-pdf.html", "text/html; charset=utf-8")
        case "/pdf-lib.min.js": return (scriptPath("pdf-lib.min.js", in: projectDir), "text/javascript")
        case "/pdfjs/pdf.min.mjs": return (pdfjs + "pdf.min.mjs", "text/javascript")
        case "/pdfjs/pdf.worker.min.mjs": return (pdfjs + "pdf.worker.min.mjs", "text/javascript")
        default: break
        }
        let parts = path.split(separator: "/").map(String.init)
        guard parts.count == 3, parts[0] == "doc", isWorkspaceId(parts[1]) else { return nil }
        switch parts[2] {
        case "source.pdf": return (projectDir + "/workspace/\(parts[1])/source.pdf", "application/pdf")
        case "meta.json", "ink.json": return (projectDir + "/workspace/\(parts[1])/\(parts[2])", "application/json")
        default: return nil
        }
    }

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url else { return }
        var status = 404
        var body = Data()
        var type = "text/plain"
        if let (file, mime) = WorkspaceSchemeHandler.file(for: url.path),
           let data = FileManager.default.contents(atPath: file) {
            status = 200
            body = data
            type = mime
        }
        let response = HTTPURLResponse(url: url, statusCode: status, httpVersion: "HTTP/1.1",
                                       headerFields: ["Content-Type": type,
                                                      "Content-Length": String(body.count),
                                                      "Cache-Control": "no-store"])!
        task.didReceive(response)
        task.didReceive(body)
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}

func isWorkspaceId(_ id: String) -> Bool {
    return id.count == 16 && id.allSatisfy { "0123456789abcdef".contains($0) }
}

// What the workspace page sends that the app writes itself (see
// handleNativeSetupAction): a save and an export can be megabytes, far past
// what a command line takes, so they never go to the actions script.
enum WorkspaceFiles {
    // {doc, ink} → workspace/<doc>/ink.json, whole or not at all.
    static func save(_ arg: String) -> [String: Any] {
        guard let data = arg.data(using: .utf8),
              let payload = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let doc = payload["doc"] as? String, isWorkspaceId(doc),
              let ink = payload["ink"] as? [String: Any] else { return ["ok": false, "why": "bad save"] }
        let dir = projectDir + "/workspace/" + doc
        guard FileManager.default.fileExists(atPath: dir + "/source.pdf") else { return ["ok": false, "why": "no such PDF"] }
        do {
            let out = try JSONSerialization.data(withJSONObject: ink)
            try out.write(to: URL(fileURLWithPath: dir + "/ink.json"), options: .atomic)
            return ["ok": true]
        } catch {
            return ["ok": false, "why": error.localizedDescription]
        }
    }

    // {doc, name, data (base64)} → wherever the save panel says.
    static func export(_ arg: String, window: NSWindow, done: @escaping ([String: Any]) -> Void) {
        guard let raw = arg.data(using: .utf8),
              let payload = try? JSONSerialization.jsonObject(with: raw) as? [String: Any],
              let b64 = payload["data"] as? String,
              let pdf = Data(base64Encoded: b64) else { done(["ok": false, "why": "bad export"]); return }
        let name = ((payload["name"] as? String) ?? "Export.pdf")
            .replacingOccurrences(of: "/", with: "-").replacingOccurrences(of: ":", with: "-")
        let panel = NSSavePanel()
        panel.allowedContentTypes = [.pdf]
        panel.nameFieldStringValue = name
        panel.beginSheetModal(for: window) { response in
            guard response == .OK, let url = panel.url else { done(["ok": false, "cancelled": true]); return }
            do {
                try pdf.write(to: url, options: .atomic)
                done(["ok": true])
            } catch {
                done(["ok": false, "why": error.localizedDescription])
            }
        }
    }

    // The file picker for Open a PDF…; the actions script copies it in.
    static func pickPdf(window: NSWindow, done: @escaping (String?) -> Void) {
        let panel = NSOpenPanel()
        panel.title = "Open a PDF"
        panel.allowedContentTypes = [.pdf]
        panel.allowsMultipleSelection = false
        panel.beginSheetModal(for: window) { response in
            done(response == .OK ? panel.url?.path : nil)
        }
    }

    static func json(_ result: [String: Any]) -> String {
        guard let data = try? JSONSerialization.data(withJSONObject: result),
              let text = String(data: data, encoding: .utf8) else { return "{\"ok\":false}" }
        return text
    }
}
// END Workspace

// MARK: - Web panes (50-desk.js)

// THE DESK'S WEB PANES, DRAWN BY THE APP.
//
// A web page can't go in the desk's own page: Google, Microsoft and most
// sites refuse to be framed, and their sign-in wouldn't work there anyway.
// So each web pane is a real browser view of its own, laid over the box the
// desk leaves for it. The desk says where the boxes are (webPane layout,
// in the window's own CSS pixels, through the main page), and hears back
// where each page has got to (classdashWebPane in 08-page.js).
//
// Its own sign-in: one store for every web pane, apart from Safari's, from
// the main page's and from the browser the checks use. It says it's Safari
// (it is Safari's engine): left as WebKit's default, Google can tell it's a
// view inside an app and won't always let it sign in. Tested with a real
// Google sign-in on 2026-10-30 (it can sit on a blank accounts.google.com
// page for a while before going through; the loading bar covers that).
//
// Closing the workspace closes the pages (closeAll): each view is a WebKit
// process of its own, a Doc a few hundred MB, and nothing should keep
// running in the background. The desk opens them again on the address it
// kept. A pane that's gone from the layout loses its view too.
final class WebPanes: NSObject, WKNavigationDelegate, WKUIDelegate {
    static let storeId = UUID(uuidString: "4F7C2B1A-8E3D-4C5B-9A6F-1D2E3C4B5A60")!
    weak var window: NSWindow?
    weak var host: WKWebView?
    let tell: (String) -> Void
    var views: [String: WKWebView] = [:]
    var watching: [String: [NSKeyValueObservation]] = [:]
    var popups: [NSWindow] = []
    var downloads: [ObjectIdentifier: URL] = [:]

    init(window: NSWindow, host: WKWebView, tell: @escaping (String) -> Void) {
        self.window = window
        self.host = host
        self.tell = tell
    }

    lazy var config: WKWebViewConfiguration = {
        let c = WKWebViewConfiguration()
        if #available(macOS 14.0, *) {
            c.websiteDataStore = WKWebsiteDataStore(forIdentifier: WebPanes.storeId)
        }
        c.applicationNameForUserAgent = WebPanes.safariName()
        c.preferences.javaScriptCanOpenWindowsAutomatically = true
        return c
    }()

    // "Version/<this Mac's Safari> Safari/605.1.15", the end of Safari's own.
    static func safariName() -> String {
        var version = "18.0"
        if let info = NSDictionary(contentsOfFile: "/Applications/Safari.app/Contents/Info.plist"),
           let v = info["CFBundleShortVersionString"] as? String, !v.isEmpty {
            version = v
        }
        return "Version/\(version) Safari/605.1.15"
    }

    // One op from the desk: layout, load, nav or closeAll.
    func handle(_ arg: String) -> [String: Any] {
        guard let data = arg.data(using: .utf8),
              let op = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let kind = op["op"] as? String else { return ["ok": false, "why": "bad op"] }
        switch kind {
        case "layout":
            let panes = (op["panes"] as? [[String: Any]]) ?? []
            var keep = Set<String>()
            for p in panes {
                guard let id = p["id"] as? String, WebPanes.isPaneId(id) else { continue }
                keep.insert(id)
                let show = (p["show"] as? Bool) == true
                var view = views[id]
                if view == nil, show, let start = p["start"] as? String, let url = WebPanes.webURL(start) {
                    view = make(id)
                    view?.load(URLRequest(url: url))
                }
                guard let v = view else { continue }
                place(v, x: num(p["x"]), y: num(p["y"]), w: num(p["w"]), h: num(p["h"]))
                v.isHidden = !show
            }
            for (id, v) in views where !keep.contains(id) { drop(id, v) }
        case "load":
            guard let id = op["id"] as? String, WebPanes.isPaneId(id),
                  let s = op["url"] as? String, let url = WebPanes.webURL(s) else { return ["ok": false, "why": "bad load"] }
            let v = views[id] ?? make(id)
            v.load(URLRequest(url: url))
        case "nav":
            guard let id = op["id"] as? String, let v = views[id] else { return ["ok": false, "why": "no such pane"] }
            switch op["cmd"] as? String {
            case "back": v.goBack()
            case "forward": v.goForward()
            case "reload": v.reload()
            default: return ["ok": false, "why": "bad nav"]
            }
        case "closeAll":
            for (id, v) in views { drop(id, v) }
        default:
            return ["ok": false, "why": "bad op"]
        }
        return ["ok": true]
    }

    static func isPaneId(_ id: String) -> Bool {
        return !id.isEmpty && id.count <= 12 && id.allSatisfy { $0.isASCII && ($0.isLowercase || $0.isNumber) }
    }
    static func webURL(_ s: String) -> URL? {
        guard let url = URL(string: s), let scheme = url.scheme?.lowercased(), scheme == "https" || scheme == "http" else { return nil }
        return url
    }
    private func num(_ v: Any?) -> CGFloat { return CGFloat((v as? NSNumber)?.doubleValue ?? 0) }

    private func make(_ id: String) -> WKWebView {
        let v = WKWebView(frame: .zero, configuration: config)
        v.navigationDelegate = self
        v.uiDelegate = self
        v.allowsBackForwardNavigationGestures = true
        v.isHidden = true
        // Kept the same distance from the top as the window resizes; the
        // desk sends new sizes itself.
        v.autoresizingMask = [.minYMargin]
        if #available(macOS 13.3, *) { v.isInspectable = true }
        window?.contentView?.addSubview(v)
        views[id] = v
        let send: (WKWebView) -> Void = { [weak self] w in self?.report(id, w) }
        watching[id] = [
            v.observe(\.url) { w, _ in send(w) },
            v.observe(\.title) { w, _ in send(w) },
            v.observe(\.isLoading) { w, _ in send(w) },
            v.observe(\.canGoBack) { w, _ in send(w) },
            v.observe(\.canGoForward) { w, _ in send(w) },
        ]
        return v
    }

    // ── What the AI may see (webCapture) ──
    //
    // Just before the AI pane asks, the pages set to Text or Image are saved
    // where the AI's read_web_page tool reads them (workspace/web/<pane>.json,
    // and <pane>.png for Image), and the AI pane deletes them when the
    // answer's in. Only panes the desk names, only then. The text is read in
    // a script world of ClassDash's own, so the page's scripts can't see or
    // change it. A Google Doc, Slides or Sheets draws its text itself rather
    // than as words on the page, so its own text export is asked for
    // instead (read-only, with the pane's sign-in).
    static let readScript = """
    const u = new URL(location.href);
    const m = u.hostname === 'docs.google.com' && u.pathname.match(/^\\/(document|presentation|spreadsheets)(?:\\/u\\/\\d+)?\\/d\\/([A-Za-z0-9_-]+)/);
    let text = '', how = 'page';
    if (m) {
      const gid = (u.hash.match(/gid=(\\d+)/) || [])[1];
      const path = m[1] === 'document' ? `/document/d/${m[2]}/export?format=txt`
        : m[1] === 'presentation' ? `/presentation/d/${m[2]}/export/txt`
        : `/spreadsheets/d/${m[2]}/export?format=csv${gid ? '&gid=' + gid : ''}`;
      try { const r = await fetch(path, { credentials: 'include' }); if (r.ok) { text = await r.text(); how = 'export'; } } catch (e) {}
    }
    if (!text) text = document.body ? document.body.innerText : '';
    return { title: document.title, url: location.href, text: String(text).slice(0, 60000), how };
    """

    func capture(_ arg: String, dir: String, done: @escaping ([String: Any]) -> Void) {
        guard let data = arg.data(using: .utf8),
              let op = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let panes = op["panes"] as? [[String: Any]] else { done(["ok": false, "why": "bad capture"]); return }
        let fm = FileManager.default
        try? fm.removeItem(atPath: dir)
        try? fm.createDirectory(atPath: dir, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
        let group = DispatchGroup()
        var saved: [String] = []
        for p in panes {
            guard let id = p["id"] as? String, WebPanes.isPaneId(id), let v = views[id], v.url != nil else { continue }
            group.enter()
            v.callAsyncJavaScript(WebPanes.readScript, arguments: [:], in: nil, in: .defaultClient) { result in
                if case .success(let value) = result, let page = value as? [String: Any],
                   let json = try? JSONSerialization.data(withJSONObject: page) {
                    fm.createFile(atPath: dir + "/" + id + ".json", contents: json, attributes: [.posixPermissions: 0o600])
                    saved.append(id)
                }
                group.leave()
            }
            if (p["image"] as? Bool) == true {
                group.enter()
                let shot = WKSnapshotConfiguration()
                // Wide enough to read, small enough to send: 1280 at most.
                shot.snapshotWidth = NSNumber(value: Double(min(v.bounds.width, 1280)))
                v.takeSnapshot(with: shot) { image, _ in
                    if let png = image.flatMap(WebPanes.png) {
                        fm.createFile(atPath: dir + "/" + id + ".png", contents: png, attributes: [.posixPermissions: 0o600])
                    }
                    group.leave()
                }
            }
        }
        group.notify(queue: .main) { done(["ok": true, "saved": saved.count]) }
    }

    // One pixel per point: a Retina screen's doubled ones would only make
    // the picture bigger to send, not easier to read.
    static func png(_ image: NSImage) -> Data? {
        let w = Int(image.size.width), h = Int(image.size.height)
        guard w > 0, h > 0, let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: w, pixelsHigh: h, bitsPerSample: 8, samplesPerPixel: 4,
                                                        hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0) else { return nil }
        rep.size = NSSize(width: w, height: h)
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
        image.draw(in: NSRect(x: 0, y: 0, width: w, height: h))
        NSGraphicsContext.restoreGraphicsState()
        return rep.representation(using: .png, properties: [:])
    }

    private func drop(_ id: String, _ v: WKWebView) {
        watching[id] = nil
        v.stopLoading()
        v.removeFromSuperview()
        views[id] = nil
    }

    // The desk's box, in the main page's CSS pixels, to the window's own
    // points: the content view isn't flipped, the page is.
    private func place(_ v: WKWebView, x: CGFloat, y: CGFloat, w: CGFloat, h: CGFloat) {
        guard let host = host else { return }
        var zoom: CGFloat = 1
        if #available(macOS 11.0, *) { zoom = host.pageZoom }
        let f = host.frame
        v.frame = NSRect(x: f.minX + x * zoom, y: f.maxY - (y + h) * zoom, width: max(0, w * zoom), height: max(0, h * zoom))
    }

    private func report(_ id: String, _ v: WKWebView) {
        let ev: [String: Any] = [
            "id": id,
            "url": v.url?.absoluteString ?? "",
            "title": v.title ?? "",
            "loading": v.isLoading,
            "back": v.canGoBack,
            "forward": v.canGoForward,
        ]
        send(ev)
    }
    private func send(_ ev: [String: Any]) {
        guard let data = try? JSONSerialization.data(withJSONObject: ev),
              let json = String(data: data, encoding: .utf8) else { return }
        tell("window.classdashWebPane && window.classdashWebPane(\(json));")
    }
    private func paneId(_ v: WKWebView) -> String? { return views.first(where: { $0.value === v })?.key }

    // Only web addresses load in a pane; anything else (mailto:, zoommtg:...)
    // goes to the app that opens it.
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url, let scheme = url.scheme?.lowercased() else { decisionHandler(.cancel); return }
        if ["http", "https", "about", "blob", "data"].contains(scheme) { decisionHandler(.allow); return }
        NSWorkspace.shared.open(url)
        decisionHandler(.cancel)
    }

    // What the view can't show, it downloads (Docs' File → Download).
    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        if response.canShowMIMEType { decisionHandler(.allow); return }
        if #available(macOS 11.3, *) { decisionHandler(.download) } else { decisionHandler(.cancel) }
    }

    // A real pop-up (a sign-in window, sized by the page) gets a window of
    // its own; a link that only wants a new tab opens in the same pane.
    func webView(_ webView: WKWebView, createWebViewWith config: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if windowFeatures.width == nil && windowFeatures.height == nil {
            if let url = action.request.url { webView.load(URLRequest(url: url)) }
            return nil
        }
        let popup = WKWebView(frame: .zero, configuration: config)
        popup.uiDelegate = self
        popup.navigationDelegate = self
        let w = CGFloat(windowFeatures.width?.doubleValue ?? 520), h = CGFloat(windowFeatures.height?.doubleValue ?? 680)
        let win = NSWindow(contentRect: NSRect(x: 0, y: 0, width: w, height: h), styleMask: [.titled, .closable, .resizable], backing: .buffered, defer: false)
        win.contentView = popup
        win.isReleasedWhenClosed = false
        win.center()
        win.makeKeyAndOrderFront(nil)
        popups.append(win)
        return popup
    }
    func webViewDidClose(_ webView: WKWebView) {
        if let win = popups.first(where: { $0.contentView === webView }) {
            win.close()
            popups.removeAll { $0 === win }
        }
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let a = NSAlert(); a.messageText = message; a.runModal(); completionHandler()
    }
    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let a = NSAlert(); a.messageText = message; a.addButton(withTitle: "OK"); a.addButton(withTitle: "Cancel")
        completionHandler(a.runModal() == .alertFirstButtonReturn)
    }
    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
        let a = NSAlert(); a.messageText = prompt; a.addButton(withTitle: "OK"); a.addButton(withTitle: "Cancel")
        let field = NSTextField(frame: NSRect(x: 0, y: 0, width: 260, height: 24))
        field.stringValue = defaultText ?? ""
        a.accessoryView = field
        completionHandler(a.runModal() == .alertFirstButtonReturn ? field.stringValue : nil)
    }
    // Uploading (a file to Drive, to Classroom).
    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        panel.canChooseDirectories = parameters.allowsDirectories
        completionHandler(panel.runModal() == .OK ? panel.urls : nil)
    }
}

// Downloads go to ~/Downloads under their own name (a number added if it's
// taken), and the pane says so.
@available(macOS 11.3, *)
extension WebPanes: WKDownloadDelegate {
    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
        download.delegate = self
    }
    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = self
    }
    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
        let dir = FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask)[0]
        let name = (suggestedFilename as NSString).lastPathComponent.isEmpty ? "download" : (suggestedFilename as NSString).lastPathComponent
        let base = (name as NSString).deletingPathExtension, ext = (name as NSString).pathExtension
        var url = dir.appendingPathComponent(name)
        var n = 2
        while FileManager.default.fileExists(atPath: url.path) {
            url = dir.appendingPathComponent(ext.isEmpty ? "\(base) \(n)" : "\(base) \(n).\(ext)")
            n += 1
        }
        downloads[ObjectIdentifier(download)] = url
        completionHandler(url)
    }
    func downloadDidFinish(_ download: WKDownload) {
        guard let url = downloads.removeValue(forKey: ObjectIdentifier(download)),
              let v = download.webView, let id = paneId(v) else { return }
        send(["id": id, "downloaded": url.lastPathComponent])
    }
    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        downloads[ObjectIdentifier(download)] = nil
    }
}
// END Web panes

// What a napominalka:// link may run. Any website can offer one of these links, and
// all it takes is a click on the browser's "Open ClassDash?", so they get only what
// does no harm and is easily undone. Everything else needs the window's own bridge:
// a link must never be able to change settings, hand out or take away access, or
// sync this computer to someone else's. restartApi only makes the server start again.
let LINK_ACTIONS: Set<String> = ["hide", "unhide", "quiet", "unquiet", "restartApi"]
func linkMayRun(_ action: String) -> Bool { LINK_ACTIONS.contains(action) }

class Delegate:NSObject, NSApplicationDelegate, NSMenuDelegate, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
    var window: NSWindow!
    var web: WKWebView!
    var livePusher: LiveStatePusher?
    var webPanes: WebPanes?

    // Set true only by setUpNewProject() succeeding — gates
    // continueNewProjectSetupIfNeeded() so an existing-folder launch
    // (the ordinary case, every time after the very first) never sees
    // the browser/settings/login prompts meant for a brand new setup.
    var isNewProjectSetup = false

    // When set, writeBrowserPathSetting() hands the chosen path here instead of
    // writing settings.json. Used while the settings page itself is asking for a
    // browser (Setup → Choose Browser…, Advanced → Choose App…): the page's
    // panel is open with its own copy of every field, so a write to the file
    // underneath it would be overwritten by the panel's next save. Instead the
    // path goes back to the page, which puts it in its field and saves it with
    // the rest when the panel closes.
    var browserPathSink: ((String) -> Void)?

    // Runs once, the next time the page finishes loading — for a wizard
    // step that has just rewritten settings.json and must not open the
    // settings panel until the page has been reloaded from it (see
    // continueCanvasOnlySetup()).
    var afterNextPageLoad: (() -> Void)?

    // Whether the DISPLAY is currently asleep — not whether the whole
    // Mac is. Full system sleep freezes this process entirely,
    // including any timer; nothing here could run during it anyway, so
    // there's nothing useful to track. Display-asleep is the state that
    // actually matters: screen off, nobody at the machine, system still
    // fully running. See setupAutoFreshCheck() below.
    var isDisplayAsleep = false
    var autoFreshCheckTimer: Timer?
    // The menu bar item: the server's face (see setupMenuBar()).
    var menuBarItem: NSStatusItem?
    var menuBarStatusItems: [NSMenuItem] = []
    // Loading the page from the server (see show()): how many tries so far,
    // and the thin bar across the top while a page loads.
    var servedAttempts = 0
    // Showing connecting.html while the server's page is asked for, which
    // only starts once that screen is up (didFinish), and showing the page
    // from disk because the server couldn't be reached.
    var connectingFirst = false
    var offline = false
    // The boot screen is up (see bootThenShow()), and the sound playing with
    // it, if chosen: kept here, or it stops as soon as it's let go of.
    var booting = false
    var bootSound: NSSound?
    var servedRetry: DispatchWorkItem?
    var loadingBar: NSView?
    var loadingObservation: NSKeyValueObservation?
    var updateCheckTimer: Timer?
    var installPromptTimer: Timer?
    // Which ready version this launch has already asked about and been
    // told "Later" for — without this, the 60-second poll would show
    // the same NSAlert again every minute for as long as it stays
    // undismissed. Session-only, deliberately not written to disk: a
    // fresh launch means asking again, same as any other updater.
    var declinedInstallVersion: String?

    // WHEN THE LAST OUTGOING LINK WAS HANDED TO macOS.
    //
    // Handing a URL to NSWorkspace launches whatever app owns it, which
    // means THIS app stops being the active one for a moment; when the
    // other app quits or the user comes back, this one becomes active
    // again — and applicationDidBecomeActive used to reload the page
    // right then, unconditionally.
    //
    // That used to eat every settings save: the page would set "Saved.
    // Checking now…" and start a 30-second timer to refresh itself once
    // the collection finished, and the reload destroyed both a fraction
    // of a second later, before the collection was anywhere near done.
    // Save, hide, and check no longer go through NSWorkspace at all —
    // they go straight through the bridge below, which never moves focus
    // away, so that race can't happen for them anymore.
    //
    // What's left needing this guard is only genuine outgoing links —
    // "open in Classroom", and the napominalka:// fallback used when this
    // page is opened as a plain browser tab instead of in this window.
    // Those really do send focus elsewhere, so the guard stays.
    var lastHandoff: Date?

    // REGISTERED IN willFinishLaunching, NOT didFinishLaunching.
    //
    // A napominalka:// open (someone clicked hide/quiet/save from the
    // page loaded in a plain browser tab, with no window of this app
    // already up) can arrive as part of the SAME launch that's starting
    // right now -- macOS queues the "open URL" Apple Event for delivery
    // once the app is ready. Registering the handler here, before
    // launch actually finishes, is what makes sure it's ready in time
    // to catch that queued event instead of missing it.
    func applicationWillFinishLaunching(_ notification: Notification) {
        NSAppleEventManager.shared().setEventHandler(
            self,
            andSelector: #selector(handleGetURL(_:withReplyEvent:)),
            forEventClass: AEEventClass(kInternetEventClass),
            andEventID: AEEventID(kAEGetURL))
    }

    // THE REPLACEMENT FOR 07-notifier.applescript'S on open location.
    //
    // Used only when this page is opened as a plain browser tab instead
    // of in this window -- inside the window, dispatchAction() in
    // 08-page.js always prefers the bridge above instead. When it DOES
    // fire, this simply lets the launch become a normal one: the window
    // opens (or comes forward, if it was already open) AND the action
    // runs, via the exact same runAction() the bridge itself uses below.
    //
    // No attempt is made here to suppress the window for this case, on
    // purpose. That would mean answering "is this Apple Event about to
    // arrive as part of the CURRENT launch, or is it something else" —
    // and that's not knowable reliably: this event is delivered
    // asynchronously, on macOS's own schedule, and there is no safe
    // ordering guarantee against applicationDidFinishLaunching already
    // having built the window by the time this runs. Racing against
    // that would trade a working feature for an intermittent one to
    // save a window popping up in what's already an unusual, secondary
    // way to use this page.
    //
    // PARSED FROM THE RAW STRING, NOT A URL(string:). Mirrors
    // 07-notifier.applescript's dispatch() exactly, deliberately: ids
    // arrive percent-encoded and must reach 21-notifier-actions.js
    // exactly as sent, not decoded and re-encoded by a URL parser that
    // was never asked to do that.
    @objc func handleGetURL(_ event: NSAppleEventDescriptor, withReplyEvent: NSAppleEventDescriptor) {
        guard let raw = event.paramDescriptor(forKeyword: AEKeyword(keyDirectObject))?.stringValue,
              let schemeRange = raw.range(of: "://") else {
            logWindow("handleGetURL: no usable URL in the event")
            return
        }
        let afterScheme = String(raw[schemeRange.upperBound...])
        let parts = afterScheme.split(separator: "/", maxSplits: 1, omittingEmptySubsequences: false)
        guard let first = parts.first, !first.isEmpty else {
            logWindow("handleGetURL: could not parse an action from the link")
            return
        }
        let action = String(first)
        let arg = parts.count > 1 ? String(parts[1]) : ""

        // "notify" ISN'T A PAGE ACTION — it's how notify() in
        // 05-playwright-draft.js reaches an ALREADY-RUNNING instance
        // (see the comment on postPendingNotification above for why
        // that needs its own path). Handled directly here rather than
        // through runAction()/21-notifier-actions.js: there's no
        // settings file to touch and nothing node needs to do, only a
        // notification to post from inside this already-running process.
        if action == "notify" {
            logWindow("napominalka://notify (already-running instance)")
            postPendingNotification {}
            return
        }

        guard linkMayRun(action) else {
            // The argument isn't logged: it's whatever the link said.
            logWindow("napominalka:// refused: \(action) can't be run from a link")
            return
        }
        logWindow("napominalka:// (browser-tab fallback): \(actionForLog(action, arg))")
        runAction(action, arg) { resultJSON in
            logWindow("  fallback dispatch result: \(resultJSON)")
        }
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        // See resolveProjectDir()'s own comment: this is the case a
        // release build downloaded from GitHub and dropped in
        // /Applications, like any normal Mac app, hits on its very
        // first launch. Asked here, not any earlier -- NSOpenPanel
        // needs a running app with a real activation policy behind it,
        // which doesn't exist yet at the top of this file where
        // resolveProjectDir() itself runs.
        if !hasValidProjectDir {
            let welcome = NSAlert()
            welcome.messageText = "Welcome to ClassDash"
            welcome.informativeText = "ClassDash needs a project folder to work from — the " +
                "folder that does the actual collecting and stores your data. If you don't " +
                "have one yet, ClassDash can set one up for you, no Terminal needed."
            welcome.addButton(withTitle: "Set Up New Project")
            welcome.addButton(withTitle: "I Already Have a Project Folder")

            if welcome.runModal() == .alertFirstButtonReturn {
                if let chosen = setUpNewProject() {
                    projectDir = chosen
                    hasValidProjectDir = true
                    isNewProjectSetup = true
                }
            } else if let chosen = promptForProjectFolder() {
                projectDir = chosen
                hasValidProjectDir = true
            }
        }

        // Versions before 3.1.2 logged the Q password (see LOGGED_WITH_ARG).
        // In the background, so a big log never holds up the window.
        let logDir = projectDir
        DispatchQueue.global(qos: .utility).async {
            let key = "windowLogCleaned"
            let defaults = UserDefaults.standard
            cleanWindowLogOnce(logDir,
                               isDone: { (defaults.stringArray(forKey: key) ?? []).contains(logDir) },
                               setDone: { defaults.set((defaults.stringArray(forKey: key) ?? []) + [logDir], forKey: key) })
        }

        // Before anything loads the page or runs a script: the project folder's
        // copy of the scripts must match this app's (see 30-template-sync.js).
        if let resources = Bundle.main.resourcePath {
            syncProjectScripts(from: resources + "/ProjectTemplate", into: projectDir)
        }
        // And tell the project which version is really running, so the page (a
        // static snapshot) is built from it and not from whatever the last
        // update check recorded (see recordRunningVersion in 26-update-check.js).
        if let version = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String, !version.isEmpty {
            runNodeScriptSync("21-notifier-actions.js", args: ["noteVersion", version], in: projectDir)
        }
        // A restart of the Mac ends the home API server; start it again now
        // rather than at the next full check.
        runAction("ensureApi", "") { _ in }
        applyOpenAtLogin()

        buildMainMenu()
        setupMenuBar()

        window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 1400, height: 850),
            styleMask: [.titled, .closable, .miniaturizable, .resizable],
            backing: .buffered, defer: false)
        // NSWindow defaults to isReleasedWhenClosed = true — AppKit frees
        // the window itself the moment it's closed, fighting the strong
        // reference held in `window` above and leaving it dangling. That
        // was invisible as long as closing the window quit the app
        // outright, but now that the last window closing doesn't quit
        // (see applicationShouldTerminateAfterLastWindowClosed below),
        // clicking the Dock icon to bring it back reused that dangling
        // pointer in applicationShouldHandleReopen and crashed with
        // EXC_BAD_ACCESS — confirmed from the actual crash report.
        window.isReleasedWhenClosed = false
        // With the window closed, ClassDash lives in the menu bar only: no
        // Dock icon for a window that isn't there. It comes back as soon as
        // the window shows again, from wherever it's shown.
        NotificationCenter.default.addObserver(forName: NSWindow.willCloseNotification, object: window, queue: .main) { _ in
            NSApp.setActivationPolicy(.accessory)
        }
        NotificationCenter.default.addObserver(forName: NSWindow.didBecomeKeyNotification, object: window, queue: .main) { _ in
            if NSApp.activationPolicy() != .regular { NSApp.setActivationPolicy(.regular) }
        }
        window.title = "ClassDash"
        window.center()
        // Remembers the window's size and position between launches.
        window.setFrameAutosaveName("SummaryWindow")

        // THERE'S NO TOOLBAR WITH A BUTTON HERE, AND THAT'S DELIBERATE.
        //
        // The "Refresh" button used to live right here, its own bar at the
        // top of the window. The user asked for it to move onto the page
        // itself and be made small, like in a browser. Better this way:
        // the window doesn't lose 38 points of height, and the button
        // shows up in a browser tab too, if the summary is ever opened
        // the ordinary way.
        //
        // There it's just a regular link-button with location.reload() —
        // the window doesn't need to do anything for that to work.
        // THE BRIDGE, REPLACING THE napominalka:// CHAIN FOR THIS WINDOW.
        //
        // The old path for every button on the page was: page sets
        // location.href to a napominalka:// URL -> macOS Launch Services
        // finds the app that registered that scheme -> a SEPARATE
        // AppleScript app launches -> it runs `do shell script` -> which
        // finally runs node. Four handoffs to write one settings file,
        // and the second-to-last one (`do shell script`'s own stripped
        // PATH not containing Homebrew's node) silently broke every
        // single button in this app for an entire evening, because
        // nothing along that chain had any way to report a failure back.
        //
        // A WKScriptMessageHandler lets the page hand an action straight
        // to THIS process instead — one hop, no separate app, no Launch
        // Services round trip, and this process controls its own PATH
        // directly rather than inheriting whatever launched it. See
        // userContentController(_:didReceive:) below for the receiving
        // end, and 08-page.js's dispatchAction() for the sending end.
        //
        // Must be registered on the configuration BEFORE the WKWebView is
        // created — adding it afterward doesn't work.
        let config = WKWebViewConfiguration()
        config.userContentController.add(self, name: "classdash")
        config.setURLSchemeHandler(WorkspaceSchemeHandler(), forURLScheme: workspaceScheme)

        web = WKWebView(frame: window.contentView!.bounds, configuration: config)
        web.autoresizingMask = [.width, .height]
        web.navigationDelegate = self
        web.uiDelegate = self

        // THE PAGE'S OWN ERRORS ARE INVISIBLE IN HERE.
        //
        // In a browser a broken script says so in the console. This
        // window has no console, so a script that dies on line one looks
        // exactly like a script that ran perfectly and had nothing to
        // do — every button simply stops responding, silently. That cost
        // several rounds of fixing things that were never broken.
        //
        // This makes the window inspectable from Safari's Develop menu
        // (Develop -> the machine's name -> ClassDash), which
        // gives a real console and breakpoints on the actual page as it
        // runs here, rather than a copy of it opened in a browser where
        // the bug doesn't happen.
        if #available(macOS 13.3, *) {
            web.isInspectable = true
        }

        window.contentView!.addSubview(web)
        setupLoadingBar()

        bootThenShow()

        // Listens for the collector's progress and for newer pages, and pushes
        // them into the page — see LiveStatePusher above.
        livePusher = LiveStatePusher(projectDir: projectDir) { [weak self] script in
            self?.web.evaluateJavaScript(script, completionHandler: nil)
        }
        livePusher?.start()

        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)

        setupAutoFreshCheck()
        setupUpdateCheck()
        continueNewProjectSetupIfNeeded()
    }

    // MARK: - Menu bar

    // THE ACTUAL APPLICATION MENU BAR — THE BOLD APP-NAME MENU AT THE
    // TOP LEFT, NOT THE STATUS ITEM ON THE RIGHT BELOW.
    //
    // This app never had one at all: no NSMenu was ever assigned to
    // NSApp.mainMenu, since nothing here was ever built from a NIB/
    // storyboard, which is what normally wires this up for free. The
    // status item added alongside this is a genuinely separate thing —
    // a small icon for background access — and doesn't substitute for
    // the standard menu every real Mac app has (About/Hide/Quit under
    // its own name, Edit, Window). Built by hand here since there's no
    // NIB to hold it.
    func buildMainMenu() {
        let mainMenu = NSMenu()

        let appMenuItem = NSMenuItem()
        let appMenu = NSMenu()
        appMenu.addItem(withTitle: "About ClassDash",
                         action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        appMenu.addItem(NSMenuItem.separator())
        // Standard placement — right under About, in every app that has
        // one (Sparkle-based or not). No key equivalent: nothing else in
        // this app claims one, and it isn't a frequent-enough action to
        // deserve a shortcut.
        let updateItem = appMenu.addItem(withTitle: "Check for Updates…",
                                          action: #selector(checkForUpdatesManually), keyEquivalent: "")
        updateItem.target = self
        appMenu.addItem(NSMenuItem.separator())
        // Cmd-, — the standard shortcut every app with a settings/
        // preferences item binds, expected to work without having to be
        // discovered from the menu first.
        let settingsItem = appMenu.addItem(withTitle: "Settings…", action: #selector(openSettings), keyEquivalent: ",")
        settingsItem.target = self
        // "Choose Browser…" and "Sign In…" used to sit here, reachable any
        // time after the one-time wizard. They moved into Settings → Services →
        // Setup (see the native setup actions in userContentController below),
        // next to the sources that need them, so they aren't a hidden second
        // place to look.
        appMenu.addItem(NSMenuItem.separator())
        let servicesItem = NSMenuItem(title: "Services", action: nil, keyEquivalent: "")
        let servicesMenu = NSMenu()
        NSApp.servicesMenu = servicesMenu
        servicesItem.submenu = servicesMenu
        appMenu.addItem(servicesItem)
        appMenu.addItem(NSMenuItem.separator())
        appMenu.addItem(withTitle: "Hide ClassDash", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        let hideOthers = appMenu.addItem(withTitle: "Hide Others",
                                          action: #selector(NSApplication.hideOtherApplications(_:)), keyEquivalent: "h")
        hideOthers.keyEquivalentModifierMask = [.command, .option]
        appMenu.addItem(withTitle: "Show All", action: #selector(NSApplication.unhideAllApplications(_:)), keyEquivalent: "")
        appMenu.addItem(NSMenuItem.separator())
        appMenu.addItem(withTitle: "Quit ClassDash", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        appMenuItem.submenu = appMenu
        mainMenu.addItem(appMenuItem)

        // Not for documents — there aren't any — just so Cmd-C/Cmd-V/
        // Cmd-A actually work in the settings panel's text fields.
        // WKWebView answers these selectors itself; a menu item pointing
        // at the standard cut:/copy:/paste:/selectAll: is what makes the
        // shortcut route there at all, regardless of what ends up
        // handling it in the responder chain.
        // File: the PDF workspace, and Close Window so Cmd-W works (nothing
        // else in this menu bar offered it).
        let fileMenuItem = NSMenuItem()
        let fileMenu = NSMenu(title: "File")
        let workspaceItem = fileMenu.addItem(withTitle: "Open Workspace", action: #selector(openWorkspaceFromMenu), keyEquivalent: "o")
        workspaceItem.target = self
        fileMenu.addItem(NSMenuItem.separator())
        fileMenu.addItem(withTitle: "Close Window", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        fileMenuItem.submenu = fileMenu
        mainMenu.addItem(fileMenuItem)

        let editMenuItem = NSMenuItem()
        let editMenu = NSMenu(title: "Edit")
        editMenu.addItem(withTitle: "Cut", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        editMenu.addItem(withTitle: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        editMenu.addItem(withTitle: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        editMenu.addItem(withTitle: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        editMenuItem.submenu = editMenu
        mainMenu.addItem(editMenuItem)

        // The page's own keyboard shortcuts for Refresh, Fresh check and the
        // check-status panel, as menu items so they show up (with their keys)
        // where people look for them. Each one calls the same function the
        // page's key handler does (window.classdashShortcut in 08-page.js), so
        // a click here and a keypress in the page can't behave differently.
        // The plain-letter filter shortcuts (1-9, A, C, M, N…) stay in the
        // page: they aren't menu commands.
        let viewMenuItem = NSMenuItem()
        let viewMenu = NSMenu(title: "View")
        let refreshItem = viewMenu.addItem(withTitle: "Quick Check", action: #selector(shortcutRefresh), keyEquivalent: "r")
        refreshItem.target = self
        let freshItem = viewMenu.addItem(withTitle: "Full Check", action: #selector(shortcutFresh), keyEquivalent: "r")
        freshItem.keyEquivalentModifierMask = [.command, .shift]
        freshItem.target = self
        viewMenu.addItem(NSMenuItem.separator())
        let statusItem = viewMenu.addItem(withTitle: "Check Status", action: #selector(shortcutStatus), keyEquivalent: "s")
        statusItem.target = self
        viewMenuItem.submenu = viewMenu
        mainMenu.addItem(viewMenuItem)

        // macOS fills in the actual open-window list here on its own,
        // once a Window menu exists and is registered below — nothing
        // here has to maintain that list by hand.
        let windowMenuItem = NSMenuItem()
        let windowMenu = NSMenu(title: "Window")
        windowMenu.addItem(withTitle: "Minimize", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        windowMenu.addItem(withTitle: "Zoom", action: #selector(NSWindow.performZoom(_:)), keyEquivalent: "")
        windowMenu.addItem(NSMenuItem.separator())
        windowMenu.addItem(withTitle: "Bring All to Front", action: #selector(NSApplication.arrangeInFront(_:)), keyEquivalent: "")
        windowMenuItem.submenu = windowMenu
        mainMenu.addItem(windowMenuItem)
        NSApp.windowsMenu = windowMenu

        NSApp.mainMenu = mainMenu
    }

    // Cmd-, opening settings is a macOS-wide convention (every app with
    // a Preferences item binds it), so it needs to work here even
    // though settings live inside the page itself, not a native window —
    // this just calls the exact same toggleSettingsPanel() the gear icon
    // already calls, from the native side instead of a click.
    @objc func shortcutRefresh() { runPageShortcut("refresh") }
    @objc func shortcutFresh() { runPageShortcut("fresh") }
    @objc func shortcutStatus() { runPageShortcut("status") }

    private func runPageShortcut(_ name: String) {
        window.makeKeyAndOrderFront(nil)
        web.evaluateJavaScript("window.classdashShortcut && window.classdashShortcut('\(name)')",
                               completionHandler: nil)
    }

    // The same openWorkspace() the page's Workspace button calls.
    @objc func openWorkspaceFromMenu() {
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        web.evaluateJavaScript("typeof openWorkspace === 'function' && openWorkspace()", completionHandler: nil)
    }

    // Quitting with the workspace open: its last change goes out first
    // (classdashWorkspaceFlush in 08-page.js asks the panel to save now),
    // with a moment for the save to land before the app goes.
    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        guard web != nil else { return .terminateNow }
        web.evaluateJavaScript("window.classdashWorkspaceFlush ? window.classdashWorkspaceFlush() : false") { result, _ in
            if (result as? Bool) == true {
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { sender.reply(toApplicationShouldTerminate: true) }
            } else {
                sender.reply(toApplicationShouldTerminate: true)
            }
        }
        return .terminateLater
    }

    @objc func openSettings() {
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        web.evaluateJavaScript("toggleSettingsPanel()", completionHandler: nil)
    }

    // THE WINDOW IS A CLIENT OF CLASSDASH'S OWN SERVER.
    //
    // The page is loaded from the server (17-api.js) at
    // https://127.0.0.1:<port>/, the same page a browser gets, instead of
    // from summary.html on disk. The app signs itself in with its own key
    // (see ensureAppKey in 23-api-security.js and appKey() below), set as an
    // HttpOnly cookie in this window's own cookie store, so the page's
    // scripts never see it and nothing has to be typed. The server's
    // certificate is trusted only if it's the project's own (see the
    // challenge handler below). The bridge stays for what only the app can
    // do: the workspace, file pickers, the browser window.
    //
    // The server may still be starting (ensureApi runs as the app opens), so
    // a failed load is tried again for a few seconds; after that, or with no
    // key yet, the page comes from disk as it always used to, so the window
    // is never blank.
    func show() {
        guard let key = appKey(), expectedCertHash() != nil else { showFile(); return }
        servedAttempts = 0
        servedRetry?.cancel()
        var props: [HTTPCookiePropertyKey: Any] = [
            .name: "classdash_app", .value: key, .domain: "127.0.0.1", .path: "/",
            .secure: "TRUE", .expires: Date().addingTimeInterval(365 * 86400),
            HTTPCookiePropertyKey("HttpOnly"): "TRUE",
        ]
        if #available(macOS 10.15, *) { props[.sameSitePolicy] = HTTPCookieStringPolicy.sameSiteStrict }
        guard let cookie = HTTPCookie(properties: props) else { showFile(); return }
        web.configuration.websiteDataStore.httpCookieStore.setCookie(cookie) { [weak self] in
            guard let self = self else { return }
            // The wheel while it connects: the window keeps showing it until
            // the server's page arrives, which is usually too quick for it
            // to appear at all (it waits a moment before showing anything).
            // Not over the page from disk, which is more use than a wheel.
            //
            // Loaded AS THE SERVER'S ADDRESS (baseURL), not as a file: going
            // from a file:// page to the server counts as coming from another
            // site, and WebKit then holds back the SameSite=Strict app cookie,
            // so the server sent the window to the sign-in page. Checked with
            // a harness: from a file page the load ends at /login, from this
            // it doesn't.
            if !self.offline, let connecting = try? String(contentsOfFile: projectDir + "/connecting.html", encoding: .utf8) {
                self.connectingFirst = true
                self.web.loadHTMLString(connecting, baseURL: self.servedURL())
            } else {
                self.loadServed()
            }
        }
    }

    // THE BOOT SCREEN: the Clottie logo for a moment as the app opens, the
    // way a game shows its studio's logo first, the same as tireslop's
    // (assets/boot, copied to Resources/boot by build.sh). ensureApi was
    // asked for just before, so the server starts underneath it. With
    // Settings → Display → Play the Clottie sound (settings.bootSound, off
    // unless turned on) the sound plays too, from here: NSSound starts at
    // once, so it arrives with the logo without the page having to wait
    // for it as the Windows app's does. Then the page, as show() always did,
    // once the logo has been up 1.5 s and the sound has finished.
    func bootThenShow() {
        guard let boot = Bundle.main.resourcePath.map({ $0 + "/boot" }),
              FileManager.default.fileExists(atPath: boot + "/boot.html") else { show(); return }
        booting = true
        web.loadFileURL(URL(fileURLWithPath: boot + "/boot.html"), allowingReadAccessTo: URL(fileURLWithPath: boot))
        var length = 1.5
        if (readSettingsFile(in: projectDir)["bootSound"] as? Bool) == true,
           let sound = NSSound(contentsOfFile: boot + "/clottie.mp3", byReference: true), sound.play() {
            bootSound = sound
            length = max(length, sound.duration)
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + length) { [weak self] in
            guard let self = self else { return }
            self.booting = false
            self.bootSound = nil
            self.show()
        }
    }

    private func loadServed() {
        servedAttempts += 1
        web.load(URLRequest(url: servedURL()))
    }

    private func showFile() {
        let url = URL(fileURLWithPath: pagePath)
        // The second parameter is which folder is allowed to be read.
        // Without it WKWebView won't access the file at all.
        web.loadFileURL(url, allowingReadAccessTo: URL(fileURLWithPath: projectDir))
    }

    private func apiPort() -> Int {
        let settings = FileManager.default.contents(atPath: projectDir + "/settings.json")
            .flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
        return (settings?["apiPort"] as? Int) ?? 8734
    }

    func servedURL() -> URL {
        return URL(string: "https://127.0.0.1:\(apiPort())/")!
    }

    private func isServedURL(_ url: URL?) -> Bool {
        guard let url = url else { return false }
        return url.scheme == "https" && url.host == "127.0.0.1" && url.port == apiPort()
    }

    // The app key is in the keychain (16-secrets.js), so the project's own
    // script hands it over (23-api-security.js --app-key, which also makes it
    // and moves an older app-key.txt in). Asked once, then kept here. A
    // project too old to have that answers with nothing, and the file it
    // still has is read instead.
    private var cachedAppKey: String?
    private func appKey() -> String? {
        if let key = cachedAppKey { return key }
        let printed = runNodeScriptCapture("23-api-security.js", args: ["--app-key"], in: projectDir)
            .trimmingCharacters(in: .whitespacesAndNewlines)
        if printed.range(of: "^[0-9a-f]{64}$", options: .regularExpression) != nil {
            cachedAppKey = printed
            return printed
        }
        guard let data = FileManager.default.contents(atPath: projectDir + "/app-key.txt"),
              let key = String(data: data, encoding: .utf8)?.trimmingCharacters(in: .whitespacesAndNewlines),
              !key.isEmpty else { return nil }
        return key
    }

    // SHA-256 of the project's own certificate (api-cert.pem, as DER): the
    // only one this window trusts for the server, the same pinning
    // ha-classdash does with the fingerprint.
    private func expectedCertHash() -> Data? {
        guard let pem = try? String(contentsOfFile: projectDir + "/api-cert.pem", encoding: .utf8) else { return nil }
        let body = pem.components(separatedBy: "\n").filter { !$0.hasPrefix("-----") }.joined()
        guard let der = Data(base64Encoded: body) else { return nil }
        return Data(SHA256.hash(data: der))
    }

    // A thin bar across the top of the window while a page loads, which
    // matters once loading isn't instant (the server starting, or later a
    // server somewhere else on a slow connection). The app's own blue, cyan
    // in dark mode, like the page's accent.
    private func setupLoadingBar() {
        let bar = NSView(frame: NSRect(x: 0, y: window.contentView!.bounds.height - 3, width: 0, height: 3))
        bar.autoresizingMask = [.minYMargin]
        bar.wantsLayer = true
        bar.isHidden = true
        window.contentView!.addSubview(bar, positioned: .above, relativeTo: web)
        loadingBar = bar
        loadingObservation = web.observe(\.estimatedProgress, options: [.new]) { [weak self] web, _ in
            guard let self = self, let bar = self.loadingBar, let content = self.window.contentView else { return }
            let dark = content.effectiveAppearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua
            bar.layer?.backgroundColor = (dark ? NSColor(srgbRed: 0, green: 1, blue: 1, alpha: 1)
                                               : NSColor(srgbRed: 0, green: 0.016, blue: 1, alpha: 1)).cgColor
            let done = web.estimatedProgress >= 1 || !web.isLoading
            bar.isHidden = done
            bar.frame = NSRect(x: 0, y: content.bounds.height - 3,
                               width: content.bounds.width * CGFloat(web.estimatedProgress), height: 3)
        }
    }

    // The summary gets rewritten every ten minutes. Coming back to the
    // window, it should show what's fresh, not what it was this morning:
    // the page reloads itself if there's a newer version.
    //
    // UNLESS the window only just lost focus because it handed a
    // napominalka:// URL to the notifier — see lastHandoff. In that case
    // becoming active again isn't "the user came back later", it's the
    // tail end of a button press, and the page is mid-action: it's
    // showing a status message and waiting on its own timer to refresh
    // once the work is actually done. Reloading on top of that throws
    // away both.
    //
    // 45 seconds covers the page's own 30-second refresh timer with
    // margin. After that this goes back to reloading normally: a real
    // "came back to the window an hour later" still gets fresh data.
    func applicationDidBecomeActive(_ notification: Notification) {
        // The app becomes active as it opens, under the boot screen, which
        // puts the page in itself when it's done.
        guard web != nil, !booting else { return }
        if let handoff = lastHandoff, Date().timeIntervalSince(handoff) < 45 {
            return
        }
        // The page decides (classdashCameBack in 08-page.js): it reloads
        // only for a newer version and never over an open Settings panel
        // or Grades center, which a reload here used to close every time.
        // A page without it (not loaded, or an old one) still gets loaded.
        web.evaluateJavaScript("typeof window.classdashCameBack === 'function' ? (window.classdashCameBack(), true) : false") { [weak self] result, _ in
            if (result as? Bool) != true { self?.show() }
        }
    }

    // MARK: - Menu bar

    // THE SERVER'S FACE. ClassDash runs a server (17-api.js) that keeps
    // going while the window is closed: the automatic checks, Home
    // Assistant and a browser all depend on it. Something that keeps
    // running should show it's there and offer a way to stop it, so the
    // menu bar has an item saying how the server is, with Open ClassDash,
    // Quick Check, Full Check, Restart Server and Quit ClassDash, which stops the server too.
    //
    // (A status item existed once before and was removed, when all it did
    // was repeat the app menu. This one is for the server.)
    //
    // The icon is the app icon as a template image (assets/menubar-icon.png,
    // see build.sh): only its shape, which macOS paints in the menu bar's
    // own colour. 32px drawn, shown at 16pt, a whole 2:1 like the page's
    // pixel icons.
    func setupMenuBar() {
        let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        if let path = Bundle.main.path(forResource: "menubar-icon", ofType: "png"),
           let image = NSImage(contentsOfFile: path) {
            image.size = NSSize(width: 16, height: 16)
            image.isTemplate = true
            item.button?.image = image
        } else {
            item.button?.title = "CD"
        }
        item.button?.toolTip = "ClassDash"

        let menu = NSMenu()
        menu.delegate = self
        menu.autoenablesItems = false
        // Three lines saying how the server is, filled in each time the
        // menu opens (menuWillOpen), not on a timer.
        menuBarStatusItems = (0..<3).map { _ in
            let line = menu.addItem(withTitle: "", action: nil, keyEquivalent: "")
            line.isEnabled = false
            return line
        }
        menu.addItem(NSMenuItem.separator())
        menu.addItem(withTitle: "Open ClassDash", action: #selector(openFromMenuBar), keyEquivalent: "").target = self
        menu.addItem(withTitle: "Quick Check", action: #selector(quickCheckFromMenuBar), keyEquivalent: "").target = self
        menu.addItem(withTitle: "Full Check", action: #selector(checkFromMenuBar), keyEquivalent: "").target = self
        menu.addItem(withTitle: "Restart Server", action: #selector(restartServerFromMenuBar), keyEquivalent: "").target = self
        menu.addItem(withTitle: "Copy Access Key", action: #selector(copyAccessKeyFromMenuBar), keyEquivalent: "").target = self
        menu.addItem(NSMenuItem.separator())
        menu.addItem(withTitle: "Quit ClassDash", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "")
        item.menu = menu
        menuBarItem = item
    }

    func menuWillOpen(_ menu: NSMenu) {
        guard menu === menuBarItem?.menu, menuBarStatusItems.count == 3 else { return }
        let settings = (FileManager.default.contents(atPath: projectDir + "/settings.json"))
            .flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] } ?? [:]
        let lan = (settings["apiLan"] as? Bool)
            ?? ((settings["apiEnabled"] as? Bool) == true && (settings["apiNetwork"] as? Bool) != false)
        menuBarStatusItems[0].title = isServerRunning() ? "Server running" : "Server not running"
        menuBarStatusItems[1].title = lan ? "LAN access on" : "This computer only"
        menuBarStatusItems[2].title = lastCheckLine()
    }

    // The pid file 17-api.js writes once it's listening ({pid, boot}, or a
    // bare number from before that), and whether that process is alive.
    private func isServerRunning() -> Bool {
        guard let data = FileManager.default.contents(atPath: projectDir + "/api-server.pid"),
              let text = String(data: data, encoding: .utf8) else { return false }
        var pid: Int32 = 0
        if let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any], let n = obj["pid"] as? Int {
            pid = Int32(n)
        } else if let n = Int32(text.trimmingCharacters(in: .whitespacesAndNewlines)) {
            pid = n
        }
        return pid > 0 && kill(pid, 0) == 0
    }

    // When the last check finished: last-collection.json's own mtime, the
    // same signal /api/status calls collectedAt.
    private func lastCheckLine() -> String {
        guard let attrs = try? FileManager.default.attributesOfItem(atPath: projectDir + "/last-collection.json"),
              let date = attrs[.modificationDate] as? Date else { return "Not checked yet" }
        let minutes = Int(Date().timeIntervalSince(date) / 60)
        if minutes < 1 { return "Last check: just now" }
        if minutes < 60 { return "Last check: \(minutes) min ago" }
        if minutes < 48 * 60 { return "Last check: \(minutes / 60) h ago" }
        return "Last check: \(minutes / (24 * 60)) days ago"
    }

    @objc func openFromMenuBar() {
        NSApp.setActivationPolicy(.regular)
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    // Classroom and Canvas, no window.
    @objc func quickCheckFromMenuBar() {
        runAction("quickCheck", "") { _ in }
    }

    // Everything, Edpuzzle included, in a browser window.
    @objc func checkFromMenuBar() {
        runAction("check", "") { _ in }
    }

    // Stops the server and starts it again, picking up a changed 17-api.js or
    // settings.json. An open window shows the connection bar for the moment
    // it's down and reconnects by itself.
    @objc func restartServerFromMenuBar() {
        runAction("restartApi", "") { _ in }
    }

    // For signing in to ClassDash in a browser (or setting up another
    // client) without opening Settings → API. The key is in the keychain
    // (16-secrets.js), so the project's own action copies it, never shown
    // and never passed through here.
    @objc func copyAccessKeyFromMenuBar() {
        runAction("copyAccessKey", "") { output in
            if !output.contains("\"ok\":true") { DispatchQueue.main.async { NSSound.beep() } }
        }
    }

    // Quitting quits the server too (see setupMenuBar()). Synchronous, so
    // it's stopped before this process is gone; it waits at most about two
    // seconds (stopApiServer() in 21-notifier-actions.js).
    func applicationWillTerminate(_ notification: Notification) {
        runNodeScriptSync("21-notifier-actions.js", args: ["stopApi"], in: projectDir)
    }

    // FALSE, NOT TRUE — paired with applicationShouldHandleReopen right
    // below and the menu bar item above: the window closing leaves
    // ClassDash (and its server) running in the menu bar. This used to be true (closing the window quit the
    // whole app), which is fine on its own, but doesn't match how any
    // other normal Mac app behaves: closing every window on Safari or
    // Mail doesn't quit them either. "Quit ClassDash" in the app menu,
    // or Cmd-Q, is the actual way to exit — this delegate method only
    // governs what happens when the LAST WINDOW closes on its own, not
    // an explicit quit.
    func applicationShouldTerminateAfterLastWindowClosed(_ application: NSApplication) -> Bool {
        return false
    }

    // THE OTHER HALF OF THAT — WITHOUT THIS, A CLOSED WINDOW STAYS
    // CLOSED FOREVER.
    //
    // The standard convention every properly-behaved Mac app follows:
    // click its Dock icon with no windows open, a window comes back.
    // Skipping this would leave the app running but genuinely
    // unreachable once its one window is closed — worse than the
    // original "closing quits" behavior, not better.
    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        if !flag {
            window.makeKeyAndOrderFront(nil)
        }
        NSApp.activate(ignoringOtherApps: true)
        return true
    }

    // MARK: - Bridge

    // RECEIVES ONE ACTION FROM THE PAGE, RUNS IT, AND ANSWERS BACK.
    //
    // The message body is {id, action, arg} — see dispatchAction() in
    // 08-page.js. `id` only ever means something to the page itself (it's
    // how the page matches this reply back to the JS callback that asked
    // for it); this process just carries it there and back unread.
    func userContentController(_ userContentController: WKUserContentController,
                                didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any],
              let requestId = body["id"] as? String,
              let action = body["action"] as? String else {
            logWindow("bridge: message with an unexpected shape, ignored")
            return
        }
        let arg = (body["arg"] as? String) ?? ""
        // The desk's web panes: sent on every move of a divider, and carrying
        // the addresses of the pages, so never logged.
        if action == "webPane" || action == "webCaps" {
            let result: [String: Any] = action == "webCaps" ? ["ok": true, "web": true] : webPaneOp(arg)
            deliver(requestId: requestId, resultJSON: WorkspaceFiles.json(result))
            return
        }
        // The pages the AI may see, saved just before a question: answers
        // later, when they're read, and never logged.
        if action == "webCapture" {
            guard let panes = webPanes else { deliver(requestId: requestId, resultJSON: WorkspaceFiles.json(["ok": true, "saved": 0])); return }
            panes.capture(arg, dir: projectDir + "/workspace/web") { [weak self] result in
                self?.deliver(requestId: requestId, resultJSON: WorkspaceFiles.json(result))
            }
            return
        }
        // The payload only for the few actions it's safe for (LOGGED_WITH_ARG):
        // a settings save carries the Canvas access token, saveGradesPassword
        // the Q password, and others what was typed or written.
        logWindow("bridge: \(actionForLog(action, arg))")

        // The setup actions need native dialogs (a file picker, alerts, a
        // browser window), so they never reach the notifier script.
        if handleNativeSetupAction(action, arg, requestId: requestId) { return }

        runAction(action, arg) { [weak self] resultJSON in
            if action == "config" { DispatchQueue.main.async { self?.applyOpenAtLogin() } }
            self?.deliver(requestId: requestId, resultJSON: resultJSON)
        }
    }

    func webPaneOp(_ arg: String) -> [String: Any] {
        if webPanes == nil {
            webPanes = WebPanes(window: window, host: web) { [weak self] script in
                self?.web.evaluateJavaScript(script, completionHandler: nil)
            }
        }
        return webPanes!.handle(arg)
    }

    // Settings → Checking → Open at login (settings.openAtLogin, off unless
    // turned on): makes the app's login item match it, at launch and after
    // every settings save. SMAppService is macOS 13 and later; on older
    // systems the setting does nothing.
    func applyOpenAtLogin() {
        guard #available(macOS 13.0, *) else { return }
        var on = false
        if let data = FileManager.default.contents(atPath: projectDir + "/settings.json"),
           let settings = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
            on = (settings["openAtLogin"] as? Bool) == true
        }
        let service = SMAppService.mainApp
        do {
            if on && service.status != .enabled {
                try service.register()
            } else if !on && (service.status == .enabled || service.status == .requiresApproval) {
                try service.unregister()
            }
        } catch {
            logWindow("open at login: couldn't \(on ? "turn on" : "turn off"): \(error.localizedDescription)")
        }
    }

    // Settings → Services → Setup, and Advanced's browser path picker. Each
    // answers the page with the same {ok, ...} shape as any bridge action.
    //
    //   setupBrowser    the "Set Up a Browser" dialog (install Brave / Chrome /
    //                   pick one). Answers {browserPath: <path> | null,
    //                   installedBrave: bool}: a path if one was chosen or
    //                   cleared to "", null if nothing about it changed.
    //   pickBrowserApp  just the file picker, with its safety warning.
    //   setupSignIn     the real sign-in flow (permission heads-up, the browser
    //                   window, the Done button), answered at once. The page's
    //                   "sign in again" banner (signIn) gets the same flow; the
    //                   notifier's own signIn has no Done button, so it's only
    //                   for a plain browser tab.
    private func handleNativeSetupAction(_ action: String, _ arg: String, requestId: String) -> Bool {
        switch action {
        // The workspace panel's save, export and file picker (WorkspaceFiles).
        case "wsSave":
            deliver(requestId: requestId, resultJSON: WorkspaceFiles.json(WorkspaceFiles.save(arg)))
            return true
        case "wsExport":
            WorkspaceFiles.export(arg, window: window) { [weak self] result in
                self?.deliver(requestId: requestId, resultJSON: WorkspaceFiles.json(result))
            }
            return true
        case "wsImport":
            WorkspaceFiles.pickPdf(window: window) { [weak self] path in
                guard let self = self else { return }
                guard let path = path else {
                    self.deliver(requestId: requestId, resultJSON: "{\"ok\":false,\"cancelled\":true}")
                    return
                }
                let encoded = path.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? path
                self.runAction("workspaceImport", encoded) { self.deliver(requestId: requestId, resultJSON: $0) }
            }
            return true
        case "setupBrowser", "pickBrowserApp":
            var chosen: String?
            browserPathSink = { chosen = $0 }
            let finish = { [weak self] in
                guard let self = self else { return }
                self.browserPathSink = nil
                // A Brave installed into the project's own .browser/ is what
                // gets used when browserPath is empty, so a fresh install
                // means "clear any custom path" — but only if it really landed.
                let installed = FileManager.default.fileExists(atPath: projectDir + "/.browser")
                let payload: [String: Any] = [
                    "ok": true,
                    "browserPath": chosen as Any? ?? NSNull(),
                    "installedBrave": action == "setupBrowser" && installed,
                ]
                let data = try? JSONSerialization.data(withJSONObject: payload)
                self.deliver(requestId: requestId,
                             resultJSON: data.flatMap { String(data: $0, encoding: .utf8) } ?? "{\"ok\":false}")
            }
            if action == "setupBrowser" {
                presentBrowserSetup { finish() }
            } else {
                chooseCustomBrowser { finish() }
            }
            return true
        case "checkUpdates":
            // Settings → Advanced's beta switch: check now, with the switch
            // as just saved, and redraw the page once it's done so the
            // Updates card shows what it found. Answered at once.
            deliver(requestId: requestId, resultJSON: "{\"ok\":true}")
            checkForUpdates(manual: false) { [weak self] in
                self?.runAction("updateChecked", "") { _ in }
            }
            return true
        case "installUpdate":
            // Install on the update's page in Settings: the same download
            // (with its progress panel) and the same "Install & Relaunch?"
            // as Check for Updates…, only without asking to download first.
            // Answered at once; the rest happens in the app's own windows.
            let status = readUpdateStatusFile() ?? [:]
            guard (status["updateAvailable"] as? Bool) == true,
                  let latest = status["latestVersion"] as? String else {
                deliver(requestId: requestId, resultJSON: "{\"ok\":false,\"why\":\"no update to install\"}")
                return true
            }
            deliver(requestId: requestId, resultJSON: "{\"ok\":true}")
            DispatchQueue.main.async { [weak self] in
                guard let self = self else { return }
                logWindow("settings: install v\(latest) asked for")
                if (status["readyToInstall"] as? Bool) == true, (status["readyVersion"] as? String) == latest {
                    self.declinedInstallVersion = nil
                    self.maybeShowInstallPrompt()
                } else {
                    self.offerToDownload(latestVersion: latest, ask: false)
                }
            }
            return true
        case "setupSignIn", "signIn":
            // The page says which sign-in (a row of Settings → Sign-ins);
            // empty opens every one, as before there was a choice.
            attemptLogin(target: arg)
            deliver(requestId: requestId, resultJSON: "{\"ok\":true}")
            return true
        case "pickCalendarPdf":
            // Settings → Calendar: pick a school calendar PDF, then have
            // 32-calendar-pdf.js read it. The page gets the read back to
            // check; nothing is saved here. Cancelled answers
            // {ok: false, cancelled: true}, which the page just ignores.
            let panel = NSOpenPanel()
            panel.title = "Choose the school calendar PDF"
            panel.prompt = "Read"
            panel.canChooseFiles = true
            panel.canChooseDirectories = false
            panel.allowsMultipleSelection = false
            panel.allowedContentTypes = [.pdf]
            panel.begin { [weak self] response in
                guard let self = self else { return }
                guard response == .OK, let chosen = panel.url?.path else {
                    self.deliver(requestId: requestId, resultJSON: "{\"ok\":false,\"cancelled\":true}")
                    return
                }
                let arg = chosen.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? chosen
                self.runAction("importCalendarPdf", arg) { resultJSON in
                    self.deliver(requestId: requestId, resultJSON: resultJSON)
                }
            }
            return true
        default:
            return false
        }
    }

    // Runs 21-notifier-actions.js exactly the way the AppleScript
    // notifier always has — same script, same arguments — the only
    // difference is WHO is running it and WHAT environment it gets.
    private func runAction(_ action: String, _ arg: String,
                            completion: @escaping (String) -> Void) {
        let process = Process()
        // The argument goes through standard input, never the command line:
        // it can be the Q password or a Canvas token, and other programs on
        // this Mac can read a running process's command line.
        setNodeCommand(process, [scriptPath("21-notifier-actions.js", in: projectDir), action, "", "--arg-stdin"])
        let stdinPipe = Pipe()
        process.standardInput = stdinPipe

        // THE SAME FIX AS THE APPLESCRIPT ONE, DONE THE WAY THIS PROCESS
        // ACTUALLY SUPPORTS.
        //
        // A launched-by-Finder/Dock app gets a minimal PATH too — the
        // AppleScript notifier's whole bug, rediscovered here would be
        // just as invisible. The difference is this process sets its
        // OWN child's environment directly; there's no separate app in
        // between to inherit a stripped one from.
        var env = ProcessInfo.processInfo.environment
        let existingPath = env["PATH"] ?? "/usr/bin:/bin:/usr/sbin:/sbin"
        env["PATH"] = "/opt/homebrew/bin:/usr/local/bin:" + existingPath
        // Where Node finds this app to ask Apple Intelligence (37-ai.js).
        env["CLASSDASH_APP_BINARY"] = Bundle.main.executablePath ?? ""
        process.environment = env

        let stdoutPipe = Pipe()
        let stderrPipe = Pipe()
        process.standardOutput = stdoutPipe
        process.standardError = stderrPipe

        process.terminationHandler = { proc in
            // Runs on an arbitrary queue, not necessarily main — reading
            // the pipes here is fine (no UI touched yet), but deliver()
            // hops back to main before it touches the web view.
            let outData = stdoutPipe.fileHandleForReading.readDataToEndOfFile()
            let errData = stderrPipe.fileHandleForReading.readDataToEndOfFile()
            let out = String(data: outData, encoding: .utf8) ?? ""
            let err = String(data: errData, encoding: .utf8)?
                .trimmingCharacters(in: .whitespacesAndNewlines) ?? ""

            // 21-notifier-actions.js's contract: one JSON object as the
            // LAST line of stdout, always, success or failure — see its
            // own CLI entry point for why. Anything else (empty stdout,
            // a nonzero exit) is a failure this process didn't cause and
            // can't parse its way around, so it's reported as one
            // instead of guessed at.
            let lastLine = out.split(separator: "\n", omittingEmptySubsequences: true)
                .last.map(String.init)

            if proc.terminationStatus == 0, let line = lastLine, !line.isEmpty {
                completion(line)
            } else {
                let why = err.isEmpty
                    ? "node exited with status \(proc.terminationStatus) and no output"
                    : err
                logWindow("  bridge action '\(action)' FAILED: \(why)")
                completion(Delegate.failureJSON(why))
            }
        }

        do {
            try process.run()
            let input = stdinPipe.fileHandleForWriting
            // Node gone before it read this: an error here, not a signal that
            // would end the whole app.
            _ = fcntl(input.fileDescriptor, F_SETNOSIGPIPE, 1)
            // Not on this thread: a big one waits until Node reads it.
            DispatchQueue.global(qos: .userInitiated).async {
                try? input.write(contentsOf: Data(arg.utf8))
                try? input.close()
            }
        } catch {
            let why = "could not launch node: \(error.localizedDescription)"
            logWindow("  bridge action '\(action)' FAILED: \(why)")
            completion(Delegate.failureJSON(why))
        }
    }

    // The page reloading or going elsewhere (⌘R, Refresh) takes the
    // workspace with it, so its web pages go too: they're views of their own
    // over the page, and would stay on screen with no workspace under them.
    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
        if webView === web { _ = webPanes?.handle("{\"op\":\"closeAll\"}") }
    }

    // The server didn't answer (still starting, or not running): tried again
    // for about five seconds, asking for it to be started once along the way,
    // then the page comes from disk instead.
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        // A load cut short by another (the page reloading itself) isn't a failure.
        if (error as NSError).code == NSURLErrorCancelled { return }
        guard webView === web, isServedURL(webView.url ?? (error as NSError).userInfo[NSURLErrorFailingURLErrorKey] as? URL) else { return }
        // Asked to start the server on the third try, then every third
        // quiet try (about every 30 seconds) while it's offline.
        if servedAttempts == 3 || (servedAttempts > 10 && servedAttempts % 3 == 0) { runAction("ensureApi", "") { _ in } }
        if servedAttempts < 10 {
            retryServed(after: 0.5)
            return
        }
        // Still nothing: the page from disk, with the bar saying so
        // (classdashOffline in 08-page.js, after it loads), and a quiet try
        // every ten seconds. A failed try leaves the page as it is; the
        // first that works replaces it with the server's.
        if !offline {
            logWindow("server page: no answer after \(servedAttempts) tries (\(error.localizedDescription)) — showing the page from disk")
            offline = true
            showFile()
        }
        retryServed(after: 10)
    }

    // One try waiting at a time: a new one replaces it, so a show() while
    // offline doesn't start a second round of tries beside the first.
    private func retryServed(after seconds: Double) {
        servedRetry?.cancel()
        let item = DispatchWorkItem { [weak self] in self?.loadServed() }
        servedRetry = item
        DispatchQueue.main.asyncAfter(deadline: .now() + seconds, execute: item)
    }

    // ONLY THE PROJECT'S OWN CERTIFICATE IS TRUSTED FOR THE SERVER.
    //
    // It's self-signed (there's no certificate authority for 127.0.0.1), so
    // the system would refuse it; and accepting any certificate would let
    // something else listening on the port pass as ClassDash. So it's
    // compared with the one in the project folder: the same, it's trusted;
    // anything else, the connection is cancelled. Other hosts get the
    // system's normal handling.
    func webView(_ webView: WKWebView, didReceive challenge: URLAuthenticationChallenge,
                 completionHandler: @escaping (URLSession.AuthChallengeDisposition, URLCredential?) -> Void) {
        let space = challenge.protectionSpace
        guard webView === web, space.authenticationMethod == NSURLAuthenticationMethodServerTrust,
              space.host == "127.0.0.1", let trust = space.serverTrust else {
            completionHandler(.performDefaultHandling, nil)
            return
        }
        var leaf: SecCertificate?
        if #available(macOS 12.0, *) {
            leaf = (SecTrustCopyCertificateChain(trust) as? [SecCertificate])?.first
        } else {
            leaf = SecTrustGetCertificateAtIndex(trust, 0)
        }
        if let leaf = leaf, let expected = expectedCertHash(),
           Data(SHA256.hash(data: SecCertificateCopyData(leaf) as Data)) == expected {
            completionHandler(.useCredential, URLCredential(trust: trust))
        } else {
            logWindow("server page: certificate isn't this project's — refused")
            completionHandler(.cancelAuthenticationChallenge, nil)
        }
    }

    // A page that has just finished loading missed everything pushed before it
    // existed, so it's told the current state straight away.
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        if webView === web, connectingFirst {
            connectingFirst = false
            loadServed()
            return
        }
        if webView === web {
            if isServedURL(webView.url) {
                offline = false
            } else if offline {
                webView.evaluateJavaScript("window.classdashOffline && window.classdashOffline()", completionHandler: nil)
            }
        }
        livePusher?.push()
        if let callback = afterNextPageLoad {
            afterNextPageLoad = nil
            callback()
        }
    }

    // Hands the result back to the exact page that asked for it, as a
    // real JS object — not a string the page has to parse itself.
    private func deliver(requestId: String, resultJSON: String) {
        let idLiteral = Delegate.jsStringLiteral(requestId)
        let script = "window.classdashBridgeResult && window.classdashBridgeResult(\(idLiteral), \(resultJSON));"
        DispatchQueue.main.async {
            self.web.evaluateJavaScript(script, completionHandler: nil)
        }
    }

    private static func failureJSON(_ why: String) -> String {
        let obj: [String: Any] = ["ok": false, "why": why]
        guard let data = try? JSONSerialization.data(withJSONObject: obj),
              let text = String(data: data, encoding: .utf8) else {
            return "{\"ok\":false}"
        }
        return text
    }

    // Turns a plain Swift string into a safe JS string literal. Only
    // ever used for the request id, which the page generated itself
    // (see 08-page.js) as a simple token like "r7" — escaped properly
    // anyway rather than assumed safe.
    private static func jsStringLiteral(_ s: String) -> String {
        guard let data = try? JSONSerialization.data(withJSONObject: [s]),
              let text = String(data: data, encoding: .utf8) else {
            return "\"\""
        }
        return String(text.dropFirst().dropLast())
    }

    // MARK: - Automatic fresh checks

    // THE SERVER DECIDES WHEN A CHECK IS DUE, NOT THIS APP.
    //
    // The automatic fresh checks (freshCheckAwakeMinutes,
    // freshCheckAsleepMinutes, freshCheckOnlyWhenCharging, and the 10-minute
    // minimum) run in the API server, 52-check-schedule.js, so a server with
    // no app in front of it can check too. This app only tells it what only
    // macOS knows, in host-state.json: whether the display is asleep (nobody
    // there to be interrupted by Edpuzzle's visible browser window, so the
    // asleep interval applies) and whether the Mac is on battery. Once a
    // minute, and right away when the display sleeps or wakes. The server
    // runs no automatic checks while no app has reported for a few minutes.
    //
    // "Asleep" here means the DISPLAY, not the whole system. Full system
    // sleep freezes this process and the server alike. Display sleep is the
    // one a desktop Mac can sit in for hours while genuinely idle.
    func setupAutoFreshCheck() {
        let center = NSWorkspace.shared.notificationCenter
        center.addObserver(self, selector: #selector(displayDidSleep),
                            name: NSWorkspace.screensDidSleepNotification, object: nil)
        center.addObserver(self, selector: #selector(displayDidWake),
                            name: NSWorkspace.screensDidWakeNotification, object: nil)
        reportHostState()
        autoFreshCheckTimer = Timer.scheduledTimer(withTimeInterval: 60, repeats: true) { [weak self] _ in
            self?.reportHostState()
            self?.keepServerRunning()
        }
    }

    @objc private func displayDidSleep() { isDisplayAsleep = true; reportHostState() }
    @objc private func displayDidWake() { isDisplayAsleep = false; reportHostState() }

    // The server is a process of its own, and the automatic checks run in it,
    // so when it's killed nothing in it can bring it back: the window stayed
    // open while the phone couldn't sync and no checks ran. Looked at once a
    // minute, and again 5 seconds later, since a change of its settings stops
    // and starts it. ensureApi does nothing when it's running after all.
    private func keepServerRunning() {
        guard !isServerRunning() else { return }
        DispatchQueue.main.asyncAfter(deadline: .now() + 5) { [weak self] in
            guard let self, !self.isServerRunning() else { return }
            logWindow("the server had stopped, starting it again")
            self.runAction("ensureApi", "") { _ in }
        }
    }

    // Written directly rather than through node: it's a tiny file, written
    // every minute, and an atomic write means the server never reads half
    // of one.
    private func reportHostState() {
        let state: [String: Any] = [
            "asleep": isDisplayAsleep,
            "onBattery": !isOnACPower(),
            "at": Int(Date().timeIntervalSince1970 * 1000),
        ]
        guard let data = try? JSONSerialization.data(withJSONObject: state) else { return }
        try? data.write(to: URL(fileURLWithPath: projectDir + "/host-state.json"), options: .atomic)
    }

    // Whether AC power is what's actually supplying this Mac right now
    // — not the finer-grained "mid charge cycle" question, which would
    // wrongly say no for a laptop sitting on its charger at 100%. A
    // desktop with no battery at all (an empty power-source list, not
    // one reporting "Battery Power") falls through the loop below and
    // returns true from the guard — there's nothing else it could be
    // running on. Confirmed against this project's own Mac mini: no
    // battery/charging entities exist for it in Home Assistant's own
    // Mac-monitoring integration either, for the same underlying reason.
    private func isOnACPower() -> Bool {
        guard let blob = IOPSCopyPowerSourcesInfo()?.takeRetainedValue(),
              let sources = IOPSCopyPowerSourcesList(blob)?.takeRetainedValue() as? [CFTypeRef],
              !sources.isEmpty else {
            return true
        }
        for source in sources {
            guard let info = IOPSGetPowerSourceDescription(blob, source)?.takeUnretainedValue() as? [String: Any],
                  let state = info[kIOPSPowerSourceStateKey] as? String else { continue }
            return state == kIOPSACPowerValue
        }
        return true
    }

    // MARK: - Update check

    // "IS THERE A NEWER RELEASE?" — CHECKED HERE, NOT FROM NODE.
    //
    // The GitHub API call and the version comparison both happen in
    // this process, not 05-playwright-draft.js: this is the one place
    // with a long-running Timer already (see setupAutoFreshCheck right
    // above) and a menu bar to hang a manual "Check for Updates…" item
    // on — neither exists on the Node side. The result is written to
    // update-status.json so 08-page.js can still show it on the
    // summary page and in settings, the same file-based handoff every
    // other piece of state shared between this app and the collector
    // already uses (settings.json, last-collection.json, and the rest).
    //
    // Dismissing the banner is the one piece that goes the OTHER way —
    // the page calls back through the normal napominalka:// bridge
    // (dismissUpdate, in 21-notifier-actions.js) instead of this file
    // touching update-status.json a second way. One writer for
    // "did we check and what did we find" (this function), one writer
    // for "has the user seen it" (the bridge) — no two code paths ever
    // racing to write the same field.
    func setupUpdateCheck() {
        checkForUpdates(manual: false)
        // No minute-by-minute "is it time yet?" tick like the fresh-
        // check timer above — there's no awake/asleep distinction to
        // make here, just "once a day while the app happens to be
        // running", and the launch-time check right above already
        // covers the common case of the app not staying open 24 hours
        // straight.
        updateCheckTimer = Timer.scheduledTimer(withTimeInterval: 86400, repeats: true) { [weak self] _ in
            self?.checkForUpdates(manual: false)
        }
        // Resumes an install that was downloaded but never confirmed
        // last time the app ran — declinedInstallVersion is per-launch,
        // so a fresh launch always asks again about a still-pending
        // update, same as the 60-second poll below asks again about
        // one that just finished downloading via the API.
        maybeShowInstallPrompt()
        setupInstallPromptCheck()
    }

    // MARK: - New-project setup wizard (continued)
    //
    // setUpNewProject() (top of this file) only gets a project folder to
    // exist and load — everything past that needs the real window/web
    // view to already be up, which is why this runs from the END of
    // applicationDidFinishLaunching instead of being part of that
    // function directly. Guarded by isNewProjectSetup so this is a
    // complete no-op on every ordinary launch after the first.
    func continueNewProjectSetupIfNeeded() {
        guard isNewProjectSetup else { return }
        isNewProjectSetup = false // only ever runs once, right after creation

        // THE FIRST QUESTION DECIDES WHETHER A BROWSER IS NEEDED AT ALL.
        // Google Classroom and Edpuzzle can only be read through a real
        // browser, so a school that uses either gets the browser and
        // sign-in steps below. A school that only uses Canvas doesn't need
        // them: Canvas can be read with an access token instead, and asking
        // such a person to install a browser and sign in to Google
        // Classroom — a service they don't use — is just friction.
        let ask = NSAlert()
        ask.messageText = "What Does Your School Use?"
        ask.informativeText = "Google Classroom (and Edpuzzle) can only be read through a real " +
            "browser, so ClassDash sets one up and has you sign in. If your school only uses " +
            "Canvas, ClassDash can skip the browser entirely."
        ask.addButton(withTitle: "Google Classroom")
        ask.addButton(withTitle: "Only Canvas")

        guard ask.runModal() == .alertSecondButtonReturn else {
            presentBrowserSetup { [weak self] in
                self?.promptForSettingsThenLogin()
            }
            return
        }
        continueCanvasOnlySetup()
    }

    // "Only Canvas" — but that alone doesn't mean no browser: without an
    // access token Canvas is read through the browser's own signed-in
    // session (see 10-canvas.js), so the second question is HOW they sign
    // in to Canvas, not just which services they use.
    private func continueCanvasOnlySetup() {
        let how = NSAlert()
        how.messageText = "How Do You Sign In to Canvas?"
        how.informativeText = "An access token needs no browser at all: you create one in Canvas " +
            "(Account → Settings → New Access Token) and paste it into ClassDash. If your school " +
            "signs in to Canvas with Google and doesn't let students make tokens, ClassDash can " +
            "sign in through a browser instead."
        how.addButton(withTitle: "Access Token (No Browser)")
        how.addButton(withTitle: "Google Sign-In (Needs a Browser)")
        let useToken = how.runModal() == .alertFirstButtonReturn

        // Classroom and Edpuzzle off either way: they were never used. On
        // the token path the browser sign-in way is off too — it would only
        // be the fallback, and this path is the one that asks for no browser
        // at all (it can be switched back on in Settings).
        var changes: [String: Any] = ["classroomEnabled": false, "edpuzzleEnabled": false]
        if useToken { changes["canvasSsoEnabled"] = false }
        applyWizardSettings(changes) { [weak self] in
            if useToken {
                self?.promptForCanvasDetails()
            } else {
                self?.presentBrowserSetup { self?.promptForSettingsThenLogin() }
            }
        }
    }

    // Writes settings for the wizard, then redraws the page from them and
    // reloads it, and only THEN runs `then` — the settings panel renders its
    // fields once, when the page loads, and every save resends all of them,
    // so a panel opened over a page that predates these changes would put the
    // old values straight back on its first save.
    private func applyWizardSettings(_ changes: [String: Any], then: @escaping () -> Void) {
        updateSettingsFile(in: projectDir, changes)
        runNodeScriptSync("05-playwright-draft.js", args: ["--redraw"], in: projectDir)
        afterNextPageLoad = then
        show()
    }

    // The token path's counterpart to promptForSettingsThenLogin(): the
    // same real settings panel, but nothing to sign in to afterwards.
    private func promptForCanvasDetails() {
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        web.evaluateJavaScript("toggleSettingsPanel()", completionHandler: nil)

        let details = NSAlert()
        details.messageText = "Add Your Canvas Details"
        details.informativeText = "In the settings above, fill in your Canvas address and paste " +
            "your access token, then click Done.\n\nTo make a token: in Canvas, open Account → " +
            "Settings → New Access Token, pick an expiry date, and copy it — Canvas only shows " +
            "it once."
        details.addButton(withTitle: "Done")
        details.addButton(withTitle: "I'll Do This Later")
        guard details.runModal() == .alertFirstButtonReturn else { return }

        // Closing the panel is what saves it (see toggleSettingsPanel() in
        // 08-page.js) — but only if it's still open: calling it on a panel
        // already closed would open it again.
        web.evaluateJavaScript(
            "(function(){var p=document.getElementById('settings-panel');" +
            "if(p&&!p.hidden){toggleSettingsPanel();}})()", completionHandler: nil)
        // The save goes through the bridge to a separate node process; a
        // moment to land before the file is read back.
        DispatchQueue.main.asyncAfter(deadline: .now() + 2.0) { [weak self] in
            self?.checkCanvasDetails()
        }
    }

    // What if there's an address but no token? Then Canvas is read the
    // browser way — which needs a browser — so say so instead of letting
    // the first check fail on it.
    private func checkCanvasDetails() {
        let settings = readSettingsFile(in: projectDir)
        let address = (settings["canvas"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        let token = (settings["canvasToken"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        // The token itself is in the keychain (16-secrets.js); settings.json
        // only says that one is saved.
        let saved = (settings["savedSecrets"] as? [String: Any])?["canvasToken"] as? String ?? ""
        if address.isEmpty { return } // nothing entered — Canvas stays off until they add it

        if token.isEmpty && saved.isEmpty {
            let noToken = NSAlert()
            noToken.messageText = "No Access Token"
            noToken.informativeText = "You entered a Canvas address but no access token, so " +
                "ClassDash will need a browser to sign in to Canvas. Set one up now, or add a " +
                "token in Settings instead — no browser needed."
            noToken.addButton(withTitle: "Set Up a Browser")
            noToken.addButton(withTitle: "I'll Add a Token")
            if noToken.runModal() == .alertFirstButtonReturn {
                // The browser sign-in way has to be on for a browser to be
                // any use (the token path switched it off).
                applyWizardSettings(["canvasSsoEnabled": true]) { [weak self] in
                    self?.presentBrowserSetup { self?.promptForSettingsThenLogin() }
                }
            }
            return
        }
        // Address and token: everything's there, so start the first check
        // (the page would otherwise just offer "Check now").
        runAction("reload", "") { _ in }
    }

    // The browser-choice step — the wizard's own, but also reachable any
    // time afterward from Settings → Services → Setup (see
    // handleNativeSetupAction() above). Testing the wizard live turned up
    // a real gap: skipping this (or wanting to redo it later) left no
    // way back short of deleting the project folder and starting the
    // whole wizard over. `completion` runs once a choice has actually
    // been made or declined — the wizard chains into settings+login
    // there; a menu-triggered run just does nothing further.
    func presentBrowserSetup(completion: @escaping () -> Void) {
        let browserAlert = NSAlert()
        browserAlert.messageText = "Set Up a Browser for Collection"
        browserAlert.informativeText = "ClassDash needs a real Chromium-based browser to " +
            "log in and collect your assignments. Brave is recommended — more " +
            "privacy-focused than Chrome, and this installs a separate, isolated copy just " +
            "for ClassDash, never touching your everyday browser. About 150 MB, one time " +
            "only — ClassDash will continue automatically once it's done."
        browserAlert.addButton(withTitle: "Install Brave (Recommended)")
        browserAlert.addButton(withTitle: "I Already Have Chrome")
        browserAlert.addButton(withTitle: "Choose a Different Browser…")
        browserAlert.addButton(withTitle: "Skip for Now")

        switch browserAlert.runModal() {
        case .alertFirstButtonReturn:
            // --force: install Brave even though 20-browser.js would
            // otherwise skip it if Chrome's already present (see its own
            // hasSystemChrome() comment) — the whole point of defaulting
            // to this button is Brave over Chrome, not "whichever's less
            // work." Off the main thread so the ~150MB download doesn't
            // freeze the app; completion only runs once this has
            // actually finished.
            let dir = projectDir
            // Found live testing this: with nothing visible on screen
            // during the (potentially real, ~150MB) download, there was
            // no way to tell "still working" from "silently stuck" —
            // this closes the exact same gap the update-check fix
            // (v1.3.2) closed for a different silent step.
            let busy = showBusyPanel("Installing Brave…")
            DispatchQueue.global(qos: .userInitiated).async {
                runNodeScriptSync("20-browser.js", args: ["--force"], in: dir)
                DispatchQueue.main.async {
                    busy.close()
                    // For the settings page: the fresh Brave is what's used when
                    // browserPath is empty, so any custom path is cleared.
                    self.browserPathSink?("")
                    completion()
                }
            }
        case .alertThirdButtonReturn:
            chooseCustomBrowser(completion: completion)
        default: // "I Already Have Chrome" or "Skip for Now" — nothing to do
            completion()
        }
    }

    // Manual browser selection — for anyone whose real browser is
    // neither Brave nor Chrome. Written straight into settings.json's
    // browserPath, the SAME field 05-playwright-draft.js's own BROWSER
    // resolution already checks first (see its own comment there) — no
    // new plumbing needed on the Node side, this only ever writes to an
    // existing, already-read setting.
    //
    // THE WARNING BELOW IS NOT DECORATIVE. See 20-browser.js's own header
    // comment: Arc silently ignored --user-data-dir once, ran ClassDash's
    // automation against a REAL everyday profile instead of an isolated
    // one, and the real cookies/extensions in that profile didn't survive
    // the next normal launch — no backup, no way back. Detected by name
    // here specifically because it already happened for real, not as a
    // hypothetical.
    func chooseCustomBrowser(completion: @escaping () -> Void) {
        let panel = NSOpenPanel()
        panel.title = "Choose a Browser"
        panel.message = "Pick the browser app ClassDash should use to log in and collect " +
            "your assignments."
        panel.prompt = "Choose"
        panel.canChooseFiles = true
        panel.canChooseDirectories = false
        panel.allowsMultipleSelection = false
        panel.directoryURL = URL(fileURLWithPath: "/Applications")
        if #available(macOS 11.0, *) {
            panel.allowedContentTypes = [.application]
        }

        guard panel.runModal() == .OK, let chosenApp = panel.url else {
            completion()
            return
        }

        let bundle = Bundle(path: chosenApp.path)
        let displayName = (bundle?.infoDictionary?["CFBundleName"] as? String) ??
            chosenApp.deletingPathExtension().lastPathComponent
        // company.thebrowser.Browser is Arc's real bundle identifier —
        // checked alongside the display name so this still catches it
        // even if a future Arc version changes either one on its own.
        let bundleID = (bundle?.bundleIdentifier ?? "").lowercased()
        let isKnownUnsafe = bundleID.contains("thebrowser") || displayName.lowercased() == "arc"

        let warning = NSAlert()
        if isKnownUnsafe {
            warning.messageText = "⚠️ \(displayName) Is Not Safe to Use Here"
            warning.informativeText = "\(displayName) does not respect the isolated " +
                "profile folder ClassDash asks for. This already happened for real once: " +
                "it silently used the REAL, everyday \(displayName) profile instead of a " +
                "separate one, and once ClassDash's automation touched it, the real " +
                "cookies and extensions in that profile did not survive the next normal " +
                "launch — no backup, no way to undo it. This is not a \"probably fine\" " +
                "warning. Use Chrome or Brave instead."
            warning.alertStyle = .critical
            warning.addButton(withTitle: "Choose a Different Browser Instead")
            warning.addButton(withTitle: "Use \(displayName) Anyway (Not Recommended)")
        } else {
            warning.messageText = "Use \(displayName)?"
            warning.informativeText = "Only choose a browser you know respects an " +
                "isolated profile folder (a \"--user-data-dir\" launch flag) — Chrome and " +
                "Brave are confirmed safe. If \(displayName) doesn't, it could use your " +
                "REAL everyday profile instead of a separate one, with no way to undo any " +
                "damage that causes. If you're not sure, use Chrome or Brave instead."
            warning.alertStyle = .warning
            warning.addButton(withTitle: "Use \(displayName)")
            warning.addButton(withTitle: "Cancel")
        }

        let response = warning.runModal()
        let confirmed = isKnownUnsafe
            ? response == .alertSecondButtonReturn  // "Use anyway" is the 2nd button there
            : response == .alertFirstButtonReturn   // "Use X" is the 1st button there

        guard confirmed, let executablePath = bundle?.executableURL?.path else {
            chooseCustomBrowser(completion: completion) // declined/cancelled — try another
            return
        }

        writeBrowserPathSetting(executablePath)
        completion()
    }

    private func writeBrowserPathSetting(_ path: String) {
        // Asked for by the settings page: hand it back instead (see browserPathSink).
        if let sink = browserPathSink {
            sink(path)
            return
        }
        let settingsPath = projectDir + "/settings.json"
        guard let data = FileManager.default.contents(atPath: settingsPath),
              var obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return }
        obj["browserPath"] = path
        guard let out = try? JSONSerialization.data(withJSONObject: obj, options: [.prettyPrinted]) else { return }
        try? out.write(to: URL(fileURLWithPath: settingsPath))
    }

    // A small floating "still working" indicator — not an NSAlert, since
    // those need at least one button and this specifically has nothing
    // for the user to click yet. Non-activating so it doesn't steal
    // focus from whatever else the user's doing while a real download
    // runs in the background. Caller closes it themselves once the
    // actual work finishes; nothing here times out or auto-dismisses.
    private func showBusyPanel(_ message: String) -> NSPanel {
        let panel = NSPanel(contentRect: NSRect(x: 0, y: 0, width: 280, height: 70),
                             styleMask: [.titled, .nonactivatingPanel, .utilityWindow],
                             backing: .buffered, defer: false)
        panel.title = ""
        panel.isFloatingPanel = true
        panel.center()

        let spinner = NSProgressIndicator(frame: NSRect(x: 20, y: 25, width: 20, height: 20))
        spinner.style = .spinning
        spinner.startAnimation(nil)

        let label = NSTextField(labelWithString: message)
        label.frame = NSRect(x: 50, y: 25, width: 210, height: 20)

        panel.contentView?.addSubview(spinner)
        panel.contentView?.addSubview(label)
        panel.makeKeyAndOrderFront(nil)
        return panel
    }

    // Opens the real, already-built settings panel (same bridge and page
    // every ordinary launch uses — no new settings UI needed for the
    // wizard) so the user fills in their email/Canvas domain, then offers
    // to start the interactive login. Login itself is unavoidably manual
    // — the user has to actually type their password somewhere real, not
    // something this wizard could or should do for them.
    private func promptForSettingsThenLogin() {
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        web.evaluateJavaScript("toggleSettingsPanel()", completionHandler: nil)

        let loginAlert = NSAlert()
        // With Classroom turned off (a Canvas-only school on the browser
        // way) what they're signing in to is Canvas.
        let classroomOff = (readSettingsFile(in: projectDir)["classroomEnabled"] as? Bool) == false
        loginAlert.messageText = classroomOff ? "Sign In to Canvas" : "Sign In to Google Classroom"
        loginAlert.informativeText = "Fill in your settings above, then click Sign In — a " +
            "real browser window will open for you to log in normally, the same as logging " +
            "into any site. Come back here once you're done."
        loginAlert.addButton(withTitle: "Sign In")
        loginAlert.addButton(withTitle: "I'll Do This Later")
        guard loginAlert.runModal() == .alertFirstButtonReturn else { return }

        attemptLogin()
    }

    // Split out from promptForSettingsThenLogin() so a failed attempt can
    // retry itself directly — see its own alert below. Waits a few
    // seconds before saying anything at all: see runNodeScriptDetached's
    // own comment on why, and the real crash (no compatible browser
    // installed at all) this was written against.
    private func attemptLogin(target: String = "") {
        // Passed on to --login only if it's a plain id: it ends up on a
        // command line.
        let which = target.range(of: "^[a-z0-9_]+$", options: .regularExpression) != nil ? [target] : []
        // Found live testing this: without any warning, macOS's own
        // Privacy & Security block (App Management/Automation, Files
        // and Folders — see the README's own step 3) shows up as an
        // unexplained system notification with no connection back to
        // what ClassDash was doing. Saying so upfront, every attempt —
        // cheap (one click) against genuinely confusing otherwise, and
        // the permission can need re-granting after some rebuilds too
        // (see build.sh's own comment on the stable local cert).
        let headsUp = NSAlert()
        headsUp.messageText = "One More Thing Before Signing In"
        headsUp.informativeText = "The first time, macOS may show a notification saying " +
            "ClassDash was blocked from accessing files or automating another app — " +
            "that's expected, not an error. If it happens: System Settings → Privacy & " +
            "Security → allow ClassDash under both App Management (or Automation) and " +
            "Files and Folders, then try Sign In again."
        headsUp.addButton(withTitle: "OK, Continue")
        headsUp.runModal()

        // FOUND LIVE, TWICE IN ONE EVENING: "Done" below used to just
        // dismiss its own alert and kick off a background check — it
        // never actually touched the running --login process or the
        // browser window it opened. Someone who'd already finished
        // signing in had no way to end the flow short of hunting down
        // and manually closing a browser window they might not even
        // remember seeing.
        //
        // The real fix lives in 05-playwright-draft.js's own login(),
        // which polls for a plain file flag and calls ctx.close() itself
        // — not a process signal sent from here. This side's job is
        // just to write that flag and then actually wait (via onExit,
        // the real moment it happens) for the process to exit, instead
        // of assuming Done means done.
        var hasFinished = false
        runNodeScriptDetached("05-playwright-draft.js", args: ["--login"] + which, in: projectDir, completion: { [weak self] crashed in
            guard let self = self else { return }
            if crashed {
                let alert = NSAlert()
                alert.messageText = "Couldn't open a browser to sign in"
                alert.informativeText = "Two common causes: no compatible browser is " +
                    "installed (Install Google Chrome, or run \"npm run setup-browser\" for " +
                    "a separate Brave install), or macOS just blocked the permission this " +
                    "needs — check System Settings → Privacy & Security → App Management " +
                    "and Files and Folders for ClassDash there. Then try again."
                alert.alertStyle = .warning
                alert.addButton(withTitle: "Try Again")
                alert.addButton(withTitle: "Cancel")
                if alert.runModal() == .alertFirstButtonReturn {
                    self.attemptLogin(target: target)
                }
                return
            }
            let doneAlert = NSAlert()
            doneAlert.messageText = "Signing In"
            doneAlert.informativeText = "A browser window should now be open. Log in with " +
                "your school account, then click Done — this closes the browser and " +
                "finishes signing in."
            doneAlert.addButton(withTitle: "Done")
            doneAlert.runModal()

            // Already closed on its own (a person closing the window
            // manually still works exactly like before) — nothing left
            // to wait for.
            if hasFinished {
                self.runAction("check", "") { _ in }
                return
            }

            let flagPath = projectDir + "/login-finish-request.txt"
            try? "".write(toFile: flagPath, atomically: true, encoding: .utf8)

            let busy = self.showBusyPanel("Finishing sign-in…")
            let deadline = Date().addingTimeInterval(8)
            func poll() {
                if hasFinished || Date() >= deadline {
                    busy.close()
                    self.runAction("check", "") { _ in }
                    return
                }
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.3, execute: poll)
            }
            poll()
        }, onExit: { hasFinished = true })
    }

    // A download that's already sitting there ready doesn't need
    // hitting GitHub again — the menu item's whole point is being the
    // one convenient place to go for "what's the update situation and
    // what do I do about it", so it goes straight to the install
    // confirmation instead of re-checking and reporting "up to date"
    // relative to a version that's not even installed yet.
    //
    // Relies on maybeShowInstallPrompt()'s own return value rather than
    // re-checking readyToInstall here itself: that function now falls
    // through to false (instead of just silently returning) both when
    // the recorded download has gone missing and when this version was
    // already declined this session — either way, this button should
    // never be a silent no-op, so both cases fall back to a real check.
    @objc private func checkForUpdatesManually() {
        guard !maybeShowInstallPrompt() else { return }
        checkForUpdates(manual: true)
    }

    // The repo this app itself is built from — not configurable,
    // there's only ever the one place this project's releases come from.
    private static let updateAPIURL = URL(string:
        "https://api.github.com/repos/vemboy200/ClassDash/releases/latest")!
    private static let updateReleasesURL =
        "https://github.com/vemboy200/ClassDash/releases/latest"
    // With beta versions on (Settings → Advanced, betaUpdates): every
    // release, pre-releases included, and the newest of them is offered.
    private static let updateListURL = URL(string:
        "https://api.github.com/repos/vemboy200/ClassDash/releases?per_page=20")!

    // `done`: once the check has finished, whatever it found (Settings'
    // beta switch redraws the page then, checkUpdates below).
    private func checkForUpdates(manual: Bool, done: (() -> Void)? = nil) {
        let currentVersion = (Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String) ?? "0.0.0"

        let beta = (readSettingsFile(in: projectDir)["betaUpdates"] as? Bool) == true
        var request = URLRequest(url: beta ? Self.updateListURL : Self.updateAPIURL)
        // No auth needed for a public repo's releases — GitHub's
        // unauthenticated rate limit (60/hour per IP) is nowhere close
        // to what a once-a-day-plus-occasional-manual-click check needs.
        // The User-Agent header IS required though: GitHub's API 403s
        // any request that doesn't send one at all.
        request.setValue("ClassDash/\(currentVersion)", forHTTPHeaderField: "User-Agent")
        request.timeoutInterval = 15

        URLSession.shared.dataTask(with: request) { [weak self] data, response, error in
            defer { if let done = done { DispatchQueue.main.async(execute: done) } }
            guard let self = self else { return }
            if let error = error {
                let reason = error.localizedDescription
                logWindow("update check failed: \(reason)")
                self.recordCheckError(reason)
                if manual {
                    DispatchQueue.main.async { self.showUpdateCheckFailedAlert(reason) }
                }
                return
            }
            // GitHub's limit for unauthenticated requests: 60 an hour per
            // network address, shared by every device on the home network
            // (Home Assistant's own update checks, HACS...). Said in words,
            // with when it resets, rather than GitHub's own message. (The
            // shared URLSession already sends the last answer's ETag back
            // once GitHub's 60-second cache time is up, and a 304 doesn't
            // count against the limit.)
            if let http = response as? HTTPURLResponse, http.statusCode == 403 || http.statusCode == 429 {
                let text = data.flatMap { String(data: $0, encoding: .utf8) } ?? ""
                if http.value(forHTTPHeaderField: "x-ratelimit-remaining") == "0" ||
                    text.range(of: "rate limit", options: .caseInsensitive) != nil {
                    let reset = Double(http.value(forHTTPHeaderField: "x-ratelimit-reset") ?? "") ?? 0
                    let retry = reset > 0 ? Date(timeIntervalSince1970: reset) : Date().addingTimeInterval(3600)
                    logWindow("update check: GitHub rate limit, resets \(retry)")
                    self.recordRateLimited(retry)
                    if manual {
                        let time = DateFormatter.localizedString(from: retry, dateStyle: .none, timeStyle: .short)
                        DispatchQueue.main.async {
                            self.showUpdateCheckFailedAlert("GitHub is limiting update checks from your network for now (60 an hour, shared by every device on it). ClassDash will check again later; a check after \(time) should work.")
                        }
                    }
                    return
                }
            }
            // The list (beta versions on): the newest release in it.
            let parsed = data.flatMap { try? JSONSerialization.jsonObject(with: $0) }
            let picked: [String: Any]? = beta
                ? (parsed as? [[String: Any]] ?? [])
                    .filter { ($0["draft"] as? Bool) != true && $0["tag_name"] is String }
                    .reduce(nil as [String: Any]?) { best, r in
                        guard let b = best else { return r }
                        return Self.isNewer(r["tag_name"] as! String, than: b["tag_name"] as! String) ? r : b
                    }
                : parsed as? [String: Any]
            guard let obj = picked,
                  let tagName = obj["tag_name"] as? String else {
                logWindow("update check: couldn't parse GitHub's response")
                self.recordCheckError("unexpected response from GitHub")
                if manual {
                    DispatchQueue.main.async { self.showUpdateCheckFailedAlert("unexpected response from GitHub") }
                }
                return
            }
            let latestVersion = tagName.hasPrefix("v") ? String(tagName.dropFirst()) : tagName
            let releaseURL = (obj["html_url"] as? String) ?? Self.updateReleasesURL
            let updateAvailable = Self.isNewer(latestVersion, than: currentVersion)

            // The .dmg's own direct download URL, not the release PAGE
            // url above — downloadUpdate() below needs something it can
            // actually fetch bytes from. release.yml always names it
            // "ClassDash-<tag>.dmg"; matched by suffix rather than that
            // exact pattern so a hand-published release with a
            // differently-formatted asset name still works, as long as
            // it's still the one .dmg.
            let assets = obj["assets"] as? [[String: Any]] ?? []
            let downloadURL = assets.first(where: {
                ($0["name"] as? String)?.hasSuffix(".dmg") == true
            }).flatMap { $0["browser_download_url"] as? String }

            logWindow("update check: running \(currentVersion), latest is \(latestVersion)" +
                            (updateAvailable ? " — update available" : "") +
                            (downloadURL == nil ? " (no .dmg asset found)" : ""))
            // What's new, for the update's page in Settings (its release
            // notes, as GitHub has them: Markdown).
            let notes = String(((obj["body"] as? String) ?? "").prefix(20000))
            self.writeUpdateStatus(currentVersion: currentVersion, latestVersion: latestVersion,
                                    url: releaseURL, downloadURL: downloadURL, updateAvailable: updateAvailable,
                                    notes: notes)

            if manual {
                DispatchQueue.main.async {
                    if updateAvailable {
                        self.window.makeKeyAndOrderFront(nil)
                        NSApp.activate(ignoringOtherApps: true)
                        self.web.evaluateJavaScript("location.reload()", completionHandler: nil)
                        self.offerToDownload(latestVersion: latestVersion)
                    } else {
                        let alert = NSAlert()
                        alert.messageText = "You're up to date"
                        alert.informativeText = "ClassDash \(currentVersion) is the latest version."
                        alert.runModal()
                    }
                }
            }
        }.resume()
    }

    @MainActor
    private func showUpdateCheckFailedAlert(_ reason: String) {
        let alert = NSAlert()
        alert.messageText = "Couldn't check for updates"
        alert.informativeText = reason
        alert.alertStyle = .warning
        alert.runModal()
    }

    // ONLY SHOWN FOR A MANUAL CHECK — the "convenient update button in
    // the menu" the automatic silent checks deliberately aren't (that
    // banner-only behavior for the automatic path is unchanged). This
    // is what makes the menu item into an actual one-stop "check, then
    // download, then (once downloadUpdate() reports readyToInstall)
    // install" flow instead of stopping at "here's a banner, go figure
    // out how to actually get the update yourself."
    //
    // Fires the SAME downloadUpdate action the API uses, through
    // runAction() (the normal node-CLI bridge path) — safe to do from
    // here specifically because a menu click doesn't need to wait
    // synchronously on the result the way a page button would (see
    // downloadUpdate's own case in 21-notifier-actions.js for why that
    // matters there and not here).
    //
    // While it runs, a small panel shows a progress bar, read from the
    // downloadedBytes/totalBytes downloadUpdate() records in
    // update-status.json. runAction()'s completion fires when the node
    // process exits, which for downloadUpdate is when the download has
    // finished or failed, so the install prompt comes up right then
    // instead of waiting for maybeShowInstallPrompt()'s 60-second poll.
    // Closing the panel only hides the progress; the download carries on.
    @MainActor
    // `ask`: false when the person already said so, with Install on the
    // update's page in Settings (installUpdate); the install itself is
    // still confirmed by maybeShowInstallPrompt().
    private func offerToDownload(latestVersion: String, ask: Bool = true) {
        if ask {
            let alert = NSAlert()
            alert.messageText = "ClassDash \(latestVersion) is available"
            alert.informativeText = "Download it now? You'll be asked to confirm again before it's actually installed."
            alert.addButton(withTitle: "Download")
            alert.addButton(withTitle: "Not Now")
            guard alert.runModal() == .alertFirstButtonReturn else { return }
        }
        logWindow("menu: starting download of v\(latestVersion)")

        let panel = NSPanel(contentRect: NSRect(x: 0, y: 0, width: 360, height: 90),
                            styleMask: [.titled, .closable, .utilityWindow],
                            backing: .buffered, defer: false)
        panel.title = "Downloading ClassDash \(latestVersion)"
        panel.isFloatingPanel = true
        panel.isReleasedWhenClosed = false
        panel.center()

        let bar = NSProgressIndicator(frame: NSRect(x: 20, y: 45, width: 320, height: 20))
        bar.style = .bar
        bar.isIndeterminate = true
        bar.minValue = 0
        bar.maxValue = 1
        bar.startAnimation(nil)

        let label = NSTextField(labelWithString: "Starting…")
        label.font = NSFont.systemFont(ofSize: NSFont.smallSystemFontSize)
        label.textColor = .secondaryLabelColor
        label.frame = NSRect(x: 20, y: 18, width: 320, height: 18)

        panel.contentView?.addSubview(bar)
        panel.contentView?.addSubview(label)
        panel.makeKeyAndOrderFront(nil)

        let mb = { (bytes: Double) in String(format: "%.1f MB", bytes / 1e6) }
        let timer = Timer(timeInterval: 0.3, repeats: true) { [weak self] _ in
            guard let status = self?.readUpdateStatusFile(),
                  (status["downloading"] as? Bool) == true else { return }
            let got = (status["downloadedBytes"] as? NSNumber)?.doubleValue ?? 0
            let total = (status["totalBytes"] as? NSNumber)?.doubleValue ?? 0
            if total > 0 {
                let fraction = min(1, got / total)
                bar.isIndeterminate = false
                bar.doubleValue = fraction
                label.stringValue = "\(mb(got)) of \(mb(total)) (\(Int((fraction * 100).rounded()))%)"
            } else {
                label.stringValue = mb(got)
            }
        }
        // .common so it keeps ticking while a menu or another modal is open.
        RunLoop.main.add(timer, forMode: .common)

        runAction("downloadUpdate", "") { [weak self] result in
            DispatchQueue.main.async {
                timer.invalidate()
                panel.close()
                guard let self = self else { return }
                let status = self.readUpdateStatusFile() ?? [:]
                if (status["readyToInstall"] as? Bool) == true,
                   (status["readyVersion"] as? String) == latestVersion {
                    // Asked for just now, so a "Later" from earlier in
                    // this launch doesn't count.
                    self.declinedInstallVersion = nil
                    self.maybeShowInstallPrompt()
                } else {
                    var why = status["error"] as? String
                    if why == nil,
                       let data = result.data(using: .utf8),
                       let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
                        why = obj["why"] as? String
                    }
                    logWindow("menu: download of v\(latestVersion) failed: \(why ?? "no reason given")")
                    let failed = NSAlert()
                    failed.messageText = "Couldn't download the update"
                    failed.informativeText = why ?? "The download stopped without finishing."
                    failed.alertStyle = .warning
                    failed.runModal()
                }
            }
        }
    }

    // A failed check couldn't call writeUpdateStatus() below — there's
    // no latestVersion/url/updateAvailable to write, that's the whole
    // problem — but silently leaving update-status.json exactly as it
    // was would mean a client watching `status` never learns the check
    // is failing at all, automatic ones especially (a manual failure at
    // least shows an alert). A plain merge, not a full rewrite: nothing
    // else on file needs to change just because this one check failed.
    private func recordRateLimited(_ retry: Date) {
        let path = projectDir + "/update-status.json"
        var status = readUpdateStatusFile() ?? [:]
        status["error"] = "rateLimited"
        status["retryAt"] = ISO8601DateFormatter().string(from: retry)
        status["checkedAt"] = ISO8601DateFormatter().string(from: Date())
        guard let data = try? JSONSerialization.data(withJSONObject: status, options: [.prettyPrinted]) else { return }
        try? data.write(to: URL(fileURLWithPath: path))
    }

    private func recordCheckError(_ reason: String) {
        let path = projectDir + "/update-status.json"
        var status = readUpdateStatusFile() ?? [:]
        status["error"] = reason
        status["checkedAt"] = ISO8601DateFormatter().string(from: Date())
        guard let data = try? JSONSerialization.data(withJSONObject: status, options: [.prettyPrinted]) else { return }
        try? data.write(to: URL(fileURLWithPath: path))
    }

    // Written fresh on every check, EXCEPT dismissedVersion and the
    // download-state fields — those belong to other writers
    // (dismissUpdate in 21-notifier-actions.js, downloadUpdate() below)
    // and have to survive being overwritten by the next automatic
    // check or a dismissal / a completed download would silently
    // un-happen. Read the existing file first and carry those forward;
    // every other field is this function's own to decide fresh.
    //
    // The download-state fields are carried over CONDITIONALLY, not
    // unconditionally like dismissedVersion: they're only still true
    // for the version they were recorded against. If a newer release
    // ships after one was already downloaded-but-not-installed, that
    // download is now stale — carrying readyToInstall forward would
    // offer to install a version that's no longer the latest one.
    private func writeUpdateStatus(currentVersion: String, latestVersion: String,
                                    url: String, downloadURL: String?, updateAvailable: Bool,
                                    notes: String = "") {
        let path = projectDir + "/update-status.json"
        var dismissedVersion: String? = nil
        var readyToInstall = false
        var readyVersion: String? = nil
        var downloadedPath: String? = nil
        if let existing = FileManager.default.contents(atPath: path),
           let obj = try? JSONSerialization.jsonObject(with: existing) as? [String: Any] {
            dismissedVersion = obj["dismissedVersion"] as? String
            let existingReadyVersion = obj["readyVersion"] as? String
            if existingReadyVersion == latestVersion {
                readyToInstall = (obj["readyToInstall"] as? Bool) ?? false
                readyVersion = existingReadyVersion
                downloadedPath = obj["downloadedPath"] as? String
            }
        }

        let formatter = ISO8601DateFormatter()
        var status: [String: Any] = [
            "currentVersion": currentVersion,
            "latestVersion": latestVersion,
            "url": url,
            "checkedAt": formatter.string(from: Date()),
            "updateAvailable": updateAvailable,
            "downloading": false,
            "readyToInstall": readyToInstall,
            "notes": notes,
        ]
        if let downloadURL = downloadURL { status["downloadURL"] = downloadURL }
        if let dismissedVersion = dismissedVersion { status["dismissedVersion"] = dismissedVersion }
        if let readyVersion = readyVersion { status["readyVersion"] = readyVersion }
        if let downloadedPath = downloadedPath { status["downloadedPath"] = downloadedPath }

        guard let data = try? JSONSerialization.data(withJSONObject: status, options: [.prettyPrinted]) else { return }
        try? data.write(to: URL(fileURLWithPath: path))
    }

    // The same comparison as 26-update-check.js's isNewer: numbers first
    // ("1.10.0" is newer than "1.9.0", which a string compare gets wrong;
    // missing parts count as 0), then a release is newer than a pre-release
    // of it ("3.0.0" than "3.0.0-dev.57+e27cf92", a local build heading to
    // it; see build.sh), so the release is offered.
    private static func isNewer(_ a: String, than b: String) -> Bool {
        func split(_ s: String) -> (parts: [Int], pre: String?) {
            var v = s.hasPrefix("v") ? String(s.dropFirst()) : s
            if let plus = v.firstIndex(of: "+") { v = String(v[..<plus]) }
            let core = v.split(separator: "-", maxSplits: 1, omittingEmptySubsequences: false)
            let parts = core[0].split(separator: ".").map { Int($0.prefix(while: { $0.isNumber })) ?? 0 }
            return (parts, core.count > 1 ? String(core[1]) : nil)
        }
        let (va, vb) = (split(a), split(b))
        for i in 0..<max(va.parts.count, vb.parts.count) {
            let (x, y) = (i < va.parts.count ? va.parts[i] : 0, i < vb.parts.count ? vb.parts[i] : 0)
            if x != y { return x > y }
        }
        guard let pa = va.pre, let pb = vb.pre else { return va.pre == nil && vb.pre != nil }
        return comparePre(pa, pb) > 0
    }

    // Two pre-releases of the same version (betas), as comparePre in
    // 26-update-check.js: semver's order, except a local build ("dev.62")
    // is older than any published pre-release of the same version.
    private static func comparePre(_ x: String, _ y: String) -> Int {
        func isDev(_ s: String) -> Bool { s == "dev" || s.hasPrefix("dev.") }
        if isDev(x) != isDev(y) { return isDev(x) ? -1 : 1 }
        let ix = x.split(separator: ".", omittingEmptySubsequences: false).map(String.init)
        let iy = y.split(separator: ".", omittingEmptySubsequences: false).map(String.init)
        for i in 0..<max(ix.count, iy.count) {
            if i >= ix.count { return -1 }
            if i >= iy.count { return 1 }
            let nx = Int(ix[i]), ny = Int(iy[i])
            if let a = nx, let b = ny {
                if a != b { return a > b ? 1 : -1 }
            } else if (nx == nil) != (ny == nil) {
                return nx != nil ? -1 : 1
            } else if ix[i] != iy[i] {
                return ix[i] > iy[i] ? 1 : -1
            }
        }
        return 0
    }

    // MARK: - Update download & install

    // "API TRIGGERS DOWNLOAD, NATIVE CONFIRM BEFORE INSTALL" — THE
    // DELIBERATE SPLIT, AND WHY THE DOWNLOAD ITSELF LIVES IN NODE, NOT HERE.
    //
    // 17-api.js runs as a fully independent, detached process (see
    // startApiServer() in 21-notifier-actions.js) — its lifetime has
    // nothing to do with whether this app is even open. A download
    // triggered from downloadUpdate() living in THIS process would
    // silently do nothing whenever the API is hit while ClassDash.app
    // isn't running, which defeats the entire point of triggering it
    // over the API in the first place. So 26-update-check.js does the
    // actual fetch and writes downloading/readyToInstall/readyVersion/
    // downloadedPath straight into update-status.json — no quarantine
    // concern there either, since a plain download only gets tagged
    // com.apple.quarantine by an app that explicitly opts into
    // LSFileQuarantineEnabled (Safari, Mail) or calls the quarantine
    // APIs directly, neither of which a Node `https.get` does.
    //
    // What still has to live HERE: replacing this app's own running
    // binary on disk and relaunching it needs AppKit (NSWorkspace) and
    // has to happen from inside the actual macOS app, not a detached
    // Node process — installReadyUpdate() below. And the confirmation
    // before that happens is deliberately ONLY ever native (this
    // periodic check + maybeShowInstallPrompt()'s NSAlert): nothing
    // outside this process can trigger or skip it, unlike the download
    // itself, which is safe to start unattended (worst case it wastes
    // some bandwidth and disk space).
    private func readUpdateStatusFile() -> [String: Any]? {
        let path = projectDir + "/update-status.json"
        guard let data = FileManager.default.contents(atPath: path) else { return nil }
        return try? JSONSerialization.jsonObject(with: data) as? [String: Any]
    }

    // Ticks independently of updateCheckTimer's 24-hour cadence — a
    // download triggered over the API while this app happens to be
    // open needs to be noticed reasonably soon, not up to a day later.
    // Cheap enough (one file read) that a modest interval costs
    // nothing; matches the auto-fresh-check timer's own 60-second tick
    // just above for the same "cheap enough to just poll" reasoning.
    private func setupInstallPromptCheck() {
        installPromptTimer = Timer.scheduledTimer(withTimeInterval: 60, repeats: true) { [weak self] _ in
            DispatchQueue.main.async { self?.maybeShowInstallPrompt() }
        }
    }

    // The one and only place installReadyUpdate() can be reached from.
    // Called on launch, every 60 seconds after (setupInstallPromptCheck
    // above), and right after checkForUpdates() finds nothing new to
    // download — reading readyToInstall straight from the file rather
    // than an in-memory flag means this is correct however the ready
    // state actually got there: an API-triggered download that
    // finished while this app was running, one that finished while it
    // wasn't, or one from a previous launch nobody answered yet.
    // Returns whether an install prompt was actually shown — so callers
    // (checkForUpdatesManually() above) know whether to fall back to a
    // real check instead of treating this as having handled things.
    //
    // The fileExists check below isn't just defensive: the recorded
    // download can genuinely vanish out from under a real install —
    // someone deleting what looks like a stray leftover .dmg sitting in
    // their project folder, a cloud-synced project folder evicting the
    // local copy, or the project folder being moved after the download
    // finished (downloadedPath is an absolute path baked in at download
    // time). Previously this just returned with readyToInstall left
    // true forever, which made the manual "Check for Updates…" button a
    // permanent silent no-op once that happened. Clearing the stale
    // fields here means the guard fails cleanly and stays fixed instead
    // of failing the exact same way on every future launch and 60-second
    // poll.
    @discardableResult
    @MainActor
    private func maybeShowInstallPrompt() -> Bool {
        guard let status = readUpdateStatusFile(),
              (status["readyToInstall"] as? Bool) == true,
              let readyVersion = status["readyVersion"] as? String,
              let downloadedPath = status["downloadedPath"] as? String else {
            return false
        }
        guard FileManager.default.fileExists(atPath: downloadedPath) else {
            logWindow("update: \(downloadedPath) is gone — clearing stale ready-to-install state")
            clearStaleReadyState()
            return false
        }
        guard readyVersion != declinedInstallVersion else { return false }

        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)

        let alert = NSAlert()
        alert.messageText = "Install ClassDash \(readyVersion)?"
        alert.informativeText = "The update has already been downloaded. Installing will quit ClassDash and relaunch it as the new version."
        alert.addButton(withTitle: "Install & Relaunch")
        alert.addButton(withTitle: "Later")
        if alert.runModal() == .alertFirstButtonReturn {
            DispatchQueue.global(qos: .userInitiated).async { [weak self] in
                self?.installReadyUpdate(dmgPath: downloadedPath)
            }
        } else {
            declinedInstallVersion = readyVersion
        }
        return true
    }

    // Same "read existing, touch only these fields" merge every other
    // writer here uses (see recordCheckError above) — clears exactly the
    // fields maybeShowInstallPrompt() found stale (a downloadedPath that
    // no longer exists), leaving whatever the last real check wrote
    // (latestVersion, url, error, ...) untouched.
    private func clearStaleReadyState() {
        let path = projectDir + "/update-status.json"
        var status = readUpdateStatusFile() ?? [:]
        status["readyToInstall"] = false
        status.removeValue(forKey: "readyVersion")
        status.removeValue(forKey: "downloadedPath")
        guard let data = try? JSONSerialization.data(withJSONObject: status, options: [.prettyPrinted]) else { return }
        try? data.write(to: URL(fileURLWithPath: path))
    }

    // MOUNT, COPY, RELAUNCH — THE SAME THREE STEPS build.sh's OWN
    // /Applications INSTALL ALREADY DOES, just from a downloaded .dmg
    // instead of a fresh local build. No sudo/elevation needed: this
    // app got INTO /Applications the same unprivileged way in the
    // first place (a drag in Finder, or build.sh's own `cp -R`) — same
    // permissions apply to replacing it.
    //
    // Deliberately synchronous (Process.waitUntilExit(), not a
    // completion handler like runAction() above) — called from a
    // background queue by maybeShowInstallPrompt() specifically so
    // blocking here doesn't freeze the UI, and the whole sequence has
    // to happen in order anyway (can't copy from a volume that isn't
    // mounted yet).
    private func installReadyUpdate(dmgPath: String) {
        logWindow("install update: mounting \(dmgPath)")

        let attach = Process()
        attach.executableURL = URL(fileURLWithPath: "/usr/bin/hdiutil")
        attach.arguments = ["attach", dmgPath, "-nobrowse", "-plist"]
        let outPipe = Pipe()
        attach.standardOutput = outPipe
        do {
            try attach.run()
        } catch {
            DispatchQueue.main.async { self.showInstallFailedAlert("couldn't mount the update: \(error.localizedDescription)") }
            return
        }
        let plistData = outPipe.fileHandleForReading.readDataToEndOfFile()
        attach.waitUntilExit()

        guard attach.terminationStatus == 0,
              let plist = try? PropertyListSerialization.propertyList(from: plistData, format: nil) as? [String: Any],
              let entities = plist["system-entities"] as? [[String: Any]],
              let mountPoint = entities.compactMap({ $0["mount-point"] as? String }).first else {
            DispatchQueue.main.async { self.showInstallFailedAlert("couldn't mount the update — hdiutil didn't report a mount point") }
            return
        }

        defer {
            let detach = Process()
            detach.executableURL = URL(fileURLWithPath: "/usr/bin/hdiutil")
            detach.arguments = ["detach", mountPoint, "-quiet"]
            try? detach.run()
        }

        let mountedApp = mountPoint + "/ClassDash.app"
        guard FileManager.default.fileExists(atPath: mountedApp) else {
            DispatchQueue.main.async { self.showInstallFailedAlert("the downloaded update doesn't contain ClassDash.app") }
            return
        }

        logWindow("install update: copying to /Applications")
        let destination = "/Applications/ClassDash.app"
        do {
            try swapInApp(from: mountedApp, to: destination)
        } catch {
            DispatchQueue.main.async { self.showInstallFailedAlert("couldn't install to /Applications: \(error.localizedDescription)") }
            return
        }

        try? FileManager.default.removeItem(atPath: dmgPath)

        // THE INSTALL ACTUALLY HAPPENED — readyToInstall/readyVersion/
        // downloadedPath now describe something that's no longer true.
        // Without this, the NEXT launch's own fresh check would carry
        // readyToInstall forward (writeUpdateStatus()'s own carry-over
        // logic: readyVersion still equals the new latestVersion, since
        // that's exactly what was just installed) pointing at a
        // downloadedPath that no longer exists — status would read
        // "ready" for an install that already happened. Merged in here
        // rather than left to the relaunched instance to notice and
        // clean up itself, since maybeShowInstallPrompt() already
        // guards on the file existing before ever showing the alert —
        // this is about what GET /api/update-status honestly reports,
        // not about anything the UI would have gotten wrong.
        var status = readUpdateStatusFile() ?? [:]
        status["readyToInstall"] = false
        status.removeValue(forKey: "readyVersion")
        status.removeValue(forKey: "downloadedPath")
        if let data = try? JSONSerialization.data(withJSONObject: status, options: [.prettyPrinted]) {
            try? data.write(to: URL(fileURLWithPath: projectDir + "/update-status.json"))
        }

        logWindow("install update: relaunching from \(destination)")

        DispatchQueue.main.async {
            let config = NSWorkspace.OpenConfiguration()
            config.createsNewApplicationInstance = true
            NSWorkspace.shared.openApplication(at: URL(fileURLWithPath: destination), configuration: config) { _, error in
                if let error = error {
                    logWindow("install update: relaunch failed: \(error.localizedDescription)")
                }
            }
            // A moment for the relaunch to actually get going before
            // this instance disappears out from under it — matches
            // the reasoning already documented on lastHandoff further
            // up for why a handoff and this process's own exit can't
            // be assumed instantaneous relative to each other.
            DispatchQueue.main.asyncAfter(deadline: .now() + 1) {
                NSApp.terminate(nil)
            }
        }
    }

    @MainActor
    private func showInstallFailedAlert(_ reason: String) {
        logWindow("install update FAILED: \(reason)")
        let alert = NSAlert()
        alert.messageText = "Couldn't install the update"
        alert.informativeText = reason + "\n\nThe currently installed version was not changed."
        alert.alertStyle = .warning
        alert.runModal()
    }

    // MARK: - JS confirm()

    // A BARE WKWebView DOESN'T IMPLEMENT confirm() AT ALL.
    //
    // alert()/confirm()/prompt() only work in WebKit when something
    // adopts WKUIDelegate and answers these calls itself — otherwise
    // the page's call to confirm() has nothing on the other end, and
    // WebKit just resolves it as "cancelled" without ever showing
    // anything. That's exactly what "hide" on an overdue assignment
    // looked like from outside: the page's own hideOverdueItem() (see
    // 08-page.js) treats a cancelled confirm() as a reason to do
    // nothing at all, so the button appeared to just not work — no
    // error, no dialog, nothing, because nothing had ever asked this
    // window to show one.
    //
    // The completion handler is called asynchronously (a sheet, not
    // NSAlert.runModal()) because this method itself must return before
    // the sheet closes — WebKit is waiting on completionHandler, not on
    // this function returning.
    func webView(_ webView: WKWebView,
                 runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo,
                 completionHandler: @escaping (Bool) -> Void) {
        let alert = NSAlert()
        alert.messageText = message
        alert.alertStyle = .warning
        alert.addButton(withTitle: "OK")
        let cancel = alert.addButton(withTitle: "Cancel")
        cancel.keyEquivalent = "\u{1b}"

        guard let window = self.window else {
            completionHandler(alert.runModal() == .alertFirstButtonReturn)
            return
        }
        alert.beginSheetModal(for: window) { response in
            completionHandler(response == .alertFirstButtonReturn)
        }
    }

    // OUTGOING LINKS ARE HANDED TO THE SYSTEM, NOT OPENED INSIDE.
    //
    // A Classroom assignment needs a school account — the user has one
    // in Chrome, and this window has no sign-in at all — so those always
    // need to leave. napominalka:// links are different: the page's own
    // dispatchAction() now prefers the bridge above and shouldn't be
    // producing these anymore for save/hide/quiet/check. This branch
    // stays as a fallback for the one case it wasn't written for — a
    // cached older page, or the bridge failing to register for some
    // reason — so a napominalka:// URL still does something instead of
    // just failing differently.
    func webView(_ web: WKWebView,
                 decidePolicyFor action: WKNavigationAction,
                 decisionHandler decision: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else {
            logWindow("navigation with no URL at all — allowed")
            decision(.allow)
            return
        }
        logWindow("navigation: \(url.scheme ?? "no-scheme") type=\(action.navigationType.rawValue)")
        // napominalka:// is caught BY SCHEME, not by navigation type: a
        // long press on the "reload" button sets the address from the
        // page's own code, and its type isn't "a link was clicked" but
        // "navigated for another reason".
        //
        // The summary itself (file://) loads inside the window,
        // everything else goes out.
        if url.scheme == "napominalka" ||
           (action.navigationType == .linkActivated && !url.isFileURL && !isServedURL(url)) {
            // Noted BEFORE opening: the app can lose and regain focus
            // before this line would otherwise finish, and
            // applicationDidBecomeActive reads this to tell "the user
            // came back to the window" apart from "the notifier just
            // handed focus back". Set for outgoing links too — clicking
            // an assignment switches to the browser and back the same
            // way, and a reload there is just as unwanted.
            lastHandoff = Date()
            // THE RETURN VALUE IS THE WHOLE POINT.
            //
            // This used to be discarded. macOS returns false when it
            // won't open the URL -- no handler registered, the handler
            // refused to launch -- and discarding that turned a refusal
            // into a button that did nothing, indistinguishable from a
            // click that never happened.
            let opened = NSWorkspace.shared.open(url)
            logWindow("  handed to macOS: \(url.scheme ?? "?") -> " +
                      (opened ? "accepted" : "REFUSED (no handler, or it would not launch)"))
            decision(.cancel)
            return
        }
        decision(.allow)
    }
}

let application = NSApplication.shared

// CHECKED BEFORE ANYTHING ELSE ABOUT NORMAL LAUNCH RUNS.
//
// .accessory has to be set before the notify path does anything else:
// it's what keeps this invocation out of the Dock and Cmd-Tab. A normal
// double-click launch never passes --notify, so it always falls through
// to the ordinary .regular / windowed path below, unchanged.
if CommandLine.arguments.contains("--ai-respond") {
    application.setActivationPolicy(.prohibited)
    runAIMode()
}
if CommandLine.arguments.contains("--notify") {
    application.setActivationPolicy(.accessory)
    runNotifyMode()
}

let delegate = Delegate()
application.delegate = delegate
application.setActivationPolicy(.regular)
application.run()

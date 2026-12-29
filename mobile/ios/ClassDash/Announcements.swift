// The Announcements tab: each class's posts on Classroom and Canvas, newest first, like the
// right column of the computer's page. A post the last check brought says
// New; its attachments open (photos show, and open whole); with the
// computer's AI on, a button has it read the post for homework.

import SwiftUI

struct AnnouncementsView: View {
    @Environment(Store.self) private var store
    @State private var newOnly = false
    /// The card whose swipe actions are showing.
    @State private var openRow: String?
    @AppStorage(announcementsNameKey) private var longName = false

    var body: some View {
        NavigationStack {
            Page(columns: true) {
                SyncLine()
                let all = store.announcements
                let fresh = all.filter { $0.fresh == true }.count
                if !store.hasAnnouncements {
                    if store.snapshot != nil { EmptyCard(text: "Update ClassDash on your computer to see announcements here.") }
                } else if all.isEmpty {
                    EmptyCard(text: "No announcements. They come from your classes on Google Classroom and Canvas.")
                } else {
                    if fresh > 0 {
                        Toggle(isOn: $newOnly) {
                            HStack(spacing: 8) {
                                Text("New only").font(.system(size: 15, weight: .semibold))
                                CountBadge(count: fresh, lit: true)
                            }
                        }
                        .tint(Theme.new)
                        .pixelCard()
                    }
                    PostColumns(posts: newOnly && fresh > 0 ? all.filter { $0.fresh == true } : all, openRow: $openRow)
                }
            }
            .navigationTitle(announcementsName(longName))
        }
    }
}

/// The posts in one column or two, newest first across. Lazy, unlike
/// CardColumns: a post's photos are only fetched once it's on screen.
private struct PostColumns: View {
    let posts: [APIAnnouncement]
    @Binding var openRow: String?
    @Environment(\.twoColumns) private var two

    var body: some View {
        let count = two ? 2 : 1
        HStack(alignment: .top, spacing: Columns.gap) {
            ForEach(0..<count, id: \.self) { c in
                LazyVStack(alignment: .leading, spacing: 8) {
                    ForEach(posts.enumerated().filter { $0.offset % count == c }.map(\.element)) { AnnouncementCard(post: $0, openRow: $openRow) }
                }
            }
        }
    }
}

/// Swipe right for Open (on its platform), left for Scan with the computer's
/// AI; a full swipe runs either, like an assignment's swipes on Today. That's
/// the normal layout: Settings → Swipes can change it.
struct AnnouncementCard: View {
    let post: APIAnnouncement
    @Binding var openRow: String?
    @Environment(Store.self) private var store
    @Environment(\.openURL) private var openURL
    @State private var expanded = false
    @State private var scanning = false
    @State private var scanNote: (text: String, bad: Bool)?
    @State private var photo: PhotoShown?
    @AppStorage(SwipeChoice.key) private var swipes = ""

    private var service: Service { post.platform == "Canvas" ? .canvas : .classroom }
    private var fresh: Bool { post.fresh == true }
    /// Being read by the computer's AI, started here, on another device or by
    /// itself after a check. Only while the computer is there to say it's over:
    /// a copy synced mid-scan would otherwise show it for good.
    private var reading: Bool { scanning || (store.listening && post.scanning == true) }
    private var attachments: [APIAnnouncement.Attachment] { post.attachments ?? [] }
    /// The text; the title stands in when there's none and nothing attached, as on the page.
    private var text: String { post.text ?? (attachments.isEmpty ? post.title ?? "" : "") }
    private var long: Bool { text.count > 280 || text.filter { $0 == "\n" }.count > 5 }

    var body: some View {
        SwipeRow(id: post.id, open: $openRow, kind: .post, actions: actions, menu: false) { card }
            .sheet(item: $photo) { PhotoSheet(shown: $0) }
    }

    private var actions: [SwipeVerb: SwipeAction] {
        var out: [SwipeVerb: SwipeAction] = [:]
        // Sample data has no real posts: its Open is there to see, and does nothing.
        if let url = post.link.flatMap(URL.init(string:)) {
            out[.open] = SwipeAction(title: "Open", glyph: .open, color: Theme.new, ink: Theme.onnew) { if !store.isDemo { openURL.platform(url, service: service) } }
        } else if store.isDemo {
            out[.open] = SwipeAction(title: "Open", glyph: .open, color: Theme.new, ink: Theme.onnew) {}
        }
        // Scan, with the computer's AI on.
        if store.aiScanOn && !reading {
            out[.scan] = SwipeAction(title: post.scan == nil ? "Scan" : "Rescan", glyph: .ai) { Task { await scan() } }
        }
        return out
    }

    /// What Settings → Swipes left off both sides, as buttons on the card:
    /// touch and hold, where the other cards keep theirs, selects the text here.
    @ViewBuilder private var leftOver: some View {
        let actions = actions
        let rest = SwipeChoice.layout(.post, in: swipes).shown(.post, actions.mapValues { _ in .itself }).rest
        if !rest.isEmpty {
            HStack(spacing: 8) {
                ForEach(rest, id: \.self) { verb in
                    if let a = actions[verb] {
                        Button { a.run() } label: {
                            HStack(spacing: 6) { PixelGlyph(kind: a.glyph, size: 16); Text(a.title) }
                        }
                        .buttonStyle(PixelButtonStyle())
                    }
                }
            }
        }
    }

    private var card: some View {
        VStack(alignment: .leading, spacing: 10) {
            header
            if !text.isEmpty {
                Text(InstructionsSheet.linked(text))
                    .font(.system(size: 15))
                    .tint(Theme.new)
                    .lineLimit(expanded ? nil : 6)
                    .textSelection(.enabled)
                    .frame(maxWidth: .infinity, alignment: .leading)
                if long {
                    Button(expanded ? "Less" : "More") { withAnimation(.snappy) { expanded.toggle() } }
                        .font(.system(size: 14, weight: .semibold))
                        .foregroundStyle(Theme.new)
                        .buttonStyle(.plain)
                }
            }
            if !attachments.isEmpty { attachmentList }
            if reading {
                HStack(spacing: 8) { PixelSpinner(size: 16); Text("The AI is reading it…") }
                    .font(.system(size: 13)).foregroundStyle(Theme.dim)
            } else if let scanNote {
                Text(scanNote.text).font(.system(size: 13)).foregroundStyle(scanNote.bad ? Theme.hot : Theme.dim)
            }
            if let scan = post.scan, !reading { ScanResult(scan: scan) }
            leftOver
        }
        .pixelCard(edge: fresh ? Theme.new : Theme.ink)
    }

    private var header: some View {
        HStack(spacing: 10) {
            BrandIcon(service: service, size: 24)
            VStack(alignment: .leading, spacing: 1) {
                Text(post.class).font(.system(size: 14, weight: .bold)).lineLimit(1)
                let byline = [post.author, post.date].compactMap { $0 }.joined(separator: " · ")
                if !byline.isEmpty { Text(byline).font(.system(size: 12)).foregroundStyle(Theme.dim).lineLimit(1) }
            }
            Spacer(minLength: 4)
            if fresh {
                Text("New")
                    .font(.system(size: 12, weight: .bold))
                    .foregroundStyle(Theme.onnew)
                    .padding(.horizontal, 7).padding(.vertical, 2)
                    .pixelFrame(Corner.pill, edge: Theme.new, fill: Theme.new)
            }
        }
    }

    private var attachmentList: some View {
        VStack(alignment: .leading, spacing: 6) {
            let photos = attachments.filter { $0.photo != nil }
            if !photos.isEmpty {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        ForEach(photos.indices, id: \.self) { i in
                            AnnouncementPhoto(attachment: photos[i]) { image in photo = PhotoShown(image: image, attachment: photos[i]) }
                        }
                    }
                }
            }
            ForEach(Array(attachments.filter { $0.photo == nil }.enumerated()), id: \.offset) { _, a in
                Button { if let url = a.link.flatMap(URL.init(string:)) { openURL(url) } } label: {
                    HStack(spacing: 8) {
                        Text(Self.kind(a.kind))
                            .font(.system(size: 11, weight: .bold))
                            .foregroundStyle(Theme.dim)
                            .padding(.horizontal, 6).padding(.vertical, 2)
                            .pixelFrame(Corner.pill, edge: Theme.line, fill: Theme.bg)
                        Text(a.title ?? "Attachment").font(.system(size: 14, weight: .semibold)).lineLimit(1)
                        Spacer(minLength: 0)
                    }
                    .foregroundStyle(Theme.text)
                    .padding(.horizontal, 10).padding(.vertical, 8)
                    .pixelFrame(Corner.medium, edge: Theme.line, fill: Theme.bg)
                }
                .buttonStyle(.plain)
            }
        }
    }

    private func scan() async {
        scanning = true
        scanNote = nil
        let result = await store.scanAnnouncement(post.id)
        scanning = false
        switch result {
        case .kept(let titles): scanNote = ("Added \(titles.count == 1 ? "a reminder" : "\(titles.count) reminders"): \(titles.joined(separator: ", ")).", false)
        case .nothing: scanNote = ("Nothing new to add.", false)
        case .failed(let why): scanNote = ("Couldn't scan it: \(why)", true)
        }
    }

    /// The kind of an attachment, short enough for its tag.
    static func kind(_ k: String?) -> String {
        switch k {
        case "image": "Image"
        case "pdf": "PDF"
        case "doc": "Doc"
        case "slides": "Slides"
        case "sheet": "Sheet"
        case "form": "Form"
        case "video": "Video"
        case "link": "Link"
        default: "File"
        }
    }
}

/// What the last AI scan did: folded, like the page's.
private struct ScanResult: View {
    let scan: APIAnnouncement.Scan
    @State private var open = false

    var body: some View {
        let steps = scan.steps ?? []
        DisclosureGroup(isExpanded: $open) {
            VStack(alignment: .leading, spacing: 6) {
                if let error = scan.error { Text("Why: \(error)").foregroundStyle(Theme.hot) }
                if steps.isEmpty && scan.error == nil { Text("It found no homework in this one.") }
                ForEach(steps.indices, id: \.self) { i in
                    let st = steps[i]
                    VStack(alignment: .leading, spacing: 1) {
                        Text(st.title).font(.system(size: 13, weight: .semibold)).foregroundStyle(Theme.text)
                        Text([Self.due(st.due), Self.outcome(st)].joined(separator: " · "))
                    }
                }
            }
            .font(.system(size: 13))
            .foregroundStyle(Theme.dim)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.top, 6)
        } label: {
            Text(summary).font(.system(size: 13, weight: .semibold)).foregroundStyle(Theme.dim)
        }
        .tint(Theme.dim)
    }

    private var summary: String {
        let what = scan.error != nil ? "AI couldn't read it"
            : (scan.kept ?? 0) > 0 ? "AI added \(scan.kept! == 1 ? "a reminder" : "\(scan.kept!) reminders")"
            : "AI added nothing"
        guard let at = scan.at.flatMap(ISO.date) else { return what }
        return "\(what) · \(at.formatted(.dateTime.weekday(.abbreviated).month(.abbreviated).day()))"
    }

    private static func due(_ iso: String?) -> String {
        guard let d = iso.flatMap(ISO.date) else { return "No due date" }
        return "Due \(d.formatted(.dateTime.weekday(.abbreviated).month(.abbreviated).day().hour().minute()))"
    }

    private static func outcome(_ st: APIAnnouncement.Scan.Step) -> String {
        switch st.outcome {
        case "kept": "added as a reminder"
        case "notInText": "not in the post, left out"
        case "sameTitle", "sameWork": "already there\(st.match.map { " (\($0))" } ?? "")"
        default: "not added"
        }
    }
}

// MARK: - Photos

struct PhotoShown: Identifiable {
    let id = UUID()
    let image: UIImage
    let attachment: APIAnnouncement.Attachment
}

/// One photo's thumbnail, fetched from the computer once it's on screen.
private struct AnnouncementPhoto: View {
    let attachment: APIAnnouncement.Attachment
    let tapped: (UIImage) -> Void
    @Environment(Store.self) private var store
    @Environment(\.openURL) private var openURL
    @State private var image: UIImage?
    @State private var failed = false

    var body: some View {
        Button {
            if let image { tapped(image) } else if let url = attachment.link.flatMap(URL.init(string:)) { openURL(url) }
        } label: {
            ZStack {
                Theme.bg
                if let image {
                    Image(uiImage: image).resizable().scaledToFill()
                } else if failed {
                    VStack(spacing: 4) {
                        PixelGlyph(kind: .open, size: 16)
                        Text(attachment.title ?? "Photo").font(.system(size: 11)).lineLimit(2).multilineTextAlignment(.center)
                    }
                    .foregroundStyle(Theme.dim).padding(6)
                } else {
                    PixelSpinner(size: 18)
                }
            }
            .frame(width: 120, height: 90)
            .clipped()
            .pixelFrame(Corner.medium, edge: Theme.line, fill: Theme.bg)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(attachment.title ?? "Photo")
        .task {
            guard image == nil, let path = attachment.photo else { return }
            if let data = await store.photo(path), let ui = UIImage(data: data) { image = ui } else { failed = true }
        }
    }
}

/// A photo whole, with its own page (Drive) a tap away.
private struct PhotoSheet: View {
    let shown: PhotoShown
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL

    var body: some View {
        NavigationStack {
            Image(uiImage: shown.image)
                .resizable()
                .scaledToFit()
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(Theme.bg)
                .navigationTitle(shown.attachment.title ?? "Photo")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) {
                        Button { dismiss() } label: { PixelGlyph(kind: .cancel, size: 18).foregroundStyle(Theme.hot) }.accessibilityLabel("Close")
                    }
                    if let url = shown.attachment.link.flatMap(URL.init(string:)) {
                        ToolbarItem(placement: .primaryAction) {
                            Button { openURL(url) } label: { PixelGlyph(kind: .open, size: 18) }.accessibilityLabel("Open")
                        }
                    }
                }
        }
    }
}

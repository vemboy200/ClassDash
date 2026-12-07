// Tapping an assignment: a sheet with the teacher's instructions, and a
// button at the bottom to open it on its platform (in the Canvas or
// Classroom app when that's installed and takes the link, Safari otherwise).
// Swiping left all the way opens it straight away (Screens.swift).
//
// The instructions come from /api/assignment?id=…, asked for on the tap:
// the lists leave them out so a sync doesn't carry every assignment's.

import SwiftUI

/// What the sheet shows: one assignment, and where its instructions come from.
struct Opened: Identifiable {
    let id = UUID()
    let item: Assignment
    /// The computer's id, to ask for the instructions; nil for sample data.
    let apiID: String?
    let link: URL?
}

struct InstructionsSheet: View {
    let opened: Opened
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL

    private enum Loaded { case loading, text(String), none, failed(String) }
    @State private var loaded = Loaded.loading

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 8) {
                    header
                    SectionTitle(text: "Instructions")
                    switch loaded {
                    case .loading:
                        HStack(spacing: 8) { PixelSpinner(size: 18); Text("Getting the instructions…") }
                            .font(.system(size: 14)).foregroundStyle(Theme.dim).pixelCard()
                    case .text(let s):
                        Text(Self.linked(s))
                            .font(.system(size: 15))
                            .tint(Theme.new)
                            .textSelection(.enabled)
                            .pixelCard()
                    case .none:
                        EmptyCard(text: "No instructions saved for this one. \(opened.link == nil ? "" : "Open it to check on \(platform).")")
                    case .failed(let why):
                        EmptyCard(text: why)
                    }
                }
                .frame(maxWidth: 640)
                .padding(16)
                .frame(maxWidth: .infinity)
            }
            .background(Theme.bg)
            .safeAreaInset(edge: .bottom) { openButton }
            .navigationTitle(opened.item.className)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button { dismiss() } label: { PixelGlyph(kind: .cancel, size: 18).foregroundStyle(Theme.hot) }.accessibilityLabel("Close")
                }
            }
        }
        .presentationDetents([.medium, .large])
        .task { await load() }
    }

    private var header: some View {
        HStack(alignment: .top, spacing: 12) {
            if let s = opened.item.service { BrandIcon(service: s, size: 32) }
            VStack(alignment: .leading, spacing: 4) {
                Text(opened.item.title).font(.system(size: 20, weight: .bold))
                Text(opened.item.due)
                    .font(.system(size: 13, weight: .semibold))
                    .foregroundStyle(opened.item.missing ? Theme.hot : Theme.dim)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    /// "Canvas", "Classroom" or "Edpuzzle": short enough for the button.
    private var platform: String {
        switch opened.item.service {
        case .classroom: "Classroom"
        case .some(let s): s.name
        case nil: "its site"
        }
    }

    @ViewBuilder private var openButton: some View {
        let link = opened.link
        // Sample data has no real pages: its button is there to see, and does nothing.
        let live = link != nil || store.isDemo
        Button { if let link { openURL.platform(link, service: opened.item.service) } } label: {
            HStack(spacing: 8) {
                PixelGlyph(kind: .open, size: 18)
                Text(live ? "Open in \(platform)" : "Nothing to open")
                    .font(.system(size: 16, weight: .bold))
            }
            .foregroundStyle(live ? Theme.onnew : Theme.dim)
            .frame(maxWidth: .infinity)
            .padding(.vertical, 14)
            .pixelFrame(Corner.medium, fill: live ? Theme.new : Theme.line)
        }
        .buttonStyle(.plain)
        // Not .disabled: that fades the button, and the text scrolling under it shows through.
        .allowsHitTesting(live)
        .frame(maxWidth: 640)
        .padding(.horizontal, 16)
        .padding(.top, 8)
        .padding(.bottom, 8)
        .frame(maxWidth: .infinity)
        .background(Theme.bg)
    }

    private func load() async {
        guard let id = opened.apiID else { loaded = .none; return }
        do {
            loaded = try await store.instructions(id).map { .text($0) } ?? .none
        } catch LinkError.http(404, let why) where why.contains("no such handle") {
            loaded = .failed("ClassDash on your computer is too old to send instructions. Update it, or open the assignment to read them.")
        } catch {
            loaded = .failed("Couldn't get the instructions: \(error.localizedDescription)")
        }
    }

    /// The text, with web addresses in it tappable.
    static func linked(_ s: String) -> AttributedString {
        var out = AttributedString(s)
        guard let detector = try? NSDataDetector(types: NSTextCheckingResult.CheckingType.link.rawValue) else { return out }
        for m in detector.matches(in: s, range: NSRange(s.startIndex..., in: s)) {
            guard let url = m.url, ["http", "https"].contains(url.scheme?.lowercased() ?? ""),
                  let r = Range(m.range, in: s),
                  let lo = AttributedString.Index(r.lowerBound, within: out),
                  let hi = AttributedString.Index(r.upperBound, within: out) else { continue }
            out[lo..<hi].link = url
        }
        return out
    }
}

extension OpenURLAction {
    /// Opens an assignment's page in its platform's app when that's
    /// installed, Safari otherwise. Classroom's app claims its own https
    /// links, so those just open. The Canvas Student app only claims
    /// Instructure's sign-in links, not a school's Canvas address, so a
    /// Canvas page goes through the app's canvas-student:// scheme first,
    /// and falls back to Safari when the app isn't there to take it.
    func platform(_ url: URL, service: Service?) {
        guard service == .canvas, var app = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return self(url) }
        app.scheme = "canvas-student"
        guard let appURL = app.url else { return self(url) }
        self(appURL) { accepted in if !accepted { self(url) } }
    }
}

// What an iPad (or an unfolded iPhone Duo) does with its room: a page that
// asks for it goes two columns wide once there's space for two phone-sized
// ones. A narrow window on an iPad gets the phone's single column back.

import SwiftUI
import UIKit

/// What to call the device the app is on, in the middle of a sentence.
@MainActor let deviceWord = UIDevice.current.userInterfaceIdiom == .pad ? "iPad" : "phone"

extension EnvironmentValues {
    /// Set by Page: its content has room for two columns.
    @Entry var twoColumns = false
}

/// Two groups of cards: side by side with room, one after the other without.
/// Changing between them (turning the iPad, resizing its window) keeps the
/// cards' state, so an open sheet stays open.
struct Halves<Left: View, Right: View>: View {
    @ViewBuilder var left: Left
    @ViewBuilder var right: Right
    @Environment(\.twoColumns) private var two

    var body: some View {
        let layout = two ? AnyLayout(HStackLayout(alignment: .top, spacing: Columns.gap)) : AnyLayout(VStackLayout(alignment: .leading, spacing: 8))
        layout {
            VStack(alignment: .leading, spacing: 8) { left }.frame(maxWidth: .infinity, alignment: .topLeading)
            VStack(alignment: .leading, spacing: 8) { right }.frame(maxWidth: .infinity, alignment: .topLeading)
        }
    }
}

/// Cards dealt left, right, left, right. Each column stacks by itself, so a
/// card that opens only pushes down the ones under it, and none change sides.
struct CardColumns<Content: View>: View {
    @ViewBuilder var content: Content
    @Environment(\.twoColumns) private var two

    var body: some View { Columns(count: two ? 2 : 1) { content } }
}

struct Columns: Layout {
    static let gap: CGFloat = 16
    var count: Int
    var spacing: CGFloat = 8

    private func column(_ width: CGFloat) -> CGFloat { max(0, (width - Self.gap * CGFloat(count - 1)) / CGFloat(count)) }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let width = proposal.replacingUnspecifiedDimensions(by: CGSize(width: 320, height: 0)).width
        var heights = Array(repeating: CGFloat(0), count: count)
        for (i, v) in subviews.enumerated() {
            let c = i % count
            heights[c] += (i < count ? 0 : spacing) + v.sizeThatFits(ProposedViewSize(width: column(width), height: nil)).height
        }
        return CGSize(width: width, height: heights.max() ?? 0)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        let w = column(bounds.width)
        var y = Array(repeating: bounds.minY, count: count)
        for (i, v) in subviews.enumerated() {
            let c = i % count, size = ProposedViewSize(width: w, height: nil)
            v.place(at: CGPoint(x: bounds.minX + CGFloat(c) * (w + Self.gap), y: y[c]), anchor: .topLeading, proposal: size)
            y[c] += v.sizeThatFits(size).height + spacing
        }
    }
}

/// A toolbar button's name and pixel icon. The bar only takes a real image
/// next to a name (a drawn view is dropped for the words, and an asset loses
/// its size), so the icon is drawn into one, once.
struct BarLabel: View {
    enum Icon: Hashable { case asset(String), plus }
    let name: String
    let icon: Icon
    @MainActor private static var drawn: [Icon: UIImage] = [:]

    var body: some View {
        Label { Text(name) } icon: { Self.image(icon) }
    }

    @MainActor static func image(_ icon: Icon) -> Image {
        if let done = drawn[icon] { return Image(uiImage: done) }
        let renderer = ImageRenderer(content: Group {
            switch icon {
            case .asset(let name): PixelIcon(name, size: 20)
            case .plus: PixelGlyph(kind: .plus, size: 20)
            }
        }.foregroundStyle(.black))
        renderer.scale = 3
        let image = (renderer.uiImage ?? UIImage()).withRenderingMode(.alwaysTemplate)
        drawn[icon] = image
        return Image(uiImage: image)
    }
}

/// A tab's icon for an iPad's top bar without names. The bar crops those to a
/// circle, so the icons that reach past it get some room around them.
struct TabIcon: View {
    let name: String
    /// How much bigger than the icon its canvas has to be for the circle to miss it.
    private static let room: [String: CGFloat] = ["tab-dashboard": 1.35, "tab-grades": 1.25]
    @MainActor private static var drawn: [String: UIImage] = [:]

    var body: some View {
        if deviceWord == "iPad", let room = Self.room[name] { Image(uiImage: Self.image(name, room)) } else { Image(name) }
    }

    @MainActor private static func image(_ name: String, _ room: CGFloat) -> UIImage {
        if let done = drawn[name] { return done }
        guard let icon = UIImage(named: name) else { return UIImage() }
        let side = icon.size.width * room, inset = (side - icon.size.width) / 2
        let image = UIGraphicsImageRenderer(size: CGSize(width: side, height: side)).image { _ in icon.draw(at: CGPoint(x: inset, y: inset)) }
            .withRenderingMode(.alwaysTemplate)
        drawn[name] = image
        return image
    }
}

extension View {
    /// Tells the tab bar whether it's a sidebar right now: only what's inside a tab is told.
    func sidebarShown(_ shown: Binding<Bool>) -> some View { modifier(SidebarShown(shown: shown)) }
}

private struct SidebarShown: ViewModifier {
    @Binding var shown: Bool
    @Environment(\.tabBarPlacement) private var placement
    func body(content: Content) -> some View {
        content.onChange(of: placement, initial: true) { shown = placement == .sidebar }
    }
}

/// Today's buttons at the bottom of an iPad's sidebar, where the computer's
/// page has them too, so they're there on every tab.
struct SidebarButtons: View {
    @Environment(Store.self) private var store

    var body: some View {
        VStack(spacing: 8) {
            button("New reminder", .plus, primary: true) {
                QuickActions.shared.tab = 0
                QuickActions.shared.newReminder = true
            }
            // The same number of buttons before, during and after a check, so none
            // move: Stop takes Full check's place, or Quick check's without one.
            if store.hasFullCheck {
                button(store.checking ? "Checking…" : "Quick check", .asset("refresh"), quick).disabled(store.checking)
                    .accessibilityHint("Classroom and Canvas")
            }
            if store.checking {
                button("Stop checking", .asset("stop")) { Task { await store.stopCheck() } }
            } else if store.hasFullCheck {
                button("Full check", .asset("freshcheck")) { Task { await store.startCheck(full: true) } }
                    .accessibilityHint("Edpuzzle too")
            } else {
                button("Quick check", .asset("refresh"), quick)
            }
        }
        // Room for three: the sidebar doesn't make more when one is added later.
        .frame(minHeight: 148, alignment: .bottom)
        .padding(.horizontal, 20)
        .padding(.bottom, 12)
    }

    private func quick() { Task { await store.startCheck(full: false) } }

    private func button(_ name: String, _ icon: BarLabel.Icon, primary: Bool = false, _ run: @escaping () -> Void) -> some View {
        Button(action: run) { HStack(spacing: 8) { BarLabel.image(icon); Text(name) } }
            .buttonStyle(PixelButtonStyle(primary: primary))
    }
}

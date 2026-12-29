// Swipe actions on a pixel card: the buttons the computer's page shows next
// to an assignment or reminder, here behind the card. Swipe right for the
// leading ones, left for the trailing ones. One row is open at a time.
//
// Which actions are on which side, and which one a full swipe runs, is up to
// Settings → Swipes (SwipeChoice.swift). Normally that's the outermost button
// on each side: drag far enough and it stretches over the whole side, with a
// bump; let go there and it runs.
//
// Not the system's .swipeActions: that only works in a List, and these cards
// sit in the same ScrollView as the rest of the page.

import SwiftUI

struct SwipeAction: Identifiable {
    let id = UUID()
    let title: String
    let glyph: PixelGlyph.Kind
    var color: Color = Theme.line
    var ink: Color = Theme.text
    /// Unlink rather than Link, Restore rather than Hide: see SwipeOffer.
    var opposite = false
    /// A full swipe on its side runs it. Filled in by SwipeRow.
    fileprivate(set) var full = false
    let run: () -> Void
}

/// Puts one side's buttons in view without a finger, for the preview in
/// Settings → Swipes. A new one each time, so the same side can be shown again.
struct SwipePeek: Equatable { let right: Bool; let id = UUID() }

/// A card with the swipes its kind has in Settings → Swipes, out of the
/// actions it offers. What's offered but on neither side is in a menu on
/// touch and hold, so it stays in reach.
struct SwipeRow<Content: View>: View {
    let id: String
    @Binding var open: String?
    let kind: SwipeKind
    let actions: [SwipeVerb: SwipeAction]
    /// Off for a card that shows the left-over actions some other way.
    var menu = true
    var peek: SwipePeek?
    @ViewBuilder var content: Content
    @AppStorage(SwipeChoice.key) private var saved = ""

    var body: some View {
        let shown = SwipeChoice.layout(kind, in: saved).shown(kind, actions.mapValues { $0.opposite ? .opposite : .itself })
        let rest = shown.rest.compactMap { verb in actions[verb].map { (verb, $0) } }
        SwipeCard(id: id, open: $open,
                  leading: buttons(shown.right, full: shown.rightFull),
                  // From the edge inwards is right to left on this side.
                  trailing: buttons(shown.left, full: shown.leftFull).reversed(),
                  rest: rest.map(\.1), peek: peek) {
            if menu && !rest.isEmpty {
                content.contextMenu {
                    ForEach(rest, id: \.0) { verb, a in Button(a.title, role: verb == .delete ? .destructive : nil) { a.run() } }
                }
            } else {
                content
            }
        }
    }

    private func buttons(_ verbs: [SwipeVerb], full: SwipeVerb?) -> [SwipeAction] {
        verbs.compactMap { verb in
            guard var a = actions[verb] else { return nil }
            a.full = verb == full
            return a
        }
    }
}

private struct SwipeCard<Content: View>: View {
    let id: String
    @Binding var open: String?
    var leading: [SwipeAction] = []
    var trailing: [SwipeAction] = []
    /// On neither side; VoiceOver lists them after the others.
    var rest: [SwipeAction] = []
    var peek: SwipePeek?
    @ViewBuilder var content: Content

    @State private var offset: CGFloat = 0
    @State private var start: CGFloat?
    @State private var width: CGFloat = 0
    /// Past the full-swipe point: that side's full-swipe button has taken the whole side.
    @State private var full = false
    @Environment(\.twoColumns) private var twoColumns

    private static var button: CGFloat { 66 }
    private static var gap: CGFloat { 6 }
    private var leadWidth: CGFloat { CGFloat(leading.count) * (Self.button + Self.gap) }
    private var trailWidth: CGFloat { CGFloat(trailing.count) * (Self.button + Self.gap) }
    /// How far to drag for a full swipe: over half the card, and well past the
    /// buttons, but never so far that three of them on a narrow phone put it
    /// out of a finger's reach.
    private func fullPoint(_ side: CGFloat) -> CGFloat { min(max(width * 0.6, side + 50), max(width * 0.85, side + 20)) }

    var body: some View {
        content
            .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width = $0 }
            .offset(x: offset)
            .overlay {
                // While open, a tap on the card closes it instead of opening the card.
                if offset != 0 { Color.clear.contentShape(Rectangle()).offset(x: offset).onTapGesture { close() } }
            }
            // A side with no buttons still stretches a little (see dragged), with nothing behind it.
            .background(alignment: .leading) {
                if offset > 0 && !leading.isEmpty { buttons(leading, left: true).padding(.trailing, Self.gap).frame(width: offset, alignment: .leading).clipped() }
            }
            .background(alignment: .trailing) {
                if offset < 0 && !trailing.isEmpty { buttons(trailing, left: false).padding(.leading, Self.gap).frame(width: -offset, alignment: .trailing).clipped() }
            }
            // In two columns the card stops at its own column's edge, as it does at
            // a phone's, instead of sliding under the cards beside it.
            .clipShape(Rectangle().inset(by: twoColumns ? 0 : -2000))
            .gesture(SidewaysPan(changed: dragged, ended: let_go))
            .onChange(of: open) { if open != id && offset != 0 { close() } }
            .onChange(of: peek) {
                guard let peek else { return }
                open = id
                withAnimation(.snappy) { offset = peek.right ? leadWidth : -trailWidth }
            }
            // Its buttons changed while they show: an edit in Settings → Swipes, or a sync.
            .onChange(of: [leading.count, trailing.count]) {
                guard offset != 0 && start == nil else { return }
                withAnimation(.snappy) { offset = offset > 0 ? leadWidth : -trailWidth }
            }
            .sensoryFeedback(.impact(weight: .light, intensity: 0.6), trigger: offset == 0) { was, now in was && !now }
            .sensoryFeedback(.impact(weight: .medium), trigger: full)
            .accessibilityActions {
                ForEach(leading + trailing + rest) { a in Button(a.title) { a.run() } }
            }
    }

    /// The side's buttons. The full-swipe one (the outermost if there's none)
    /// grows to fill whatever the drag opens past the others. At a full swipe
    /// it slides over them, and its icon moves in to stay beside the card,
    /// like the system's own rows.
    private func buttons(_ actions: [SwipeAction], left: Bool) -> some View {
        let natural = CGFloat(actions.count) * (Self.button + Self.gap) - Self.gap
        let outermost = left ? 0 : actions.count - 1
        let grows = actions.firstIndex(where: \.full) ?? outermost
        // The room the buttons between it and the edge of the screen take.
        let outside = CGFloat(abs(grows - outermost)) * (Self.button + Self.gap)
        // The side of the button that faces the card. Which side these are on
        // is passed in: with one button, its index is 0 on either side.
        let inward: Alignment = left ? .trailing : .leading
        return ZStack(alignment: left ? .leading : .trailing) {
            HStack(spacing: Self.gap) {
                ForEach(Array(actions.enumerated()), id: \.element.id) { i, a in
                    if i == grows { Color.clear.frame(minWidth: Self.button, maxWidth: .infinity) }
                    else { button(a).frame(width: Self.button) }
                }
            }
            GeometryReader { box in
                button(actions[grows], align: full ? inward : .center)
                    // Its own room until the full swipe, then the whole side.
                    .frame(width: full ? box.size.width : max(Self.button, box.size.width - (natural - Self.button)))
                    .padding(left ? .leading : .trailing, full ? 0 : outside)
                    .frame(maxWidth: .infinity, alignment: left ? .leading : .trailing)
            }
        }
        .frame(width: max(abs(offset) - Self.gap, natural))
    }

    private func button(_ a: SwipeAction, align: Alignment = .center) -> some View {
        Button { close(); a.run() } label: {
            VStack(spacing: 4) {
                PixelGlyph(kind: a.glyph)
                Text(a.title).font(.system(size: 11, weight: .bold)).lineLimit(1).minimumScaleFactor(0.7)
            }
            .foregroundStyle(a.ink)
            .frame(width: Self.button)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: align)
            .pixelFrame(Corner.large, fill: a.color)
        }
        .buttonStyle(.plain)
    }

    private func dragged(_ dx: CGFloat) {
        if start == nil { start = offset; open = id }
        var x = (start ?? 0) + dx
        // A side with no buttons only stretches a little; one with buttons
        // follows the finger, out to the full swipe. With no full swipe there,
        // it stretches only a little past the buttons.
        let leadFull = leading.contains(where: \.full), trailFull = trailing.contains(where: \.full)
        if !leadFull && x > leadWidth { x = leadWidth + (x - leadWidth) / 5 }
        if !trailFull && x < -trailWidth { x = -trailWidth + (x + trailWidth) / 5 }
        offset = x
        let now = (leadFull && x > fullPoint(leadWidth)) || (trailFull && x < -fullPoint(trailWidth))
        if now != full { withAnimation(.smooth(duration: 0.4)) { full = now } }
    }

    private func let_go(_ predicted: CGFloat) {
        let end = (start ?? 0) + predicted
        start = nil
        if full {
            // Where the finger is decides it, not where it was flung: a full
            // swipe is never an accident of speed.
            let action = (offset > 0 ? leading : trailing).first(where: \.full)
            close()
            action?.run()
            return
        }
        withAnimation(.snappy) {
            if !leading.isEmpty && end > leadWidth / 2 { offset = leadWidth }
            else if !trailing.isEmpty && end < -trailWidth / 2 { offset = -trailWidth }
            else { offset = 0 }
        }
    }

    private func close() {
        withAnimation(.snappy) { offset = 0; full = false }
    }
}

/// A pan that only starts when the finger moves sideways, so an up-or-down
/// drag on a row still scrolls the page. (A SwiftUI DragGesture on the row
/// takes vertical drags too, even as a simultaneous gesture.)
struct SidewaysPan: UIGestureRecognizerRepresentable {
    let changed: (CGFloat) -> Void
    /// Where the finger was heading: the distance plus a bit of its speed.
    let ended: (CGFloat) -> Void

    func makeCoordinator(converter: CoordinateSpaceConverter) -> Coordinator { Coordinator() }

    func makeUIGestureRecognizer(context: Context) -> UIPanGestureRecognizer {
        let pan = UIPanGestureRecognizer()
        pan.delegate = context.coordinator
        return pan
    }

    func handleUIGestureRecognizerAction(_ pan: UIPanGestureRecognizer, context: Context) {
        let dx = pan.translation(in: pan.view).x
        switch pan.state {
        case .changed: changed(dx)
        case .ended, .cancelled: ended(dx + pan.velocity(in: pan.view).x * 0.2)
        default: break
        }
    }

    final class Coordinator: NSObject, UIGestureRecognizerDelegate {
        func gestureRecognizerShouldBegin(_ g: UIGestureRecognizer) -> Bool {
            guard let pan = g as? UIPanGestureRecognizer else { return true }
            let v = pan.velocity(in: pan.view)
            return abs(v.x) > abs(v.y) * 1.2
        }

        /// On a pushed page (Settings → Swipes), iOS 26 goes back on a swipe
        /// right from anywhere: over a row, the row comes first. The swipe from
        /// the left edge isn't touched.
        func gestureRecognizer(_ g: UIGestureRecognizer, shouldBeRequiredToFailBy other: UIGestureRecognizer) -> Bool {
            guard #available(iOS 26, *) else { return false }
            var at: UIResponder? = g.view
            while let here = at {
                if let nav = here as? UINavigationController { return other === nav.interactiveContentPopGestureRecognizer }
                at = here.next
            }
            return false
        }
    }
}

/// Small pixel glyphs for the swipe buttons, 12 pixels square (the plus 13). Edit is the
/// page's own pencil (edit-icon.png).
struct PixelGlyph: View {
    enum Kind { case edit, check, hide, show, snooze, urgent, trash, link, unlink, open, plus, cancel, save, ai, wait, up, down, swipe }
    let kind: Kind
    var size: CGFloat = 24

    var body: some View {
        if kind == .edit {
            PixelIcon("edit", size: size)
        } else {
            let rows = Self.rows[kind] ?? []
            Canvas { canvas, area in
                let side = area.width / CGFloat(max(rows.count, 1))
                for (y, row) in rows.enumerated() {
                    for (x, c) in row.enumerated() where c == "#" {
                        canvas.fill(Path(CGRect(x: CGFloat(x) * side, y: CGFloat(y) * side, width: side, height: side)), with: .foreground)
                    }
                }
            }
            .frame(width: size, height: size)
            .accessibilityHidden(true)
        }
    }

    private static let rows: [Kind: [String]] = [
        .check: ["............", "............", "..........##", ".........##.", "........##..", ".##....##...",
                 "..##..##....", "...####.....", "....##......", "............", "............", "............"],
        .trash: ["....####....", ".##########.", "............", "..########..", "..########..", "..########..",
                 "..########..", "..########..", "..########..", "..########..", "...######...", "............"],
        .hide: ["............", ".#..........", "..#.........", "...#.####...", ".##.#....##.", "#....#.....#",
                "#...###....#", "#....###...#", ".##.....#.#.", "...#######..", "..........#.", "............"],
        .link: ["............", "............", ".####..####.", "#....##....#", "#..........#", "#...####...#",
                "#..........#", "#....##....#", ".####..####.", "............", "............", "............"],
        .unlink: ["............", ".....#......", ".####..####.", "#.....#....#", "#..........#", "#...#..#...#",
                  "#..........#", "#....#.....#", ".####..####.", "......#.....", "............", "............"],
        // A moon: not urgent.
        .snooze: ["............", "....####....", "..####......", ".####.......", ".###........", "####........",
                  "####........", "####.......#", ".####.....##", ".#########..", "...######...", "............"],
        // An exclamation mark: urgent again.
        .urgent: ["............", ".....##.....", "....####....", "....####....", "....####....", ".....##.....",
                  ".....##.....", ".....##.....", "............", ".....##.....", ".....##.....", "............"],
        // An open eye: un-hide.
        .show: ["............", "............", "....####....", "..##....##..", ".#...##...#.", "#...####...#",
                "#...####...#", ".#...##...#.", "..##....##..", "....####....", "............", "............"],
        // Out of the box: open it on its platform.
        .open: ["......######", "......######", "........####", "#####..##.##", "#.....##..##", "#....##...##",
                "#...##......", "#..##....#..", "#........#..", "#........#..", "#........#..", "##########.."],
        // An hourglass: waiting for the computer.
        .wait: [".##########.", ".##########.", "..#......#..", "..#.####.#..", "...#.##.#...", "....#..#....",
                "....#..#....", "...#.##.#...", "..#..##..#..", "..#.####.#..", ".##########.", ".##########."],
        // Settings → Swipes: a button's place in the order, and the page itself.
        .up: ["............", ".....##.....", "....####....", "...######...", "..########..", ".....##.....",
              ".....##.....", ".....##.....", ".....##.....", ".....##.....", ".....##.....", "............"],
        .down: ["............", ".....##.....", ".....##.....", ".....##.....", ".....##.....", ".....##.....",
                ".....##.....", "..########..", "...######...", "....####....", ".....##.....", "............"],
        .swipe: ["............", "............", "...#....#...", "..##....##..", ".###....###.", "############",
                 "############", ".###....###.", "..##....##..", "...#....#...", "............", "............"],
        // Sparkles: have the AI read it.
        .ai: [".....#....#.", ".....#...###", "....###...#.", "...#####....", ".#########..", "###########.",
              ".#########..", "...#####....", "....###.....", ".....#......", ".....#......", "............"],
        // 13 square, so its 3-pixel lines sit in the middle; each end rounded off.
        .plus: ["......#......", ".....###.....", ".....###.....", ".....###.....", ".....###.....", ".###########.", "#############",
                ".###########.", ".....###.....", ".....###.....", ".....###.....", ".....###.....", "......#......"],
        // The sheets' Cancel and Save: heavier lines, for the toolbar.
        .cancel: ["##.......##", "###.....###", ".###...###.", "..###.###..", "...#####...", "....###....",
                  "...#####...", "..###.###..", ".###...###.", "###.....###", "##.......##"],
        .save: ["............", "............", "..........##", ".........###", "........###.", ".......###..",
                "##....###...", "###..###....", ".######.....", "..####......", "...##.......", "............"],
    ]
}

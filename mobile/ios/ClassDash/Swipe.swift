// Swipe actions on a pixel card: the buttons the computer's page shows next
// to an assignment or reminder, here behind the card. Swipe right for the
// leading ones, left for the trailing ones. One row is open at a time.
//
// The outermost button on each side (the first leading one, the last
// trailing one) is also the full swipe: drag far enough and it stretches
// over the whole side, with a bump; let go there and it runs.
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
    let run: () -> Void
}

struct SwipeRow<Content: View>: View {
    let id: String
    @Binding var open: String?
    var leading: [SwipeAction] = []
    var trailing: [SwipeAction] = []
    @ViewBuilder var content: Content

    @State private var offset: CGFloat = 0
    @State private var start: CGFloat?
    @State private var width: CGFloat = 0
    /// Past the full-swipe point: the outermost button has taken the whole side.
    @State private var full = false

    private static var button: CGFloat { 66 }
    private static var gap: CGFloat { 6 }
    private var leadWidth: CGFloat { CGFloat(leading.count) * (Self.button + Self.gap) }
    private var trailWidth: CGFloat { CGFloat(trailing.count) * (Self.button + Self.gap) }
    /// How far to drag for a full swipe: over half the card, and well past the buttons.
    private func fullPoint(_ side: CGFloat) -> CGFloat { max(width * 0.6, side + 50) }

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
                if offset > 0 && !leading.isEmpty { buttons(leading, outer: 0, left: true).padding(.trailing, Self.gap).frame(width: offset, alignment: .leading).clipped() }
            }
            .background(alignment: .trailing) {
                if offset < 0 && !trailing.isEmpty { buttons(trailing, outer: trailing.count - 1, left: false).padding(.leading, Self.gap).frame(width: -offset, alignment: .trailing).clipped() }
            }
            .gesture(SidewaysPan(changed: dragged, ended: let_go))
            .onChange(of: open) { if open != id && offset != 0 { close() } }
            .sensoryFeedback(.impact(weight: .light, intensity: 0.6), trigger: offset == 0) { was, now in was && !now }
            .sensoryFeedback(.impact(weight: .medium), trigger: full)
            .accessibilityActions {
                ForEach(leading + trailing) { a in Button(a.title) { a.run() } }
            }
    }

    /// The side's buttons. The outermost one grows to fill whatever the drag
    /// opens past the others. At a full swipe it slides over them, and its
    /// icon moves in to stay beside the card, like the system's own rows.
    private func buttons(_ actions: [SwipeAction], outer: Int, left: Bool) -> some View {
        let natural = CGFloat(actions.count) * (Self.button + Self.gap) - Self.gap
        // The side of the outer button that faces the card. Which side these
        // are on is passed in: with one button, outer is 0 on either side.
        let inward: Alignment = left ? .trailing : .leading
        return ZStack(alignment: left ? .leading : .trailing) {
            HStack(spacing: Self.gap) {
                ForEach(Array(actions.enumerated()), id: \.element.id) { i, a in
                    if i == outer { Color.clear.frame(minWidth: Self.button, maxWidth: .infinity) }
                    else { button(a).frame(width: Self.button) }
                }
            }
            GeometryReader { box in
                button(actions[outer], align: full ? inward : .center)
                    // Its own room until the full swipe, then the whole side.
                    .frame(width: full ? box.size.width : max(Self.button, box.size.width - (natural - Self.button)))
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
        // follows the finger, out to the full swipe.
        if leading.isEmpty && x > 0 { x /= 5 }
        if trailing.isEmpty && x < 0 { x /= 5 }
        offset = x
        let now = (!leading.isEmpty && x > fullPoint(leadWidth)) || (!trailing.isEmpty && x < -fullPoint(trailWidth))
        if now != full { withAnimation(.smooth(duration: 0.4)) { full = now } }
    }

    private func let_go(_ predicted: CGFloat) {
        let end = (start ?? 0) + predicted
        start = nil
        if full {
            // Where the finger is decides it, not where it was flung: a full
            // swipe is never an accident of speed.
            let action = offset > 0 ? leading.first : trailing.last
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
    }
}

/// Small pixel glyphs for the swipe buttons, 12 pixels square (the plus 13). Edit is the
/// page's own pencil (edit-icon.png).
struct PixelGlyph: View {
    enum Kind { case edit, check, hide, show, snooze, urgent, trash, link, unlink, open, plus, cancel, save, ai, wait }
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

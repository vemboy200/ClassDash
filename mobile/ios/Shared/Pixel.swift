// ClassDash's 8-bit look, as the page draws it (src/08-page.js PIXEL_CORNERS),
// brought over from tireslop's phone app, which copied it from here:
// frames whose corners are cut in a little staircase instead of rounded, a
// 2pt ink outline, a hard drop shadow, buttons that press down, and the
// pixel loading wheel. The colours are the same list as the page's THEME.

import SwiftUI
import UIKit

// ---------- colours ----------

extension Color {
    /// A colour with a light and a dark value, following the phone's appearance.
    init(light: UInt32, dark: UInt32) {
        #if os(watchOS)
        // A watch is always dark.
        self.init(uiColor: UIColor(hex: dark))
        #else
        self.init(uiColor: UIColor { $0.userInterfaceStyle == .dark ? UIColor(hex: dark) : UIColor(hex: light) })
        #endif
    }
}

extension UIColor {
    convenience init(hex: UInt32) {
        self.init(red: CGFloat((hex >> 16) & 0xff) / 255, green: CGFloat((hex >> 8) & 0xff) / 255, blue: CGFloat(hex & 0xff) / 255, alpha: 1)
    }
}

/// The page's colours (src/08-page.js), light and dark. The phone's
/// background is the system's grouped grey, so the glass looks at home.
enum Theme {
    static let bg = Color(light: 0xf2f2f7, dark: 0x000000)
    static let card = Color(light: 0xffffff, dark: 0x1c1c1e)
    static let text = Color(light: 0x1a1c1e, dark: 0xe8eaed)
    static let line = Color(light: 0xe5e7eb, dark: 0x2f3338)
    static let dim = Color(light: 0x6b7280, dark: 0x9aa0a6)
    static let ink = Color(light: 0x101018, dark: 0x66718a)
    /// The accent: ClassDash's blue, cyan in the dark.
    static let new = Color(light: 0x0004ff, dark: 0x00ffff)
    static let onnew = Color(light: 0xffffff, dark: 0x101018)
    static let hot = Color(light: 0xd40000, dark: 0xff6b6b)
    static let hotbg = Color(light: 0xfff0f0, dark: 0x2a1414)
    static let shadow = Color(light: 0x101018, dark: 0x000000)
}

// ---------- frames ----------

/// How a corner is cut: for each row of 2pt cells from the top, how many
/// cells are missing before the shape starts (the same as the page's).
enum Corner {
    static let large = [4, 2, 1, 1, 0] // cards
    static let medium = [3, 1, 1, 0] // buttons and fields
    static let pill = [2, 1, 0] // badges
}

private let cell: CGFloat = 2

/// A rectangle with stepped corners.
struct PixelShape: Shape {
    var corner: [Int]

    func path(in rect: CGRect) -> Path {
        let steps = corner.map { CGFloat($0) * cell }
        let rows = steps.indices
        var points: [CGPoint] = []
        // Round the four corners clockwise, each a staircase.
        for i in rows { points += [CGPoint(x: rect.maxX - steps[i], y: rect.minY + CGFloat(i) * cell), CGPoint(x: rect.maxX - steps[i], y: rect.minY + CGFloat(i + 1) * cell)] }
        for i in rows.reversed() { points += [CGPoint(x: rect.maxX - steps[i], y: rect.maxY - CGFloat(i + 1) * cell), CGPoint(x: rect.maxX - steps[i], y: rect.maxY - CGFloat(i) * cell)] }
        for i in rows { points += [CGPoint(x: rect.minX + steps[i], y: rect.maxY - CGFloat(i) * cell), CGPoint(x: rect.minX + steps[i], y: rect.maxY - CGFloat(i + 1) * cell)] }
        for i in rows.reversed() { points += [CGPoint(x: rect.minX + steps[i], y: rect.minY + CGFloat(i + 1) * cell), CGPoint(x: rect.minX + steps[i], y: rect.minY + CGFloat(i) * cell)] }
        var path = Path()
        path.addLines(points)
        path.closeSubpath()
        return path
    }
}

/// A stepped frame behind a view: an outline in `edge`, filled with `fill`,
/// with a hard shadow when `shadow` is more than 0.
struct PixelFrame: ViewModifier {
    var corner = Corner.large
    var edge = Theme.ink
    var fill = Theme.card
    var shadow: CGFloat = 0

    func body(content: Content) -> some View {
        content.background {
            ZStack {
                PixelShape(corner: corner).fill(edge)
                PixelShape(corner: corner).fill(fill).padding(cell)
            }
            .compositingGroup()
            .shadow(color: shadow > 0 ? Theme.shadow : .clear, radius: 0, x: shadow, y: shadow)
        }
    }
}

extension View {
    func pixelFrame(_ corner: [Int] = Corner.large, edge: Color = Theme.ink, fill: Color = Theme.card, shadow: CGFloat = 0) -> some View {
        modifier(PixelFrame(corner: corner, edge: edge, fill: fill, shadow: shadow))
    }

    /// A card: the page's `.card`.
    func pixelCard(edge: Color = Theme.ink, fill: Color = Theme.card) -> some View {
        frame(maxWidth: .infinity, alignment: .leading)
            .padding(12)
            .pixelFrame(edge: edge, fill: fill)
    }

    /// A text box: the page's `.field`, accent-edged while typing in it.
    func pixelField(focused: Bool) -> some View {
        padding(.horizontal, 12)
            .padding(.vertical, 10)
            .pixelFrame(Corner.medium, edge: focused ? Theme.new : Theme.ink, fill: Theme.bg, shadow: 0)
    }
}

/// The page's buttons: raised on a hard shadow, pressed down when tapped. No
/// easing: sprites don't ease. `primary` is the accent one.
struct PixelButtonStyle: ButtonStyle {
    var primary = false
    @Environment(\.isEnabled) private var enabled

    func makeBody(configuration: Configuration) -> some View {
        let pressed = configuration.isPressed && enabled
        configuration.label
            .font(.system(size: 15, weight: .semibold))
            .foregroundStyle(primary ? Theme.onnew : Theme.text)
            .frame(maxWidth: .infinity)
            .padding(.vertical, 12)
            .pixelFrame(Corner.medium, fill: primary ? Theme.new : Theme.card, shadow: pressed ? 0 : 2)
            .offset(x: pressed ? 2 : 0, y: pressed ? 2 : 0)
            .opacity(enabled ? 1 : 0.45)
            .animation(nil, value: pressed)
    }
}

/// A section heading: the page's h2, small, upper case and dim.
struct PixelHeading: View {
    let text: String
    init(_ text: String) { self.text = text }

    var body: some View {
        Text(text.uppercased())
            .font(.system(size: 13, weight: .semibold))
            .tracking(0.8)
            .foregroundStyle(Theme.dim)
            .padding(.top, 14)
    }
}

// ---------- the loading wheel ----------

/// The page's loading wheel (src/08-page.js, after
/// Instructure's Spinner): a ring of cells on a 16x16 grid, with an arc in
/// the accent that turns while it grows and shrinks, stepped 16 times a
/// second rather than eased.
struct PixelSpinner: View {
    var size: CGFloat = 32

    static let grid = 16
    private static let loopSeconds = 2.5
    static let loop = Int((loopSeconds * 16).rounded())
    private static let frames = loop * 4

    struct RingCell { let x: Int; let y: Int; let angle: Double }

    static let ring: [RingCell] = {
        var cells: [RingCell] = []
        let g = Double(grid)
        for y in 0..<grid {
            for x in 0..<grid {
                let dx = Double(x) + 0.5 - g / 2
                let dy = Double(y) + 0.5 - g / 2
                let d = (dx * dx + dy * dy).squareRoot()
                // Clockwise from 12 o'clock, like the arc.
                if d >= 5.1 && d <= 7.4 {
                    cells.append(RingCell(x: x, y: y, angle: (atan2(dx, -dy) * 180 / .pi + 360).truncatingRemainder(dividingBy: 360)))
                }
            }
        }
        return cells
    }()

    private static func ease(_ x: Double) -> Double { x < 0.5 ? 4 * x * x * x : 1 - pow(-2 * x + 2, 3) / 2 }

    /// Where the arc starts and how long it is, in degrees, in frame `i`.
    static func arc(_ i: Int) -> (start: Double, length: Double) {
        let steady = 360 * ((300 * loopSeconds - 90) / 360).rounded() + 90
        let t = Double(i % loop) / Double(loop)
        let reach = t < 0.5 ? ease(2 * t) : ease(2 - 2 * t)
        let length = 360 * (0.25 + 0.5 * reach)
        let swing = t < 0.5 ? 90 * ease(2 * t) : 90 + 270 * ease(2 * t - 1)
        let start = (steady * t + swing + 90 * Double(i / loop)).truncatingRemainder(dividingBy: 360)
        return (start, length)
    }

    var body: some View {
        TimelineView(.periodic(from: .now, by: 1.0 / 16)) { context in
            // Cut down before it's an Int: that's 32 bits on watches before the
            // Series 9, too small for the seconds since 2001 times 16.
            let i = Int((context.date.timeIntervalSinceReferenceDate * 16).truncatingRemainder(dividingBy: Double(Self.frames)))
            let (start, length) = Self.arc(i)
            Canvas { canvas, area in
                let side = area.width / CGFloat(Self.grid)
                for c in Self.ring {
                    let lit = (c.angle - start + 360).truncatingRemainder(dividingBy: 360) < length
                    canvas.fill(Path(CGRect(x: CGFloat(c.x) * side, y: CGFloat(c.y) * side, width: side, height: side)), with: .color(lit ? Theme.new : Theme.line))
                }
            }
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }
}

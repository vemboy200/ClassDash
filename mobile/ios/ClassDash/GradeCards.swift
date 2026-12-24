// The Grades tab's cards. Each shows the class, its grade and, folded or
// not, a wide pixel graph of the grade over time: drag along it (or touch
// and hold) to read the grade on any day. Tapped open, a card lists every
// graded assignment under it, newest first.
//
// The graph is a step line like the Grades center's on the computer
// (08-page.js, gradeHistoryChart): a grade stays put until it changes, from
// the first kept point to now. The history is a point per change
// (45-grade-history.js), so one point is a flat line, and a dot marks each
// change. Reading it works like hovering there on the computer: the grade
// at a spot is the last change at or left of it.

import SwiftUI

struct GradePoint {
    let at: Date
    let value: Double
    var grade: String? = nil
    /// A hidden percent's estimate (Canvas), shown with a ~.
    var est = false
}

struct GradeWork: Identifiable {
    let id = UUID()
    let title: String
    let due: Date?
    let score: Double?
    let possible: Double?
    let scoreText: String?
    let category: String?
    var missing = false
    var late = false
    var excused = false
    var stats: GradeStats? = nil
    /// Guess my grade (GradeGame.swift): hidden until guessed, or how close
    /// the guess was.
    var guessing: GradeGuessing? = nil
    var guessed: String? = nil
    /// A finished one's key, for letting someone else guess it.
    var guessedKey: String? = nil
}

/// The class's scores on one assignment, where Canvas shares them: low,
/// mean and high, plus the quartiles and median where the school's Canvas
/// has them. Only aggregates, never anyone else's own score.
struct GradeStats: Codable, Equatable {
    var min: Double
    var max: Double
    var mean: Double
    var lowerQ: Double?
    var median: Double?
    var upperQ: Double?
}

/// Canvas's class-scores line, in pixels: square ends from the class's low
/// to its high, a tick at the mean, a box over the middle half with a line
/// at the median where there are quartiles, and a square at your score.
struct GradeStatsBar: View {
    let stats: GradeStats
    let score: Double?

    private func at(_ v: Double, _ width: CGFloat) -> CGFloat {
        guard stats.max > stats.min else { return width / 2 }
        return CGFloat(Swift.min(1, Swift.max(0, (v - stats.min) / (stats.max - stats.min)))) * width
    }

    private var label: String {
        let n = { (d: Double) in d.formatted(.number.precision(.fractionLength(0...2))) }
        var s = "Class: low \(n(stats.min)) · mean \(n(stats.mean))"
        if let m = stats.median { s += " · median \(n(m))" }
        return s + " · high \(n(stats.max))"
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            GeometryReader { geo in
                let w = geo.size.width - 4
                ZStack(alignment: .topLeading) {
                    Rectangle().fill(Theme.dim).frame(width: 2, height: 10)
                    Rectangle().fill(Theme.dim).frame(width: 2, height: 10).offset(x: w + 2)
                    Rectangle().fill(Theme.dim).frame(width: w, height: 2).offset(x: 2, y: 4)
                    if let q1 = stats.lowerQ, let q3 = stats.upperQ {
                        Rectangle().fill(Theme.card).frame(width: Swift.max(4, at(q3, w) - at(q1, w)), height: 8)
                            .overlay(Rectangle().strokeBorder(Theme.dim, lineWidth: 2))
                            .offset(x: 2 + at(q1, w), y: 1)
                        if let m = stats.median {
                            Rectangle().fill(Theme.text).frame(width: 2, height: 8).offset(x: 1 + at(m, w), y: 1)
                        }
                    }
                    Rectangle().fill(Theme.dim).frame(width: 2, height: 10).offset(x: 1 + at(stats.mean, w))
                    if let s = score {
                        Rectangle().fill(Theme.new).frame(width: 8, height: 8).offset(x: -2 + at(s, w), y: 1)
                    }
                }
            }
            .frame(height: 10)
            .frame(maxWidth: 260)
            Text(label).font(.system(size: 11)).foregroundStyle(Theme.dim)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(label + (stats.lowerQ != nil && stats.upperQ != nil ? ". Middle half of the class: \(stats.lowerQ!.formatted()) to \(stats.upperQ!.formatted())" : ""))
    }
}

struct GradeCardData: Identifiable {
    var id: String { name }
    let name: String
    let percent: Double?
    let letter: String
    let history: [GradePoint]
    let work: [GradeWork]
    /// False when the computer's ClassDash is too old to send history and work.
    var detailed = true
    /// A new grade in it is being guessed: its grade is hidden till then.
    var guessing = false
    /// The game's words, while Guess my grade is on.
    var game: GradeGameInfo? = nil
}

// MARK: - The graph

struct GradeGraph: View {
    let points: [GradePoint]
    var height: CGFloat = 72
    var pixel: CGFloat = 3

    @State private var width: CGFloat = 0
    /// While a finger is on the graph: the change being read, and the column under the finger.
    @State private var picked: (point: Int, column: Int)?

    var body: some View {
        let layout = Layout(points, columns: Int(width / pixel) - 2, rows: Int(height / pixel) - 2, now: .now)
        VStack(alignment: .leading, spacing: 6) {
            Canvas { canvas, _ in draw(layout, in: canvas) }
                .frame(maxWidth: .infinity)
                .frame(height: height)
                .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width = $0 }
                .contentShape(Rectangle())
                // Sideways drags read at once; a touch held still reads too,
                // then follows the finger. Up and down is still the page's scroll.
                .gesture(GraphScrub(kind: .sideways, moved: { pick($0, layout) }, ended: { picked = nil }))
                .gesture(GraphScrub(kind: .hold, moved: { pick($0, layout) }, ended: { picked = nil }))
                .sensoryFeedback(.selection, trigger: picked?.point) { _, now in now != nil }
            Text(picked.map { Self.words(points[$0.point]) } ?? summary)
                .font(.system(size: 12, weight: picked == nil ? .regular : .semibold, design: .monospaced))
                .foregroundStyle(picked == nil ? Theme.dim : Theme.text)
                .lineLimit(1)
                .minimumScaleFactor(0.8)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Grade over time")
        .accessibilityValue(picked.map { Self.words(points[$0.point]) } ?? summary)
        .accessibilityHint(points.count > 1 ? "Swipe up or down to step through the changes" : "")
        .accessibilityAdjustableAction { way in
            let now = picked?.point ?? points.count
            let next = way == .increment ? min(now + 1, points.count - 1) : max(now - 1, 0)
            picked = (next, layout.column(points[next].at))
        }
    }

    private func pick(_ x: CGFloat, _ layout: Layout) {
        guard layout.columns > 0 else { return }
        let column = min(max(Int(x / pixel) - 1, 0), layout.columns - 1)
        picked = (layout.point(at: column), column)
    }

    private func draw(_ l: Layout, in canvas: GraphicsContext) {
        guard l.columns > 0, l.rows > 0 else { return }
        // One cell in from every edge, so a 3-cell dot at the top or the end isn't cut off.
        let fill = { (x: Int, y: Int, color: Color) in
            canvas.fill(Path(CGRect(x: CGFloat(x + 1) * pixel, y: CGFloat(y + 1) * pixel, width: pixel, height: pixel)), with: .color(color))
        }
        if let p = picked {
            // Where the finger is: a dotted line down the whole graph.
            for y in stride(from: -1, through: l.rows, by: 2) { fill(p.column, y, Theme.dim) }
        }
        for c in l.cells { fill(c.x, c.y, Theme.new) }
        for (i, pt) in points.enumerated() {
            let x = l.column(pt.at), y = l.row(pt.value)
            let on = picked?.point == i, r = on ? 2 : 1
            for dx in -r...r { for dy in -r...r { fill(x + dx, y + dy, on ? Theme.text : Theme.new) } }
        }
    }

    /// The line under the graph: where it started and how often it changed,
    /// the Grades center's words.
    private var summary: String {
        guard let first = points.first, let last = points.last else { return "" }
        if points.count == 1 { return "History starts \(Self.day(first.at)); changes will show here." }
        let n = points.count - 1
        return "Since \(Self.day(first.at)): \(Self.num(first.value))% → \(Self.num(last.value))% (\(n) \(n == 1 ? "change" : "changes"))"
    }

    /// One change, as the computer's hover readout says it: "Oct 3: 88.4% (B+)".
    static func words(_ p: GradePoint) -> String {
        "\(day(p.at)): \(p.est ? "~" : "")\(num(p.value))%" + (p.grade.map { " (\($0))" } ?? "")
    }

    private static func day(_ d: Date) -> String { d.formatted(.dateTime.month(.abbreviated).day()) }
    private static func num(_ v: Double) -> String { v.formatted(.number.precision(.fractionLength(0...2))) }

    /// Where things go on the grid of cells, from the first kept point to now.
    struct Layout {
        let points: [GradePoint]
        let columns: Int, rows: Int
        let t0: TimeInterval, t1: TimeInterval
        let lo: Double, hi: Double

        init(_ points: [GradePoint], columns: Int, rows: Int, now: Date) {
            self.points = points
            self.columns = max(columns, 0); self.rows = max(rows, 0)
            t0 = points.first?.at.timeIntervalSinceReferenceDate ?? 0
            t1 = max(now.timeIntervalSinceReferenceDate, (points.last?.at.timeIntervalSinceReferenceDate ?? 0) + 1)
            var lo = points.map(\.value).min() ?? 0, hi = points.map(\.value).max() ?? 0
            // A change of a few tenths shouldn't fill the whole height.
            if hi - lo < 2 { let mid = (hi + lo) / 2; lo = mid - 1; hi = mid + 1 }
            self.lo = lo; self.hi = hi
        }

        /// The time at the right edge of a column. Not its middle: then a
        /// change in the last sliver before now never reached the line, and
        /// its dot sat off the end alone.
        func time(_ column: Int) -> TimeInterval { t0 + Double(column + 1) / Double(columns) * (t1 - t0) }

        /// The grade in effect at a column: the last change at or left of it.
        func point(at column: Int) -> Int {
            let t = time(column)
            return points.lastIndex { $0.at.timeIntervalSinceReferenceDate <= t } ?? 0
        }

        /// The first column at or after a time, where the line steps to it.
        func column(_ at: Date) -> Int {
            let f = (at.timeIntervalSinceReferenceDate - t0) / (t1 - t0) * Double(columns) - 1
            return min(max(Int(f.rounded(.up)), 0), max(columns - 1, 0))
        }

        func row(_ v: Double) -> Int { Int(((hi - v) / (hi - lo) * Double(rows - 1)).rounded()) }

        /// The lit cells: one a column at the grade then, joined straight up
        /// or down where it changed.
        var cells: [(x: Int, y: Int)] {
            guard !points.isEmpty, columns > 0, rows > 0 else { return [] }
            var out: [(x: Int, y: Int)] = []
            var before: Int?
            for x in 0..<columns {
                let r = row(points[point(at: x)].value)
                if let b = before, b != r {
                    for y in min(b, r)...max(b, r) { out.append((x, y)) }
                } else {
                    out.append((x, r))
                }
                before = r
            }
            return out
        }
    }
}

/// The small graph a folded card shows beside its grade with Settings →
/// Grades → Big graphs off: the old header graph, 30 by 11 cells, no dots.
struct SmallGradeGraph: View {
    let points: [GradePoint]
    private let columns = 30, rows = 11, pixel: CGFloat = 2

    var body: some View {
        let cells = GradeGraph.Layout(points, columns: columns, rows: rows, now: .now).cells
        Canvas { canvas, _ in
            for c in cells {
                canvas.fill(Path(CGRect(x: CGFloat(c.x) * pixel, y: CGFloat(c.y) * pixel, width: pixel, height: pixel)), with: .color(Theme.new))
            }
        }
        .frame(width: CGFloat(columns) * pixel, height: CGFloat(rows) * pixel)
        .accessibilityHidden(true)
    }
}

/// Reading the graph with a finger. Like SidewaysPan (Swipe.swift), the
/// sideways kind only starts when the finger moves more across than up or
/// down, so the page still scrolls over the graph; the hold kind starts on
/// a touch held still for a moment, and fails if the finger moves first.
struct GraphScrub: UIGestureRecognizerRepresentable {
    enum Kind { case sideways, hold }
    let kind: Kind
    let moved: (CGFloat) -> Void
    let ended: () -> Void

    func makeCoordinator(converter: CoordinateSpaceConverter) -> Coordinator { Coordinator() }

    func makeUIGestureRecognizer(context: Context) -> UIGestureRecognizer {
        let g: UIGestureRecognizer
        switch kind {
        case .sideways: g = UIPanGestureRecognizer()
        case .hold:
            let hold = UILongPressGestureRecognizer()
            hold.minimumPressDuration = 0.2
            g = hold
        }
        g.delegate = context.coordinator
        return g
    }

    func handleUIGestureRecognizerAction(_ g: UIGestureRecognizer, context: Context) {
        switch g.state {
        case .began, .changed: moved(context.converter.localLocation.x)
        case .ended, .cancelled, .failed: ended()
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

// MARK: - The card

struct GradeCard: View {
    let data: GradeCardData
    @Binding var open: Bool
    @AppStorage(GradeLook.bigGraphKey) private var bigGraph = true
    @AppStorage(GradeLook.guessKey) private var guess = true
    @Environment(Store.self) private var store
    /// The assignment whose grade is being guessed, in its sheet.
    @State private var playing: GradeWork?
    /// The finished one someone else is guessing, full screen over its grade.
    @State private var friendRound: GradeWork?

    /// The big graph, or, with Settings → Grades → Big graphs off, a small one
    /// in the header while folded and the big one once open.
    private var big: Bool { bigGraph || open }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Button { withAnimation(.snappy) { open.toggle() } } label: { header }
                .buttonStyle(.plain)
                .accessibilityHint(data.work.isEmpty ? "" : open ? "Hides the assignments" : "Shows each assignment's grade")
            // Outside the button, so reading the graph doesn't open the card.
            if big && !data.history.isEmpty { GradeGraph(points: data.history).padding(.top, 10) }
            if open {
                Rectangle().fill(Theme.line).frame(height: 2).padding(.vertical, 10)
                if data.work.isEmpty {
                    Text(data.detailed ? "No graded work from this class yet." : "Update ClassDash on your computer to see each assignment here.")
                        .font(.system(size: 13)).foregroundStyle(Theme.dim)
                } else {
                    VStack(spacing: 10) { ForEach(data.work) { workRow($0) } }
                }
            }
        }
        .pixelCard()
        .sheet(item: $playing) { w in GradeGameSheet(work: w, game: data.game ?? DemoGradeGame.info).environment(store) }
        .fullScreenCover(item: $friendRound) { w in GradeGameSheet(work: w, game: data.game ?? DemoGradeGame.info, friend: true).environment(store) }
    }

    private var header: some View {
        HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                Text(data.name).font(.system(size: 15, weight: .semibold)).foregroundStyle(Theme.text)
                if let p = data.percent, !data.guessing { Text(String(format: "%.1f%%", p)).font(.system(size: 12)).foregroundStyle(Theme.dim) }
            }
            Spacer(minLength: 8)
            if !big && !data.history.isEmpty { SmallGradeGraph(points: data.history) }
            if data.guessing {
                Text((data.game ?? DemoGradeGame.info).w("masked", "Guess first"))
                    .font(.system(size: 13, weight: .semibold)).foregroundStyle(Theme.dim)
            } else {
                GradeLetter(letter: data.letter, percent: guess ? data.percent : nil)
                    .frame(minWidth: 34, alignment: .trailing)
            }
            Image(systemName: "chevron.down")
                .font(.system(size: 12, weight: .bold))
                .foregroundStyle(Theme.dim)
                .rotationEffect(.degrees(open ? 180 : 0))
        }
        .contentShape(Rectangle())
    }

    private func workRow(_ w: GradeWork) -> some View {
        VStack(alignment: .leading, spacing: 6) {
        HStack(alignment: .firstTextBaseline, spacing: 10) {
            VStack(alignment: .leading, spacing: 2) {
                Text(w.title).font(.system(size: 14, weight: .semibold)).foregroundStyle(Theme.text).lineLimit(2)
                let under = [w.due.map { $0.formatted(.dateTime.month(.abbreviated).day()) }, w.category].compactMap { $0 }.joined(separator: " · ")
                if !under.isEmpty { Text(under).font(.system(size: 12)).foregroundStyle(Theme.dim) }
            }
            Spacer(minLength: 8)
            VStack(alignment: .trailing, spacing: 2) {
                score(w)
                if w.missing { Text("Missing").font(.system(size: 11, weight: .bold)).foregroundStyle(Theme.hot) }
                else if w.late { Text("Late").font(.system(size: 11, weight: .bold)).foregroundStyle(Theme.hot) }
            }
        }
        .accessibilityElement(children: .combine)
        if let st = w.stats { GradeStatsBar(stats: st, score: w.excused ? nil : w.score) }
        if w.guessing != nil {
            HStack(spacing: 8) {
                Button((data.game ?? DemoGradeGame.info).w("open", "Guess it")) { playing = w }
                    .buttonStyle(PixelButtonStyle(primary: true))
                    .frame(width: 120)
                Text((data.game ?? DemoGradeGame.info).w("hidden", "Hidden until you guess it")).font(.system(size: 12)).foregroundStyle(Theme.dim)
            }
        } else {
            if let g = w.guessed { Text(g).font(.system(size: 11)).foregroundStyle(Theme.dim) }
            if w.guessedKey != nil {
                Button((data.game ?? DemoGradeGame.info).w("friend", "Let someone else guess")) { friendRound = w }
                    .buttonStyle(PixelButtonStyle())
                    .frame(maxWidth: 220)
            }
        }
        }
    }

    @ViewBuilder private func score(_ w: GradeWork) -> some View {
        let num = { (d: Double) in d.formatted(.number.precision(.fractionLength(0...2))) }
        if w.guessing != nil {
            HStack(spacing: 0) {
                Text("??").foregroundStyle(Theme.text)
                if let p = w.possible { Text("/" + num(p)).foregroundStyle(Theme.dim) }
            }
            .font(.system(size: 14, weight: .bold, design: .monospaced))
            .accessibilityLabel("Hidden until you guess it")
        } else if w.excused {
            Text("Excused").font(.system(size: 14, weight: .semibold, design: .monospaced)).foregroundStyle(Theme.dim)
        } else if let s = w.score {
            HStack(spacing: 0) {
                Text(num(s)).foregroundStyle(Theme.text)
                if let p = w.possible { Text("/" + num(p)).foregroundStyle(Theme.dim) }
            }
            .font(.system(size: 14, weight: .semibold, design: .monospaced))
        } else if let t = w.scoreText {
            Text(t).font(.system(size: 14, weight: .semibold, design: .monospaced)).foregroundStyle(Theme.text)
        } else {
            Text("—" + (w.possible.map { "/" + num($0) } ?? ""))
                .font(.system(size: 14, weight: .semibold, design: .monospaced)).foregroundStyle(Theme.dim)
        }
    }

}

// MARK: - Letters

/// Settings → Grades on this phone. The computer has the same switches in its
/// own Settings → Grades (settings.json); each keeps its own.
enum GradeLook {
    static let bigGraphKey = "gradeGraphBig"
    static let guessKey = "gradeGuess"
    static let colorsKey = "gradeColors"
    static let letters = ["A", "B", "C", "D", "F"]
    static func colorKey(_ letter: String) -> String { "gradeColor" + letter }
    /// The computer's defaults, so the two start out alike.
    static let defaults = ["A": "#1f9d55", "B": "#2f6fed", "C": "#c99a00", "D": "#e8700a", "F": "#d62828"]

    /// A letter for a percent the school gave without one, on the plain
    /// scale (90+ A, 80+ B, …), never a + or −, like the computer's.
    static func guess(_ p: Double) -> String { p >= 90 ? "A" : p >= 80 ? "B" : p >= 70 ? "C" : p >= 60 ? "D" : "F" }

    /// The letter a color goes by: A+ and A− take A's.
    static func base(_ letter: String) -> String? {
        let b = letter.trimmingCharacters(in: .whitespaces).prefix(1).uppercased()
        return letters.contains(b) ? b : nil
    }
}

/// A class's letter: the school's, or a guessed one with a * when only a
/// percent came and guessing is on (percent is nil when it's off). Colored
/// per letter when Settings → Grades → Color letters is on; otherwise C, D
/// and F are red, as before.
struct GradeLetter: View {
    let letter: String
    let percent: Double?
    @AppStorage(GradeLook.colorsKey) private var colors = false
    @AppStorage(GradeLook.colorKey("A")) private var a = GradeLook.defaults["A"]!
    @AppStorage(GradeLook.colorKey("B")) private var b = GradeLook.defaults["B"]!
    @AppStorage(GradeLook.colorKey("C")) private var c = GradeLook.defaults["C"]!
    @AppStorage(GradeLook.colorKey("D")) private var d = GradeLook.defaults["D"]!
    @AppStorage(GradeLook.colorKey("F")) private var f = GradeLook.defaults["F"]!

    var body: some View {
        let guessed = letter.isEmpty ? percent.map(GradeLook.guess) : nil
        let shown = guessed ?? letter
        Text(shown + (guessed == nil ? "" : "*"))
            .font(.system(size: 17, weight: .heavy, design: .monospaced))
            .foregroundStyle(color(shown))
            .accessibilityLabel(guessed.map { "\($0), guessed from the percent" } ?? shown)
    }

    private func color(_ shown: String) -> Color {
        if colors, let base = GradeLook.base(shown) {
            let hex = ["A": a, "B": b, "C": c, "D": d, "F": f][base] ?? ""
            if let color = Color(hex: hex) { return color }
        }
        return shown.hasPrefix("D") || shown.hasPrefix("F") || shown.hasPrefix("C") ? Theme.hot : Theme.text
    }
}

extension Color {
    /// From "#rrggbb", the way the letter colors are kept.
    init?(hex: String) {
        let h = hex.hasPrefix("#") ? String(hex.dropFirst()) : hex
        guard h.count == 6, let n = Int(h, radix: 16) else { return nil }
        self.init(red: Double((n >> 16) & 255) / 255, green: Double((n >> 8) & 255) / 255, blue: Double(n & 255) / 255)
    }

    /// Back to "#rrggbb", for keeping a color picked in the ColorPicker.
    var hex: String {
        var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0
        UIColor(self).getRed(&r, green: &g, blue: &b, alpha: &a)
        let n = { (x: CGFloat) in Int((min(max(x, 0), 1) * 255).rounded()) }
        return String(format: "#%02x%02x%02x", n(r), n(g), n(b))
    }
}

/// Settings → Grades: the graph's size, guessed letters and letter colors.
struct GradesSettingsPage: View {
    @AppStorage(GradeLook.bigGraphKey) private var big = true
    @AppStorage(GradeLook.guessKey) private var guess = true
    @AppStorage(GradeLook.colorsKey) private var colors = false

    var body: some View {
        Page {
            toggle($big, "Big graphs on folded classes", "Each class's grade graph stays full size, folded or open. Off, a folded class shows a small one beside its grade.")
            toggle($guess, "Guess letter grades", "Where the school gives only a percent, show a letter for it (90+ A, 80+ B, 70+ C, 60+ D) with a * so you can tell it was guessed.")
            toggle($colors, "Color letter grades", "Each letter gets its own color. A+ and A− take A's.")
            if colors {
                VStack(spacing: 10) {
                    ForEach(GradeLook.letters, id: \.self) { LetterColorRow(letter: $0) }
                    Button("Reset colors") {
                        for l in GradeLook.letters { UserDefaults.standard.removeObject(forKey: GradeLook.colorKey(l)) }
                        WidgetFeed.lookChanged()
                    }
                    .font(.system(size: 14, weight: .semibold))
                    .foregroundStyle(Theme.new)
                    .frame(maxWidth: .infinity, alignment: .trailing)
                }
                .pixelCard()
            }
        }
        .navigationTitle("Grades")
        .navigationBarTitleDisplayMode(.inline)
        // The Grades widgets show letters the same way.
        .onChange(of: guess) { WidgetFeed.lookChanged() }
        .onChange(of: colors) { WidgetFeed.lookChanged() }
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

private struct LetterColorRow: View {
    let letter: String
    @AppStorage private var hex: String

    init(letter: String) {
        self.letter = letter
        _hex = AppStorage(wrappedValue: GradeLook.defaults[letter] ?? "#000000", GradeLook.colorKey(letter))
    }

    var body: some View {
        ColorPicker(selection: Binding(get: { Color(hex: hex) ?? Theme.text }, set: { hex = $0.hex }), supportsOpacity: false) {
            HStack(spacing: 8) {
                Text(letter).font(.system(size: 17, weight: .heavy, design: .monospaced)).foregroundStyle(Color(hex: hex) ?? Theme.text)
                Text(letter == "F" ? "F" : "\(letter)+, \(letter), \(letter)−").font(.system(size: 13)).foregroundStyle(Theme.dim)
            }
        }
        .accessibilityLabel("Color for \(letter)")
        .onChange(of: hex) { WidgetFeed.lookChanged() }
    }
}

// MARK: - From the computer, or made up

extension GradeCardData {
    /// The Grades list's classes (none superseded), each with its history
    /// and work from /api/grades/detail when the computer has it.
    static func live(_ g: APIGrades, _ detail: APIGradeDetail?) -> [GradeCardData] {
        let byName = Dictionary((detail?.classes ?? []).map { ($0.class ?? "", $0) }, uniquingKeysWith: { a, _ in a })
        return (g.classes ?? []).filter { $0.superseded != true }.map { c in
            let d = byName[c.class ?? ""]
            let history = (d?.history ?? []).compactMap { p -> GradePoint? in
                guard let at = p.at.flatMap(ISO.date), let v = p.percent else { return nil }
                return GradePoint(at: at, value: v, grade: p.grade?.description, est: p.est ?? false)
            }
            let work = (d?.assignments ?? []).map { a in
                GradeWork(title: a.title ?? "Untitled", due: a.due.flatMap(Self.day), score: a.score, possible: a.possible,
                          scoreText: a.scoreText, category: a.category, missing: a.missing ?? false, late: a.late ?? false, excused: a.excused ?? false, stats: a.stats,
                          guessing: a.guessing, guessed: a.guessed, guessedKey: a.guessedKey)
            }
            return GradeCardData(name: c.class ?? "", percent: c.percent, letter: c.grade?.description ?? "", history: history, work: newestFirst(work), detailed: detail != nil,
                                 guessing: c.guessing == true || d?.guessing == true, game: detail?.game)
        }
    }

    /// The sample's weekly bar heights (out of 12) made into percents that
    /// end at the class's grade, a point per change like a real history.
    static func demo(_ g: ClassGrade) -> GradeCardData {
        let now = Date.now
        var history: [GradePoint] = []
        for (i, w) in g.weeks.enumerated() {
            let v = min(100, ((g.percent + Double(w - (g.weeks.last ?? w)) * 1.5) * 10).rounded() / 10)
            if history.last?.value == v { continue }
            history.append(GradePoint(at: now.addingTimeInterval(-Double(g.weeks.count - 1 - i) * 7 * 86400 - 3600), value: v,
                                      grade: i == g.weeks.count - 1 ? g.letter : Self.letter(v)))
        }
        // The sample's hidden test: no graph, like a real class being guessed.
        let guessing = g.work.contains { $0.guessing != nil }
        return GradeCardData(name: g.name, percent: g.percent, letter: g.letter, history: guessing ? [] : history, work: newestFirst(g.work), guessing: guessing)
    }

    /// A US letter for a made-up percent.
    private static func letter(_ v: Double) -> String {
        let steps: [(Double, String)] = [(97, "A+"), (93, "A"), (90, "A-"), (87, "B+"), (83, "B"), (80, "B-"), (77, "C+"), (73, "C"), (70, "C-"), (60, "D")]
        return steps.first { v >= $0.0 }?.1 ?? "F"
    }

    /// Q's dates are days ("2026-10-01"), Canvas's are times.
    private static func day(_ s: String) -> Date? {
        if s.count == 10 {
            let f = DateFormatter(); f.calendar = Calendar(identifier: .gregorian); f.dateFormat = "yyyy-MM-dd"
            return f.date(from: s)
        }
        return ISO.date(s)
    }

    private static func newestFirst(_ w: [GradeWork]) -> [GradeWork] {
        w.sorted { ($0.due ?? .distantPast) > ($1.due ?? .distantPast) }
    }
}

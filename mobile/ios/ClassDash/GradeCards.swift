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

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Button { withAnimation(.snappy) { open.toggle() } } label: { header }
                .buttonStyle(.plain)
                .accessibilityHint(data.work.isEmpty ? "" : open ? "Hides the assignments" : "Shows each assignment's grade")
            // Outside the button, so reading the graph doesn't open the card.
            if !data.history.isEmpty { GradeGraph(points: data.history).padding(.top, 10) }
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
    }

    private var header: some View {
        HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                Text(data.name).font(.system(size: 15, weight: .semibold)).foregroundStyle(Theme.text)
                if let p = data.percent { Text(String(format: "%.1f%%", p)).font(.system(size: 12)).foregroundStyle(Theme.dim) }
            }
            Spacer(minLength: 8)
            Text(data.letter)
                .font(.system(size: 17, weight: .heavy, design: .monospaced))
                .foregroundStyle(Self.isLow(data.letter) ? Theme.hot : Theme.text)
                .frame(minWidth: 34, alignment: .trailing)
            Image(systemName: "chevron.down")
                .font(.system(size: 12, weight: .bold))
                .foregroundStyle(Theme.dim)
                .rotationEffect(.degrees(open ? 180 : 0))
        }
        .contentShape(Rectangle())
    }

    private func workRow(_ w: GradeWork) -> some View {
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
    }

    @ViewBuilder private func score(_ w: GradeWork) -> some View {
        let num = { (d: Double) in d.formatted(.number.precision(.fractionLength(0...2))) }
        if w.excused {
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

    static func isLow(_ letter: String) -> Bool { letter.hasPrefix("D") || letter.hasPrefix("F") || letter.hasPrefix("C") }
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
                          scoreText: a.scoreText, category: a.category, missing: a.missing ?? false, late: a.late ?? false, excused: a.excused ?? false)
            }
            return GradeCardData(name: c.class ?? "", percent: c.percent, letter: c.grade?.description ?? "", history: history, work: newestFirst(work), detailed: detail != nil)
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
        return GradeCardData(name: g.name, percent: g.percent, letter: g.letter, history: history, work: newestFirst(g.work))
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

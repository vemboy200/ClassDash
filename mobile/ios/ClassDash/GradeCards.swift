// The Grades tab's cards. Closed, a card shows the class, its grade and a
// small pixel graph of the grade over time. Tapped open, it lists every
// graded assignment under it, newest first.
//
// The graph is a step line like the Grades center's on the computer
// (08-page.js, gradeHistoryChart): a grade stays put until it changes, from
// the first kept point to now. The history is a point per change
// (45-grade-history.js), so one point is a flat line.

import SwiftUI

struct GradePoint { let at: Date; let value: Double }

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
    var columns = 30
    var rows = 11
    var pixel: CGFloat = 2

    var body: some View {
        let cells = Self.cells(points, columns: columns, rows: rows, now: .now)
        Canvas { canvas, _ in
            for c in cells {
                canvas.fill(Path(CGRect(x: CGFloat(c.x) * pixel, y: CGFloat(c.y) * pixel, width: pixel, height: pixel)), with: .color(Theme.new))
            }
        }
        .frame(width: CGFloat(columns) * pixel, height: CGFloat(rows) * pixel)
        .accessibilityHidden(true)
    }

    /// The lit pixels: one a column at the grade then, joined straight up or
    /// down where it changed.
    static func cells(_ points: [GradePoint], columns: Int, rows: Int, now: Date) -> [(x: Int, y: Int)] {
        guard let first = points.first, let last = points.last else { return [] }
        let t0 = first.at.timeIntervalSinceReferenceDate
        let t1 = max(now.timeIntervalSinceReferenceDate, last.at.timeIntervalSinceReferenceDate + 1)
        var lo = points.map(\.value).min()!, hi = points.map(\.value).max()!
        // A change of a few tenths shouldn't fill the whole height.
        if hi - lo < 2 { let mid = (hi + lo) / 2; lo = mid - 1; hi = mid + 1 }
        var out: [(x: Int, y: Int)] = []
        var before: Int?
        for x in 0..<columns {
            let t = t0 + (Double(x) + 0.5) / Double(columns) * (t1 - t0)
            let v = points.last { $0.at.timeIntervalSinceReferenceDate <= t }?.value ?? first.value
            let row = Int(((hi - v) / (hi - lo) * Double(rows - 1)).rounded())
            if let b = before, b != row {
                for r in min(b, row)...max(b, row) { out.append((x, r)) }
            } else {
                out.append((x, row))
            }
            before = row
        }
        return out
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
            if !data.history.isEmpty { GradeGraph(points: data.history) }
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
                return GradePoint(at: at, value: v)
            }
            let work = (d?.assignments ?? []).map { a in
                GradeWork(title: a.title ?? "Untitled", due: a.due.flatMap(Self.day), score: a.score, possible: a.possible,
                          scoreText: a.scoreText, category: a.category, missing: a.missing ?? false, late: a.late ?? false, excused: a.excused ?? false)
            }
            return GradeCardData(name: c.class ?? "", percent: c.percent, letter: c.grade?.description ?? "", history: history, work: newestFirst(work), detailed: detail != nil)
        }
    }

    static func demo(_ g: ClassGrade) -> GradeCardData {
        let now = Date.now
        let history = g.weeks.enumerated().map { i, v in
            GradePoint(at: now.addingTimeInterval(-Double(g.weeks.count - 1 - i) * 7 * 86400), value: Double(v))
        }
        return GradeCardData(name: g.name, percent: g.percent, letter: g.letter, history: history, work: newestFirst(g.work))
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

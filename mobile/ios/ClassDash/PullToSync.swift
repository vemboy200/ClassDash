// Pull to sync, drawn in pixels instead of the system's spinner.
//
// Pulling fills the spinner's ring one pixel at a time, clockwise from 12
// o'clock, with a light tap for each pixel and a heavier one when it's full.
// Letting go of a full ring syncs: the ring drops back to three quarters and
// carries on as the normal spinner (PixelSpinner) until the sync is done.
// Then its pixels are deleted one by one and the check from the cloud-ok icon
// is drawn in their place. A failed sync skips the check; the error shows
// where it always does.

import SwiftUI

@Observable @MainActor
final class PullToSync {
    enum Stage { case idle, pulling, shrinking, spinning, erasing, check }

    /// How far past the top the ring starts to appear, and how much further for a full one, in points.
    static let slack: CGFloat = 24
    static let distance: CGFloat = 100
    /// The room the ring gets above the content while it works.
    static let room: CGFloat = 56

    private(set) var stage = Stage.idle
    private(set) var since = Date.now
    private(set) var pull: CGFloat = 0
    /// The content stays pulled down while a sync runs.
    private(set) var holding = false
    /// Where the spinner's arc was when the sync finished (erasing starts at its tail).
    private(set) var stopped = (start: 0.0, length: 270.0)

    // MARK: The pixels

    typealias Cell = PixelSpinner.RingCell
    private static let ring = PixelSpinner.ring

    /// The ring in fill order: clockwise from 12, the inner pixel first where two share an angle.
    static let order: [Int] = ring.indices.sorted { a, b in
        let p = ring[a], q = ring[b]
        if abs(p.angle - q.angle) > 0.01 { return p.angle < q.angle }
        return dist(p) < dist(q)
    }
    private static func dist(_ c: Cell) -> Double {
        let h = Double(PixelSpinner.grid) / 2
        return ((Double(c.x) + 0.5 - h) * (Double(c.x) + 0.5 - h) + (Double(c.y) + 0.5 - h) * (Double(c.y) + 0.5 - h)).squareRoot()
    }
    /// The first quarter, which goes dark when the ring drops to three quarters.
    static let quarter = order.prefix { ring[$0].angle < 90 }.count

    /// The check from cloud-ok-icon.png, moved into the 16-pixel grid, in the
    /// order a pen would draw it: down the short stroke, up the long one.
    static let check: [(x: Int, y: Int)] = {
        let rows: [(y: Int, xs: [Int])] = [
            (3, [12, 13]), (4, [11, 12, 13]), (5, [10, 11, 12]), (6, [9, 10, 11]), (7, [8, 9, 10]),
            (8, [2, 3, 7, 8, 9]), (9, [2, 3, 4, 6, 7, 8]), (10, [3, 4, 5, 6, 7]), (11, [4, 5, 6]),
        ]
        let cells = rows.flatMap { r in r.xs.map { (x: $0, y: r.y) } }
        return cells.sorted { a, b in
            if a.x != b.x { return a.x < b.x }
            return a.x <= 5 ? a.y < b.y : a.y > b.y
        }
    }()

    // Speeds, in pixels a second.
    private static let shrinkRate = 60.0
    private static let eraseRate = 240.0
    private static let checkRate = 70.0

    /// Pixels lit by the pull so far.
    var filled: Int { stage == .pulling ? Int(min(max(0, pull - Self.slack) / Self.distance, 1) * Double(Self.order.count)) : 0 }
    var full: Bool { filled == Self.order.count }

    // MARK: The scroll view's side

    /// Where the page sits when nobody touches it. Not always exactly zero
    /// (it differs between phones), so the pull is measured from here.
    private var rest: CGFloat = 0
    private var raw: CGFloat = 0
    private(set) var touching = false

    func scrolled(_ amount: CGFloat) {
        raw = amount
        if !touching && stage == .idle { rested() }
        update()
    }

    func touch(_ down: Bool) {
        touching = down
        update()
    }

    /// While the finger is down, and after a let-go short of full while the
    /// page springs back, so the ring empties with it instead of vanishing.
    private func update() {
        guard stage == .idle || stage == .pulling else { return }
        pull = touching || stage == .pulling ? max(0, raw - rest) : 0
        stage = pull > Self.slack ? .pulling : .idle
    }

    /// The page has stopped moving: whatever is left of a pull is over.
    func settled() {
        guard stage == .pulling || stage == .idle, !touching else { return }
        pull = 0
        go(.idle)
        rested()
    }

    /// Only near the top: scrolled down the page isn't where it rests.
    private func rested() { if abs(raw) < 40 { rest = raw } }

    func letGo(sync: @escaping @MainActor () async -> Bool) {
        touching = false
        guard stage == .pulling, full else { return }
        Task { await run(sync) }
    }

    private func go(_ s: Stage) { stage = s; since = .now }

    private func run(_ sync: @escaping @MainActor () async -> Bool) async {
        go(.shrinking)
        withAnimation(.snappy) { holding = true }
        async let worked = sync()
        try? await Task.sleep(for: .seconds(Double(Self.quarter) / Self.shrinkRate))
        go(.spinning)
        let ok = await worked
        // Long enough to be seen turning, even when the computer answers at once.
        let spun = Date.now.timeIntervalSince(since)
        if spun < 0.6 { try? await Task.sleep(for: .seconds(0.6 - spun)) }
        stopped = spinArc(at: .now)
        go(.erasing)
        try? await Task.sleep(for: .seconds(Double(Self.ring.count) / Self.eraseRate))
        if ok {
            go(.check)
            try? await Task.sleep(for: .seconds(Double(Self.check.count) / Self.checkRate + 0.7))
        }
        withAnimation(.snappy) { holding = false }
        try? await Task.sleep(for: .seconds(0.35))
        pull = 0
        go(.idle)
        if !touching { rested() }
    }

    // MARK: Drawing

    /// The spinner's own arc, turned so it starts where the shrink left it (90°, 270° long).
    private func spinArc(at now: Date) -> (start: Double, length: Double) {
        let half = PixelSpinner.loop / 2
        let k = max(0, Int(now.timeIntervalSince(since) * 16))
        let a = PixelSpinner.arc(half + k), a0 = PixelSpinner.arc(half)
        return ((a.start - a0.start + 90 + 720).truncatingRemainder(dividingBy: 360), a.length)
    }

    /// Each ring pixel: nil for gone, true for lit, false for the grey track.
    func ringPixels(at now: Date) -> [Bool?] {
        let n = Self.ring.count
        let t = max(0, now.timeIntervalSince(since))
        switch stage {
        case .idle:
            return Array(repeating: nil, count: n)
        case .pulling:
            var px = [Bool?](repeating: false, count: n)
            for i in Self.order.prefix(filled) { px[i] = true }
            return px
        case .shrinking:
            var px = [Bool?](repeating: true, count: n)
            for i in Self.order.prefix(min(Self.quarter, Int(t * Self.shrinkRate))) { px[i] = false }
            return px
        case .spinning:
            let (start, length) = spinArc(at: now)
            return Self.ring.map { ($0.angle - start + 360).truncatingRemainder(dividingBy: 360) < length }
        case .erasing:
            // From the arc's tail, clockwise all the way round.
            let (start, length) = stopped
            let rel = Self.ring.map { ($0.angle - start + 360).truncatingRemainder(dividingBy: 360) }
            let gone = Set(Self.ring.indices.sorted { rel[$0] < rel[$1] }.prefix(Int(t * Self.eraseRate)))
            return Self.ring.indices.map { gone.contains($0) ? nil : rel[$0] < length }
        case .check:
            return Array(repeating: nil, count: n)
        }
    }

    func checkPixels(at now: Date) -> Int {
        stage == .check ? min(Self.check.count, Int(max(0, now.timeIntervalSince(since)) * Self.checkRate) + 1) : 0
    }
}

/// The ring and check, 32 points square like the spinner.
struct PullToSyncMark: View {
    let state: PullToSync

    var body: some View {
        TimelineView(.animation(minimumInterval: 1.0 / 60, paused: state.stage == .idle || state.stage == .pulling)) { context in
            let ring = state.ringPixels(at: context.date)
            let check = state.checkPixels(at: context.date)
            Canvas { canvas, area in
                let side = area.width / CGFloat(PixelSpinner.grid)
                func dot(_ x: Int, _ y: Int, _ color: Color) {
                    canvas.fill(Path(CGRect(x: CGFloat(x) * side, y: CGFloat(y) * side, width: side, height: side)), with: .color(color))
                }
                for (i, c) in PixelSpinner.ring.enumerated() {
                    if let lit = ring[i] { dot(c.x, c.y, lit ? Theme.new : Theme.line) }
                }
                for c in PullToSync.check.prefix(check) { dot(c.x, c.y, Theme.new) }
            }
        }
        .frame(width: 32, height: 32)
        .accessibilityHidden(true)
    }
}

extension View {
    /// Pull to sync with the pixel ring. `sync` says whether it worked.
    func pullToSync(_ state: PullToSync, sync: @escaping @MainActor () async -> Bool) -> some View {
        self
            .onScrollGeometryChange(for: CGFloat.self) { -($0.contentOffset.y + $0.contentInsets.top) } action: { _, amount in
                state.scrolled(amount)
            }
            .onScrollPhaseChange { old, new in
                if new == .interacting { state.touch(true) }
                else if old == .interacting { state.letGo(sync: sync) }
                if new == .idle { state.settled() }
            }
            .sensoryFeedback(trigger: state.filled) { old, new in
                // Filling: a crisp tap per pixel, a heavy one when full. Emptying
                // under the finger: a soft, fainter one, so going back feels
                // different. Nothing while it empties on its own after a let-go.
                if new > old {
                    return new == PullToSync.order.count ? .impact(weight: .heavy, intensity: 1) : .impact(flexibility: .rigid, intensity: 0.5)
                }
                return state.touching ? .impact(flexibility: .soft, intensity: 0.3) : nil
            }
            .accessibilityAction(named: "Sync now") { Task { _ = await sync() } }
    }
}

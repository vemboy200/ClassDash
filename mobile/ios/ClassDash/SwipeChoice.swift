// Settings → Swipes: which actions sit behind each side of a card, in what
// order, and which one a full swipe runs. Only the choosing and the falling
// back are here, no views, so test/swipe-choice.test.js can compile and check
// this file on its own. Swipe.swift draws it, SwipeSettings.swift edits it.

import Foundation

/// The kinds of card that have swipes. The raw values are saved: don't rename them.
enum SwipeKind: String, CaseIterable, Identifiable {
    /// Work that isn't late: due soon, coming up and Not urgent.
    case due
    case missing, reminder, post
    var id: String { rawValue }

    /// What makes sense on this kind of card, as on the computer's page.
    var verbs: [SwipeVerb] {
        switch self {
        case .due: [.open, .link, .urgent]
        case .missing: [.open, .link, .hide, .delete]
        case .reminder: [.done, .edit, .hide, .delete]
        case .post: [.open, .scan]
        }
    }

    /// The layout for anyone who hasn't chosen one.
    var normal: SwipeLayout {
        switch self {
        case .due: SwipeLayout(right: SwipeSide([.open, .link], full: .open), left: SwipeSide([.urgent], full: .urgent))
        case .missing: SwipeLayout(right: SwipeSide([.open, .link], full: .open), left: SwipeSide([.hide, .delete], full: .hide))
        case .reminder: SwipeLayout(right: SwipeSide([.done, .edit], full: .done), left: SwipeSide([.delete, .hide], full: .delete))
        case .post: SwipeLayout(right: SwipeSide([.open], full: .open), left: SwipeSide([.scan], full: .scan))
        }
    }
}

/// An action, named for its usual form. Some turn into their opposite on a
/// card it's already been done to: Link into Unlink, Hide into Restore, Not
/// urgent into Urgent. The raw values are saved: don't rename them.
enum SwipeVerb: String {
    case open, link, urgent, hide, delete, done, edit, scan
}

/// What an action is on one particular card. One that isn't offered at all
/// (Delete on work that's still open) has no Offer.
enum SwipeOffer { case itself, opposite }

struct SwipeSide: Equatable {
    /// Three buttons are 216 points, and the narrowest card is 288 (an iPhone
    /// SE with Display Zoom on): a fourth would push the card off the screen.
    static let most = 3

    /// From the edge of the screen inwards, on either side.
    var actions: [SwipeVerb]
    /// The one a full swipe runs; nil for none.
    var full: SwipeVerb?

    init(_ actions: [SwipeVerb], full: SwipeVerb?) { self.actions = actions; self.full = full }
}

struct SwipeLayout: Equatable {
    /// Behind a card swiped right.
    var right: SwipeSide
    var left: SwipeSide

    // MARK: Changing it

    /// An action is on one side at most, so adding it to one takes it off the other.
    mutating func add(_ verb: SwipeVerb, to side: WritableKeyPath<SwipeLayout, SwipeSide>) {
        guard !self[keyPath: side].actions.contains(verb), self[keyPath: side].actions.count < SwipeSide.most else { return }
        remove(verb)
        self[keyPath: side].actions.append(verb)
    }

    /// Off both sides. A full swipe that ran it then runs nothing, rather than
    /// whichever action is next.
    mutating func remove(_ verb: SwipeVerb) {
        for side in [\SwipeLayout.right, \SwipeLayout.left] {
            self[keyPath: side].actions.removeAll { $0 == verb }
            if self[keyPath: side].full == verb { self[keyPath: side].full = nil }
        }
    }

    /// One place nearer the edge of the screen, or nearer the card.
    mutating func move(_ verb: SwipeVerb, outwards: Bool) {
        for side in [\SwipeLayout.right, \SwipeLayout.left] {
            guard let i = self[keyPath: side].actions.firstIndex(of: verb) else { continue }
            let to = outwards ? i - 1 : i + 1
            if self[keyPath: side].actions.indices.contains(to) { self[keyPath: side].actions.swapAt(i, to) }
        }
    }

    // MARK: On a card

    struct Shown: Equatable {
        /// From the edge of the screen inwards, like SwipeSide's.
        var right: [SwipeVerb]
        var rightFull: SwipeVerb?
        var left: [SwipeVerb]
        var leftFull: SwipeVerb?
        /// Offered on this card but on neither side: it needs another way in.
        var rest: [SwipeVerb]
    }

    /// This layout on one card, given what that card offers.
    func shown(_ kind: SwipeKind, _ offers: [SwipeVerb: SwipeOffer]) -> Shown {
        func one(_ side: SwipeSide, normal: SwipeSide) -> ([SwipeVerb], SwipeVerb?) {
            let there = side.actions.filter { offers[$0] != nil }
            // A side nobody changed works as it did before there was a choice:
            // a full swipe runs the button at the edge, whichever that is here.
            if side == normal { return (there, there.first) }
            // A chosen one runs that action or nothing. Not its opposite either:
            // someone who chose Hide didn't ask for Restore.
            return (there, side.full.flatMap { there.contains($0) && offers[$0] == .itself ? $0 : nil })
        }
        let (right, rightFull) = one(self.right, normal: kind.normal.right)
        let (left, leftFull) = one(self.left, normal: kind.normal.left)
        // The kind's own order first, then anything else this card offers.
        let order = kind.verbs + offers.keys.filter { !kind.verbs.contains($0) }.sorted { $0.rawValue < $1.rawValue }
        return Shown(right: right, rightFull: rightFull, left: left, leftFull: leftFull,
                     rest: order.filter { offers[$0] != nil && !right.contains($0) && !left.contains($0) })
    }
}

/// The saved choices: one JSON text in this phone's own settings, with only
/// the kinds that were changed in it, so the rest follow the app's normal
/// layout even if a later version changes that.
enum SwipeChoice {
    static let key = "swipeLayouts"

    static func layout(_ kind: SwipeKind, in saved: String) -> SwipeLayout {
        guard let sides = root(saved)[kind.rawValue] as? [String: Any],
              let right = sides["right"] as? [String: Any], let left = sides["left"] as? [String: Any],
              let rightNames = right["actions"] as? [String], let leftNames = left["actions"] as? [String] else { return kind.normal }
        // Names this version doesn't know (saved by a newer one) are skipped.
        var used = Set<SwipeVerb>()
        func known(_ names: [String]) -> [SwipeVerb] {
            names.compactMap(SwipeVerb.init(rawValue:)).filter(kind.verbs.contains).reduce(into: [SwipeVerb]()) { list, verb in
                if list.count < SwipeSide.most && used.insert(verb).inserted { list.append(verb) }
            }
        }
        func side(_ actions: [SwipeVerb], _ names: [String], _ full: Any?, normal: SwipeSide) -> SwipeSide {
            // Emptied on purpose stays empty; left with nothing known goes back to normal.
            if actions.isEmpty && !names.isEmpty {
                let free = normal.actions.filter { !used.contains($0) }
                return SwipeSide(free, full: normal.full.flatMap { free.contains($0) ? $0 : nil })
            }
            let full = (full as? String).flatMap(SwipeVerb.init(rawValue:))
            return SwipeSide(actions, full: full.flatMap { actions.contains($0) ? $0 : nil })
        }
        let r = known(rightNames), l = known(leftNames)
        return SwipeLayout(right: side(r, rightNames, right["full"], normal: kind.normal.right),
                           left: side(l, leftNames, left["full"], normal: kind.normal.left))
    }

    /// The saved text with one kind's layout changed. The others stay as they
    /// were, including what this version can't read.
    static func saving(_ layout: SwipeLayout, for kind: SwipeKind, in saved: String) -> String {
        var all = root(saved)
        if layout == kind.normal {
            all[kind.rawValue] = nil
        } else {
            func json(_ side: SwipeSide) -> [String: Any] {
                var out: [String: Any] = ["actions": side.actions.map(\.rawValue)]
                if let full = side.full { out["full"] = full.rawValue }
                return out
            }
            all[kind.rawValue] = ["right": json(layout.right), "left": json(layout.left)]
        }
        guard !all.isEmpty, let data = try? JSONSerialization.data(withJSONObject: all, options: .sortedKeys) else { return "" }
        return String(decoding: data, as: UTF8.self)
    }

    private static func root(_ saved: String) -> [String: Any] {
        guard !saved.isEmpty else { return [:] }
        return (try? JSONSerialization.jsonObject(with: Data(saved.utf8))) as? [String: Any] ?? [:]
    }
}

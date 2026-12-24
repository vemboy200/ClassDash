// Drives the iPhone app's swipe choices (mobile/ios/ClassDash/SwipeChoice.swift)
// from test/swipe-choice.test.js: a JSON list of questions in, a JSON list of
// answers out. Compiled together with the real file.

import Foundation

@main struct Driver {
    static func names(_ verbs: [SwipeVerb]) -> [String] { verbs.map(\.rawValue) }
    static func json(_ side: SwipeSide) -> [String: Any] { ["actions": names(side.actions), "full": side.full?.rawValue ?? ""] }
    static func side(_ name: Any?) -> WritableKeyPath<SwipeLayout, SwipeSide> { name as? String == "right" ? \.right : \.left }

    static func main() throws {
        let asked = try JSONSerialization.jsonObject(with: FileHandle.standardInput.readDataToEndOfFile()) as! [[String: Any]]
        let answers = asked.map { q -> [String: Any] in
            let kind = SwipeKind(rawValue: q["kind"] as! String)!
            var saved = q["saved"] as? String ?? ""
            // Each edit is saved and read back, as the page does.
            for e in q["edits"] as? [[String: Any]] ?? [] {
                var layout = SwipeChoice.layout(kind, in: saved)
                let verb = (e["verb"] as? String).flatMap(SwipeVerb.init(rawValue:))
                switch e["do"] as! String {
                case "add": layout.add(verb!, to: side(e["side"]))
                case "remove": layout.remove(verb!)
                case "out": layout.move(verb!, outwards: true)
                case "in": layout.move(verb!, outwards: false)
                case "full": layout[keyPath: side(e["side"])].full = verb
                case "normal": layout = kind.normal
                default: fatalError("no such edit")
                }
                saved = SwipeChoice.saving(layout, for: kind, in: saved)
            }
            // What the card offers: "hide", or "hide!" once it's the opposite.
            var offers: [SwipeVerb: SwipeOffer] = [:]
            for o in q["offers"] as? [String] ?? [] { offers[SwipeVerb(rawValue: o.replacingOccurrences(of: "!", with: ""))!] = o.hasSuffix("!") ? .opposite : .itself }
            let layout = SwipeChoice.layout(kind, in: saved), shown = layout.shown(kind, offers)
            return ["saved": saved, "right": json(layout.right), "left": json(layout.left),
                    "shown": ["right": names(shown.right), "rightFull": shown.rightFull?.rawValue ?? "", "left": names(shown.left), "leftFull": shown.leftFull?.rawValue ?? "", "rest": names(shown.rest)]]
        }
        print(String(decoding: try JSONSerialization.data(withJSONObject: answers, options: .sortedKeys), as: UTF8.self))
    }
}

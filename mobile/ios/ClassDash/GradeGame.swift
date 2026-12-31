// Guess my grade on the phone: the computer's game (src/70-grade-game.js,
// Settings → Grades there) in a sheet. A new grade on a big assignment
// comes hidden; Guess it asks yes/no questions about the percent (above or
// below a number, the US-age jokes, the percent as a temperature in °F),
// then a guess shows the score.
//
// The computer keeps the score and answers every move (POST /api/action
// gradeGame); the phone never has it before the reveal. The buttons' words
// come from the computer too (/api/grades/detail's game), in its language.
// With sample data, DemoGradeGame below stands in for the computer.
//
// Let someone else guess is the same sheet on a finished grade, for a friend
// or parent holding the phone: friend is sent with every move, the computer
// saves nothing, and it's shown full screen so the grade behind it isn't
// peeking out. The questions asked live only here.

import SwiftUI

/// The game's buttons and words, from /api/grades/detail.
struct GradeGameInfo: Codable, Equatable {
    struct Ask: Codable, Equatable, Identifiable { var id: String; var label: String }
    var ai: Bool?
    var ages: [Ask]
    var temps: [Ask]
    var mean: Ask?
    var words: [String: String]
    func w(_ key: String, _ fallback: String) -> String { words[key] ?? fallback }
}

/// A hidden assignment: its key for the gradeGame action, and the
/// questions asked so far, as words ("Above 70%? No").
struct GradeGuessing: Codable, Equatable {
    var key: String
    var questions: [String]
}

/// The computer's answer to a move.
struct GradeGameReply: Decodable {
    var ok: Bool?
    var why: String?
    /// A question: yes, no or unsure, and the line to list.
    var answer: String?
    var line: String?
    /// The reveal: how it went, and the score.
    var text: String?
    var scoreText: String?
    var percentText: String?
    /// Someone else's round: the owner's own guess, to compare with.
    var ownerText: String?
}

struct GradeGameSheet: View {
    let work: GradeWork
    let game: GradeGameInfo
    /// Someone else's round on a grade that's already shown.
    var friend = false
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss

    @State private var log: [String] = []
    @State private var number = ""
    @State private var typed = ""
    @State private var busy = false
    @State private var problem: String?
    @State private var result: GradeGameReply?
    @FocusState private var numberFocused: Bool
    @FocusState private var typedFocused: Bool

    private let two = [GridItem(.flexible(), spacing: 8), GridItem(.flexible(), spacing: 8)]

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    header
                    if let r = result { reveal(r) } else { playing }
                }
                .frame(maxWidth: 640)
                .padding(16)
                .frame(maxWidth: .infinity)
            }
            .scrollDismissesKeyboard(.interactively)
            .background(Theme.bg)
            .navigationTitle(friend ? game.w("friendTitle", "Guess this grade") : game.w("open", "Guess it"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button { dismiss() } label: { PixelGlyph(kind: .cancel, size: 18).foregroundStyle(Theme.hot) }.accessibilityLabel("Close")
                }
                // The number pad has no key to put it away.
                ToolbarItemGroup(placement: .keyboard) {
                    Spacer()
                    Button(game.w("done", "Done")) { numberFocused = false; typedFocused = false }
                }
            }
        }
        .presentationDetents([.large])
        .onAppear { if !friend { log = work.guessing?.questions ?? [] } }
    }

    private var header: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .firstTextBaseline) {
                Text(work.title).font(.system(size: 16, weight: .semibold)).foregroundStyle(Theme.text)
                Spacer(minLength: 8)
                HStack(spacing: 0) {
                    Text(result?.scoreText ?? "??").foregroundStyle(Theme.text)
                    if let p = work.possible { Text("/" + p.formatted(.number.precision(.fractionLength(0...2)))).foregroundStyle(Theme.dim) }
                }
                .font(.system(size: 15, weight: .bold, design: .monospaced))
            }
            if let st = work.stats { GradeStatsBar(stats: st, score: nil) }
        }
        .pixelCard()
    }

    @ViewBuilder private var playing: some View {
        Text(friend ? game.w("friendIntro", "Ask yes/no questions about the percent, then guess it.") : game.w("intro", "Ask yes/no questions about your percent, then guess it."))
            .font(.system(size: 14)).foregroundStyle(Theme.dim)
        if !log.isEmpty {
            VStack(alignment: .leading, spacing: 4) {
                ForEach(Array(log.enumerated()), id: \.offset) { i, line in
                    Text("\(i + 1). \(line)").font(.system(size: 14)).foregroundStyle(Theme.text)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .pixelCard()
        }
        HStack(spacing: 8) {
            TextField(game.w("percent", "Percent"), text: $number)
                .keyboardType(.decimalPad)
                .focused($numberFocused)
                .font(.system(size: 15, design: .monospaced))
                .pixelField(focused: numberFocused)
                .frame(width: 96)
            Text("%").foregroundStyle(Theme.dim)
            Button(game.w("above", "Above?")) { askNumber("above") }.buttonStyle(PixelButtonStyle())
            Button(game.w("below", "Below?")) { askNumber("below") }.buttonStyle(PixelButtonStyle())
        }
        LazyVGrid(columns: two, spacing: 8) {
            ForEach(game.ages + (work.stats != nil ? [game.mean].compactMap { $0 } : [])) { a in presetButton(a) }
        }
        Text(game.w("agesUs", "The age questions go by US ages.")).font(.system(size: 12)).foregroundStyle(Theme.dim)
        LazyVGrid(columns: two, spacing: 8) {
            ForEach(game.temps) { a in presetButton(a) }
        }
        if game.ai == true {
            HStack(spacing: 8) {
                TextField(game.w("aiPlaceholder", "Any yes/no question…"), text: $typed)
                    .focused($typedFocused)
                    .submitLabel(.send)
                    .onSubmit(askTyped)
                    .font(.system(size: 15))
                    .pixelField(focused: typedFocused)
                Button(game.w("aiAsk", "Ask the AI"), action: askTyped).buttonStyle(PixelButtonStyle()).frame(width: 120)
            }
        }
        if busy { HStack(spacing: 8) { PixelSpinner(size: 16) }.frame(maxWidth: .infinity) }
        if let p = problem { Text(p).font(.system(size: 13)).foregroundStyle(Theme.hot) }
        VStack(spacing: 8) {
            Button(game.w("guess", "Guess and reveal")) { guess(give: false) }.buttonStyle(PixelButtonStyle(primary: true))
            Button(game.w("give", "Just show me")) { guess(give: true) }.buttonStyle(PixelButtonStyle())
        }
        .padding(.top, 6)
    }

    private func reveal(_ r: GradeGameReply) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            VStack(alignment: .leading, spacing: 6) {
                Text(r.text ?? "").font(.system(size: 17, weight: .bold)).foregroundStyle(Theme.text)
                if let o = r.ownerText { Text(o).font(.system(size: 14)).foregroundStyle(Theme.dim) }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .pixelCard()
            Button(game.w("done", "Done")) {
                dismiss()
                // Someone else's round changed nothing to fetch.
                if !friend { Task { await store.sync() } }
            }
            .buttonStyle(PixelButtonStyle(primary: true))
        }
    }

    private func presetButton(_ a: GradeGameInfo.Ask) -> some View {
        Button { send(["ask": a.id]) } label: {
            Text(a.label).font(.system(size: 13, weight: .semibold)).multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.horizontal, 8)
                .frame(maxWidth: .infinity, minHeight: 34)
        }
        .buttonStyle(PixelButtonStyle())
    }

    private var typedNumber: Double? {
        Double(number.trimmingCharacters(in: .whitespaces).replacingOccurrences(of: ",", with: "."))
    }

    private func askNumber(_ way: String) {
        guard let n = typedNumber else { problem = game.w("needsNumber", "Type a percent first."); return }
        send(["ask": way, "value": n])
    }

    private func askTyped() {
        let q = typed.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !q.isEmpty else { return }
        send(["ai": q]) { typed = "" }
    }

    private func guess(give: Bool) {
        var move: [String: Any] = ["give": true]
        if !give {
            guard let n = typedNumber else { problem = game.w("needsNumber", "Type a percent first."); return }
            move = ["guess": n]
            if friend { move["asked"] = log.count }
        }
        numberFocused = false
        send(move)
    }

    private func send(_ move: [String: Any], then: @escaping () -> Void = {}) {
        guard !busy, let key = friend ? work.guessedKey : work.guessing?.key else { return }
        numberFocused = false; typedFocused = false
        busy = true; problem = nil
        var m = move; m["key"] = key
        if friend { m["friend"] = true }
        Task {
            let r = await store.gradeGame(m)
            busy = false
            guard r.ok == true else { problem = game.w("failed", "Couldn't ask:") + " " + (r.why ?? ""); return }
            if let line = r.line { withAnimation(.snappy) { log.append(line) }; then() }
            else if r.text != nil { withAnimation(.snappy) { result = r } }
        }
    }
}

/// The game with sample data: a made-up score, picked once a run, and the
/// computer's rules (70-grade-game.js PRESETS) for the answers.
@MainActor final class DemoGradeGame {
    static let shared = DemoGradeGame()
    nonisolated static let key = "demo-unit-4-test"
    private var percent = Double(Int.random(in: 45...98))
    private var asked = 0
    /// The sample's class average, out of 100 (Demo.swift's stats for it).
    nonisolated static let mean = 76.5
    /// A sample grade that's already been guessed, for Let someone else
    /// guess: the work in the sample data with friendKey as its guessedKey
    /// has this percent, and this guess by the student.
    nonisolated static let friendKey = "demo-guessed-test"
    nonisolated static let friendPercent = 88.0
    nonisolated static let friendOwner = (guess: 85.0, questions: 4)
    nonisolated static let friendPast = "You guessed 85%, off by 3 (4 questions)"

    /// Like nailed() in 70-grade-game.js: half a percent off still counts.
    private static func nailed(_ off: Double) -> Bool { off <= 0.5 }
    private static func offBy(_ guess: Double, _ percent: Double) -> Double { (abs(guess - percent) * 100).rounded() / 100 }
    private static func questions(_ n: Int) -> String { n == 1 ? "1 question" : "\(n) questions" }

    static let info = GradeGameInfo(
        ai: false,
        ages: [("vote", "Can I vote at this age?"), ("president", "Could I be president at this age?"), ("seventies", "Am I in my 70s?"), ("retired", "Am I retired?"), ("dead", "Would I be dead at this age?")].map { .init(id: $0.0, label: $0.1) },
        temps: [("shorts", "At this °F, could I wear shorts?"), ("jacket", "At this °F, would I need a jacket?"), ("coat", "At this °F, would I need a winter coat?"), ("freeze", "At this °F, would water freeze?")].map { .init(id: $0.0, label: $0.1) },
        mean: .init(id: "mean", label: "Did I beat the class average?"),
        words: ["masked": "Guess first", "hidden": "Hidden until you guess it",
                "agesUs": "The age questions go by US ages: 18 to vote, 35 to be president, 65 to retire, and about 80 for the last one. Where you live they might be different."])

    func play(_ move: [String: Any]) -> GradeGameReply {
        let friend = move["friend"] as? Bool == true
        let p = friend ? Self.friendPercent : percent
        let num = { (d: Double) in d.formatted(.number.precision(.fractionLength(0...2))) }
        if let ask = move["ask"] as? String {
            var yes: Bool
            var label = (Self.info.ages + Self.info.temps + [Self.info.mean!]).first { $0.id == ask }?.label ?? ask
            switch ask {
            case "above", "below":
                let n = move["value"] as? Double ?? 0
                yes = ask == "above" ? p > n : p < n
                label = "\(ask == "above" ? "Above" : "Below") \(num(n))%?"
            case "vote": yes = p >= 18
            case "president": yes = p >= 35
            case "seventies": yes = p >= 70 && p < 80
            case "retired": yes = p >= 65
            case "dead": yes = p >= 80
            case "shorts": yes = p >= 75
            case "jacket": yes = p < 60
            case "coat": yes = p < 40
            case "freeze": yes = p <= 32
            case "mean": yes = p > Self.mean
            default: return GradeGameReply(ok: false, why: "That didn't work.")
            }
            if !friend { asked += 1 }
            return GradeGameReply(ok: true, answer: yes ? "yes" : "no", line: "\(label) \(yes ? "Yes" : "No")")
        }
        defer { if !friend { percent = Double(Int.random(in: 45...98)); asked = 0 } }
        var score = GradeGameReply(ok: true, scoreText: num(p), percentText: num(p) + "%")
        if friend {
            let own = Self.friendOwner, off = Self.offBy(own.guess, p)
            score.ownerText = "The student's own guess was \(num(own.guess))%: \(Self.nailed(off) ? "nailed it, in" : "off by \(num(off)), after") \(Self.questions(own.questions))."
        }
        if move["give"] as? Bool == true { var r = score; r.text = "It was \(num(p))%."; return r }
        let g = move["guess"] as? Double ?? 0
        let off = Self.offBy(g, p)
        let q = Self.questions(friend ? move["asked"] as? Int ?? 0 : asked)
        let who = friend ? "This guess was" : "You guessed"
        var r = score
        r.text = Self.nailed(off) ? "It was \(num(p))%. \(who) \(num(g))%: nailed it, in \(q)!" : "It was \(num(p))%. \(who) \(num(g))%: off by \(num(off)), after \(q)."
        return r
    }
}

// One class's grade in a line, for the iPhone's Grades widgets
// (ClassLive/Widgets.swift) and the watch app's Grades page (Watch/Pages.swift).

import AppIntents
import SwiftUI

/// What each class's grade shows as, picked per widget (Edit Widget).
enum GradeShow: String, AppEnum {
    case letter, number, both

    static let typeDisplayRepresentation: TypeDisplayRepresentation = "Grade"
    static let caseDisplayRepresentations: [GradeShow: DisplayRepresentation] = [
        .letter: "Letter", .number: "Number", .both: "Letter and number",
    ]
}

struct GradeRow: View {
    let grade: WidgetData.Grade
    var show = GradeShow.letter
    /// A bar under it for the percent (when the school gives one).
    var bar = false
    var big = false
    /// Settings → Grades in the app (WidgetData.guessLetters, letterColors).
    var guess = true
    var colors: [String: String]? = nil

    var body: some View {
        VStack(alignment: .leading, spacing: big ? 5 : 3) {
            line
            if bar, let p = grade.percent {
                // Square ends and whole points, like the app's pixel bars.
                GeometryReader { g in
                    ZStack(alignment: .leading) {
                        Rectangle().fill(Theme.line)
                        Rectangle().fill(barColor).frame(width: (g.size.width * min(max(p, 0), 100) / 100).rounded())
                    }
                }
                .frame(height: big ? 6 : 4)
                .privacySensitive()
            } else if bar {
                // A letter only: the bar's room kept, so the rows line up.
                Color.clear.frame(height: big ? 6 : 4)
            }
        }
    }

    @ViewBuilder private var line: some View {
        // The school's letter, or one guessed from the percent with a *,
        // like the Grades tab (GradeLetter).
        let letter = grade.letter.isEmpty ? (guess ? guessed.map { $0 + "*" } : nil) : grade.letter
        let number = grade.percent.map { $0.formatted(.number.precision(.fractionLength(0...1))) + "%" }
        // As the school gives it (79.5%, not rounded to 80% next to a C+).
        // What the setting asks for, or whatever there is: a teacher who
        // only gives letters (or only numbers) still shows a grade.
        let main = show == .number ? (number ?? letter) : (letter ?? number)
        let extra = show == .both && letter != nil ? number : nil
        HStack(alignment: .firstTextBaseline, spacing: 6) {
            Text(grade.className).font(.system(size: big ? 16 : 13, weight: .semibold)).foregroundStyle(Theme.text).lineLimit(1).minimumScaleFactor(0.85)
            Spacer(minLength: 4)
            Group {
                if let extra {
                    Text(extra).font(.system(size: big ? 14 : 12, weight: .semibold)).foregroundStyle(Theme.dim).monospacedDigit().lineLimit(1).fixedSize()
                }
                Text(main ?? "–").font(.system(size: big ? 16 : 13, weight: .heavy)).foregroundStyle(letterColor).monospacedDigit()
                    .lineLimit(1).fixedSize().frame(minWidth: 22, alignment: .trailing)
            }
            .privacySensitive()
        }
    }

    /// A letter for a percent alone, on the plain scale, as GradeLook.guess.
    private var guessed: String? {
        grade.percent.map { $0 >= 90 ? "A" : $0 >= 80 ? "B" : $0 >= 70 ? "C" : $0 >= 60 ? "D" : "F" }
    }

    /// As the Grades tab colors letters (GradeLetter): each letter's own
    /// color when Color letter grades is on (A+ and A− take A's), otherwise
    /// red for a C, D or F. A percent alone goes by its guessed letter.
    private var letterColor: Color {
        let l = (grade.letter.isEmpty ? guessed ?? "" : grade.letter).trimmingCharacters(in: .whitespaces).uppercased()
        if let colors, let base = l.first.map(String.init), let hex = colors[base], let c = Self.color(hex) { return c }
        return l.hasPrefix("C") || l.hasPrefix("D") || l.hasPrefix("F") ? Theme.hot : Theme.text
    }

    /// The bar: the letter's color, but the accent rather than black for
    /// an A or B while letters aren't colored.
    private var barColor: Color {
        let c = letterColor
        return colors == nil && c == Theme.text ? Theme.new : c
    }

    /// "#rrggbb", the way the app keeps the letter colors.
    private static func color(_ hex: String) -> Color? {
        let h = hex.hasPrefix("#") ? String(hex.dropFirst()) : hex
        guard h.count == 6, let n = Int(h, radix: 16) else { return nil }
        return Color(red: Double((n >> 16) & 255) / 255, green: Double((n >> 8) & 255) / 255, blue: Double(n & 255) / 255)
    }
}

// Settings → Swipes: which actions a swipe shows on each kind of card, on
// which side and in what order, and which one a full swipe runs. The rules
// are in SwipeChoice.swift; the preview at the top is a real SwipeRow whose
// buttons only say what they'd do.

import SwiftUI

struct SwipesPage: View {
    @AppStorage(SwipeChoice.key) private var saved = ""
    @State private var kind = SwipeKind.due
    @State private var openRow: String?
    @State private var peek: SwipePeek?
    /// The preview's button that was tapped or swiped.
    @State private var tried: String?

    private var layout: SwipeLayout { SwipeChoice.layout(kind, in: saved) }

    var body: some View {
        Page {
            kinds
            preview
            side("Swipe right", \.right)
            side("Swipe left", \.left)
            offSides
            Button("Back to normal") { change { $0 = kind.normal } }
                .buttonStyle(PixelButtonStyle())
                .disabled(layout == kind.normal)
                .padding(.top, 14)
            note("For \(kind.plural) only. Your choices are saved on this \(deviceWord).")
        }
        .navigationTitle("Swipes")
        .navigationBarTitleDisplayMode(.inline)
    }

    private func note(_ text: String) -> some View {
        Text(text).font(.system(size: 12)).foregroundStyle(Theme.dim).frame(maxWidth: .infinity, alignment: .leading)
    }

    /// Saves an edit, and opens the preview on the side it was made to.
    private func change(showing right: Bool? = nil, _ edit: (inout SwipeLayout) -> Void) {
        var new = layout
        edit(&new)
        tried = nil
        withAnimation(.snappy) { saved = SwipeChoice.saving(new, for: kind, in: saved) }
        if let right { peek = SwipePeek(right: right) } else { openRow = nil }
    }

    // MARK: Which cards, and the preview

    private var kinds: some View {
        HStack(spacing: 6) {
            ForEach(SwipeKind.allCases) { k in
                Button { openRow = nil; tried = nil; peek = nil; kind = k } label: {
                    Text(k.name)
                        .font(.system(size: 13, weight: .semibold)).lineLimit(1).minimumScaleFactor(0.7)
                        .foregroundStyle(k == kind ? Theme.onnew : Theme.text)
                        .padding(.horizontal, 4)
                        .frame(maxWidth: .infinity, minHeight: 44)
                        .pixelFrame(Corner.medium, fill: k == kind ? Theme.new : Theme.card)
                }
                .buttonStyle(.plain)
                .accessibilityAddTraits(k == kind ? .isSelected : [])
            }
        }
        .padding(.top, 8)
    }

    @ViewBuilder private var preview: some View {
        SwipeRow(id: "preview-" + kind.rawValue, open: $openRow, kind: kind, actions: sampleActions, peek: peek) {
            AssignmentRow(item: kind.sample)
        }
        .id(kind)
        note(tried.map { "\($0). Nothing happened: this card is only a preview." } ?? "Try it: swipe this card. \(kind.covers)")
    }

    private var sampleActions: [SwipeVerb: SwipeAction] {
        Dictionary(uniqueKeysWithValues: kind.verbs.map { verb in
            let look = verb.look
            return (verb, SwipeAction(title: look.title, glyph: look.glyph, color: look.color, ink: look.ink) { tried = look.title })
        })
    }

    // MARK: A side

    @ViewBuilder private func side(_ title: String, _ path: WritableKeyPath<SwipeLayout, SwipeSide>) -> some View {
        let side = layout[keyPath: path], right = path == \.right
        SectionTitle(text: title)
        if side.actions.isEmpty {
            EmptyCard(text: "No buttons. Swiping this way does nothing.")
        } else {
            if side.actions.count > 1 { note("The top one is at the edge of the screen.") }
            ForEach(side.actions, id: \.self) { verb in
                HStack(spacing: 0) {
                    label(verb)
                    if side.actions.count > 1 {
                        tool(.up, "Move \(verb.look.title) toward the edge", off: verb == side.actions.first) { change(showing: right) { $0.move(verb, outwards: true) } }
                        tool(.down, "Move \(verb.look.title) toward the card", off: verb == side.actions.last) { change(showing: right) { $0.move(verb, outwards: false) } }
                    }
                    tool(.cancel, "Take \(verb.look.title) off", color: Theme.hot) { change(showing: right) { $0.remove(verb) } }
                }
                .pixelCard()
            }
            Menu {
                Button("Nothing, only show the buttons") { change(showing: right) { $0[keyPath: path].full = nil } }
                ForEach(side.actions, id: \.self) { verb in
                    Button(verb.look.title) { change(showing: right) { $0[keyPath: path].full = verb } }
                }
            } label: {
                HStack {
                    Text("Full swipe").foregroundStyle(Theme.text)
                    Spacer()
                    Text(side.full?.look.title ?? "Nothing").foregroundStyle(side.full == nil ? Theme.dim : Theme.text)
                    Image(systemName: "chevron.up.chevron.down").font(.system(size: 12, weight: .semibold)).foregroundStyle(Theme.dim)
                }
                .font(.system(size: 15, weight: .semibold))
                .pixelField(focused: false)
            }
            .accessibilityLabel("Full swipe")
            .accessibilityValue(side.full?.look.title ?? "Nothing")
            // Only true once it's chosen: the normal layout runs the button at
            // the edge, whichever that is on the card (SwipeLayout.shown).
            if side == kind.normal[keyPath: path] {
                note("Swiping all the way runs the button at the edge.")
            } else if let full = side.full {
                note("Swiping all the way runs \(full.look.title). On a card where that doesn't fit, it only shows the buttons.")
            }
        }
    }

    private func label(_ verb: SwipeVerb) -> some View {
        HStack(spacing: 12) {
            PixelGlyph(kind: verb.look.glyph)
            VStack(alignment: .leading, spacing: 2) {
                Text(verb.look.title).font(.system(size: 15, weight: .semibold))
                if let hint = verb.hint(on: kind) { Text(hint).font(.system(size: 12)).foregroundStyle(Theme.dim) }
            }
            Spacer(minLength: 4)
        }
        .accessibilityElement(children: .combine)
    }

    private func tool(_ glyph: PixelGlyph.Kind, _ name: String, color: Color = Theme.text, off: Bool = false, _ run: @escaping () -> Void) -> some View {
        Button(action: run) {
            PixelGlyph(kind: glyph, size: 18).foregroundStyle(off ? Theme.line : color).frame(width: 40, height: 44).contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(off)
        .accessibilityLabel(name)
    }

    // MARK: What's on neither side

    @ViewBuilder private var offSides: some View {
        let layout = layout
        let off = kind.verbs.filter { !layout.right.actions.contains($0) && !layout.left.actions.contains($0) }
        if !off.isEmpty {
            SectionTitle(text: "Not on a side")
            note(kind == .post ? "Posts show these as buttons on the card instead." : "Touch and hold a card for these instead.")
            ForEach(off, id: \.self) { verb in
                VStack(alignment: .leading, spacing: 10) {
                    label(verb)
                    HStack(spacing: 10) {
                        add(verb, "Swipe right", \.right)
                        add(verb, "Swipe left", \.left)
                    }
                }
                .pixelCard()
            }
            if [layout.right, layout.left].contains(where: { $0.actions.count >= SwipeSide.most }) {
                note("A side has room for \(SwipeSide.most) buttons. Take one off to add another.")
            }
        }
    }

    private func add(_ verb: SwipeVerb, _ title: String, _ path: WritableKeyPath<SwipeLayout, SwipeSide>) -> some View {
        Button { change(showing: path == \.right) { $0.add(verb, to: path) } } label: { Text(title).lineLimit(1).minimumScaleFactor(0.7) }
            .buttonStyle(PixelButtonStyle())
            .disabled(layout[keyPath: path].actions.count >= SwipeSide.most)
            .accessibilityLabel("Put \(verb.look.title) on \(title.lowercased())")
    }
}

// MARK: - Words and looks

private extension SwipeKind {
    var name: String {
        switch self {
        case .due: "Due"
        case .missing: "Missing"
        case .reminder: "Reminders"
        case .post: "Posts"
        }
    }

    var plural: String {
        switch self {
        case .due: "due work"
        case .missing: "missing work"
        case .reminder: "reminders"
        case .post: "posts"
        }
    }

    /// Which cards this is about.
    var covers: String {
        switch self {
        case .due: "For work that's due soon, coming up or not urgent."
        case .missing: "For missing work, hidden ones too."
        case .reminder: "For your own reminders."
        case .post: "For your classes' announcements."
        }
    }

    var sample: Assignment {
        switch self {
        case .due: Assignment(title: "Reading log", className: "English 11", service: .classroom, due: "No due date")
        case .missing: Assignment(title: "Essay outline", className: "English 11", service: .canvas, due: "2 days late", missing: true)
        case .reminder: Assignment(title: "Bring the permission slip", className: "Chemistry", service: nil, due: "Tomorrow")
        case .post: Assignment(title: "The quiz is moved to Friday", className: "Spanish II", service: .classroom, due: "")
        }
    }
}

private extension SwipeVerb {
    /// As on the real cards (Screens.swift, Announcements.swift).
    var look: (title: String, glyph: PixelGlyph.Kind, color: Color, ink: Color) {
        switch self {
        case .open: ("Open", .open, Theme.new, Theme.onnew)
        case .link: ("Link", .link, Theme.line, Theme.text)
        case .urgent: ("Not urgent", .snooze, Theme.line, Theme.text)
        case .hide: ("Hide", .hide, Theme.line, Theme.text)
        case .delete: ("Delete", .trash, Theme.hot, .white)
        case .done: ("Done", .check, Theme.new, Theme.onnew)
        case .edit: ("Edit", .edit, Theme.line, Theme.text)
        case .scan: ("Scan", .ai, Theme.line, Theme.text)
        }
    }

    /// When it's there, and what it turns into.
    func hint(on kind: SwipeKind) -> String? {
        switch self {
        case .open: kind == .post ? "In Classroom" : "In its app or website"
        case .link: "Unlink on linked work"
        case .urgent: "Only on work with no due date. Urgent once it's marked"
        case .hide: kind == .missing ? "Restore on hidden work" : nil
        case .delete: kind == .missing ? "Only on closed work. Always asks first" : "Always asks first"
        case .done, .edit: nil
        case .scan: "When your computer's AI reads posts"
        }
    }
}

// The sheets behind the swipe actions: adding or editing a reminder, and
// picking the assignment to link one with. Both go through the computer's
// write handles (/api/virtual/create, /edit, /api/link), the same ones its
// page's buttons use.

import SwiftUI

struct ReminderSheet: View {
    /// nil to add a new one.
    let existing: APIAssignment?
    let classes: [String]
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss

    @State private var title = ""
    @State private var className = ""
    @State private var hasDue = false
    @State private var due = Calendar.current.date(bySettingHour: 21, minute: 0, second: 0, of: .now.addingTimeInterval(86400)) ?? .now
    @State private var saving = false
    @FocusState private var titleFocused: Bool

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 10) {
                    PixelHeading("What")
                    TextField("Study for the quiz", text: $title)
                        .focused($titleFocused)
                        .submitLabel(.done)
                        .pixelField(focused: titleFocused)

                    PixelHeading("Class").padding(.top, 6)
                    Menu {
                        Button("No class") { className = "" }
                        ForEach(classes, id: \.self) { c in Button(c) { className = c } }
                    } label: {
                        HStack {
                            Text(className.isEmpty ? "No class" : className).foregroundStyle(className.isEmpty ? Theme.dim : Theme.text)
                            Spacer()
                            Image(systemName: "chevron.up.chevron.down").font(.system(size: 12, weight: .semibold)).foregroundStyle(Theme.dim)
                        }
                        .pixelField(focused: false)
                    }

                    Toggle("Due date", isOn: $hasDue.animation(.snappy))
                        .font(.system(size: 15, weight: .semibold))
                        .tint(Theme.new)
                        .pixelCard()
                        .padding(.top, 6)
                    if hasDue {
                        DatePicker("Due", selection: $due).font(.system(size: 15, weight: .semibold)).pixelCard()
                    }
                }
                .frame(maxWidth: 560)
                .padding(16)
                .frame(maxWidth: .infinity)
            }
            .background(Theme.bg)
            .navigationTitle(existing == nil ? "New reminder" : "Edit reminder")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button { dismiss() } label: { PixelGlyph(kind: .cancel, size: 18).foregroundStyle(Theme.hot) }.accessibilityLabel("Cancel")
                }
                ToolbarItem(placement: .confirmationAction) {
                    let empty = title.trimmingCharacters(in: .whitespaces).isEmpty
                    Button { Task { await save() } } label: {
                        // Grey while there's nothing to save: a disabled button's glyph otherwise vanishes.
                        if saving { PixelSpinner(size: 20) } else { PixelGlyph(kind: .save, size: 20).foregroundStyle(empty ? Theme.dim : Theme.new) }
                    }
                    .accessibilityLabel("Save")
                    .disabled(saving || empty)
                }
            }
        }
        .onAppear {
            guard let e = existing else { titleFocused = true; return }
            title = e.title ?? ""
            className = e.class ?? ""
            if let d = e.reminderDue.flatMap(ISO.date) { hasDue = true; due = d }
        }
    }

    private func save() async {
        saving = true
        defer { saving = false }
        // Every field each time, like the computer's own editor: an edit
        // replaces the class and due date, including with none.
        var body: [String: Any] = [
            "title": title.trimmingCharacters(in: .whitespaces),
            "class": className.isEmpty ? NSNull() : className,
            "due": hasDue ? due.ISO8601Format() : NSNull(),
        ]
        if let e = existing { body["id"] = e.id }
        if await store.act(existing == nil ? "/api/virtual/create" : "/api/virtual/edit", body) { dismiss() }
    }
}

/// Link: pick the other part from the same class, like the page's "Link"
/// does. The one swiped on leads.
struct LinkSheet: View {
    let item: APIAssignment
    let candidates: [APIAssignment]
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var working: String?

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 8) {
                    Text("Pick the assignment to link with “\(item.title ?? "")”, from the same class.")
                        .font(.system(size: 13)).foregroundStyle(Theme.dim)
                    if candidates.isEmpty {
                        EmptyCard(text: "No other assignments in this class. Classes from different platforms can be linked on your computer, in Settings → Classes.")
                    }
                    ForEach(candidates) { c in
                        Button { Task { await link(c) } } label: {
                            HStack {
                                AssignmentRow(item: Assignment(c))
                                if working == c.id { PixelSpinner(size: 20) }
                            }
                        }
                        .buttonStyle(.plain)
                        .disabled(working != nil)
                    }
                }
                .frame(maxWidth: 560)
                .padding(16)
                .frame(maxWidth: .infinity)
            }
            .background(Theme.bg)
            .navigationTitle("Link")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button { dismiss() } label: { PixelGlyph(kind: .cancel, size: 18).foregroundStyle(Theme.hot) }.accessibilityLabel("Cancel")
                }
            }
        }
    }

    private func link(_ other: APIAssignment) async {
        working = other.id
        defer { working = nil }
        if await store.act("/api/link", ["ids": [item.id, other.id]]) { dismiss() }
    }
}

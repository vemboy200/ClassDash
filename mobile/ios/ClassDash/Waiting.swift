// What the screens show of the offline queue (OfflineQueue.swift): the mark on
// a card whose change is waiting, the "2 changes waiting" line under the sync
// line, and Settings → Changes waiting, where they can be cancelled.

import SwiftUI

/// On a card with a change the computer doesn't have yet.
struct PendingMark: View {
    var body: some View {
        HStack(spacing: 3) {
            PixelGlyph(kind: .wait, size: 12)
            Text("Pending").font(.system(size: 11, weight: .bold))
        }
        .foregroundStyle(Theme.text)
        .padding(.horizontal, 6)
        .padding(.vertical, 2)
        .pixelFrame(Corner.pill, fill: Theme.line)
        .fixedSize()
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Pending: waiting for your computer")
    }
}

/// "2 changes waiting", and any the computer didn't take. Opens the page below.
struct WaitingLine: View {
    @Environment(Store.self) private var store

    static func text(waiting: Int, dropped: Int) -> String {
        let changes = { (n: Int) in n == 1 ? "1 change" : "\(n) changes" }
        return [waiting > 0 ? "\(changes(waiting)) waiting" : nil, dropped > 0 ? "\(changes(dropped)) not applied" : nil]
            .compactMap { $0 }.joined(separator: " · ")
    }

    var body: some View {
        let waiting = store.queue.waiting.count, dropped = store.queue.dropped.count
        if !store.isDemo && waiting + dropped > 0 {
            NavigationLink { WaitingPage().pixelBack() } label: {
                HStack(spacing: 6) {
                    PixelGlyph(kind: .wait, size: 16)
                    Text(Self.text(waiting: waiting, dropped: dropped)).underline()
                }
                .foregroundStyle(dropped > 0 ? Theme.hot : Theme.text)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityHint("Shows them")
        }
    }
}

/// Settings → Changes waiting.
struct WaitingPage: View {
    @Environment(Store.self) private var store

    var body: some View {
        let queue = store.queue
        Page {
            if let e = queue.saveError { Text(e).font(.system(size: 13)).foregroundStyle(Theme.hot) }
            if !queue.dropped.isEmpty {
                SectionTitle(text: "Not applied", count: queue.dropped.count)
                ForEach(queue.dropped) { d in
                    card(d.title, d.what) { Text(d.why.prefix(1).uppercased() + d.why.dropFirst()).font(.system(size: 12)).foregroundStyle(Theme.hot) }
                }
                Button("OK, clear these") { withAnimation(.snappy) { queue.clearDropped() } }.buttonStyle(PixelButtonStyle())
            }
            SectionTitle(text: "Waiting", count: queue.waiting.count)
            if queue.waiting.isEmpty {
                EmptyCard(text: "Nothing is waiting. What you change with no signal is kept here until your computer can be reached.")
            } else {
                Text("Sent to your computer in this order, as soon as it can be reached.").font(.system(size: 12)).foregroundStyle(Theme.dim)
                ForEach(queue.waiting) { c in
                    HStack(spacing: 8) {
                        card(c.title, c.what) {
                            Text(c.at.formatted(.relative(presentation: .named))).font(.system(size: 12)).foregroundStyle(Theme.dim)
                        }
                        if queue.sending == c.id {
                            PixelSpinner(size: 20).frame(width: 44, height: 44)
                        } else {
                            Button { withAnimation(.snappy) { _ = queue.cancel(c.id) } } label: {
                                PixelGlyph(kind: .cancel, size: 18).foregroundStyle(Theme.hot).frame(width: 44, height: 44).contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                            .accessibilityLabel("Cancel \(c.what) for \(c.title)")
                        }
                    }
                }
                Button { Task { await store.sync() } } label: {
                    if store.syncing { PixelSpinner(size: 20) } else { Text("Try now") }
                }
                .buttonStyle(PixelButtonStyle(primary: true))
                .disabled(store.syncing)
                if let e = store.lastError { Text(e).font(.system(size: 13)).foregroundStyle(Theme.hot) }
            }
        }
        .navigationTitle("Changes waiting")
        .navigationBarTitleDisplayMode(.inline)
    }

    private func card(_ title: String, _ what: String, @ViewBuilder _ detail: () -> some View) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title).font(.system(size: 15, weight: .semibold)).lineLimit(1)
            Text(what).font(.system(size: 13)).lineLimit(1)
            detail()
        }
        .pixelCard()
    }
}

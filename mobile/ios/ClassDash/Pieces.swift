// Small pieces the screens share: the pixel icons, service logos, an
// assignment row, the grade bars.

import SwiftUI

/// One of ClassDash's 32x32 pixel icons at its own size, no smoothing, in the
/// current text colour (they're template images).
struct PixelIcon: View {
    let name: String
    var size: CGFloat = 32

    init(_ name: String, size: CGFloat = 32) {
        self.name = name
        self.size = size
    }

    var body: some View {
        Image(name)
            .renderingMode(.template)
            .interpolation(.none)
            .resizable()
            .frame(width: size, height: size)
            .accessibilityHidden(true)
    }
}

/// A service's own logo. Logos stay smooth: they're the services' art, not ours.
struct BrandIcon: View {
    let service: Service
    var size: CGFloat = 26

    var body: some View {
        Image("brand-" + service.rawValue)
            .resizable()
            .frame(width: size, height: size)
            .clipShape(RoundedRectangle(cornerRadius: size * 0.22))
            .accessibilityLabel(service.name)
    }
}

struct AssignmentRow: View {
    let item: Assignment

    var body: some View {
        HStack(spacing: 12) {
            if let service = item.service { BrandIcon(service: service) } else { PixelIcon("calendar", size: 26).foregroundStyle(Theme.dim) }
            VStack(alignment: .leading, spacing: 2) {
                Text(item.title).font(.system(size: 15, weight: .semibold)).lineLimit(1)
                Text(item.className).font(.system(size: 12)).foregroundStyle(Theme.dim)
            }
            Spacer(minLength: 8)
            Text(item.due)
                .font(.system(size: 12, weight: .semibold))
                .foregroundStyle(item.missing ? Theme.hot : Theme.dim)
        }
        .pixelCard(edge: item.missing ? Theme.hot : Theme.ink, fill: item.missing ? Theme.hotbg : Theme.card)
    }
}

/// A small count badge in a pixel pill.
struct CountBadge: View {
    let count: Int
    var lit = false

    var body: some View {
        Text("\(count)")
            .font(.system(size: 12, weight: .bold).monospacedDigit())
            .foregroundStyle(lit ? Theme.onnew : Theme.text)
            .padding(.horizontal, 7)
            .padding(.vertical, 2)
            .pixelFrame(Corner.pill, fill: lit ? Theme.new : Theme.line)
    }
}

/// The last six weeks as stepped bars, 2 points per step.
struct GradeBars: View {
    let weeks: [Int]

    var body: some View {
        HStack(alignment: .bottom, spacing: 2) {
            ForEach(weeks.indices, id: \.self) { i in
                Rectangle().fill(Theme.new).frame(width: 4, height: CGFloat(weeks[i]) * 2)
            }
        }
        .frame(height: 24, alignment: .bottom)
        .accessibilityHidden(true)
    }
}

/// A pixel progress bar: a stepped track with the accent filled to `value`.
struct PixelProgress: View {
    let value: Double

    var body: some View {
        GeometryReader { geo in
            ZStack(alignment: .leading) {
                Color.clear.pixelFrame(Corner.pill, fill: Theme.bg)
                Color.clear
                    .frame(width: max(12, geo.size.width * value))
                    .pixelFrame(Corner.pill, edge: Theme.new, fill: Theme.new)
            }
        }
        .frame(height: 14)
        .accessibilityValue("\(Int(value * 100)) percent")
    }
}

/// A heading above a group of cards, with an optional count.
struct SectionTitle: View {
    let text: String
    var count: Int? = nil

    var body: some View {
        HStack(spacing: 8) {
            Text(text).font(.system(size: 17, weight: .bold))
            if let count { CountBadge(count: count) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.top, 14)
        .padding(.bottom, 2)
    }
}

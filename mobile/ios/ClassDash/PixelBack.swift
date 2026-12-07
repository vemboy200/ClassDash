// The pixel Back chevron on pushed pages. The system draws its own Back in
// the iPhone Duo's side rail and ignores the bar's back indicator image, so
// pushed pages hide it and put this button where it goes.

import SwiftUI
import UIKit

struct PixelBack: ViewModifier {
    @Environment(\.dismiss) private var dismiss

    func body(content: Content) -> some View {
        content
            .navigationBarBackButtonHidden(true)
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Button { dismiss() } label: {
                        Image("back").renderingMode(.template).interpolation(.none)
                    }
                    .accessibilityLabel("Back")
                }
            }
            .background(SwipeBackOn())
    }
}

extension View {
    func pixelBack() -> some View { modifier(PixelBack()) }
}

/// Hiding the system Back also turns off swiping from the left edge to go
/// back. This finds the page's navigation controller and turns it on again.
private struct SwipeBackOn: UIViewControllerRepresentable {
    func makeUIViewController(context: Context) -> Finder { Finder() }
    func updateUIViewController(_ controller: Finder, context: Context) {}

    final class Finder: UIViewController, UIGestureRecognizerDelegate {
        override func viewDidAppear(_ animated: Bool) {
            super.viewDidAppear(animated)
            guard let nav = navigationController else { return }
            var swipes = [nav.interactivePopGestureRecognizer]
            // iOS 26 also lets you swipe back from anywhere on the page.
            if #available(iOS 26, *) { swipes.append(nav.interactiveContentPopGestureRecognizer) }
            for g in swipes {
                g?.isEnabled = true
                g?.delegate = self
            }
        }

        func gestureRecognizerShouldBegin(_ gestureRecognizer: UIGestureRecognizer) -> Bool {
            (navigationController?.viewControllers.count ?? 0) > 1
        }
    }
}

// The boot screen, the same as the computer apps' (assets/boot/boot.html)
// and copied from tireslop's: the Clottie logo, the brand ClassDash and
// tireslop sit under, shown for a moment as the app opens, the way a game
// shows its studio's logo first. Light or dark to match the phone. With
// Settings → Display → "Play the Clottie sound when it opens" on, the sound
// starts first and the logo fades in with it.

import AVFoundation
import SwiftUI

/// Whether the boot screen plays the Clottie sound. Off unless chosen, so it
/// never goes off somewhere quiet by surprise.
let bootSoundKey = "bootSound"

struct BootView: View {
    /// Called once the boot screen is done.
    let done: () -> Void

    @AppStorage(bootSoundKey) private var bootSound = false
    @State private var opacity = 0.0
    @State private var player: AVAudioPlayer?
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    /// The boot screen stays up at least this long, as on the computer.
    private static let shortest: Duration = .milliseconds(1500)

    var body: some View {
        Image("Clottie")
            .interpolation(.none) // pixel art: hard pixels, no smoothing
            .resizable()
            .frame(width: 256, height: 256)
            .opacity(opacity)
            .accessibilityLabel("Clottie")
            // Centred on the whole screen, not the part clear of the status
            // bar, which on some phones runs down one side.
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(Color("LaunchBackground"))
            .ignoresSafeArea()
            .task { await run() }
    }

    private func run() async {
        let started = ContinuousClock.now
        var soundLength: Duration = .zero
        if bootSound, let sound = startSound() {
            player = sound
            soundLength = .milliseconds(Int(sound.duration * 1000))
        }
        await fadeIn()
        // Done once it's been up long enough and the sound has finished.
        try? await Task.sleep(until: started + max(Self.shortest, soundLength), clock: .continuous)
        done()
    }

    /// The logo fades in in four steps rather than smoothly: sprites don't ease.
    private func fadeIn() async {
        if reduceMotion {
            opacity = 1
            return
        }
        for step in 1...4 {
            opacity = Double(step) / 4
            try? await Task.sleep(for: .milliseconds(100))
        }
    }

    /// Starts the sound, or gives nil if it can't be played.
    private func startSound() -> AVAudioPlayer? {
        guard let url = Bundle.main.url(forResource: "clottie", withExtension: "mp3") else { return nil }
        // Ambient: silent when the phone's ringer is switched off, and it
        // plays alongside any music rather than stopping it.
        try? AVAudioSession.sharedInstance().setCategory(.ambient)
        guard let player = try? AVAudioPlayer(contentsOf: url), player.play() else { return nil }
        return player
    }
}

/// The switch for the boot sound, in Settings → Display.
struct BootSoundToggle: View {
    @AppStorage(bootSoundKey) private var bootSound = false

    var body: some View {
        Toggle(isOn: $bootSound) {
            VStack(alignment: .leading, spacing: 2) {
                Text("Play the Clottie sound when it opens").font(.system(size: 15, weight: .semibold))
                Text("Stays quiet when the \(deviceWord) is on silent.").font(.system(size: 13)).foregroundStyle(Theme.dim)
            }
        }
        .tint(Theme.new)
        .pixelCard()
    }
}

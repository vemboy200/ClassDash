# Troubleshooting

**macOS says the app is "damaged" or from an "unidentified developer."** That's a version from before v3, which wasn't notarized by Apple: see [Download and install](getting-started.md#1-download-and-install) for the right-click → Open workaround, or download the latest version, which opens normally. Coming from v2.8.0 or older, see [Upgrading](getting-started.md#upgrading-from-v280-or-older) for the few things to do once.

**Windows says "Windows protected your PC."** Expected: the Windows build isn't code-signed (no paid signing certificate). Click **More info** → **Run anyway**.

**Notifications never show up.** On macOS, this almost always means the manual System Settings grant hasn't been done — macOS doesn't prompt for it on its own. **On Windows, this is currently expected, not a bug to chase**: desktop notifications (new assignments, a "you got signed out, sign in again" alert) haven't been built for Windows yet — the app still works and collects normally, there's just nothing that pops up to tell you about it. Check the page itself, or the status cloud at the bottom of the sidebar, instead.

**A check slows the computer down.** It opens a browser tab for several classes at once. Settings → Checking → **Light checks** reads one or two at a time instead: slower, with less memory used.

**A check keeps failing and you want to see why.** Turn on Settings → Checking → **Show the browser during checks**, run one, and watch the window. Turn it off again after.

**A full check or a save is stuck / did nothing (macOS).** The first one after install may be waiting on the App Management permission prompt — check System Settings → Privacy & Security.

**ClassDash hasn't checked in a while.** Look under the check buttons in the sidebar, or click the status cloud. If it says **Automatic checks paused** or **Quiet hours**, that's on purpose, and it says until when. **Resume** ends a pause; quiet hours are in **Settings → Checking**. A pause you didn't start probably came from an automation, such as one in Home Assistant, and it ends by itself within 24 hours. Quick check and Full check work the whole time. If it says neither, check that ClassDash is open, that the times in Settings → Checking aren't 0, and, on a laptop, that it's plugged in (**Only while charging**).

**On Windows, Settings → API says the server isn't running** — most likely after reinstalling the app or letting it self-update. Reopening ClassDash starts it again, and so does the next check.

**A site from your school's link hub doesn't work in a workspace web pane.** A known limitation for now: a few sites, such as ExploreLearning, don't finish signing in through a link hub in a web pane, though most do. Use your usual browser for those sites. If the site shows the same error there too, the problem is with the site or your school's setup, not ClassDash.

**Something in the code itself is misbehaving**, or you want to understand *why* something works the way it does — that detail lives in [CONTRIBUTING.md](../CONTRIBUTING.md), not here.

# Getting started

One thing goes on your computer: the **ClassDash app**. The first time you open it, it sets up its own **project folder** (does the actual work — reading your assignments, writing the summary page) for you — picking a browser, signing you in, all of it — no Terminal required.

## Will it work for me?

ClassDash needs a computer of your own. The rest depends on what you have (or [take the quiz](https://class.clottie.com/#quiz)):

| You have | What you get |
|---|---|
| Only a phone | Nothing real yet. The iPhone app has a sample mode with made-up schoolwork. |
| Only a school computer, with or without a phone | The same. School computers usually don't let you install apps. |
| Your own computer that's on when you use it | Everything on that computer. It checks while it's awake. |
| That, and an iPhone or iPad | The same in the [companion app](iphone.md), which shows what was found last while the computer is asleep or off. |
| Your own computer that stays on | It checks all day by itself, so everything stays up to date while you're at school. |

- **Android:** there's no app yet, but ClassDash opens in the phone's browser on your home Wi-Fi.
- **Linux:** there's no app, but it runs as a [server](server.md) you set up from the terminal.
- **Phones banned during the day:** you'd check it before and after school.
- **Away from home:** your computer needs an address that works from anywhere. See [Away from home](iphone.md#away-from-home).
- **Your school's sites:** it reads Google Classroom, Canvas, Edpuzzle and Aequitas Q. See [Services](services.md).

## 1. Download and install

Go to the [Releases page](https://github.com/vemboy200/ClassDash/releases) and grab the build for your platform:

**Requirements:** a Mac with Apple Silicon (M1 or newer) on macOS 13 or later, or a 64-bit PC on Windows 10 or 11. Nothing else to install first: both apps bring everything they need. Intel Macs aren't supported. ClassDash is tested on macOS 27 and Windows 11; older versions down to these should work but aren't tested. macOS 13 is the floor because the browser ClassDash checks with (Brave or Chrome) needs it.

**macOS** — download the `.dmg`, open it, and drag **ClassDash** into your **Applications** folder, same as installing any other Mac app.

The Mac app is signed and notarized by Apple (from v3), so it opens like any other downloaded app: macOS only asks once whether you want to open something downloaded from the internet. Versions before v3 weren't, and macOS blocks those at first: right-click (Control-click) the app → **Open** → **Open** again, or **System Settings → Privacy & Security** → **Open Anyway**.

**Windows** — download the `.exe` and run it. It's a real installer (not one-click). It asks whether to install **only for you** (the default, no admin rights needed, goes in your own `AppData\Local\Programs`) or **for all users** (goes in `Program Files` and asks for admin rights), then where to install. The last page has a **Delete this installer** checkbox, on by default, that removes the downloaded `.exe` once the installer closes.

> [!WARNING]
> **Windows builds aren't code-signed** (that needs a separate paid certificate). SmartScreen will say "Windows protected your PC." Click **More info**, then **Run anyway**. It's a one-time thing, not a sign anything's actually wrong.

**Building either one yourself** is the other option, if you'd rather not run a downloaded binary or want to modify the code — see [CONTRIBUTING.md](../CONTRIBUTING.md#building-from-source).

**On Linux**, or on a computer that should just run ClassDash for your other devices, there's no app: ClassDash runs as a server you set up from the terminal, and you open it in a browser. See [Running it as a server](server.md).

## 2. Launch it — first run sets everything up

Open **ClassDash**. If it doesn't already know about a project folder, it asks: **set up a new one, or point it at an existing one** — pick the first option for an actual first run. From there it walks you through the rest itself:

- creates the project folder wherever you choose
- offers to install **Brave** (recommended — more privacy-focused, and this installs a separate, isolated copy just for ClassDash, never touching your everyday browser) or lets you use Chrome instead, or pick a different browser by hand
- opens Settings so you can fill in your school email and (if your school uses it) your Canvas address — everything else has a default and can stay as-is
- offers to sign you in — a real browser window opens and you log in by hand, the same as logging into any site. That session is saved and lasts for weeks; when it eventually expires, ClassDash tells you with a notification instead of silently showing stale data (macOS only for now — see [Troubleshooting](troubleshooting.md))

Skipped a step, or want to redo one later — a different browser, signing in again? Both are still reachable any time afterward, not just during that first run: **Choose Browser…** in **Settings → Services → Setup**, and a **Sign In…** for each sign-in in **Settings → Sign-ins**. **Settings → System → Browser path** lets you pick any browser app directly, with a file picker instead of typing a path.

**On macOS specifically**, two permissions still need granting, both in **System Settings → Privacy & Security**:

- **App Management / Data Access** — needed to actually read Classroom and Canvas. macOS will prompt for this the first time it's needed.
- **Notifications** — go to **System Settings → Notifications → ClassDash → Allow Notifications** yourself. macOS does *not* prompt for this one on its own; without doing it manually, notifications will just silently never arrive.

Windows doesn't have an equivalent permission step — nothing extra to grant there.

## 3. Keep it running automatically

ClassDash checks on its own schedule (Settings → Checking): **quick checks** (Classroom and Canvas, no window) while someone's at the computer, and **full checks** (Edpuzzle too, in a browser window) only while the screen is off, so a window never pops up while you're using it. Right now, it does this only while it's open. To have it open itself after a restart, turn on **Open at login** in Settings → Checking (off unless you turn it on). On Windows it then starts minimized when you sign in; on a Mac it needs macOS 13 or later. Either way, opening the app also starts the home API again if it's switched on, so Home Assistant reconnects without waiting for a check.

**To stop it for a while**, there are two ways, and Quick check and Full check still work during both:

- **Quiet hours** (Settings → Checking, off unless you turn them on): the same hours every day with no automatic checks, 11:00 PM to 6:00 AM unless you change them. They go by the computer's own clock, can go past midnight, and setting both to the same time means none. The digest is sent by a check, so a digest hour inside quiet hours is skipped.
- **Pause** (Settings → Checking, or click the status cloud): 1, 3, 8 or 24 hours. It always ends by itself, even if ClassDash restarts, and **Resume** ends it early. Home Assistant can do it too: see [Pausing automatic checks](api.md#pausing-automatic-checks).

When either one ends, one check runs instead of waiting for the next one (unless something was checked in the last 10 minutes, or automatic checks are off or waiting for the charger).

**On macOS**, the alternative is `launchd` (the built-in scheduler) to run a check periodically even while the app's closed. There's no ready-made schedule file in this repo — it needs your own computer's absolute file paths baked in, so this part's covered in [CONTRIBUTING.md](../CONTRIBUTING.md) rather than here.

**On Windows**, there's no scheduler for when the app is closed yet: Open at login plus leaving it open is the way for now.

Either way, opening the app and clicking the reload button (or holding it down for a full check) works fine on its own in the meantime.

### Checks that use less of the computer

Three more switches in Settings → Checking, all off unless you change them:

- **Light checks** reads one or two classes at a time instead of all of them at once. Fewer browser tabs are open, so a check needs less memory but takes longer. Meant for a weak laptop or a NAS.
- **Browser window only for Edpuzzle**: a full check normally reads everything in the window Edpuzzle needs. With this on, everything else is read in a hidden browser first, and then a window opens for Edpuzzle alone. If that window can't open, only Edpuzzle isn't updated.
- **Show the browser during checks** puts the browser on your screen for every check, quick ones too, to see what a check does or what's going wrong. Closing it cuts the check short. It needs a screen, so leave it off on a NAS.

## Doing it by hand

Prefer Terminal, or want to modify the code? The manual path still works (on Linux, [Running it as a server](server.md) has the whole setup):

**Requirements:** [Node.js](https://nodejs.org) 18 or newer.

```bash
git clone https://github.com/vemboy200/ClassDash.git
cd ClassDash
npm install
npm run setup-browser
cp src/settings.example.json settings.json    # then edit it
npm run login
```

(No `git`? Download the ZIP from the green "Code" button on [the GitHub page](https://github.com/vemboy200/ClassDash) instead, unzip it, and `cd` into that folder.)

`setup-browser` only works on macOS — checks whether Google Chrome is already installed (if so, nothing else happens, since Chrome already works safely for this), and only downloads its own isolated copy of Brave if Chrome's missing. On Windows, install Chrome yourself first, or fill in `browserPath` in `settings.json` by hand. On Linux, install Chrome or Brave yourself: ClassDash finds either one.


## Staying up to date

ClassDash checks for a new release once a day and, when there is one, lists it at the top of **Settings** (the sidebar's Settings shows a count), with the release notes and **Install**; **Check for Updates…** in the menu bar checks now, shows a progress bar while the update downloads, and asks to install it as soon as it's done. Updating also refreshes your project folder's scripts, never your settings or data.

### Upgrading from v2.8.0 or older

From v3, the Mac app is signed and notarized by Apple. Earlier versions weren't, so macOS sees v3 as signed differently from the copy you had, and a few things need doing once:

- **macOS may ask for its permissions again.** It ties Privacy & Security permissions to how an app is signed, so App Management / Data Access, which you gave the older version, may be asked for again. Allow it as before. If notifications stop arriving, check **System Settings → Notifications → ClassDash**.
- **Sign in to your school sites once more (Mac).** ClassDash's browser now keeps its sign-ins encrypted with your own keychain, and the ones saved before can't be read that way. **Settings → Sign-ins** has a **Sign In…** for each.
- **If Claude (Claude Code) read your announcements,** pick another AI under **Read by** in **Settings → AI** → **Announcements**. Claude through Claude Code is now for chats only (the Anthropic API with a key still works).

Things that move over by themselves, with nothing to do: your Canvas token, AI keys, the API access key and (on Windows) the Q password go into the keychain or Windows' own encryption; Home Assistant and anything else using the API keep working (if the Home API was on the network, **Allow LAN access** is already on); your project folder and settings stay as they are.

And two things that work differently: closing the window leaves ClassDash running in the menu bar (Mac) or tray (Windows), so use **Quit ClassDash** there to stop it; and Cmd/Ctrl + R in the app is now **Quick check**. The [changelog](../CHANGELOG.md) has everything that's new.

Next: [Using the dashboard](dashboard.md).

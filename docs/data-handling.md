# Your data and how ClassDash gets it

ClassDash handles school accounts, grades and class information, so you should know exactly where that goes. The short version: everything stays on your own computer, ClassDash has no server or account of its own, and the developer never sees your data. ClassDash is open source (AGPL-3.0), so anyone can check every claim on this page against the code.

## ClassDash is unofficial

ClassDash isn't made, approved or supported by Google, Instructure (Canvas), Aequitas or Edpuzzle, or by your school. Here's how it reads each one:

- **Canvas** can use its official API with an access token you create yourself in Canvas. It can also read Canvas through your school sign-in, the same way as the services below. If you turn on **Renew the token by itself**, ClassDash also makes new access tokens in your Canvas account and deletes the ones it made. That's the only thing it ever changes there.
- **Google Classroom, Edpuzzle and Aequitas Q** are read without an official API (Classroom has one, but schools can block it for students, so ClassDash doesn't use it; for Classroom it makes the same data calls the Classroom website makes), so it reads the same pages you see when you're signed in, in a browser on your computer. It only reads. It never turns in, changes or deletes anything.

What that means for you:

- **It can break.** When a site changes its pages, ClassDash may stop reading it until it's updated. The status on the dashboard tells you when a service couldn't be read, instead of showing old data as new.
- **Your school's rules still apply.** Some schools or districts have rules about automated access to their systems. If you're unsure, ask. ClassDash only reads your own account, on a schedule you control, but it can't decide for you whether that's allowed where you are.

This is the same approach many Home Assistant integrations take for devices without an official API: read what's already yours, and say openly that it's unofficial.

## What's stored, and where

Everything lives in the ClassDash folder you picked on first run, plus the macOS keychain.

| What | Where | Notes |
|---|---|---|
| Your school sign-ins (Google, Edpuzzle, Canvas through your school) | `browser-profile` in the ClassDash folder | A browser profile holding the sign-in cookies, encrypted the way a normal browser does: with a key in your keychain on a Mac. ClassDash never sees or stores your Google password: you type it into Google's own page. |
| Aequitas Q password | macOS: your login keychain (item "ClassDash Q grades"). Windows: `grades-secret.dat`, encrypted with Windows' own per-user encryption | Never written to settings, logs or the page. It goes to the keychain or Windows' encryption through standard input, so it never shows up in a process list. |
| Canvas access token, AI API keys, the Home API access key, the app's own sign-in key | macOS: your login keychain (item "ClassDash secrets"). Windows: `secrets.dat`, encrypted with Windows' own per-user encryption | Not in `settings.json`, which only notes which ones are saved. A copy of the ClassDash folder doesn't include them in a readable form. |
| Assignments, announcements, grades, grade history, classes | JSON files in the ClassDash folder | Only what ClassDash read from your accounts. |
| Your focus timer: its lengths, and the total time focused on each assignment you picked | `workspace/timer.json` in the ClassDash folder | Only totals, with no record of which days or when. It isn't copied to your other computers. Deleting the file starts it over. |
| Home API certificate | `api-cert.pem` (public); its private key in your login keychain (item "ClassDash secrets", account "api-tls-key") or, on Windows, `api-tls-key.dat`, encrypted like the others | The certificate is what other devices check this computer by, so it isn't secret. |
| Your flashcards, and when each one comes back | `workspace/flashcards.json` in the ClassDash folder | Not copied to your other computers or the phone app. Text you ask the AI to draft cards from goes to the AI you picked; the drafts aren't kept unless you save them. |

## Where ClassDash connects

ClassDash only connects to:

- **Your school services**, the ones you turned on, to read your schoolwork. With **Check as soon as Classroom has something new** on (off by default), that includes Google's push service, the one the Classroom website uses: ClassDash keeps a copy of your Google sign-in cookies in memory to stay connected, and never saves that copy or sends it to anyone but Google.
- **GitHub**, to check for and download ClassDash updates. This sends no personal data, only a normal request for the latest release.
- **An AI provider, only if you pick one.** See below.
- **Calendar feeds**, only addresses you add yourself.
- **Your own other computers**, only if you pair them. See below.
- **Websites you open yourself** in the workspace's web panes, the same as any browser.

There's no analytics, tracking or crash reporting. Diagnostics forwarding exists for testing, but it's off unless you enter another computer's address yourself, and it only sends to that computer.

## AI

ClassDash has no AI of its own, and nothing AI-related is on until you pick a provider.

- **Local AIs** (LM Studio, Ollama, Foundry Local, Apple Intelligence) run on your own computer. Your class text doesn't leave it.
- **Cloud AIs** (OpenAI, Anthropic, Google, Codex, Claude Code) receive the text you send them, under their own privacy policies. Before one works, ClassDash makes you tick a box that names the provider, its age rule, and that class text goes to it.
- **Grades are a separate choice.** A cloud AI only gets your grades and teacher comments if you also tick that provider in the Grades center. Agreeing for announcements doesn't cover grades.
- **Other AI apps** can only use ClassDash's tools if you turn that on in Settings, with grades as a separate switch again.

More in [Using AI with ClassDash](ai-use.md).

## Other computers and the Home API

- **The Home API** (used by the Home Assistant integration and your other computers) only listens on this computer until you turn on network access. When it's on, every request needs your API token, over HTTPS.
- **Pairing** lets another computer of yours show this one's dashboard and change its shared settings. Your sign-ins, the Canvas token and your Q username and password stay on the computer that does the checking. They're never sent to a paired computer.

## The iPhone and iPad app

The [phone app](iphone.md) (ClassDash Companion) shows what ClassDash on your computer found. It never signs in to your school sites itself, and your sign-ins, the Canvas token, your Q username and password and the access key never reach it.

| What | Where on the phone | Notes |
|---|---|---|
| The phone's own key for your computer | The phone's keychain (item "ClassDash pairing") | Made when you pair, kept to this phone (it doesn't move to a new one). Remove it with **Forget this computer**, or cut it off on the computer under Settings → API → Devices. |
| Your computer's name, home and away addresses, and its certificate's fingerprint | The app's settings | The fingerprint is how the phone knows it's talking to your computer and nothing else. |
| The last copy of your schoolwork (what's due, reminders, grades, schedule, calendar) | The app's own storage | So it opens offline. **Forget this computer** deletes it. |
| Changes you made while your computer couldn't be reached | The app's own storage | Each is removed once it's sent or you cancel it. **Forget this computer** deletes them. |
| With the Apple Watch app: a smaller copy (what's due, grades, today's and the next school day's classes) | The watch app's own storage | Sent from the phone by Apple's WatchConnectivity, not through ClassDash's push relay. The watch never connects to your computer. **Forget this computer** on the phone deletes it, the next time the two connect. |
| With notifications on: the key they're sealed with | The phone's keychain (item "ClassDash notifications"), shared with the app's notification extension | Made by the phone, kept to this phone. **Forget this computer** deletes it. |

It connects only to your computer: over your Wi-Fi at home (finding it with Bonjour, which is why iOS asks to find devices on your local network), and through the away-from-home address if you add one. There's no analytics, tracking or advertising in the app.

**With Reminders or Calendar on** (Settings → Reminders and Calendar in the app, both off until you turn them on), the phone writes your open work (title, class, platform, due date and link) to a ClassDash list in Apple's Reminders, and your classes, A/B days and days off to a ClassDash calendar in Apple's Calendar. Never grades. From there they're Apple's to handle: with iCloud on, Apple syncs them to your other devices through your iCloud, and anyone you share that list or calendar with can see what's in it, as can other apps you've let into your reminders or calendars. iOS only offers this as full access, or for Calendar as an "add only" that can't update anything, so ClassDash could read all of them. It reads the lists or calendars called ClassDash, and looks through the others only for its own mark, when you turn a switch on or its own is missing. It never changes anything it didn't add, and nothing from your reminders or calendars is sent anywhere, except that ticking off one of your own ClassDash reminders tells your computer it's done.

**With notifications on,** your computer keeps the phone's push token (Apple's address for the app on your phone) and the sealing key, with the phone's entry in `device-keys.json`; removing the phone removes them. Each notification is sealed on your computer (AES-256-GCM) and sent to ClassDash's push relay, which Clottie runs, and on to Apple's push service, which delivers it. The relay and Apple get the push token and the sealed notification, never the key, so they can't read what it says. The relay ([its code](../relay/push-relay.js) is in this repository) doesn't log or keep tokens, addresses or notifications. To stop floods it counts how many went to each token this hour, in memory only.

**With the Live Activity starting on its own,** your computer keeps the phone's Live Activity tokens (one to start it, one for the running one) and its settings with the phone's entry, the same way. Its pushes go through the relay and Apple unsealed, since iOS hands them straight to the Live Activity, so they carry only period numbers and bell times: never class names or work. The relay builds Apple's message from those numbers itself and keeps nothing about them, counting them with the notifications below.

It also keeps **anonymous, aggregated statistics:** how many notifications went through each day and how each ended (sent, the phone is gone, over a rate limit, refused, failed); how many bytes were sent (sealed, so only roughly how long the text was); how many went to Apple's test service (builds from Xcode) or the real one (TestFlight, the App Store); and how many different phones got one that day. That's only totals per day for everyone together, kept for 90 days, with nothing about which phone, computer or person they were for. Phones are counted by hashing each push token with a key the relay makes when it starts and never saves, in memory only, emptied each day. Only Clottie can see them, from the relay's own network. Your computer's address is seen by the relay, as by any site it connects to. With notifications off, nothing is sent to the relay.

The beta comes through Apple's TestFlight. TestFlight's crash reports, and feedback and screenshots you choose to send from it, go to Clottie through Apple, under Apple's TestFlight terms.

## Limits, honestly

- **Your sign-ins are as safe as your normal browser's, no more.** On a Mac, the browser ClassDash uses encrypts its saved sign-ins with a key in your keychain, so a copy of `browser-profile` is no use on another computer or account. On Windows, browsers encrypt them with Windows' own per-user encryption; that's expected to hold for ClassDash's browser too, but hasn't been confirmed. Either way, anyone who can use your computer account could open your school accounts, the same as with any browser. Lock your computer.
- **Mind where the ClassDash folder lives.** Unlike your normal browser's profile, ClassDash's sits inside the folder you picked on first run. If that folder is in a synced place (Documents or Desktop with iCloud Drive on, OneDrive, Dropbox, Google Drive), your sign-ins and schoolwork get copied to that service too. A folder that isn't synced keeps everything on this computer only.
- **Saved keys are locked to your account, not to ClassDash.** The keychain and Windows' encryption keep the Canvas token, AI keys and Q password unreadable to other accounts and to anyone with a copy of the folder. A program already running as you can still ask for them, the same way ClassDash does. Older versions kept the token and AI keys as plain text in `settings.json`; the first time a newer version starts, it moves them out.
- **Cloud AIs follow their own rules.** Once you send something to OpenAI, Anthropic or Google, their privacy policy applies, not ClassDash's.

## Removing your data

1. Quit ClassDash.
2. Delete the ClassDash folder you picked on first run. That removes the sign-ins, the downloaded schoolwork and the settings.
3. On a Mac, open Keychain Access and delete the "ClassDash secrets" items (there can be two) and "ClassDash Q grades", if they're there. On Windows, the saved keys are files in the ClassDash folder, so step 2 already removed them.
4. To cut off ClassDash's access completely, also sign out of other sessions in your Google account, and delete the access token in Canvas under Account → Settings, if you made one, along with any called **ClassDash (renews itself)**.

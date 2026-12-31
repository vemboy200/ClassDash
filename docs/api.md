# API

ClassDash runs a small HTTPS server on your own computer, so the data can go somewhere else, like a Home Assistant dashboard or a browser, and so you can hide an assignment or start a check from somewhere other than this window. Settings → API shows whether it's running, an **Allow LAN access** switch (see below), an **access key** (masked, with Copy and Roll buttons — Roll generates a brand new one and immediately cuts off the old one, for if a key ever leaks), and a **certificate fingerprint**, the last two both needed to configure whatever's going to read from it.

The server runs as long as ClassDash does, including with its window closed: ClassDash then stays in the menu bar (Mac) or the tray (Windows), whose icon says whether the server is running. **Quit ClassDash** there stops it. Only **this computer can reach it** until you turn on **Allow LAN access**. Turn it on for anything on another device, like Home Assistant or a phone. It's still encrypted and needs the access key, but a laptop goes to school and public Wi-Fi too, so only turn it on if you trust the networks it joins. If you had the Home API on and on the network before v3, LAN access is already on.

Most of it is read-only — the same data this window shows, grades included: each class in `/api/classes` carries the grade it goes by, so Home Assistant can show and graph it, and `/api/grades` has every place's. A few handles change something instead: hiding or un-hiding an assignment, marking one not urgent and back, changing a display setting, starting a check (a quick one or a full one), stopping one that's running, or pausing the automatic ones. Every one of those needs `POST` instead of a plain request, and does exactly what the matching button on this page does — nothing a client with the access key couldn't already do by hand from here. The full list of handles, and what to send each one, is in [CONTRIBUTING.md](../CONTRIBUTING.md#api--technical-detail).

With **Allow LAN access** on, ClassDash also announces itself on your home network (mDNS, the same thing printers and AirPlay speakers use), as "ClassDash on" your computer's name. Home Assistant can find it that way without you typing an address, and follow it when your computer's address changes. You still check the fingerprint and paste the access key yourself. The announcement holds the port, the certificate fingerprint and whether this computer is a sync master, a follower or neither, never the access key. It reaches Home Assistant when Home Assistant is on the same network (Home Assistant OS, or Docker with host networking); otherwise, type the address as before. A VPN on the computer running ClassDash, like Cloudflare WARP, can keep the announcement from reaching the network while it's on.

## Link suggestions

Every assignment (in `/api/due-soon`, `/api/ahead`, `/api/overdue`, `/api/assignments`, `/api/assignment` and the others that list them) has a `linkSuggestion`: `null`, or the assignment on another platform that looks like the same work, as `{"id", "title", "platform", "link"}`. Both of the pair have it, each naming the other. It's only a suggestion, so ask before acting on it:

- **They are the same:** `POST /api/link` with `{"ids": ["<this one>", "<the other>"]}`, the same as linking by hand. The first one leads.
- **They aren't:** `POST /api/action` with `{"action": "dismissLinkSuggestion", "arg": "<this one>,<the other>"}`. That pair is never suggested again. Undoing a link with `POST /api/unlink` does the same for its assignments.

It's always `null` for reminders, for hidden, turned-in, removed or already linked work, and while Settings → Classes → **Suggest links between assignments** is off (`assignmentLinkSuggestions` in `POST /api/settings`).

## AI scans of announcements

Each announcement in `/api/announcements` has `platform` (`Classroom` or `Canvas`) and `scanning`: `true` while the AI is reading it for homework, whoever started that (the page, the iPhone app, or ClassDash itself after a check), and `false` otherwise, including when a scan failed or died partway. `/api/stream` sends an `update` when it starts and ends. Older versions of ClassDash don't send the field.

`POST /api/action` with `{"action": "aiScan", "arg": "<base64url of a JSON list of ids>"}` starts one, and answers when it's done. Asking for one that's already being read doesn't read it twice: you get that scan's answer, or `{"ok": false, "busy": true, "why": "..."}` when it's running outside the server (the scan after a check).

## ClassDash in a browser

The API also serves the ClassDash page itself, so you can open it in a browser instead of the app: on the same computer at `https://127.0.0.1:8734`, or from another device on your network at `https://` your computer's address `:8734` with **Allow LAN access** on (typing `http://` by mistake sends you to `https://`, and nothing is served over plain http). The first time, the browser warns that the certificate isn't trusted, because it's ClassDash's own (check that the fingerprint matches the one in Settings → API). Then sign in once, and the browser remembers it: either with a **pairing code** (see below), or by pasting the access key. Rolling the access key signs out every browser that used it.

The app's own window shows ClassDash from this same server: it signs itself in with a key of its own (not the access key, and never shown), so rolling the access key signs out browsers and other devices but not the app.

If the page can't reach the server (it stopped, or the connection is weak), a bar across the top says so and it keeps trying; in the app, the server is started again by itself. When the app's window opens and the server isn't answering yet, it shows a loading wheel; if the server still can't be reached after a few seconds, the window shows the last saved copy of the page, with a bar saying so, and switches to the live page as soon as the server is back.

To other devices, the server compresses the page, its files and API answers when the client asks for gzip (browsers do this by themselves), which takes the page from about 1 MB to about 170 KB. A browser's `/api/stream` is compressed too, but a program reading it with an `Authorization` header always gets it plain. Nothing is compressed for clients on the same computer.

Each page has its own address: `/dashboard`, `/workspace`, `/grades`, `/settings`, a section like `/settings/api`, and a service's page like `/settings/services/canvas`.

Other devices also get the page's styling and main script as separate files a browser can keep, named after what's in them. Adding `?whole=1` to the address gets the whole page as one file instead.

The page itself no longer carries your schoolwork: the server sends it without its cards, and it gets them from `/api/dashboard` (`{rev, shell, view}`). A browser asks whether the page has changed before downloading it again, and it usually hasn't. After that, `/api/stream?view=dashboard` sends only what changed, as `dash` events, and only the cards that changed are redrawn, so nothing has to reload after a check. Programs like Home Assistant keep the plain `/api/stream` as it was. The phone app opens `/api/stream?view=changes`, which sends `hello` when it connects, then only `changed` (no data) whenever the snapshot would have (except for each step of a running check: it hears when one starts and ends), plus the 20-second `ping`; the phone then reads the handles it shows. The file on disk that the apps fall back on when the server can't be reached still has everything in it.

A program that adds reminders with `POST /api/virtual/create` can send a `requestId` of its own making (8 to 64 letters, digits or dashes) next to `title`, `class` and `due`. If the answer gets lost and it asks again with the same `requestId` within 60 days, no second reminder is made: the answer has `"repeated": true` and the first one's `entry`, or `"entry": null` if that reminder is gone since. The iPhone app uses this for reminders made with no signal. Without a `requestId`, every request makes a reminder, as before.

## Pairing a device

Rather than copying the long access key to every phone and laptop, each device can get a key of its own. In the app, **Settings → API → Pair a Device** shows a short code like `K7M-4QX`. Type it on ClassDash's sign-in page on the other device, and that browser is signed in with its own key. It shows up under **Devices** in Settings → API, named after it ("Safari on iPhone"), with when it was paired and last used.

- A code works **once**, for **10 minutes**, and stops working after 5 wrong tries. By itself it can't read anything; all it can do is become a key.
- **Remove** a device in Settings → API, and it's signed out on its next request, without touching anything else. Signing out on a paired browser removes its key too.
- A paired device **never sees the access key**: it's taken out of the page it gets, so a removed device can't keep access with a copy.
- Rolling the access key doesn't sign paired devices out. The access key itself keeps working as before, so Home Assistant needs no changes.
- Pairing a device and removing one only work in the app on the computer running the server, like LAN access and rolling the key. A [server without the app](server.md) does both from its terminal: `npm run pair` and `npm run devices`.

A program can pair too: `POST /api/pair` with `{"code": "K7M-4QX", "name": "My script"}`, no key needed, answers `{"key", "id", "name", "fingerprint"}`. Use the key as the bearer token from then on, and check that the fingerprint matches the certificate you were just shown before trusting it.

A wrong code or key from another device counts toward a limit of 10 a minute per address, after which `/login` and `/api/pair` answer 429 with `Retry-After`.

## Notifications on a paired phone

A paired phone turns its notifications on with `POST /api/push` and `{"token": "<hex push token>", "key": "<32 bytes, base64>", "sandbox": false, "kinds": ["new", "due", "grades"]}`, and off with `{"off": true}`; `GET /api/push` answers `{"on", "kinds"}`. Only a paired device's own key can do this (403 for the access key), and it's kept with that device, so removing the device ends it. Settings → API's device list says which devices have notifications on, never their token or key.

A paired iPhone's Live Activity (`src/69-live-activity.js`) works the same way: `POST /api/live` with any of `{"startToken": "<hex push-to-start token>", "activity": {"date": "YYYY-MM-DD", "token": "<hex>"}, "sandbox": false, "auto": true, "lead": 30, "minutesOnly": true, "branded": false}`, or `{"off": true}`; `GET /api/live` answers `{"on", "auto", "lead", "startToken", "running"}` (whether there's a start token, never the token). Every 20 seconds the computer starts it `lead` minutes before the first class with bell times (when `auto`), updates it at each bell and ends it after the last class, through the relay's `/v1/live` with only period numbers and Unix-second times.

When a check shows a notification on the computer, the same title, subtitle and text go to each phone that wants that kind, sealed with its key (AES-256-GCM: 12-byte nonce, ciphertext, 16-byte tag, base64, which is CryptoKit's `SealedBox` combined layout), through the push relay (`relay/push-relay.js`, at `https://sussynotifications.clottie.com/v1/push`; `CLASSDASH_PUSH_RELAY` points elsewhere). If Apple says the token is gone, the computer forgets that phone's notifications.

## Pausing automatic checks

For a program that knows when checking is pointless, like a Home Assistant automation that runs while you're asleep. Only automatic checks stop: `/api/reload`, `/api/check` and the buttons still work.

| Route | What it does |
|---|---|
| `POST /api/checks/pause` | Pauses until an end you give: `{"minutes": 480}` or `{"until": "2026-01-31T06:30:00-08:00"}`, one of the two. A time without a time zone is the computer's own. Pausing again replaces the end. |
| `POST /api/checks/resume` | Ends the pause now. No body needed, and fine when nothing is paused. It doesn't end quiet hours. |

**A pause always has an end**, so an automation that fails can't leave checking off for days. Without one, or with one that's in the past, the answer is a 400 with `{"error": "..."}`. More than 24 hours is cut to 24 hours, and `capped` says so. It survives a restart. When it ends, one check runs within about a minute, unless something was checked in the last 10 minutes.

Pause answers `{"ok": true, "action": "pauseChecks", "capped": false, "automaticChecks": {…}}`, and resume `{"ok": true, "action": "resumeChecks", "resumed": true, "automaticChecks": {…}}`, where `resumed` is whether there was a pause to end. `automaticChecks` is the same as in `GET /api/status`:

| Field | What it is |
|---|---|
| `paused` | `true` while automatic checks are stopped on purpose, by a pause or by quiet hours (Settings → Checking) |
| `reason` | `"pause"`, `"hours"` or `null`. `"pause"` when it's both. |
| `until` | When automatic checks can run again, counting both: a pause that ends during quiet hours goes on to their end. ISO time, or `null`. |
| `pausedUntil` | The pause's own end, or `null` when there's no pause. This is the one for a switch that pauses and resumes. |

It's sent on `/api/stream` too, as soon as it changes, also when a pause or quiet hours start or end by themselves. The once-a-minute heartbeat has it as well. It says nothing about whether automatic checks are turned on at all. On a computer that [follows another](#sync-between-two-computers), both routes go to the master while it's connected.

The quiet hours themselves are ordinary settings for `POST /api/settings`: `quietHours` (true or false), `quietHoursStart` and `quietHoursEnd` (`"23:00"`).

In Home Assistant, with the access key in `secrets.yaml` as `classdash_auth: "Bearer <the access key>"`:

```yaml
rest_command:
  classdash_pause:
    url: "https://<the computer's address>:8734/api/checks/pause"
    method: post
    verify_ssl: false  # the certificate is ClassDash's own
    content_type: "application/json"
    headers:
      Authorization: !secret classdash_auth
    payload: '{"minutes": {{ minutes }}}'
  classdash_resume:
    url: "https://<the computer's address>:8734/api/checks/resume"
    method: post
    verify_ssl: false
    content_type: "application/json"
    headers:
      Authorization: !secret classdash_auth
    payload: "{}"

automation:
  - alias: "ClassDash: no checks while I'm asleep"
    triggers:
      - trigger: state
        entity_id: input_boolean.asleep
    actions:
      - if: "{{ trigger.to_state.state == 'on' }}"
        then:
          - action: rest_command.classdash_pause
            data:
              minutes: 600
        else:
          - action: rest_command.classdash_resume
```

If the second half never runs, checking still comes back 10 hours later.

## Listening to Google Classroom

With **Check as soon as Classroom has something new** on (Settings → Services → Google Classroom, or `classroomPush` through `POST /api/settings`), ClassDash hears from Classroom when something changes and runs a quick check. `GET /api/status` and `/api/stream` say how it's going in `classroomPush`, which is `null` when it's off:

| Field | What it is |
|---|---|
| `state` | `"listening"`, `"connecting"`, `"waiting"` (not listening on purpose), `"signedOut"` (Google wants a sign-in) or `"trouble"` (it didn't work, and is tried again) |
| `why` | For `"waiting"`: `"paused"` (quiet hours or a pause), `"battery"`, `"app"` (the ClassDash app isn't open) `"classes"` (no first check yet) or `"internet"` (there's none right now). Otherwise `null`. |
| `since` | Since when, as an ISO time |
| `lastChange` | When Classroom last said something changed, or `null`. It can be a draft, so there isn't always something new to find. |

## Sync between two computers

**Settings → Sync** pairs two ClassDash computers: one is the master, which does the checking, and the other follows it. [Using multiple computers](sync.md) covers setting it up, what's copied, and using it away from home. These are the routes behind it.

All need a key except `GET /api/sync/role`. A follower gets its key from `POST /api/pair` by adding `"follower": true`, which also answers the certificate (`cert`), and answers 409 from a computer that follows another.

| Route | What it does |
|---|---|
| `GET /api/clients` | `{followers, browsers, programs, list: [{kind, name, since}]}`: what's holding a stream open, not counting the app's own window. `name` is what it paired as or says it is, or `null`. A page's stream gets the same as a `clients` event whenever it changes. |
| `GET /api/sync/role` | `{role}`: `master`, `follower` or `standalone`, the same as the network announcement says, for when that can't be seen. No key needed, and it says nothing else. |
| `GET /api/sync/hello` | `{name, fingerprint, lastCheck, assignments, announcements, following, role, account}` |
| `GET /api/sync/manifest` | `{version, files: {name: {hash, size, mtimeMs}}, settings, collectedWith, worksheets, guessing, playing}`. `playing` is true while Guess my grade is on. `worksheets` changes when a workspace PDF does; `guessing` is the classes whose new grade is still being guessed. |
| `GET /api/sync/file?name=` | One file from the manifest. Anything else is 404. |
| `GET /api/sync/stream` | Server-sent events: `changed` with `{version}`, and a `ping` every 20 seconds |
| `/api/sync/worksheets` | The workspace's PDFs, only for a computer paired as a follower (403 for any other key). `GET` lists them: `{docs: {id: {title, fileName, addedAt, pdf, size, ink, seen, editedAt}}, removed: {id: when}}`, `pdf` and `ink` being hashes. `GET /pdf?doc=&offset=` and `GET /ink?doc=` hand out a PDF (2 MB at a time) and the writing on it; `POST /pdf`, `/doc`, `/ink` and `/remove` take changes. `/ink` and `/remove` say which version they were made on (`base`) and get a 409 if it has changed since. |
| `POST /api/sync/propose` | Asks this computer to follow the one asking: `{name, urls, code}` |
| `POST /api/sync/leave` | Removes the caller's own device key |

Almost everything works the same as in the app. What needs the app itself stays there: the workspace, picking files (like a calendar PDF), signing in to a service's browser window, and turning LAN access on or off.

There's a Home Assistant integration that reads it: [ha-classdash](https://github.com/vemboy200/ha-classdash).

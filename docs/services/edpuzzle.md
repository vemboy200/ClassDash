# Edpuzzle

ClassDash reads your Edpuzzle assignments through Edpuzzle's own site, from a real browser window. Edpuzzle has no public API, and it refuses invisible browsers, so this one opens a window you can see.

## Before you start

- Your Edpuzzle account, signed in in ClassDash's browser: **Settings → Sign-ins → Edpuzzle → Sign In…** opens a browser window with only Edpuzzle in it. Edpuzzle keeps its own sign-in, so signing in to your school Google account doesn't sign you in to Edpuzzle, even if you use Edpuzzle's "Log in with Google" button there.

## Setting it up

Settings → **Services** → **+ Add service** → **Edpuzzle** (it's on by default). There's nothing to fill in.

## Options

None. If your teachers already post every Edpuzzle assignment in Google Classroom too, you can turn Edpuzzle off: Classroom already shows them, and no browser window has to open.

## What it reads

**Edpuzzle assignments**, with their due dates. When the same Edpuzzle shows up in Classroom too, you can **Link** the two cards into one (see [Using the dashboard](../dashboard.md#assignments)).

## How often it checks

Only on full checks, since each one opens a browser window: twice a day (at 8 AM and 6 PM by default), and whenever you click **Fresh check**. The regular every-10-minutes check skips it.

## How it's read

ClassDash asks Edpuzzle's own site endpoints from a real browser window. They aren't official: they're undocumented, found by watching the site's own traffic. It's the only way ClassDash has to see Edpuzzle.

## Known limitations

- A browser window opens during a full check. Usually everything else in that check is read in it too. With Settings → Checking → **Browser window only for Edpuzzle** on, the rest is read in a hidden browser first, and the window opens after that, for Edpuzzle alone.
- It uses endpoints Edpuzzle doesn't document, found by watching the site's own traffic, so it can break without notice.
- No video transcripts yet. The dashboard's **Edpuzzle transcripts** card is a placeholder for them. ClassDash will never pull the embedded questions or their answers, on purpose: that's a deliberate line, not a missing feature.

## Troubleshooting

- **Edpuzzle didn't update:** it's only read on full checks. Click **Fresh check** at the bottom of the sidebar.
- **The status cloud shows Edpuzzle failed:** click the cloud to see what went wrong. If you were signed out, sign in again with **Settings → Sign-ins → Edpuzzle → Sign In…**.

## Turning it off

**Turn off** on its page in Settings → Services. That stops it on every check, Fresh check included, so a full check never needs a browser window.

## Code

For contributors; how ClassDash works inside is in [CONTRIBUTING.md](../../CONTRIBUTING.md).

- [`index.js`](../../src/services/edpuzzle/index.js) is what ClassDash calls.
- [`11-edpuzzle.js`](../../src/services/edpuzzle/11-edpuzzle.js) asks Edpuzzle's internal REST endpoints. They're unofficial: no public docs, no token. They were found by watching the site's own network traffic, and the shape of what they return was confirmed against real responses, not a spec. That file's top comment lists them.
- Edpuzzle detects and refuses headless browsers ("Error 18"), so any check that includes it needs a real, visible browser window, opened off-screen (`--window-position=-3000,-3000`). Its manifest says so (`"browser_class": "visible"`), and from that, `withEdpuzzle` in [`05-playwright-draft.js`](../../src/05-playwright-draft.js) only reads it in a full check. With `edpuzzleOwnWindow` on, `collect()` reads it last, in a second browser of its own.
- [`13-transcripts.js`](../../src/services/edpuzzle/13-transcripts.js) and [`14-transcript-page.js`](../../src/services/edpuzzle/14-transcript-page.js) are written and tested on their own, but not wired into the collector yet.

## Details

| | |
|---|---|
| **Categories** | Assignments |
| **Introduced** | v1.0.0 |
| **Communication class** | [Cloud Polling](../services.md#communication-classes) |
| **Code owners** | None yet |
| **Browser class** | [Visible browser](../services.md#browser-classes) |
| **Sign-in** | [Own browser sign-in](../services.md#sign-in-classes) |

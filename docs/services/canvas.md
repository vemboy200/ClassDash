# Canvas

ClassDash reads Canvas through Canvas's official API, in one of two ways: with an access token you make, or through your school Google sign-in in ClassDash's browser.

## Before you start

- Your school's Canvas address, like `https://yourschool.instructure.com`.
- One of these:
  - **An access token** (Canvas → Account → Settings → **New Access Token**). Some schools don't let students make one.
  - **Google sign-in**, if your school's Canvas opens with "Sign in with Google". This uses ClassDash's browser, signed in the same way as for [Google Classroom](google-classroom.md): **Settings → Sign-ins → Google → Sign In…** opens Classroom and your Canvas together, each passing you through Google.

## Setting it up

1. Settings → **Services** → **+ Add service** → **Canvas**.
2. Fill in the **Canvas address**.
3. For the API, paste the whole **Canvas access token**: Canvas only shows it once.

**Only use Canvas?** Pick **Only Canvas** and an access token in the first-run setup (or turn off everything but Canvas, and Canvas's Google sign-in), and ClassDash never opens a browser at all.

## Options

On its page in Settings → Services:

- **Canvas address**: needed for either way. Left empty, Canvas is skipped.
- **Canvas — Google sign-in**: reads Canvas through the browser, signed in with your school Google account. With the API on and filled in, this is only the fallback, used when the API can't be read (an expired token, say).
- **Canvas — API (access token)**: reads Canvas with the token, with no browser or sign-in.
- **Canvas access token**: shown masked. Treat it like a password: it acts as you in Canvas. It's kept in your computer's keychain (Windows' own encryption on Windows) and never logged.
- **Renew the token by itself**: off unless you turn it on. Canvas tokens expire (some schools allow only 30 days), so with this on, ClassDash uses the token to make a new one a few days before it runs out, and deletes the old one. The new ones are called **ClassDash (renews itself)** in Canvas → Account → Settings. Your school's limit still applies to each token. A token you pasted in yourself gets replaced at the next check and is left to run out by itself, since ClassDash can't find it to delete it. If your school doesn't let students make tokens, the renewal fails, the status says why, and it tries again a day later.

## What it reads

- **Assignments**, with their due dates.
- **Instructions**, with every check, under each card's **Instructions** drop-down.
- **Announcements**, with their files, links and pictures as chips that open them in Canvas. They're in the same list as Classroom's, with the same New badge, notification and AI scan. The first time a class's announcements are read, only the last week's count as new.
- **Locked work** (not open yet, or waiting on earlier work in a module) waits under **Ahead** with a note saying when it opens, and never counts as due soon. **Closed** work (its "available until" date passed) shows under Overdue.
- **Grades**: each course's current score and letter grade, plus the teacher's categories (Tests, Homework…) with their weights and ClassDash's own estimate from them. Where a teacher hides the overall percent, the Grades list shows that estimate with a ~. See [Grades](../grades.md).

## How often it checks

Every 10 minutes, plus every Fresh check.

## How it's read

Both ways ask Canvas's official API for the same information, but sign in differently.

- **API (access token)**: asked directly with a token you made, which is the documented way. No browser and no sign-in, whatever your school's login is; fast and exact; and it lets ClassDash run without a browser at all.
- **Google sign-in**: asked from a page in ClassDash's signed-in browser, using your session instead of a token. The API is official, but using a session this way isn't the documented way. Nothing to set up beyond the Canvas address, no token to expire, and it works when your school won't let students make tokens.

## Known limitations

- A token expires. Your school sets how long a token can last: 90 or 120 days at some schools, only 30 at others. Make a new one when it runs out, or turn on **Renew the token by itself**.
- Google sign-in only works for schools whose Canvas opens with "Sign in with Google", and Canvas's sign-in redirects sometimes need a retry.
- Unpublished courses don't show, because Canvas hides them.
- Announcements: replies aren't read, pictures show as a chip instead of the picture, and messages your school sends to everyone (the banner on Canvas's own dashboard) aren't included.

## Troubleshooting

- **The status cloud is yellow and says Canvas only got through the backup way:** the token failed and Google sign-in filled in. Make a new token and paste it in. To stop this from happening every month, turn on **Renew the token by itself**.
- **The Canvas status says it couldn't renew the token:** the reason is in the status. Your token keeps working until it runs out, and ClassDash tries again a day later. If your school doesn't let students make tokens, turn the renewal off and make new tokens yourself.
- **Canvas is skipped:** check that the **Canvas address** is filled in.

## Turning it off

**Turn off** on its page in Settings → Services. ClassDash stops reading Canvas and keeps what you typed, the token included, in case you turn it back on. To cut off its access to Canvas, also delete its tokens in Canvas → Account → Settings, including any called **ClassDash (renews itself)**.

## Code

For contributors; how ClassDash works inside is in [CONTRIBUTING.md](../../CONTRIBUTING.md).

[`index.js`](../../src/services/canvas/index.js) is what ClassDash calls: it decides which way Canvas is read from the settings (the token, the sign-in, or the token with the sign-in as its fallback).

[`10-canvas.js`](../../src/services/canvas/10-canvas.js) uses Canvas's own REST API (documented at `canvas.instructure.com/doc/api/`). `readCanvas()` is shared by both ways and only the request differs:

- **Google sign-in**: `askViaPage` calls it from inside the already-open, signed-in browser page, so the request rides its session cookies. Works fine headless. The API is official, but this isn't the documented way to authenticate: no OAuth app registration and no access token.
- **API (access token)**: `askWithToken` sends the same paths from Node with `Authorization: Bearer`, with no browser and no sign-in. The documented way. Tokens expire and some schools don't let students create them, which is why the sign-in way stays as the fallback.
- **Renewing the token**: [`20-token-renew.js`](../../src/services/canvas/20-token-renew.js), after a check that read Canvas with the token, when `canvasTokenRenew` is on. It posts to `/api/v1/users/self/tokens` with the token itself, which Canvas allows; the school's expiry limit still applies, and its refusal names the limit, which is then asked for. A token can't list tokens (404) but can delete one by id, so the ids of tokens ClassDash makes are kept in `canvas-token.json`.
- **Announcements** come from `/api/v1/announcements`, one request per course, back about a school year. `postsFrom()` turns them into the same post shape as Classroom's, with the title as the text's first line. A course that refuses the request just has none.
- **Materials** come from Canvas's Pages endpoint (`/api/v1/courses/:id/pages`), in the same shared item shape as Classroom's. Canvas Files aren't collected: every upload, the syllabus PDF included, is too broad and noisy to map onto "new material worth mentioning" the way a Page is.

## Details

| | |
|---|---|
| **Categories** | Assignments, Instructions, Announcements, Grades |
| **Introduced** | v1.0.0 |
| **Communication class** | [Cloud Polling](../services.md#communication-classes) |
| **Code owners** | [@vemboy200](https://github.com/vemboy200) |
| **Browser class** | [Optional browser](../services.md#browser-classes) |
| **Sign-in** | [Own fields](../services.md#sign-in-classes), [Google sign-in](../services.md#sign-in-classes) |

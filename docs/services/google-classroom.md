# Google Classroom

ClassDash reads Google Classroom the way you see it: it opens each class's pages in a browser signed in to your school Google account. Google does have an official Classroom API, but a school can block it for students, and many do, so reading the pages is the one way that works whatever your school has locked down. See [The official Classroom API](#the-official-classroom-api).

## Before you start

- A school Google account that has your classes in Classroom.
- A browser for ClassDash. The first-run setup offers to install its own copy of Brave, or you can use Chrome (see [Getting started](../getting-started.md)).

## Setting it up

1. Settings → **Services** → **+ Add service** → **Google Classroom** (it's on by default).
2. Fill in your **School email**.
3. Sign in: **Settings → Sign-ins → Google → Sign In…** opens a real browser window, and you sign in by hand, the same as on any site. That sign-in is saved and lasts for weeks.

## Options

On its page in Settings → Services:

- **School email**: used in assignment links, so they open under your school account. Without it, Google opens a class under your personal account and says "Class not found".
- **Google account number** (in Settings → Sign-ins, on the Google row): if the browser has more than one Google account signed in, which one to use. Usually 0.

Which classes get read is in Settings → **Classes**.

## What it reads

- **Assignments and materials** from each class's Classwork list, with their due dates and whether you've turned them in.
- **Instructions**: read by opening each assignment in place, kept between checks, and read again every couple of days in case the teacher changed them. A class's first check reads a dozen at a time, so a long Classwork list fills in over a few checks. They show under each card's **Instructions** drop-down (see [Using the dashboard](../dashboard.md#assignments)).
- **Announcements**, with their attachments: photos, files, forms and links. Photos are saved for each class's newest announcements (10 by default; Settings → Display → **Photos on announcements**).
- **Grades**: once an hour per class, ClassDash reads that class's "View your work" page and adds up the points you've been graded on. A class with nothing graded yet isn't listed. See [Grades](../grades.md).

## How often it checks

Every 10 minutes, in the background, plus every Fresh check. Grades are read at most once an hour per class.

## How it's read

ClassDash reads the Classroom pages in a browser signed in to your school Google account. That isn't an official way. Classroom does have an official API, but ClassDash doesn't use it yet (see [below](#the-official-classroom-api)).

- It works whatever your school has locked down, with nothing for your school to approve.
- It sees exactly what you see, including what you've turned in.

## The official Classroom API

Google has an official [Classroom API](https://developers.google.com/workspace/classroom) that students can use for their own classes. ClassDash doesn't use it yet, for two reasons:

- **Schools can block it.** Using it means signing in to an app with your school Google account, and a school's Google Workspace admin decides which apps students may sign in to. Locked-down schools block apps they haven't approved, and Google's default for students under 18 is to block them too. If your school blocks apps like Apple's Mail app, it will block this as well.
- **Nobody could test it yet.** The developer's own school blocks it, and code for Classroom shouldn't ship untested.

Reading the pages keeps working either way, so it stays the default. If your school does allow it, the API would be faster and lighter: no browser, and nothing to break when Google changes its pages.

### Help wanted

If your school allows apps to use Classroom and you'd like to help, [open an issue](https://github.com/vemboy200/ClassDash/issues/new/choose) first so we can plan it together. You can check whether your school allows it with Google's own [Classroom API quickstart](https://developers.google.com/workspace/classroom/quickstart/python): if it lists your classes, it's allowed.

What a first version would need:

- **A second way to read Classroom**, picked on Classroom's page in Settings → Services, the way Canvas has an access token or a school sign-in. Reading the pages stays the default and the fallback.
- **A Google sign-in for installed apps** (OAuth with a loopback redirect and PKCE), asking only for read-only student scopes: `classroom.courses.readonly`, `classroom.coursework.me.readonly`, `classroom.announcements.readonly` and `classroom.courseworkmaterials.readonly`. Its tokens are kept in the secrets store, never in `settings.json`.
- **The calls:** `courses.list` for your active classes, then `courseWork.list`, `courseWorkMaterials.list`, `announcements.list`, and `studentSubmissions.list` with `userId=me` for whether you turned each one in and its grade once it's returned.
- **The same item shape** the page reader reports, so the dashboard, reminders, the iPhone app and Home Assistant don't notice which way was used.
- **Falling back** to reading the pages when Google says the school blocked the app, with a repair in Settings that says so.

## Known limitations

- It reads the page, so it can break when Google changes Classroom's pages.
- It's slower than an API, since it opens every class page.
- The sign-in lasts weeks, then you sign in again.

## Troubleshooting

- **Signed out:** Classroom's dot turns yellow and says it's waiting for sign-in, and on a Mac, ClassDash tells you once with a notification ("Google signed you out"), not on every check. Settings starts with a repair, **Sign-in failed for Google**; click it for what happened and a **Sign In…** button, or sign in again with **Settings → Sign-ins → Google → Sign In…**. When you close the sign-in window, ClassDash checks right away; the repair says **Checking…** and goes away once Classroom reads fine. Settings → Sign-ins also shows **Signed out** next to Google.
- **Links say "Class not found":** fill in your **School email**, and check the **Google account number** in Settings → Sign-ins if the browser has more than one Google account.
- **The status cloud shows Classroom failed:** click the cloud at the bottom of the sidebar to see what went wrong.

## Turning it off

**Turn off** on its page in Settings → Services. ClassDash stops reading Classroom and keeps what you typed, in case you turn it back on.

## Code

For contributors; how ClassDash works inside is in [CONTRIBUTING.md](../../CONTRIBUTING.md).

- [`index.js`](../../src/services/classroom/index.js) is what ClassDash calls. Its `read()` lists the classes, then reads every class at the same time, each in its own tab, and reports each one as it finishes. One class failing is only that class failing: it keeps what it had.
- [`15-classroom.js`](../../src/services/classroom/15-classroom.js) reads each class's to-do list (`/w/<id>/t/all`) off the rendered page and, by opening each assignment in place, its instructions, plus the class list and teachers. No API at all, so this is the one source that can break when Google changes the page.
- [`12-feed.js`](../../src/services/classroom/12-feed.js) reads each class's announcements.
- [`44-classroom-grades.js`](../../src/services/classroom/44-classroom-grades.js) reads each class's "View your work" page for grades, matched by the page's structure, not by Google's generated class names.
- [`39-announcement-photos.js`](../../src/services/classroom/39-announcement-photos.js) saves announcement photos.
- **Materials** (`type: 'Material'`) come off the same stream as assignments, in the same shared item shape.

## Details

| | |
|---|---|
| **Categories** | Assignments, Instructions, Announcements, Grades |
| **Introduced** | v1.0.0 |
| **Communication class** | [Cloud Polling](../services.md#communication-classes) |
| **Code owners** | [@vemboy200](https://github.com/vemboy200) |
| **Browser class** | [Background browser](../services.md#browser-classes) |
| **Sign-in** | [Google sign-in](../services.md#sign-in-classes) |

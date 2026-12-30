# Google Classroom

ClassDash reads Google Classroom the way you see it, in a browser signed in to your school Google account: it asks Classroom for your classwork the same way the Classroom website does, and reads the pages themselves where that doesn't work. Google also has an official Classroom API, but a school can block it for students, and many do, so ClassDash doesn't use it. See [How it's read](#how-its-read).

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
- **Instructions**, with every check, along with the assignments. They show under each card's **Instructions** drop-down (see [Using the dashboard](../dashboard.md#assignments)). When a class has to be read from its page instead, they're read by opening each assignment in place, a dozen a check, and kept between checks.
- **Announcements**, with their attachments: photos, files, forms and links. Photos are saved for each class's newest announcements (10 by default; Settings → Display → **Photos on announcements**).
- **Grades**: once an hour per class, ClassDash reads that class's "View your work" page. If your teacher lets students see an overall grade there, that's the one ClassDash shows. If not, it adds up the points you've been graded on, which can't know that some work counts more. A class with nothing graded yet isn't listed. See [Grades](../grades.md).

## How often it checks

Every 10 minutes, in the background, plus every Fresh check. Grades are read at most once an hour per class.

**Check as soon as Classroom has something new** (on its page in Settings → Services, off by default) has Classroom tell ClassDash when something changes in a class, and a quick check runs a few seconds later. It works with the regular checks turned off too. While it's on, a hidden browser opens for a few seconds about every 15 minutes, to keep the connection signed in. How it works: [Push](../classroom-data-calls.md#push-hearing-about-new-work-right-away).

## How it's read

ClassDash reads Classroom in a browser signed in to your school Google account, in two ways:

1. **Classroom's own data calls.** The Classroom website asks Google for your classwork with calls of its own, and ClassDash makes the same ones from the Classroom tab it has open: every class's assignments, materials, instructions, whether you've turned each one in, and its announcements with their attachments and who posted them, in a few seconds, without loading each class's pages. It only ever reads: it never turns anything in or changes anything.
2. **Reading the pages.** A class those calls don't work for is read from its pages, the way ClassDash always has.

Teachers and grades are still read from their pages, a few classes a check, so most classes don't open a page at all.

Neither way is official: Google doesn't document these calls. Both work whatever your school has locked down, with nothing for your school to approve, and see exactly what you see.

**Credit:** how Classroom's data calls work was figured out by [Felix3322](https://github.com/Felix3322) in [GoogleClassroomAPI](https://github.com/Felix3322/GoogleClassroomAPI), a Python library that writes down each call, its arguments and what every part of the answer means. ClassDash's version is built on that work, and wouldn't exist without it. How the calls work, what's checked, and where push could come in: [Google Classroom's data calls](../classroom-data-calls.md).

## The official Classroom API

Google has an official [Classroom API](https://developers.google.com/workspace/classroom) that students can use for their own classes. ClassDash doesn't use it yet, for two reasons:

- **Schools can block it.** Using it means signing in to an app with your school Google account, and a school's Google Workspace admin decides which apps students may sign in to. Locked-down schools block apps they haven't approved, and Google's default for students under 18 is to block them too. If your school blocks apps like Apple's Mail app, it will block this as well.
- **Nobody could test it yet.** The developer's own school blocks it, and code for Classroom shouldn't ship untested.

The way ClassDash reads Classroom now works either way, so it stays the default. If your school does allow it, the API would be faster and lighter: no browser, and nothing to break when Google changes its website.

### Help wanted

If your school allows apps to use Classroom and you'd like to help, [open an issue](https://github.com/vemboy200/ClassDash/issues/new/choose) first so we can plan it together. You can check whether your school allows it with Google's own [Classroom API quickstart](https://developers.google.com/workspace/classroom/quickstart/python): if it lists your classes, it's allowed.

What a first version would need:

- **A second way to read Classroom**, picked on Classroom's page in Settings → Services, the way Canvas has an access token or a school sign-in. Today's way stays the default and the fallback.
- **A Google sign-in for installed apps** (OAuth with a loopback redirect and PKCE), asking only for read-only student scopes: `classroom.courses.readonly`, `classroom.coursework.me.readonly`, `classroom.announcements.readonly` and `classroom.courseworkmaterials.readonly`. Its tokens are kept in the secrets store, never in `settings.json`.
- **The calls:** `courses.list` for your active classes, then `courseWork.list`, `courseWorkMaterials.list`, `announcements.list`, and `studentSubmissions.list` with `userId=me` for whether you turned each one in and its grade once it's returned.
- **The same item shape** today's readers report, so the dashboard, reminders, the iPhone app and Home Assistant don't notice which way was used.
- **Falling back** to today's way when Google says the school blocked the app, with a repair in Settings that says so.

## Known limitations

- Google can change its data calls or its pages without notice. ClassDash checks every answer it gets from the calls, and reads the page instead of trusting one that looks different.
- Teachers and grades still open a class's pages when they're due (grades at most once an hour per class).
- The sign-in lasts weeks, then you sign in again.

## Troubleshooting

- **Signed out:** Classroom's dot turns yellow and says it's waiting for sign-in, and on a Mac, ClassDash tells you once with a notification ("Google signed you out"), not on every check. Settings starts with a repair, **Sign-in failed for Google**; click it for what happened and a **Sign In…** button, or sign in again with **Settings → Sign-ins → Google → Sign In…**. When you close the sign-in window, ClassDash checks right away; the repair says **Checking…** and goes away once Classroom reads fine. Settings → Sign-ins also shows **Signed out** next to Google.
- **Links say "Class not found":** fill in your **School email**, and check the **Google account number** in Settings → Sign-ins if the browser has more than one Google account.
- **The status cloud shows Classroom failed:** click the cloud at the bottom of the sidebar to see what went wrong.

## Turning it off

**Turn off** on its page in Settings → Services. ClassDash stops reading Classroom and keeps what you typed, in case you turn it back on.

## Code

For contributors; how ClassDash works inside is in [CONTRIBUTING.md](../../CONTRIBUTING.md).

- [`index.js`](../../src/services/classroom/index.js) is what ClassDash calls. Its `read()` lists the classes, then reads every class at the same time, each in its own tab when it needs one (one or two at a time with light checks on, through `bridge.turn`), and reports each one as it finishes. One class failing is only that class failing: it keeps what it had.
- [`16-classroom-calls.js`](../../src/services/classroom/16-classroom-calls.js) reads every class's Classwork and announcements through Classroom's own data calls (`batchexecute`: `pONvgf` for a class's items and announcements, `Zj93ge` for your own submission of each item, `t51ITc` for a post's attachments, `UG41I` for who posted it), from the class list's tab, and turns the answers into the same items and posts the page readers make. A class whose answer doesn't look as expected is left to the page readers. Built on [GoogleClassroomAPI](https://github.com/Felix3322/GoogleClassroomAPI)'s notes on the protocol: read its `docs/private-classroom-protocol.md` before changing a call.
- [`15-classroom.js`](../../src/services/classroom/15-classroom.js) reads each class's to-do list (`/w/<id>/t/all`) off the rendered page and, by opening each assignment in place, its instructions, plus the class list and teachers. Used for a class the data calls didn't work for. Classwork shows a class's newest 10 items and the rest behind **View more**, so it clicks that until it's gone.
- [`12-feed.js`](../../src/services/classroom/12-feed.js) reads a class's announcements off its Stream page, for a class the data calls didn't work for.
- [`44-classroom-grades.js`](../../src/services/classroom/44-classroom-grades.js) reads each class's "View your work" page for grades, matched by the page's structure, not by Google's generated class names.
- [`39-announcement-photos.js`](../../src/services/classroom/39-announcement-photos.js) saves announcement photos.
- **Materials** (`type: 'Material'`) come off the same stream as assignments, in the same shared item shape.

## Details

| | |
|---|---|
| **Categories** | Assignments, Instructions, Announcements, Grades |
| **Introduced** | v1.0.0 |
| **Communication class** | [Cloud Mixed](../services.md#communication-classes) |
| **Code owners** | [@vemboy200](https://github.com/vemboy200) |
| **Browser class** | [Background browser](../services.md#browser-classes) |
| **Sign-in** | [Google sign-in](../services.md#sign-in-classes) |

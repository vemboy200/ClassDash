# Services

Where ClassDash reads your schoolwork from. Like Home Assistant's integrations, each service has a card in Settings → **Services** and a page of its own here.

- [Google Classroom](services/google-classroom.md): assignments, instructions, announcements and grades
- [Canvas](services/canvas.md): assignments, instructions and grades
- [Edpuzzle](services/edpuzzle.md): assignments
- [Aequitas Q](services/aequitas-q.md): grades
- [Calendar feed](services/calendar-feed.md): your school's calendar

How each one is read, and what that's good and bad at, is on its page.

## What the details on each page mean

Each service's page ends with a **Details** table, like a Home Assistant integration's:

- **Categories**: what ClassDash reads from it: Assignments, Instructions, Announcements, Grades, Progress reports or Calendar.
- **Introduced**: the ClassDash version it first came in.
- **Communication class**: how ClassDash talks to it (see below).
- **Code owners**: who looks after that service's code, on GitHub. Questions and bug reports about a service go to them. A service with none has no one assigned yet.
- **Browser class**: whether it needs ClassDash's browser (see below).
- **Sign-in**: how you sign in to it (see below).

For contributors: the same details are in each service's `manifest.json` (`src/services/<service>/`), which is where ClassDash itself reads them from. A test fails if a manifest and its page disagree. Next to it, the service's `index.js` is the only file of it ClassDash calls: whether it's on, whether it needs the browser, where it is, and `read()`. [CONTRIBUTING.md](../CONTRIBUTING.md) has what each of those gets and returns.

### Communication classes

Home Assistant calls these IoT classes. ClassDash isn't talking to devices, so here they're communication classes:

- **Cloud Polling**: the service is on the internet, and ClassDash asks it for what's new on a schedule. Every service except Google Classroom is this one for now.
- **Cloud Push**: the service is on the internet and tells ClassDash itself when something changes, so there's nothing to wait for. None yet.
- **Cloud Mixed**: some of it comes by push and the rest by polling. That's Google Classroom: with **Check as soon as Classroom has something new** on (Settings → Services → Google Classroom), it says when something changed, and ClassDash then asks for it. With it off, Classroom is only asked on a schedule.

There are no local classes: every school service is on the internet, not on your own network.

### Browser classes

Some services can only be read through ClassDash's own browser, signed in as you. These match the browser badges on the cards in Settings → **Services**:

- **Background browser**: a *headless* browser: it runs in the background with no window, so nothing shows on screen.
- **Visible browser**: a *headed* browser, with a window you can see, because the service refuses headless ones. It only opens during full checks, and while it's open, the background-browser services that share it (Google Classroom, and Canvas's Google sign-in) are read in that same window. To have it open for Edpuzzle alone, turn on **Browser window only for Edpuzzle** in Settings → Checking.
- **Optional browser**: it depends on how you set it up. Canvas needs one for Google sign-in, but not with an access token.
- **No browser**: read directly, over the internet, with no browser at all.

### Sign-in classes

How a service is signed into comes down to two questions: is the sign-in that service's alone, or shared by several, and is it typed into ClassDash or done in ClassDash's browser?

| | **Typed into ClassDash** | **Done in ClassDash's browser** |
|---|---|---|
| **That service's own** | **Own fields**: a token, a password or a link, typed into the service's own settings. Canvas's access token, Aequitas Q, the calendar feed. | **Own browser sign-in**: the service's own sign-in page, in a window of ClassDash's browser, used by that service alone. Edpuzzle. |
| **Shared** | None yet. | **Google sign-in**: signing in to Google once in ClassDash's browser, which Google Classroom and Canvas's Google sign-in both use. |

A service can have more than one: Canvas is read with its access token (own fields) or through Google sign-in, whichever you set up.

## Adding and turning off services

- Settings → **Services** has a card for each service that's on: its name, how its last check went, and badges. The cloud with ↑ means ClassDash asks it on a schedule (polling), the one with ↓ that it tells ClassDash when something changes (push), and the one with both that it does both (mixed). The browser badge says what it takes: a hidden browser in the background, a browser with a face for a visible browser window (Edpuzzle), or a browser with a ? when it depends on how it's set up (Canvas).
- Click a card for that service's settings. **+ Add service** turns one on, and **Turn off** on a service's page turns it off again. A service read through ClassDash's browser asks you to sign in first (Google for Google Classroom, Edpuzzle's own for Edpuzzle), and shows the rest of its setup after that. Already signed in? **Already signed in** skips the window.
- **Found services**: after you sign in (Settings → **Sign-ins**), ClassDash tries the services that are off and use that sign-in, by opening them in the background and looking. The ones that work show at the top of Settings → **Services** as **Found**, with **Set up** and **Ignore**. Nothing is turned on by itself. Google Classroom is found when its class list opens, and Canvas when its saved address opens signed in. **Look again** in Settings → Sign-ins tries again. Turning one off keeps what you typed for it, in case you turn it back on.
- **A service ClassDash doesn't have?** You can add your own as a [custom service](custom-services.md): a folder of code in your project, like a Home Assistant custom integration.
- **Only use Canvas?** Pick **Only Canvas** and an access token in the first-run setup (or turn off everything but Canvas, and Canvas's Google sign-in), and ClassDash never opens a browser at all.

## Classes from more than one service

**Link classes** in Settings → **Classes** when one class shows up on two services, like its Classroom class and its Canvas course: name the link, tick its classes, and they show as one class everywhere. A link with one class just renames it. Your Q classes are in the list too, marked Q (see [Grades](grades.md)), and classes the page hides aren't. If a teacher renames a Classroom class, ClassDash follows it, so it doesn't turn into a second class.

## Not supported yet

Services that would fit ClassDash but aren't built yet, in case anyone wants to pick one up (see [CONTRIBUTING.md](../CONTRIBUTING.md)), or to try as a [custom service](custom-services.md) first. Adding one needs someone with an account on it to test against, since ClassDash only reads what your own account can see. Whoever builds one becomes its code owner.

What's known about reading each one is a starting point, not checked against the real thing:

- **Assignments**
  - **Schoology**, **Blackboard** and **Moodle**: each has an official API, but whether a student can use it depends on the school (an access key, an app the school registers, or web services the school turns on). Reading the pages in the browser, the way Classroom is read, is the fallback.
  - **Microsoft Teams for Education**: assignments are in Microsoft Graph, which usually needs the school's admin to approve the app.
  - **College Board (AP Classroom)**: progress checks and practice AP teachers assign, with due dates, plus AP exam days, SAT registration deadlines and score release days as reminders. There's no API, so it would be read from the pages after a College Board sign-in. Their terms allow personal, non-commercial use only, which reading your own assignments on your own computer fits. On AP score release day, it could check every few minutes (spread out a little per computer, so it doesn't add to the rush) and notify you the moment your scores are out, without putting the scores in the notification. Building it needs someone taking an AP class to test against, and score day only comes once a year.
- **Grades**
  - **PowerSchool**, **Infinite Campus**, **Aeries** and **Skyward**: student portals with no API for students, like Aequitas Q, so they'd be read from the portal the same way. Each district has its own address.
- **Email**
  - **Gmail**: Google restricts apps that read Gmail, and school admins often block them. A narrow "emails from teachers" version, read through the signed-in browser, is the part worth trying.
- **Practice sites**
  - **Khan Academy**, **IXL** and **Quizlet**: assignments teachers give there. None has an API for students, so they'd be read from their pages.

## Why it doesn't always use an official API

Where a service has an official API that students can really use, ClassDash uses it. That's Canvas. The others either don't have one for students, or have one a school can block, so ClassDash gets your work the way the service's own website does, signed in as you:

| Service | How ClassDash reads it | Official |
|---|---|---|
| [Canvas](services/canvas.md) | Canvas's API, with your access token or your school's Google sign-in | Yes |
| [Google Classroom](services/google-classroom.md#how-its-read) | The same data calls the Classroom website makes. Teachers and grades are read from the pages, and so is any class the calls don't work for | No |
| [Edpuzzle](services/edpuzzle.md#how-its-read) | The same data calls the Edpuzzle website makes, from a browser window you can see | No |
| [Aequitas Q](services/aequitas-q.md) | The pages of its student portal | No |
| [Calendar feed](services/calendar-feed.md) | The calendar link your school gives out | Yes |

Google does have an official Classroom API, but schools can block it, and Google blocks it by default for students under 18 (see [The official Classroom API](services/google-classroom.md#the-official-classroom-api)).

The unofficial ways need nothing from your school, but they can break when a service changes its website. That's why those services' pages say so under Known limitations. How Classroom's data calls work, and what ClassDash does when one changes, is in [Google Classroom's data calls](classroom-data-calls.md).

Whichever way it is, ClassDash sees only what your own account can already see.

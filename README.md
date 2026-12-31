<img width="1920" alt="classdashlogo" src="https://github.com/user-attachments/assets/c8efe024-41ef-43de-9389-30289d888905" />

> [!NOTE]
> **ClassDash Companion, the iPhone app, is on the App Store:** [get it free](https://apps.apple.com/app/id6840798140), or try new versions early on [TestFlight](https://testflight.apple.com/join/p7stF6Rb). It needs ClassDash v3 on your computer; [setting it up](https://class.clottie.com/docs/iphone.html).

**The all-in-one app for school.**

Every class, every assignment, every grade, in one app. It's kinda like [Bun](https://bun.sh), but for students instead of JS devs. ClassDash checks Google Classroom, Canvas, Edpuzzle and your school's grade system (Aequitas Q) for you and puts it all on one page, then adds the tools around it: reminders, a calendar and class schedule, a workspace for PDFs and web pages, and an AI study helper you bring yourself. It works with the platforms your school already uses, with nothing for your school to set up or approve.

Written by Claude under the supervision of someone who knows nothing about coding, for his own homework, then cleaned up enough to share.

> **No warranty.** This is a personal project shared as-is. It may break, miss an assignment, or stop working when one of the sites changes something. Do not rely on it as your only way of tracking deadlines.

---

## Why

Four different sites, each with its own idea of what "your assignments" means. Classroom shows a *"nothing due in the next 7 days"* widget while a summer assignment quietly sits 14 days out. Canvas hides unpublished courses. Edpuzzle has its own list. Checking all four every day is a chore, and the day you skip it is the day something was due. Then your actual grades live somewhere else again, in the school's grade system, your worksheets are PDFs in a downloads folder, and the AI you ask for help knows none of it. ClassDash brings all of that into one app.

## What's in the box

| | |
|---|---|
| **Dashboard** | Everything due from Classroom, Canvas and Edpuzzle on one page, checked by itself every 10 minutes during the school day. The teacher's instructions under each assignment, announcements with their attachments, and reminders for what was only said out loud. A notification only when something changes. [Using the dashboard](https://class.clottie.com/docs/dashboard.html) · [Services](https://class.clottie.com/docs/services.html) |
| **Grades** | Your grade in each class from Aequitas Q, Canvas and Classroom, its history, alerts when it changes, and a Grades center with every assignment's score and an estimate from the category weights. [Grades](https://class.clottie.com/docs/grades.html) |
| **Calendar and schedule** | Your school's calendar (from its PDF or a calendar feed), your class schedule with A/B or odd/even days and flipped days, and "class tomorrow" on the work that's due. [Calendar and schedule](https://class.clottie.com/docs/calendar.html) |
| **Workspace** | Write on worksheets and export them ready to hand in, with Google Docs, Desmos or another PDF beside them, up to five panes. [Workspace](https://class.clottie.com/docs/workspace.html) |
| **AI helper** | Bring your own: a model on your computer or one you already pay for. It knows your assignments, instructions and PDFs, helps you get there yourself (Hints only) instead of doing the work, and finds homework hidden in announcements. Off until you set one up. [AI](https://class.clottie.com/docs/ai.html) · [Using AI with ClassDash](https://class.clottie.com/docs/ai-use.html) |
| **API** | Your schoolwork in a browser, on a Home Assistant dashboard, or anything else on your home network. [API](https://class.clottie.com/docs/api.html) |

## How it works

- **Free to run.** Collecting your assignments is an ordinary program: no tokens, no API keys, no cost per run. AI is an optional extra and can run entirely on your own computer.
- **Your account, your computer.** Every request goes through your own logged-in browser session (or, for Canvas, your own access token) and sees exactly what your account can already see. Everything ClassDash keeps stays on your computer.
- **Read-only.** It never submits, answers, or changes your schoolwork, and the AI can't either. The one thing it can change, if you turn it on, is renewing its own Canvas access token.
- **Not an answer machine.** It reads your Edpuzzle assignments, but it will not pull the embedded questions or their answers, and the AI is built to help you learn, not to do the work for you. That's a deliberate line, not a missing feature.

## Get it

Download the latest build from the [Releases page](https://github.com/vemboy200/ClassDash/releases): the `.dmg` for macOS, the `.exe` for Windows. Open it, and the first run walks you through the rest: a browser, your school email, signing in.

The Mac app is signed and notarized by Apple, so it opens normally. The Windows one isn't code-signed (that needs a paid certificate), so Windows warns you the first time: **More info** → **Run anyway**. [Getting started](https://class.clottie.com/docs/getting-started.html) has every step, the macOS permissions, keeping it running, and setting it up by hand on Linux.

## Docs

Also on the website, with search: [class.clottie.com/docs](https://class.clottie.com/docs/).

- [Getting started](https://class.clottie.com/docs/getting-started.html): installing, the first run, keeping it running, updates
- [Using the dashboard](https://class.clottie.com/docs/dashboard.html): the page, keyboard shortcuts, assignments, reminders
- [Services](https://class.clottie.com/docs/services.html): a page for each one (Google Classroom, Canvas, Edpuzzle, Aequitas Q, calendar feeds), and how they compare
- [Custom services](https://class.clottie.com/docs/custom-services.html): adding a service ClassDash doesn't have, as a folder of your own code
- [Calendar and schedule](https://class.clottie.com/docs/calendar.html)
- [Grades](https://class.clottie.com/docs/grades.html)
- [Workspace](https://class.clottie.com/docs/workspace.html): PDFs, web pages and the AI pane
- [Using multiple computers](https://class.clottie.com/docs/sync.html): one does the checking, and the others show the results
- [AI](https://class.clottie.com/docs/ai.html): a page for each AI, setting one up, picking a model, announcements, other AI apps
- [Your data](https://class.clottie.com/docs/data-handling.html): what's stored where, where ClassDash connects, and how it reads your school sites (it's unofficial)
- [Using AI with ClassDash](https://class.clottie.com/docs/ai-use.html): what the AI will and won't do, and advice about AI and school
- [iPhone](https://class.clottie.com/docs/iphone.html): the phone app, connecting it to your computer, away from home
- [Troubleshooting](https://class.clottie.com/docs/troubleshooting.html)
- Developers: the [API](https://class.clottie.com/docs/api.html), and [Google Classroom's data calls](https://class.clottie.com/docs/classroom-data-calls.html), how ClassDash reads Classroom through the website's own calls, and push
- [Changelog](CHANGELOG.md): what's new, including what's built but not released yet
- [CONTRIBUTING.md](CONTRIBUTING.md): how it works inside, building from source

---

## License

GNU Affero General Public License v3.0 — see [LICENSE](LICENSE). Versions up to v2.7.0 were released under the GNU General Public License v3.0, and stay under it.

The iPhone and iPad app (`mobile/ios/`) has an [Apple App Store exception](mobile/ios/COPYING.iOS), the same kind the Nextcloud iOS app uses: the App Store's terms of service conflict with the AGPL, and the exception says that conflict alone won't be treated as a license violation, as long as everything else the AGPL asks for (source code, the license text) is followed.

    ClassDash — the all-in-one app for school Copyright (C) 2026 Artem

    This program is free software: you can redistribute it and/or modify it under the terms of the GNU Affero General Public License as published by the Free Software Foundation, either version 3 of the License, or (at your option) any later version.

    This program is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the GNU Affero General Public License for more details.

In plain terms: use it, change it, share it. If you distribute a modified version, or run one as a service other people use over the internet, its code has to stay open too.

# Instructions for AI coding agents

This file is for AI tools working on ClassDash (Claude Code, Codex, Cursor, Copilot and the like). People should read [CONTRIBUTING.md](CONTRIBUTING.md), which explains how and why things are built. This file is the short list of rules and commands, with links into CONTRIBUTING.md for the detail, so the two don't drift apart.

CONTRIBUTING.md links to the user docs on the website (class.clottie.com/docs/). Read those in the repo instead: the website is built from the Markdown in `docs/`, so `class.clottie.com/docs/api.html#some-section` is `docs/api.md`, same heading. The files there match the code you're working on, while the website shows `main`.

## The checkout may be someone's real ClassDash

A ClassDash project keeps its settings, signed-in browser profile and school data next to its scripts, in the project folder itself. If `settings.json`, `browser-profile/` or files like `classes.json` sit in the repo root, this checkout is a live install with a real student's data. They're gitignored, but they're still there.

- Ask before running the collector, the API or setup scripts (`npm start`, `npm run full`, `npm run api`, `npm run login`, `node src/...`) in the checkout. They act on the real accounts and data. For testing, a throwaway project is usually enough (see Tests below).
- Ask before reading real school data into the conversation (teacher or classmate names, emails, class names, grades, assignments). People draw this line in different places: some already send it to a cloud AI through ClassDash's own AI features, others want it to stay on their computer. Follow what they say, and if they'd rather keep it private, give them a command to run and look at themselves.
- Their yes covers their own data, not other people's. A teacher's name, what and where they teach, their announcements and comments, and classmates' names belong to people who never agreed to an AI reading them and don't know it's happening: whatever you read goes to the AI company's servers. So even with the student's yes, keep other people's details out of the conversation when you can. Check data by its shape (counts, lengths, which fields are filled, text with letters and digits masked) rather than its words, and when you need to see actual text, say whose it is before you read it.
- Whatever they decide, real school data never goes into code, tests, commits, screenshots or pull requests. Never print tokens, keys or passwords: show only whether one is there, or its length.
- Any demo or test server you start needs `CLASSDASH_SECRETS_STORE=file`, so it keeps its secrets in a plain file in its own folder and never touches the system keychain, where the real install's TLS key and tokens live (`src/16-secrets.js`). Test code that might read a real secret prints only yes/no or a length, never the value.
- `./build.sh` rebuilds the Mac app and installs it into `/Applications`, replacing the installed one. Ask before running it, and don't run it while ClassDash is open.
- Stop only processes you started, by their PID. No `pkill` or `killall` by name: the browser and app helpers share names with the user's own.

## Commands

```bash
npm ci                # dependencies (once)
npm run test:setup    # test-only dependencies (jsdom) into test/node_modules (once)
npm test              # the whole suite, one line per file
npm test -- canvas    # only test files whose name contains "canvas"
```

Building, signing and releases are in [Building from source](CONTRIBUTING.md#building-from-source). The iPhone app is in `mobile/ios/` (SwiftUI, Xcode). The website is `site/`, and its docs pages are generated from `docs/` by `site/make-docs.js`. The website updates itself within about 5 minutes of a change reaching `main`, so whatever is merged there goes live: landing page, images and docs.

## Tests

Read [Tests](CONTRIBUTING.md#tests) before writing one. The short version:

- Plain Node scripts in `test/*.test.js`, one process each, no framework. A test never touches the project it's run from: `T.makeProject()` from `test/helpers.js` builds a throwaway project in the temp folder.
- The default language is Russian, so page tests that look for English text set `language: 'en'`.
- Test dependencies stay in `test/package.json`, not the root (the apps bundle the root `node_modules`).
- Tests for `electron/main.js` cut functions out of its source by comment markers. Renaming or moving one of those functions breaks them on purpose; the failure names the marker.
- CI runs the suite on Linux (Node 20 and 24) and macOS (Node 24). Keep it passing.

## Every change

- **One thing per pull request.** Split unrelated changes.
- **CHANGELOG.md:** anything people using ClassDash will notice gets one line under **Unreleased**, written for them, not for developers: a bold short title, then what changed and where to find it. Internal changes (tests, CI, contributor docs) don't get one.
- **Docs:** if it changes how something works, update `docs/`. A service's own page in `docs/services/` has a Code section for its files.
- **Home API changes** (`src/17-api.js`) affect the Home Assistant integration (ha-classdash) and the iPhone app. Say so in the pull request, and say what breaks if anything does. Endpoints are documented in `docs/api.md`.
- **Commits are signed off** (`git commit -s`), and contributions are licensed under MIT while ClassDash stays AGPL: see [Sending a change](CONTRIBUTING.md#sending-a-change-sign-off-and-license). The person you're working for is the one signing off, so tell them before you commit for them.
- **Say AI was used** in the pull request (the template has a box for it), and which tool.
- **Tested on a real system** is required in the template, and you can't do that part. Tell the person what to try on theirs.

## How the code is laid out

[How it is put together](CONTRIBUTING.md#how-it-is-put-together) has the file-by-file map. The parts agents most often miss:

- Each school platform is a service in `src/services/<service>/` with a `manifest.json` and an `index.js` the check calls through the bridge, `src/61-services.js`. A new service follows the same shape and gets its own docs page.
- `src/08-page.js` builds the page as plain generated HTML. After changing it, check the generated output, not only the generator: one bad escape once broke every script on the page for a week.
- The Mac app is `mac/16-summary.swift` and the Windows app is `electron/main.js`. They do the same jobs, so a change to one usually needs the other.
- Settings are read, written and validated in `src/19-settings.js`, and every setting is in the [Settings reference](CONTRIBUTING.md#settings-reference).

## Style

- Comments explain why, especially why the obvious approach doesn't work. Many existing ones record a real failure: keep them unless the code they explain is gone. No commented-out code.
- Fail loudly. A source that wasn't read is not a source that's empty: carry its last data over and show the problem. See [A few things learned the hard way](CONTRIBUTING.md#a-few-things-learned-the-hard-way).
- Interface text exists in Russian and English (`src/18-language.js`). Add both.
- Don't guess how a school platform's site or API behaves. Check it, or say it's an assumption.

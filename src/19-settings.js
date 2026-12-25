/**
 * Settings, all in one place.
 *
 * ── Why ──
 *
 * Before this, the school email, the Canvas address, and the wait timeouts
 * were written directly into the code, across four different files. While
 * the system lived on one laptop, that hurt nobody. But you can't publish
 * something like that: a stranger downloads the project and gets the
 * original user's email and class ids, and to run it themselves they'd
 * have to go edit the source.
 *
 * Now everything personal lives in `settings.json`, with `settings.example.json`
 * next to it — empty fields, safe to check into the repo.
 *
 * ── How to change it ──
 *
 *   through the gear icon on the summary page (easiest)
 *   node 19-settings.js --set email kto@to.net
 *   node 19-settings.js            (no args — prints current settings)
 *   by hand in settings.json
 *
 * ── Why the file might not exist ──
 *
 * And that's FINE. No file — defaults are used, the system still works.
 * Settings shouldn't be the thing nothing runs without: someone who just
 * downloaded the project should see it alive, not a list of errors.
 */

const fs = require('fs');
const path = require('path');
const { PROJECT_ROOT } = require('./00-project-root.js');
const secrets = require('./16-secrets.js');

const FILE = path.join(PROJECT_ROOT, 'settings.json');
// EXAMPLE stays on __dirname deliberately: it's a template-sibling file
// (settings.example.json), always shipped right next to this script (real
// deploy, test scratch, and now this checkout's own src/ too) — never
// personal data, so it's never one level up like FILE can be.
const EXAMPLE = path.join(__dirname, 'settings.example.json');

/**
 * Default values. This is also the whole list of what can be configured
 * at all: a key not in this list can't be set from outside either.
 *
 * The `allowed` check isn't for show. Values arrive from the page via a
 * napominalka:// link — that is, from outside. Without a key whitelist,
 * anything could be written there under any name.
 */
const DEFAULTS = {
  // School email. Gets substituted into links as ?authuser=
  // Without it Google opens the class under the personal account and
  // says "Class not found" — confirmed by hand.
  email: '',

  // Account index in Google's multi-login inside the Playwright profile.
  // The profile is dedicated and has one account in it, hence 0.
  account: 0,

  // School Canvas address. Empty — Canvas isn't read at all.
  canvas: '',

  // The two ways of reading Canvas, each with its own switch. Both on by
  // default, which is what makes existing installs (an address, no token)
  // keep reading exactly as before with no migration:
  //   canvasApiEnabled  — with an access token filled in, Canvas is read
  //                       through the API: no browser, no sign-in.
  //   canvasSsoEnabled  — Canvas is read through the browser's signed-in
  //                       session (the Google single sign-on way). With the
  //                       API on AND filled in, this is only the FALLBACK,
  //                       used when the API can't be read (a token that has
  //                       expired, say); otherwise it's the way.
  // Both need the address above. See canvasPlan() below.
  canvasApiEnabled: true,
  canvasSsoEnabled: true,

  // Canvas access token — Canvas → Account → Settings → "New Access Token".
  // What ClassDash signs in to Canvas's API with (10-canvas.js). It acts as
  // the person for everything they can do in Canvas, so it's a credential:
  // masked in the panel, never logged, never copied into another file (the
  // "what was applied" record below keeps only a fingerprint of it).
  canvasToken: '',

  // Renew that token before it runs out (services/canvas/20-token-renew.js):
  // the token makes its own replacement and the old one is deleted. Off
  // unless chosen, since it creates tokens in the person's Canvas account.
  // Stays on each computer, like the token itself (not in 58-sync.js's list).
  canvasTokenRenew: false,

  // Interface language: ru or en.
  language: 'ru',

  // Full-summary hours: reminds about everything on fire at these hours.
  summaryHours: [8, 18],

  // Classes that don't need reading. By name, as in Classroom.
  exclusions: [],

  // Wait timeouts, milliseconds.
  classTimeoutMs: 60000,   // a normal class
  emptyTimeoutMs: 8000,    // a class that never had any assignments
  passLimitMs: 300000,     // longer than this — treated as hung and aborted

  // Checks that use less of the computer (80-light-checks.js, and collect()
  // in 05-playwright-draft.js). All three keep a check as it always was
  // until they're changed.
  //   lightChecks       how many classes are read at once: 0 is all of them,
  //                     1 or 2 is slower with far fewer tabs open
  //   edpuzzleOwnWindow a full check reads everything else in a hidden
  //                     browser first, closes it, and opens the window
  //                     Edpuzzle needs for Edpuzzle alone
  //   showCheckBrowser  the check's browser on the screen, to watch it work
  lightChecks: 0,
  edpuzzleOwnWindow: false,
  showCheckBrowser: false,

  // Home API port.
  apiPort: 8734,

  // Notifications on a computer that follows another (77-follower-news.js). Its
  // own choice, not shared, and off: the computer it follows notifies already.
  followerNotify: false,

  // Whether Google Classroom is read at all. On by default: it's what this
  // project started as, and everyone who set it up before this existed has
  // it. Turning it off is what lets a school that only uses Canvas run with
  // NO BROWSER at all — Classroom and Edpuzzle are the two sources that
  // can't be read without one (Canvas can, with an access token), so with
  // both off and a token set there's nothing left to launch one for. The
  // school email then has no use either. See browserNeeded() in
  // 05-playwright-draft.js.
  classroomEnabled: true,

  // The little key shown beside each filter (and the shortcut in the header
  // buttons' tooltips) for the keyboard shortcuts in 08-page.js. Only the
  // hints: the shortcuts themselves work either way.
  showKeyHints: true,

  // The number of connected clients in the sidebar. Off unless asked for: it's a
  // detail most people have no use for, and Settings → API lists them anyway.
  showClientCount: false,

  // Start the app when this person signs in to the computer (the app sets
  // its own login item from this, see electron/main.js and
  // 16-summary.swift). Off unless they turn it on: an app opening itself
  // at every sign-in is something to choose, not to find.
  openAtLogin: false,
  // The Clottie sound with the boot screen as the app opens (16-summary.swift,
  // electron/main.js). Off unless chosen: the app gets opened in class.
  bootSound: false,
  // Beta versions: the apps' update check offers pre-releases too
  // (16-summary.swift, electron/main.js).
  betaUpdates: false,

  // Whether the API server (17-api.js) also answers the home network, not
  // just this computer. The server itself always runs: the app's own window
  // is one of its clients (and so is a browser on this computer), and it
  // only ever listens on 127.0.0.1 unless this is on. Off by default: on,
  // homework, announcements and grades are reachable from every device on
  // the network (encrypted and behind the key, but reachable), and a laptop
  // goes to school and public Wi-Fi too, so it's a deliberate choice.
  //
  // It replaced apiEnabled (the server on at all) and apiNetwork (on the
  // LAN, when on) in v3: a settings.json from before then that had both on
  // reads as on, so Home Assistant keeps reaching it (see read()).
  apiLan: false,

  // Path to the browser executable — override only. Empty (default) —
  // uses this project's own Brave from .browser/ if it's installed
  // (npm run setup-browser), otherwise the system's Google Chrome.
  // Do NOT point this at a browser you use every day: see 20-browser.js
  // for why that can cost you your cookies and extensions.
  browserPath: '',

  // An assignment with no due date at all still needs doing, so by
  // default it's treated as due tomorrow — see the comment in
  // sortIntoBuckets in 05-playwright-draft.js for why. Set this to false
  // to instead treat undated assignments like materials: shown once,
  // never marked as due soon.
  treatUndatedAsUrgent: true,

  // A class with no announcement and no assignment/material in
  // staleMonths, across ANY platform, gets treated as stale and skipped
  // going forward — the same idea Edpuzzle's own updatedAt check
  // started as (archiving a course on Classroom's side does nothing to
  // Edpuzzle's own class list, which keeps reporting it active
  // indefinitely — confirmed live, an actually-archived class's
  // updatedAt sat untouched for 11+ months while a real one updated
  // same-day), generalized: Classroom and Canvas classes go quiet for
  // the same real-world reason (the class ended, or was never really
  // active), they just don't have Edpuzzle's own native updatedAt field
  // to check, so staleness there is judged from this project's own
  // memory of what it's ever seen for that class instead — see
  // classLastActivity() in 05-playwright-draft.js.
  skipStaleClasses: true,

  // How long a class can go quiet before skipStaleClasses treats it as
  // stale. 1–12 months; the settings panel's slider enforces that range,
  // this default (3) matches what was previously hardcoded.
  staleMonths: 3,

  // Photos attached to announcements are saved for each class's newest
  // this-many announcements (39-announcement-photos.js); 0 saves none.
  // 0–100, the Display section's slider.
  announcementPhotos: 10,

  // Off by default: a class this project has NEVER recorded a single
  // announcement or assignment/material for (not "quiet for a while" —
  // genuinely nothing, ever) still gets listed by showEmptyClasses,
  // which can't tell "always been empty" apart from "quiet for now".
  // This is purely about what showEmptyClasses's fill-in shows — it
  // doesn't skip fetching the class the way skipStaleClasses does,
  // since a class with zero history yet might just be brand new.
  hideInactiveClasses: false,

  // Off by default: the class filter only ever lists classes that
  // currently have something due, overdue, or removed — a class with
  // nothing outstanding just doesn't appear. Turn this on to always list
  // every known class (Classroom, Canvas, and Edpuzzle) with a 0 next to
  // the ones with nothing going on, instead of them disappearing.
  showEmptyClasses: false,

  // Automatic fresh checks — the app's own scheduler (see
  // setupAutoFreshCheck() in 16-summary.swift), NOT the collector's own
  // every-10-minutes cron. 0 disables auto-fresh-checking for that
  // state entirely. Both off by default: a fresh check opens a visible
  // Edpuzzle browser window and takes about a minute, so this is
  // opt-in, not something that starts popping up windows the moment
  // someone updates.
  //
  // Two separate numbers because a fresh check firing on its own has a
  // real cost only while someone might actually be at the machine —
  // freshCheckAwakeMinutes (display on) can stay conservative or off,
  // freshCheckAsleepMinutes (display asleep — nobody there to
  // interrupt) can be much shorter without it mattering. "Asleep" here
  // means the DISPLAY specifically, not full system sleep — see that
  // function's own comment for why.
  freshCheckAwakeMinutes: 0,
  freshCheckAsleepMinutes: 0,

  // TRUE by default — unlike the two minute settings above, which
  // default OFF. Once someone has actually turned auto-fresh-checking
  // on for either state, running it only while plugged in is the safer
  // posture: it means a laptop can never have this feature quietly
  // draining its battery, without needing to think about it or tune
  // the interval down to compensate. Checked via IOKit's power-source
  // API (isOnACPower() in 16-summary.swift), not device-model-sniffed
  // — a desktop with no battery at all always reads as "on AC" from
  // that API, so this is a genuine no-op there, never something that
  // needs turning off just because the machine happens to be a Mac mini.
  freshCheckOnlyWhenCharging: true,

  // Hours with no automatic checks (71-check-pause.js), every day, in this
  // computer's own time zone. They can cross midnight. Off by default. Check
  // now always works during them. "HH:MM"; the same time twice is no hours.
  quietHours: false,
  // Listens for Google Classroom saying something changed, and checks then
  // (services/classroom/17-classroom-push.js). Works with the two intervals
  // above off too. Off by default: it opens a hidden browser for a few
  // seconds about every 15 minutes.
  classroomPush: false,
  quietHoursStart: '23:00',
  quietHoursEnd: '06:00',

  // TRUE by default — Edpuzzle collection is opt-OUT, not opt-in,
  // unlike Canvas (which is naturally off until an address is typed
  // in). At some schools every Edpuzzle assignment a teacher posts also
  // gets announced through Google Classroom, making Edpuzzle itself
  // redundant to actually fetch — and fetching it isn't free: it's the
  // one platform that needs a real, visible browser window (see
  // 11-edpuzzle.js), so turning this off also means a full check no
  // longer ever needs to switch desktops. Turning it off here overrides
  // BOTH triggers that would otherwise read it — the twice-daily digest
  // hours and a manual Fresh check alike (see withEdpuzzle in
  // 05-playwright-draft.js) — since "I don't need Edpuzzle" means just
  // that, not "except when I click the button myself".
  edpuzzleEnabled: true,

  // Diagnostics forwarding — purely a development aid, off by default
  // (empty URL) and deliberately NOT exposed in the settings panel UI:
  // nothing an ordinary user needs to see or toggle, just two raw
  // settings.json fields a developer sets by hand (or `node
  // 19-settings.js --set`, or a direct /api/settings call) when they
  // want a specific install's own console output showing up on another
  // computer's ClassDash in real time — see 27-diagnostics-forward.js
  // and /api/diagnostics/logs in 17-api.js. diagnosticsForwardUrl is
  // the OTHER computer's own Home API address (e.g.
  // https://192.168.1.50:8734); diagnosticsForwardToken is THAT
  // computer's bearer token, not this one's — a separate credential
  // this install needs to authenticate itself as an outbound client,
  // same as any other Home API caller would.
  diagnosticsForwardUrl: '',
  diagnosticsForwardToken: '',

  // The two view toggles at the bottom of the filter panel ("show muted
  // and hidden", "show removed"). They lived only in the page's DOM, so
  // every refresh — including the automatic one when the app comes back
  // to the front — put them back to off. Stored here, not in the
  // browser's own storage: the page is a file:// document, where that
  // storage isn't reliably kept across launches, while this file is.
  // Not shown in the settings panel — the toggles themselves are the UI.
  filterShowHidden: false,
  filterShowRemoved: false,

  // Which class / type / due-range boxes in the filter panel are UNCHECKED.
  // The unchecked ones, not the checked ones, on purpose: the options on
  // offer change with the data (a new class appears, a range empties), and
  // "everything is on unless you turned it off" is the only shape that
  // still means the right thing when they do — a class that shows up next
  // week starts checked, instead of silently missing from a saved list of
  // what was checked. See the filterState kind in validate() below.
  filterUnchecked: { cls: [], type: [], days: [] },

  // Class links: several platforms' classes shown as one, or one class
  // shown under a nicer name. [{ name, classes: [real names] }]. Display
  // only (see 29-class-links.js): what gets read never changes.
  classLinks: [],

  // Assignment links (31-assignment-links.js) only between assignments in
  // the same class — the class as shown, so class links count.
  assignmentLinksSameClass: true,

  // Point out assignments that look like the same work on two platforms
  // (73-link-suggestions.js). Only ever a line on the card; a click links them.
  assignmentLinkSuggestions: true,

  // AI (37-ai.js): off until a provider is picked. The local ones (apple,
  // ollama, lmstudio, foundry) keep class text on this computer; the cloud ones
  // (codex, claudecode, openai, anthropic, gemini) work only once their id is in
  // aiAgreed, the box on the panel stating that provider's age rule and
  // that class text goes to them. aiModel empty means the provider's
  // default; aiLocalUrl empty means Ollama's or LM Studio's usual address.
  // The keys are credentials, like canvasToken.
  aiProvider: 'none',
  aiModel: '',
  aiLocalUrl: '',
  // aiProvider, aiModel and aiLocalUrl are the announcement scan's AI,
  // picked under Settings → AI → Announcements (aiLocalUrl: the address it
  // was found at). The chats' own pick (the AI pane, the Grades center;
  // 37-ai.js chatSettings) is below: empty means the scan's.
  aiChatProvider: '',
  aiChatEffort: '',
  // How hard the announcement scan's AI thinks (37-ai.js effortToSend):
  // empty is the usual, medium where it can be told.
  aiEffort: '',
  // An address typed in Settings → AI for Ollama or LM Studio somewhere
  // other than its usual one (another computer at home); empty: the usual.
  aiOllamaUrl: '',
  aiLmstudioUrl: '',
  aiChatModel: '',
  aiChatUrl: '',
  // Whether a local AI thinks in the chats (Ollama skips it when off).
  // No longer on the page: the model picker's Thinking off/on took its
  // place, but one turned off before still counts until a level is picked.
  aiThinking: true,
  // Announcement scan (38-announcement-scan.js): tell the AI to leave out
  // classwork, so only work for outside class becomes a reminder.
  aiSkipClasswork: false,
  // The automatic announcement scan with a model on this computer (Ollama, LM
  // Studio...): only while the screen is off, and only with this much memory
  // free (GB; 0 = don't check). See mayScanNow in 38-announcement-scan.js.
  aiScanOnlyIdle: true,
  aiScanMinFreeGb: 4,
  aiOpenaiKey: '',
  aiAnthropicKey: '',
  aiGeminiKey: '',
  aiAgreed: [],
  // ClassDash's tools as an MCP server for other AI apps the person adds it
  // to themselves (48-mcp.js): off until they turn it on, and grades only
  // with their own box too. The AI sidebar doesn't need either.
  aiMcpExternal: false,
  aiMcpGrades: false,

  // Grades (40-grades.js): off until a provider is picked. The only one so
  // far is Aequitas Q ('q'). The address is the whole address of the
  // district's Q login page, path included (Q never sits at the root). The
  // password is NOT here: it's in the macOS keychain (or grades-secret.json
  // where there's none), saved by its own action, never through this file.
  gradesProvider: 'none',
  gradesAddress: '',
  gradesUsername: '',
  // The Hide button on the page's Grades list: the grades are masked (the
  // class names stay), for when someone's looking over your shoulder.
  // Remembered here so it stays hidden across reloads; the API ignores it.
  gradesHidden: false,
  // The page's sidebar folded down to its icons (its fold button). Remembered
  // here, like gradesHidden, so a reload doesn't unfold it.
  navCollapsed: false,
  // Cards taken off the dashboard in its edit mode (DASH_CARDS below);
  // + Add card puts them back.
  dashHidden: [],
  // The school-trend Easter eggs found so far (85-trends.js), for the archive
  // in Settings → System.
  trendsFound: [],
  // Cloud AIs the Grades center's sidebar may send grades and teacher
  // comments to (41-grades-center.js): the box in the sidebar. Separate
  // from aiAgreed, which only covers announcement text.
  gradesAiAgreed: [],
  // Category weights the person typed in for a Q class (Q never shows
  // them): { "<class>": { "<category>": percent } }. See 40-grades.js.
  gradesWeights: {},
  // A notification when a class's grade changes (45-grade-history.js):
  // 'all', 'drops' (only when it goes down) or 'off'.
  gradeAlerts: 'all',
  // How grades look on this computer (Settings → Grades). Not shared with a
  // follower: each screen keeps its own.
  // The Grades center's graphs stay full size on a folded class; off, a
  // folded class shows a small one beside its grade, the full one inside.
  gradeGraphBig: true,
  // A letter the school didn't give, guessed from the percent (90+ A, 80+ B,
  // …, never a + or −) and marked with a *.
  gradeGuess: true,
  // Each letter in its own color; A+ and A− take A's.
  gradeColors: false,
  gradeColorA: '#1f9d55', gradeColorB: '#2f6fed', gradeColorC: '#c99a00', gradeColorD: '#e8700a', gradeColorF: '#d62828',
  // The Grades center without its AI chat.
  gradesAiHidden: false,
  // Guess my grade (70-grade-game.js): off until switched on; the AI only
  // answers typed questions with its own switch.
  gradeGame: false,
  gradeGameWords: 'final, exam, midterm, test',
  gradeGameAi: false,
};

// The dashboard's cards that edit mode can take off. The assignment lists
// themselves can't be.
const DASH_CARDS = ['filters', 'reminders', 'grades', 'calendar', 'announcements', 'transcripts'];

const TYPES = {
  email: 'string', canvas: 'string', canvasToken: 'token', language: 'language',
  account: 'number', classTimeoutMs: 'timeLimit', emptyTimeoutMs: 'timeLimit',
  treatUndatedAsUrgent: 'boolean', skipStaleClasses: 'boolean',
  showEmptyClasses: 'boolean', hideInactiveClasses: 'boolean',
  apiLan: 'boolean', followerNotify: 'boolean',
  staleMonths: 'staleMonths',
  announcementPhotos: 'announcementPhotos',
  passLimitMs: 'timeLimit', apiPort: 'number',
  lightChecks: 'lightChecks', edpuzzleOwnWindow: 'boolean', showCheckBrowser: 'boolean',
  freshCheckAwakeMinutes: 'freshCheckInterval', freshCheckAsleepMinutes: 'freshCheckInterval',
  freshCheckOnlyWhenCharging: 'boolean', quietHours: 'boolean', classroomPush: 'boolean', quietHoursStart: 'clock', quietHoursEnd: 'clock', edpuzzleEnabled: 'boolean', classroomEnabled: 'boolean',
  canvasApiEnabled: 'boolean', canvasSsoEnabled: 'boolean', canvasTokenRenew: 'boolean', showKeyHints: 'boolean', showClientCount: 'boolean', openAtLogin: 'boolean', bootSound: 'boolean', betaUpdates: 'boolean',
  summaryHours: 'numbers', exclusions: 'strings', browserPath: 'string',
  diagnosticsForwardUrl: 'string', diagnosticsForwardToken: 'string',
  filterShowHidden: 'boolean', filterShowRemoved: 'boolean',
  filterUnchecked: 'filterState', classLinks: 'classLinks', assignmentLinksSameClass: 'boolean', assignmentLinkSuggestions: 'boolean',
  aiProvider: 'aiProvider', aiModel: 'aiModel', aiLocalUrl: 'aiLocalUrl', aiChatProvider: 'aiChatProvider', aiChatEffort: 'aiEffort', aiEffort: 'aiEffort', aiChatModel: 'aiModel', aiChatUrl: 'aiLocalUrl', aiOllamaUrl: 'aiLocalUrl', aiLmstudioUrl: 'aiLocalUrl', aiThinking: 'boolean', aiSkipClasswork: 'boolean', aiAgreed: 'aiAgreed', aiMcpExternal: 'boolean', aiMcpGrades: 'boolean',
  aiOpenaiKey: 'token', aiAnthropicKey: 'token', aiGeminiKey: 'token',
  gradesProvider: 'gradesProvider', gradesAddress: 'gradesAddress', gradesUsername: 'string', gradesHidden: 'boolean', navCollapsed: 'boolean', dashHidden: 'dashCards', trendsFound: 'trends', gradesAiAgreed: 'aiAgreed', gradesWeights: 'gradesWeights',
  gradeAlerts: 'gradeAlerts',
  gradeGraphBig: 'boolean', gradeGuess: 'boolean', gradeColors: 'boolean', gradesAiHidden: 'boolean',
  gradeGame: 'boolean', gradeGameWords: 'string', gradeGameAi: 'boolean',
  gradeColorA: 'color', gradeColorB: 'color', gradeColorC: 'color', gradeColorD: 'color', gradeColorF: 'color',
  aiScanOnlyIdle: 'boolean', aiScanMinFreeGb: 'number',
};

/** Whether settings.json is there but can't be read as JSON (a slip while
 *  editing it by hand): why, or ''. An empty file has nothing in it to lose. */
function brokenFile() {
  let text;
  try { text = fs.readFileSync(FILE, 'utf8'); } catch (e) { return e.code === 'ENOENT' ? '' : e.message; }
  if (!text.trim()) return '';
  try { JSON.parse(text); return ''; } catch (e) {
    // Only where, not JSON's own words: they quote what's around it.
    const at = /position (\d+)/.exec(e.message);
    return at ? `line ${text.slice(0, Number(at[1])).split('\n').length}` : 'it isn\'t valid JSON';
  }
}

/** Writes settings.json whole or not at all: another process reading halfway
 *  through a plain write saw a broken file and carried on with the defaults.
 *  Refuses while the file has a mistake in it, since what's about to be saved
 *  was read as defaults and would replace everything in it. */
function writeWhole(data) {
  const broken = brokenFile();
  if (broken) throw new Error(`settings.json has a mistake in it (${broken}). Fix it first, so your settings aren't lost`);
  const text = JSON.stringify(data, null, 2);
  const temp = `${FILE}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(temp, text, { mode: 0o600 });
    fs.renameSync(temp, FILE);
  } catch {
    // Windows won't replace a file another program has open.
    try { fs.unlinkSync(temp); } catch { /* never made */ }
    fs.writeFileSync(FILE, text, { mode: 0o600 });
  }
  lockDown();
}

// Time limits, and the shortest that can work. Empty used to be saved as 0,
// which ended every check as it started.
const SHORTEST_MS = { classTimeoutMs: 1000, emptyTimeoutMs: 1000, passLimitMs: 30000 };

function read() {
  const result = { ...DEFAULTS };
  if (!fs.existsSync(FILE)) return result;
  let own;
  try {
    own = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    for (const key of Object.keys(DEFAULTS)) {
      if (own[key] !== undefined && own[key] !== null) result[key] = own[key];
    }
    for (const key of Object.keys(SHORTEST_MS)) if (!(Number(result[key]) > 0)) result[key] = DEFAULTS[key];
    // From before v3: the Home API on and on the network is LAN access on.
    if (own.apiLan === undefined && own.apiEnabled === true && own.apiNetwork !== false) result.apiLan = true;
  } catch (e) {
    // A broken file shouldn't stop the collection run: say so and carry
    // on with defaults. Staying silent here isn't an option — the person
    // will be left guessing why their edit didn't take effect.
    console.warn(`couldn't parse settings.json (${e.message}) — falling back to defaults`);
    return result;
  }
  addSecrets(own, result);
  return result;
}

// The credentials aren't in settings.json but in 16-secrets.js's store. A
// key still in the file (written by a version before that, or typed in by
// hand) wins over the store. Reading never moves it: that's moveSecrets(),
// once at server start, and any save. A read with side effects once moved a
// real token out of a developer's own project when a test only loaded the
// code from there.
const hasText = v => typeof v === 'string' && !!v.trim();
let warnedSecrets = false;
function storedSecrets(own) {
  try { return secrets.load(own.savedSecrets); } catch (e) {
    if (!warnedSecrets) console.warn(`couldn't read the saved keys (${e.message})`);
    warnedSecrets = true;
    return {};
  }
}
// The store is only asked when a key is actually used. Most processes the
// server starts (a page redraw after every tap, for one) never touch one,
// and on Windows each ask starts PowerShell to decrypt, most of a second.
// Spreading or copying the settings still reads them, as before.
// read()'s results whose listed keys haven't been read yet, so hasValue()
// can say a key is there without opening the store.
const unread = new WeakMap();
function addSecrets(own, result) {
  let stored = null;
  const listed = new Set();
  unread.set(result, listed);
  for (const key of secrets.KEYS) {
    if (hasText(own[key])) continue;
    // savedSecrets lists every saved key, so one it doesn't list isn't
    // there. A file without it (restored, written by hand) asks the store.
    if (own.savedSecrets && !own.savedSecrets[key]) continue;
    const fallback = result[key];
    if (own.savedSecrets) listed.add(key);
    Object.defineProperty(result, key, {
      enumerable: true, configurable: true,
      get() {
        if (!stored) stored = storedSecrets(own);
        listed.clear();
        return hasText(stored[key]) ? stored[key] : fallback;
      },
      set(value) { Object.defineProperty(result, key, { value, enumerable: true, configurable: true, writable: true }); },
    });
  }
}

/** Whether a setting has text, without opening the store for a key that
 *  settings.json lists as saved (a Canvas check only needs to know there's
 *  a token, not what it is). */
function hasValue(settings, key) {
  const listed = unread.get(settings);
  const d = Object.getOwnPropertyDescriptor(settings, key);
  if (listed && listed.has(key) && d && d.get) return true;
  return hasText(settings[key]);
}

/** Moves keys an older version left in settings.json into the store (server
 *  start, 17-api.js). Quiet: a failure leaves them where they are, working. */
function moveSecrets() {
  let own;
  try { own = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { return; }
  if (!secrets.KEYS.some(key => hasText(own[key]))) return;
  try { saveFile(read()); } catch (e) { console.warn(`couldn't move the keys out of settings.json (${e.message})`); }
}

/**
 * Validates and coerces a value into its proper shape.
 * Returns {ok, value} or {ok: false, why}.
 */
function validate(key, raw) {
  if (!(key in DEFAULTS)) return { ok: false, why: `no such setting: ${key}` };
  const kind = TYPES[key];

  if (kind === 'filterState') {
    // {cls: [...], type: [...], days: [...]} — each a list of the values
    // left unchecked. Anything else is refused rather than trimmed: this
    // arrives from the page, and the caps keep a broken or hostile one
    // from making settings.json enormous. A string is parsed first so
    // `--set filterUnchecked '{"cls":[]}'` works from the command line.
    let obj = raw;
    if (typeof raw === 'string') {
      try { obj = JSON.parse(raw); } catch { return { ok: false, why: 'needs to be JSON like {"cls":[],"type":[],"days":[]}' }; }
    }
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
      return { ok: false, why: 'needs to be an object of lists' };
    }
    const out = { cls: [], type: [], days: [] };
    for (const group of Object.keys(out)) {
      const list = obj[group] === undefined ? [] : obj[group];
      if (!Array.isArray(list) || list.length > 500 ||
          list.some(v => typeof v !== 'string' || v.length > 300)) {
        return { ok: false, why: group + ' needs to be a list of up to 500 short strings' };
      }
      out[group] = list;
    }
    return { ok: true, value: out };
  }
  if (kind === 'classLinks') {
    // A string is parsed first: the page sends it from a hidden JSON field,
    // and it works from the command line the same way.
    let list = raw;
    if (typeof raw === 'string') {
      try { list = JSON.parse(raw || '[]'); } catch { return { ok: false, why: 'needs to be JSON like [{"name":"...","classes":["..."]}]' }; }
    }
    if (!Array.isArray(list) || list.length > 200) return { ok: false, why: 'needs to be a list of links' };
    const out = [], names = new Set(), members = new Set();
    for (const link of list) {
      if (!link || typeof link !== 'object') return { ok: false, why: 'each link needs a name and classes' };
      const classes = [...new Set((Array.isArray(link.classes) ? link.classes : [])
        .map(c => String(c).trim()).filter(Boolean))];
      // No name typed: its class with the most assignments (defaultName).
      const name = String(link.name || '').trim() ||
        (classes.length ? require('./29-class-links.js').defaultName(classes) : '');
      if (!name && !classes.length) continue;   // a blank row left in the panel
      if (!classes.length) return { ok: false, why: `"${name}" needs at least one class` };
      if (name.length > 200 || classes.length > 50 || classes.some(c => c.length > 300)) {
        return { ok: false, why: `"${name}" is too long` };
      }
      if (names.has(name)) return { ok: false, why: `two links are both named "${name}"` };
      names.add(name);
      for (const c of classes) {
        if (members.has(c)) return { ok: false, why: `"${c}" is in two links` };
        members.add(c);
      }
      out.push({ name, classes });
    }
    return { ok: true, value: out };
  }
  if (kind === 'announcementPhotos') {
    const n = Math.round(Number(raw));
    if (!Number.isFinite(n) || n < 0 || n > 100) {
      return { ok: false, why: 'needs to be a whole number of announcements, 0 to 100' };
    }
    return { ok: true, value: n };
  }
  if (kind === 'staleMonths') {
    // A whole number of months, 1–12 — matching the settings panel's
    // own slider exactly, so nothing outside what the UI can even
    // produce gets silently accepted from some other caller.
    const n = Math.round(Number(raw));
    if (!Number.isFinite(n) || n < 1 || n > 12) {
      return { ok: false, why: 'needs to be a whole number of months, 1 to 12' };
    }
    return { ok: true, value: n };
  }
  if (kind === 'freshCheckInterval') {
    // 0 (off) or at least 10 minutes — nothing in between. A Fresh
    // check opens a real browser window and takes about a minute on
    // its own; a plain 'number' here used to accept literally any
    // positive value, including something like 5. Confirmed live: 5
    // minutes, sustained for a few hours while the display was asleep,
    // meant a full Chromium-based browser launch and teardown roughly
    // every 5-8 minutes around the clock — real memory pressure into
    // swap and a pile of leftover Brave helper processes, bad enough
    // the user had to force-quit them by hand. 10 minutes leaves real
    // margin over that ~1-minute runtime instead of asking the
    // previous launch to barely finish before the next one starts.
    const n = Number(raw);
    if (!Number.isFinite(n) || n < 0) return { ok: false, why: 'needs to be a number' };
    if (n > 0 && n < 10) return { ok: false, why: 'needs to be 0 (off) or at least 10 minutes' };
    return { ok: true, value: n };
  }
  if (kind === 'clock') {
    const clock = require('./71-check-pause.js').parseClock(raw);
    if (!clock) return { ok: false, why: 'needs to be a time like 23:00' };
    return { ok: true, value: clock.map(n => String(n).padStart(2, '0')).join(':') };
  }
  if (kind === 'timeLimit') {
    if (raw === null || String(raw).trim() === '') return { ok: true, value: DEFAULTS[key] };
    const n = Number(raw);
    if (!Number.isFinite(n) || n < SHORTEST_MS[key]) return { ok: false, why: `needs to be at least ${SHORTEST_MS[key]} (milliseconds)` };
    return { ok: true, value: n };
  }
  if (kind === 'number') {
    const n = Number(raw);
    if (!Number.isFinite(n) || n < 0) return { ok: false, why: 'needs to be a number' };
    return { ok: true, value: n };
  }
  if (kind === 'gradesProvider') {
    const id = String(raw).trim();
    if (id !== 'none' && id !== 'q') return { ok: false, why: `no such grades provider: ${id}` };
    return { ok: true, value: id };
  }
  if (kind === 'lightChecks') {
    const n = String(raw).trim();
    if (!['0', '1', '2'].includes(n)) return { ok: false, why: 'needs to be 0 (every class at once), 1 or 2' };
    return { ok: true, value: Number(n) };
  }
  if (kind === 'gradeAlerts') {
    const mode = String(raw).trim();
    if (!['all', 'drops', 'off'].includes(mode)) return { ok: false, why: `no such grade alert setting: ${mode}` };
    return { ok: true, value: mode };
  }
  if (kind === 'color') {
    // What <input type="color"> sends: #rrggbb.
    const c = String(raw).trim().toLowerCase();
    if (!/^#[0-9a-f]{6}$/.test(c)) return { ok: false, why: 'needs to be a color like #1f9d55' };
    return { ok: true, value: c };
  }
  if (kind === 'gradesAddress') {
    // Kept as typed (trimmed), so the field shows what was entered; empty
    // is fine (grades off), anything else has to be a web address.
    const text = String(raw).trim();
    if (text && !require('./services/q/40-grades.js').portalBase(text)) return { ok: false, why: 'needs to be the address of your Q login page' };
    return { ok: true, value: text };
  }
  if (kind === 'aiProvider') {
    const id = String(raw).trim();
    if (id !== 'none' && !require('./37-ai.js').PROVIDER_IDS.includes(id)) return { ok: false, why: `no such AI provider: ${id}` };
    // aiProvider is the announcement scan's, which runs by itself: not one
    // that's for chats only (Claude Code, 37-ai.js).
    if (id !== 'none' && !require('./37-ai.js').scanAllowed(id)) return { ok: false, why: `${require('./37-ai.js').PROVIDERS[id].label} is for chats only, it can't read announcements by itself` };
    return { ok: true, value: id };
  }
  if (kind === 'aiEffort') {
    const e = String(raw).trim();
    if (e && !require('./37-ai.js').EFFORTS.includes(e)) return { ok: false, why: `no such effort: ${e}` };
    return { ok: true, value: e };
  }
  if (kind === 'aiChatProvider') {
    const id = String(raw).trim();
    if (id && !require('./37-ai.js').PROVIDER_IDS.includes(id)) return { ok: false, why: `no such AI provider: ${id}` };
    return { ok: true, value: id };
  }
  if (kind === 'gradesWeights') {
    // A class's categories and their weights, 0 to 100 each. A blank or
    // missing weight is left out; a class with none left is dropped.
    let map = raw;
    if (typeof raw === 'string') { try { map = JSON.parse(raw || '{}'); } catch { return { ok: false, why: 'needs to be JSON like {"Class": {"Tests": 40}}' }; } }
    if (!map || typeof map !== 'object' || Array.isArray(map) || Object.keys(map).length > 100) return { ok: false, why: 'needs to be classes and their category weights' };
    const out = {};
    for (const [cls, cats] of Object.entries(map)) {
      if (!cats || typeof cats !== 'object' || Array.isArray(cats) || cls.length > 300 || Object.keys(cats).length > 50) return { ok: false, why: `"${cls}" needs categories and weights` };
      const one = {};
      for (const [cat, w] of Object.entries(cats)) {
        if (w === null || w === '' || w === undefined) continue;
        const n = Number(w);
        if (!isFinite(n) || n < 0 || n > 100 || cat.length > 300) return { ok: false, why: `a weight is a percent from 0 to 100 ("${cat}")` };
        one[cat] = n;
      }
      if (Object.keys(one).length) out[cls] = one;
    }
    return { ok: true, value: out };
  }
  if (kind === 'dashCards') {
    // Which dashboard cards are off. Only known ids, each once.
    const list = Array.isArray(raw) ? raw : String(raw || '').split(',');
    const out = [...new Set(list.map(x => String(x).trim()).filter(Boolean))];
    if (out.some(x => !DASH_CARDS.includes(x))) return { ok: false, why: 'unknown dashboard card' };
    return { ok: true, value: out };
  }
  if (kind === 'trends') {
    const list = Array.isArray(raw) ? raw : String(raw || '').split(',');
    const out = [...new Set(list.map(x => String(x).trim()).filter(Boolean))];
    if (out.some(x => !require('./85-trends.js').TREND_IDS.includes(x))) return { ok: false, why: 'unknown trend' };
    return { ok: true, value: out };
  }
  if (kind === 'aiAgreed') {
    // Which cloud providers' boxes are ticked. Only known ids, each once.
    const list = Array.isArray(raw) ? raw : String(raw || '').split(',');
    const ids = require('./37-ai.js').PROVIDER_IDS;
    const out = [...new Set(list.map(x => String(x).trim()).filter(Boolean))];
    if (out.some(x => !ids.includes(x))) return { ok: false, why: 'unknown AI provider in the agreed list' };
    return { ok: true, value: out };
  }
  if (kind === 'aiModel') {
    const m = String(raw).trim();
    if (m.length > 200 || /[\s"'`]/.test(m)) return { ok: false, why: 'a model name has no spaces or quotes' };
    return { ok: true, value: m };
  }
  if (kind === 'aiLocalUrl') {
    // Empty is the provider's usual address. Otherwise it has to be on
    // this computer or the home network, or "local" wouldn't be true.
    const u = String(raw).trim();
    if (u && !require('./37-ai.js').localAddress(u)) {
      return { ok: false, why: 'the AI server address has to be on this computer or your home network (like http://localhost:11434/v1)' };
    }
    return { ok: true, value: u };
  }
  if (kind === 'token') {
    // Trimmed like every string, and refused if anything is left inside
    // that isn't part of a token: a token is one unbroken run of characters,
    // so a space or a line break means more than the token got pasted (a
    // whole sentence of instructions, say), and sending that as a header
    // would just fail in a confusing way later.
    const t = String(raw).trim();
    // The settings panel's stand-in for a saved key (16-secrets.js), with
    // something typed after it: never a real key.
    if (t.includes('\u2022')) return { ok: false, why: 'type or paste the whole new key in place of the dots' };
    if (/\s/.test(t)) return { ok: false, why: 'a token has no spaces or line breaks — paste just the token' };
    return { ok: true, value: t };
  }
  if (kind === 'language') {
    const l = String(raw).trim().toLowerCase();
    if (l !== 'ru' && l !== 'en') return { ok: false, why: 'language is ru or en' };
    return { ok: true, value: l };
  }
  if (kind === 'boolean') {
    if (raw === true || raw === false) return { ok: true, value: raw };
    const b = String(raw).trim().toLowerCase();
    if (b === 'true' || b === '1') return { ok: true, value: true };
    if (b === 'false' || b === '0') return { ok: true, value: false };
    return { ok: false, why: 'needs to be true or false' };
  }
  if (kind === 'numbers') {
    // This kind only describes "full-summary hours", so the check is
    // hour-shaped: an integer from 0 to 23.
    //
    // This used to be a plain Number.isFinite check, and an empty field
    // produced NOT an empty list but [0]: "".split(/[,\s]+/) returns [""],
    // and Number("") is zero. So clearing the field to turn reminders off
    // instead produced a summary at midnight — when launchd doesn't even
    // run anyway. Silent failure, no explanation.
    //
    // Empty pieces get dropped BEFORE Number(): they're exactly what turned
    // an empty field into zero. This also catches typos: "25" and "morning"
    // used to be accepted silently.
    const parts = (Array.isArray(raw) ? raw : String(raw).split(/[,\s]+/))
      .map(p => String(p).trim()).filter(p => p !== '');
    const numbers = parts.map(Number)
      .filter(n => Number.isInteger(n) && n >= 0 && n <= 23);
    if (parts.length && !numbers.length) return { ok: false, why: 'hours run from 0 to 23' };
    return { ok: true, value: numbers };
  }
  if (kind === 'strings') {
    const parts = Array.isArray(raw) ? raw : String(raw).split(/\s*[,;]\s*/);
    return { ok: true, value: parts.map(s => String(s).trim()).filter(Boolean) };
  }
  return { ok: true, value: String(raw).trim() };
}

// ── What the last collection actually used ──
//
// Two settings only take effect when the next collection runs: which
// classes are skipped (exclusions) and where Canvas lives (canvas). Saving
// them changes settings.json at once, but nothing on the page — the
// collection is what purges an excluded class's data or starts reading a
// new Canvas. So the page needs to know when the file and the data have
// drifted apart, to offer a fresh check instead of leaving the person
// wondering why the class is still there.
//
// The collection records what it READ at the start (not what the file says
// by the time it finishes), and "pending" is just the difference. A
// difference, not a flag set on save, so putting a setting back the way it
// was makes the notice go away by itself, and a setting changed while a
// collection is mid-run correctly stays pending.
const APPLIED_FILE = path.join(PROJECT_ROOT, 'fetch-applied.json');
const FETCH_AFFECTING = ['exclusions', 'canvas', 'canvasToken', 'classroomEnabled',
                         'canvasApiEnabled', 'canvasSsoEnabled'];

// Settings that are secrets. The record of what a collection used is a file
// of its own, and a token has no business being copied into a second place
// — so for these the record keeps a fingerprint, and comparing works on
// fingerprints. An empty value fingerprints to the empty string, which is
// also what an older record without the key reads as, so nobody gets a
// "needs a fresh check" notice the day they update.
const SECRET_KEYS = ['canvasToken'];
const fingerprint = v => {
  const t = String(v || '').trim();
  return t ? require('crypto').createHash('sha256').update(t).digest('hex').slice(0, 16) : '';
};
// What the record holds for a value — and so what a current value is
// compared as: for a secret, the fingerprint on both sides.
const recordable = (key, v) => SECRET_KEYS.includes(key) ? fingerprint(v) : v;

// Compared as values: the order exclusions were ticked in doesn't matter,
// nor does stray whitespace around an address.
const normalizeForCompare = (key, v) =>
  key === 'exclusions' ? [...(v || [])].sort()
    // Not `v || ''`: that would read false as empty, and a switch turned off
    // has to differ from the default of on.
    : (v === undefined || v === null ? '' : String(v)).trim();

function readApplied() {
  try {
    const own = JSON.parse(fs.readFileSync(APPLIED_FILE, 'utf8'));
    const out = {};
    for (const key of FETCH_AFFECTING) out[key] = own[key] !== undefined ? own[key] : recordable(key, DEFAULTS[key]);
    return out;
  } catch { return null; }
}

/** Called by the collection once it has really read with these values. */
function markApplied(values) {
  const out = {};
  for (const key of FETCH_AFFECTING) out[key] = recordable(key, values[key]);
  fs.writeFileSync(APPLIED_FILE, JSON.stringify(out, null, 2));
}

/** One setting's record, for a follower copying data another computer collected
 *  with this value (58-sync.js): whether a check is still needed is the master's
 *  answer, not this computer's. */
function markOneApplied(key, value) {
  if (!FETCH_AFFECTING.includes(key)) return;
  const own = readApplied() || {};
  fs.writeFileSync(APPLIED_FILE, JSON.stringify({ ...own, [key]: recordable(key, value) }, null, 2));
}

// A project that has never recorded a collection has nothing to compare
// against, and a page that treated "no record" as "everything pending"
// would nag every existing install the day it updates. So the record is
// started from the file as it is BEFORE the first change — which is what
// the last collection used, as far as anyone can tell.
function seedApplied(current) {
  if (fs.existsSync(APPLIED_FILE)) return;
  try { markApplied(current); } catch { /* not fatal: no notice, same as before this existed */ }
}

/** The fetch-affecting settings as the collected data reflects them. */
function appliedFetchSettings(settings = read()) {
  return readApplied() || settings;
}

/** Which of them differ from what the last collection used. */
function pendingFetchKeys(settings = read()) {
  const applied = readApplied();
  if (!applied) return [];
  return FETCH_AFFECTING.filter(key =>
    JSON.stringify(normalizeForCompare(key, recordable(key, settings[key]))) !==
    JSON.stringify(normalizeForCompare(key, applied[key])));
}

// settings.json holds school addresses and usernames, so only this user
// account may read it, like api-token.txt. (The Canvas token and AI keys
// aren't in it: see 16-secrets.js.) The
// mode on writeFileSync only counts when the file is new, hence the chmod:
// it also locks down a file an older version (or the wizard's copy of the
// example) left readable by everyone. The apps' own writes (16-summary.swift,
// electron/main.js) rewrite the file in place, which keeps the mode.
//
// The credentials (secrets.KEYS) never go in the file: `changedSecrets` are
// the ones this save sets, and they go to the store. One still in the file
// from before is moved there too. If the store can't take them, this throws
// and nothing is written, so a key is never lost or left behind in the file.
function saveFile(current, changedSecrets = []) {
  if (brokenFile()) return writeWhole(null); // says why, before the store is touched
  let raw = {};
  try { raw = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { /* new or broken: nothing to keep */ }
  let saved = raw.savedSecrets && typeof raw.savedSecrets === 'object' ? raw.savedSecrets : {};
  const changes = {};
  for (const key of secrets.KEYS) {
    const changed = changedSecrets.includes(key) && secrets.fingerprint(current[key]) !== (saved[key] || '');
    if (changed || hasText(raw[key])) changes[key] = current[key];
  }
  if (Object.keys(changes).length) saved = secrets.save(saved, changes);
  const out = { ...current };
  for (const key of secrets.KEYS) delete out[key];
  if (Object.keys(saved).length) out.savedSecrets = saved;
  writeWhole(out);
}

// A key kept in the secrets store that isn't a setting (the Home API's
// access key, 23-api-security.js). Its fingerprint goes in settings.json's
// savedSecrets like the settings', which is how another process notices it
// changed. secretValue() throws when the store can't be read.
function rawFile() {
  try { return JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { return {}; }
}
function secretValue(name) {
  return secrets.load(rawFile().savedSecrets)[name] || '';
}
/** Whether a key is saved, without opening the store (a PowerShell start on
 *  Windows): settings.json's savedSecrets has a fingerprint for each. */
function secretSaved(name) {
  const raw = rawFile();
  if (hasText(raw[name])) return true;
  if (raw.savedSecrets) return !!raw.savedSecrets[name];
  try { return hasText(secrets.load(raw.savedSecrets)[name]); } catch { return false; }
}
function saveSecret(name, value) {
  if (brokenFile()) return writeWhole(null); // says why, before the store is touched
  const raw = rawFile();
  raw.savedSecrets = secrets.save(raw.savedSecrets || {}, { [name]: value });
  if (!Object.keys(raw.savedSecrets).length) delete raw.savedSecrets;
  writeWhole(raw);
}

function lockDown() {
  try { fs.chmodSync(FILE, 0o600); } catch { /* missing, Windows, or a file system without modes */ }
}

function write(key, raw) {
  const v = validate(key, raw);
  if (!v.ok) return v;

  const current = read();
  seedApplied(current);
  current[key] = v.value;
  try { saveFile(current, [key]); } catch (e) { return { ok: false, why: 'couldn\'t save it: ' + e.message }; }
  return { ok: true, value: v.value };
}

/**
 * How Canvas is read, from the address, the two switches and the token —
 * the one place that decides, so the collection, the login flow, the
 * status dots and the settings page can't disagree.
 *
 *   enabled  there's an address and at least one way switched on
 *   api      the access token WILL be used: switched on and filled in
 *   sso      the browser session is allowed: as the fallback when `api`,
 *            otherwise as the way
 *
 * Takes a settings object because callers ask about different ones: the
 * file as it is now, or what the last collection actually used.
 */
function canvasPlan(settings = read()) {
  return require('./services/canvas/index.js').plan(settings);
}

/** Example for the repository: same keys, nothing personal. */
function writeExample() {
  const example = { ...DEFAULTS };
  example.email = 'your.school@email.example';
  example.canvas = 'https://your-school.instructure.com';
  fs.writeFileSync(EXAMPLE, JSON.stringify(example, null, 2));
  return EXAMPLE;
}

/**
 * Applies a batch of settings that arrived from the summary page.
 *
 * ── Why a batch, and why base64 ──
 *
 * The page can't write to disk, so it calls the notifier through a
 * napominalka:// link — the same way "not urgent" and "hide" do. But
 * those only carried one short id, while this one carries an email, a
 * school address, and a list of exclusions: slashes, colons, commas, an
 * at-sign. In a URL, all of that means something and falls apart.
 *
 * base64 turns the batch into a harmless run of letters — one single
 * chunk, nothing to split apart. This isn't encryption and hides nothing:
 * anyone can decode it. The only job is getting the URL there in one piece.
 *
 * ── What gets checked here ──
 *
 * EVERYTHING. Values arrive from outside, from a URL, so:
 *   - does it even parse as JSON;
 *   - is the key on the whitelist (unknown ones are silently dropped);
 *   - does the value fit its kind (a number as a number, a language from
 *     the two known ones).
 *
 * The notifier passes the chunk through in quotes (`quoted form of`), so a
 * shell command can't be smuggled in through it. Parsing happens here,
 * where real JSON exists for that, not in AppleScript.
 */
function planBatch(chunk) {
  let parsed;
  try {
    // base64url -> regular base64: "+" and "/" mean something in a URL,
    // so the page sends them as "-" and "_" instead.
    const normal = String(chunk).replace(/-/g, '+').replace(/_/g, '/');
    parsed = JSON.parse(Buffer.from(normal, 'base64').toString('utf8'));
  } catch {
    // Not JSON's own message: it quotes what it couldn't read, which can be a
    // piece of a token, and this ends up in the log.
    return { ok: false, why: 'could not read the settings sent' };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, why: 'expected a set of settings' };
  }

  const accepted = [];
  const changed = [];
  const rejected = [];
  const current = read();
  const values = {};

  for (const [key, value] of Object.entries(parsed)) {
    // A saved key's box sent back as it was drawn: the key stays as it is.
    if (secrets.KEYS.includes(key) && value === secrets.SAVED_MARK) continue;
    const v = validate(key, value);
    if (!v.ok) { rejected.push(`${key}: ${v.why}`); continue; }
    accepted.push(key);
    // THE PAGE SENDS A FULL SNAPSHOT, NOT A DIFF.
    //
    // Every save includes every field on the settings panel, whether
    // the user touched it or not — so `accepted` alone can't tell
    // "this was written" apart from "this was already exactly this and
    // got written again". A caller that needs to know what actually
    // changed (21-notifier-actions.js decides whether a browser needs
    // launching based on it) needs THIS instead. Compared as JSON, not
    // ===, because these can be arrays (exclusions) where two separate
    // instances with the same contents are never === in JS.
    if (JSON.stringify(current[key]) !== JSON.stringify(v.value)) changed.push(key);
    values[key] = v.value;
  }
  return { ok: true, accepted, changed, rejected, current, values, next: { ...current, ...values } };
}

/**
 * What a save would do, without doing it: { ok, changed, next } (`next`
 * the settings as they'd be afterwards), or { ok: false, why }. For testing
 * a service's settings before they're saved (testsFor in 61-services.js).
 */
function previewBatch(chunk) {
  const plan = planBatch(chunk);
  return plan.ok ? { ok: true, changed: plan.changed, next: plan.next } : plan;
}

/**
 * Saves a chunk of settings from the page. `skip`: keys left as they were,
 * neither saved nor refused here (the caller says why: a service whose
 * settings didn't pass their test).
 */
function applyBatch(chunk, { skip = [] } = {}) {
  const plan = planBatch(chunk);
  if (!plan.ok) return plan;
  const { current, values, rejected } = plan;
  seedApplied(current);
  const accepted = plan.accepted.filter(k => !skip.includes(k));
  const changed = plan.changed.filter(k => !skip.includes(k));
  for (const key of accepted) current[key] = values[key];
  if (accepted.length) {
    try { saveFile(current, accepted); } catch (e) { return { ok: false, why: 'couldn\'t save: ' + e.message, accepted: [], changed: [], rejected }; }
  }
  return { ok: accepted.length > 0, accepted, changed, rejected };
}

module.exports = { read, write, lockDown, moveSecrets, secretValue, secretSaved, hasValue, saveSecret, validate, writeExample, applyBatch, previewBatch,
                   markApplied, markOneApplied, appliedFetchSettings, pendingFetchKeys, FETCH_AFFECTING, canvasPlan,
                   DEFAULTS, TYPES, FILE, DASH_CARDS };

if (require.main === module) {
  const args = process.argv.slice(2);

  if (args[0] === '--set' && args[1]) {
    const result = write(args[1], args.slice(2).join(' '));
    if (result.ok) console.log(`${args[1]} = ${JSON.stringify(result.value)}`);
    else { console.error(result.why); process.exit(1); }

  } else if (args[0] === '--from-url' && args[1]) {
    const result = applyBatch(args[1]);
    if (result.accepted && result.accepted.length) console.log('accepted: ' + result.accepted.join(', '));
    if (result.rejected && result.rejected.length) console.error('rejected: ' + result.rejected.join('; '));
    if (!result.ok) { console.error(result.why || 'nothing accepted'); process.exit(1); }

  } else if (args[0] === '--example') {
    console.log('written', writeExample());

  } else {
    console.log(JSON.stringify(read(), null, 2));
  }
}

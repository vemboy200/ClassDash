# Google Classroom's data calls

The Classroom website doesn't build its pages from Google's official [Classroom API](https://developers.google.com/workspace/classroom). It asks Google for your classes, classwork and submissions with calls of its own, through a private endpoint called `batchexecute`. ClassDash makes the same calls from its signed-in Classroom tab to read your classwork. This page is for contributors, and for anyone curious about how that works.

> [!WARNING]
> These calls aren't documented, and Google doesn't promise to keep them. They can change whenever Google ships a new version of the Classroom website, with no notice. ClassDash checks every answer and falls back to reading the page when one looks different (see [When it breaks](#when-it-breaks)).

ClassDash isn't affiliated with Google. It only ever reads: the same endpoint can turn work in, unsubmit it or post comments, and ClassDash never sends any of those calls.

## Where this comes from

All of this was figured out by [Felix3322](https://github.com/Felix3322) in **[GoogleClassroomAPI](https://github.com/Felix3322/GoogleClassroomAPI)**, a Python library for running Classroom from code, mostly from the teacher's side. Its protocol notes, [`docs/private-classroom-protocol.md`](https://github.com/Felix3322/GoogleClassroomAPI/blob/main/docs/private-classroom-protocol.md), write down each call's id, its arguments and what every slot of the answer means, with a test record for each one. ClassDash's reader is built on those notes, and wouldn't exist without them.

If you're changing how ClassDash uses these calls, read that file first: it covers far more than ClassDash uses, including paging, refusals and which calls only teachers can make. ClassDash's own code is [`16-classroom-calls.js`](../src/services/classroom/16-classroom-calls.js).

### How it differs from the official API

| | Official Classroom API | The website's data calls |
|---|---|---|
| Documented | Yes | No |
| Your school has to allow it | Yes, and locked-down schools don't | No: it's your own signed-in browser |
| Needs a Google Cloud project and app review | Yes | No |
| Can change without notice | No | Yes |
| Best possible [communication class](services.md#communication-classes) | Cloud Push: Google sends changes through Pub/Sub, usually within a few minutes | Cloud Mixed: the website's push channel says something changed, and the data calls fetch it (see [Push](#push-hearing-about-new-work-right-away)) |

The official API is covered on the [Google Classroom](services/google-classroom.md#the-official-classroom-api) page.

## How ClassDash uses them

ClassDash first loads Classroom's class list in its own browser, signed in to your school account, the same way it always has. From that tab, it reads every class's classwork and announcements in one go. Classes that still need a page of their own (teachers, grades, or a class the calls didn't work for) are then read in tabs, all at once, or one or two at a time with Settings → Checking → **Light checks** on.

### The request

Every call is a `POST` to:

```
https://classroom.google.com/u/<account>/_/ClassroomUi/data/batchexecute
```

- **The body** has `f.req`, the calls as JSON, and `at`, the page's session token.
- **The address** carries `rpcids` (the call ids), `f.sid` (the session id), `bl` (the website's version), `source-path`, `hl`, `soc-app`, `soc-platform`, `soc-device`, `_reqid` and `rt=c`.
- **Where the values come from:** `at`, `f.sid` and `bl` are in the page's `WIZ_global_data`, as `SNlM0e`, `FdrFJe` and `cfb2h`. That's why the calls are made from a Classroom tab: the page has them, and the browser sends your sign-in cookies along.
- **Several calls in one request:** each call in `f.req` gets a number (`"1"`, `"2"`, …), and each answer comes back with the same number. ClassDash asks for all of a class's submissions in one request this way.
- **The answer** starts with `)]}'`, and each call's result is a line like `["wrb.fr", "<call id>", "<result as a JSON string>", …]`. A refused call has `null` where the result goes, with an error code a few slots later.

### The calls ClassDash makes

| Call | What it's for | Arguments |
|---|---|---|
| `pONvgf` | A class's published assignments (2), questions (5) and materials (7) | `[[pageSize, pageToken, 1, 0], readMasks, [[[2], [[courseId]], [2, 5, 7], [2]]]]` |
| `Zj93ge` | Your own submission of one assignment or question | `[[100, null, 1, 0], submissionMask, [null, [[itemId, [courseId]]]], 0]` |
| `pONvgf` | A class's announcements (3), the newest 100 | `[[100, null, 1, 0], readMasks, [[[2], [[courseId]], [3], [2]]]]` |
| `t51ITc` | The attachments of one announcement | `[[null, null, 1, 0], [[itemId, [courseId]]], attachmentMask]` |
| `UG41I` | People's names, for who posted each announcement | `[[null, null, 1, 0], personMask, [[null, [[null, [userId]], …]]]]` |

- **Course ids:** the long number in a class's address. The `/c/<id>` part of a Classroom link is that number in base64.
- **The masks** list which fields to send back. They're copied exactly as the website sends them; the server refuses some calls without them.
- **Paging:** a list answer's second slot is `[false]` on the last page, or `[true, ["<token>"]]` when there's more.
- **One item per `t51ITc`:** asking for several items' attachments in one call is refused (error 3), so ClassDash sends one call per announcement, all in one request. It only asks for posts whose attachments it doesn't have yet (or whose photo it still needs).

### What ClassDash reads from the answers

Answers are arrays with no field names, so everything is read by position. Counting from 0:

| Where | What it is |
|---|---|
| Listing row, slot 0 | The kind: 2 assignment, 5 question, 7 material |
| The item, slot 0 | `[itemId, [courseId]]` |
| The item, slot 1 | When it was created, in milliseconds. For something drafted first, that's when the draft was started |
| The item, slot 2 | When it was last changed |
| The item, slot 5 | The title |
| The item, slot 10 | When it was published |
| The item, slot 27 | The instructions: `[0][6][1]` or `[0][3][1]` |
| The coursework block, slots 0 and 2 | The due date in milliseconds, and whether it has a time |
| Your submission, slot 5 | Its state: 4 assigned, 2 turned in, 3 returned, 5 unsubmitted |
| Your submission, slot 8 | The grade you can see |

- **The item:** for an assignment it's in slot 1 of the row; for a question, slot 3; for a material, slot 5. The coursework block follows it.
- **Announcements:** the item is in slot 2 of the row. Slot 4 of the item is the poster's user id, slot 10 the posting time the Stream page shows (it matched the page's date for 172 of 173 posts; slot 1, an earlier time on some posts, matched 157), and the text is in slot 27 like an assignment's instructions. Slot 27's `[0][4]` lists attachment ids only.
- **An attachment** (from `t51ITc`, each entry's slot 0): 0 the title, 2 the Drive id or the address, 3 the kind (2 a Drive file, 3 YouTube, 4 a link, 7 a form), 4 the Drive file's type, 5 its thumbnail (for a photo, the same preview the Stream page shows), 6 the address it opens.
- **Completed:** ClassDash calls an item completed when it's turned in, returned, or has a grade. A teacher can grade paper work you never turned in online; the state stays "assigned", but the Classwork page still calls it completed.

### Checked against the page

Before ClassDash used these calls, its reader was compared with the page reader on a real student account (2026-12-09, counts only). All 84 items the page reader had came back with the same ids, types, links, due dates and instructions. The calls also returned 29 older items the page had hidden behind **View more**.

Announcements were compared the same way, against the 176 the Stream pages had saved: 173 came back with the same ids, every author's name and every attachment link matched, and 172 were posted on the same day. The text differed for 34, all because older page reads had left attachment titles, labels and links in it. The calls also returned 159 older announcements the Stream pages never showed; they're kept as history, not shown as new.

## When it breaks

- **Every row is checked** for the shape it was seen with: a numeric id, a title, a posted time, and a due date that's a number or empty.
- **A class whose answer doesn't fit** is read from its page instead, for that check only. The calls are tried again on the next one.
- **If the calls fail for every class** (no session values on the page, or a refused call), every class is read from its page, the way ClassDash always worked.
- **What isn't caught:** a field moving to a slot that has the same kind of value. Comparing the calls with the page now and then is how that would be found.

If you see Classroom's dot go yellow while the website works fine, or items that look wrong, please [open an issue](https://github.com/vemboy200/ClassDash/issues/new/choose) with what you saw. Don't paste your assignments' titles or your classmates' names.

## Not read through the calls yet

- **Grades:** slot 8 of your submission holds the grade, and the coursework block holds the points it's out of. ClassDash still reads grades from each class's "View your work" page. Slot 8 has been seen filled in, but the whole grade hasn't been compared with the page yet.
- **Teachers:** still read from each class's People page.
- **The class list:** the website gets it with `gXtzob`, which worked in a test. ClassDash still reads the list from the home page, which also loads the session values.

## Without a browser

The calls only need two things: your sign-in cookies, and the session values from one page load. GoogleClassroomAPI makes them with plain HTTP and a cookie file, without a browser. So ClassDash could one day check Classroom without starting a browser at all, and only use it to sign in.

What's in the way is keeping the sign-in alive. GoogleClassroomAPI found that cookies copied from an everyday Chrome stop working after about two hours, because Chrome ties a Google sign-in to the device. Cookies from a separate sign-in window lasted over 19 hours, and could be renewed. [Nest Legacy](https://github.com/tronikos/nest_legacy) found the same thing for Nest: it tells people to copy their sign-in from Firefox, because Chrome, Edge and other Chromium browsers bind Google's sign-in to the device ([Device Bound Session Credentials](https://developer.chrome.com/docs/web-platform/device-bound-session-credentials)), and copied cookies then stop working within a few hours. ClassDash's browser (Brave, or Chrome) is Chromium-based, so its cookies would probably have the same problem; GoogleClassroomAPI's sign-in window turns that binding off. In a test with cookies copied from ClassDash's browser (2026-12-11 and 12-14), Google's push service still accepted them after about 20 minutes most of the time, and refused them every time after about 40. Why they stop that soon isn't known; ClassDash's own checks were using the same sign-in meanwhile.

## Push: hearing about new work right away

While a class page is open, the Classroom website keeps a channel open to Google's push service, and gets live updates through it. ClassDash can listen to the same channel: switch on **Check as soon as Classroom has something new** in Settings → Services → Google Classroom. The code is [`17-classroom-push.js`](../src/services/classroom/17-classroom-push.js).

What follows was learned by listening on a real student account, on school days from 2026-12-10 to 12-21, and matching what came in with the times on the items themselves. It's one account at one school, so treat it as what was seen, not as rules.

### What it says

**"Something changed in this class", and not what.** Classroom's own page seems to use it the same way: it hears that something changed, then gets the change with the data calls above. Nearly every group of messages that came in matched something:

| What the teacher did | What came down the channel |
|---|---|
| Posted an announcement right away | One message, within about a second |
| Wrote an announcement as a draft first | One the moment the draft was created, more while it was being worked on (dozens, for one post), and one when it was posted |
| Edited an announcement already posted | One message |
| Posted a material or an assignment | Messages when it was saved and when it was posted, each time two together (see below) |

Your own work sends one too, on the watch that's yours rather than the class's: both times it was seen, it was the second your submission of an assignment changed.

Two groups, in one class on 12-21, matched nothing that's published. They could be a draft that was never posted, or something deleted.

- **Drafts show too.** Twice, messages started more than 20 minutes before the post was published, to the second when its draft was created. They don't say what's in it, and the data calls only return published items, so a check at that point finds nothing new.
- **No post text was seen.** An announcement's message has an encoded block of 53 bytes plus a multiple of 141, whatever the length of the post. What that multiple counts isn't known.
- **Classwork sends a second message.** Next to the usual message, the assignment and the material each had a shorter one without the block. No announcement had that, so it may tell classwork from announcements. It's been seen for two assignments and one material.

### The channel

| Address | What it does |
|---|---|
| `signaler-pa.clients6.google.com/punctual/v1/chooseServer` | Picks a server: its answer's first slot is the `gsessionid` for the rest |
| `signaler-pa.clients6.google.com/punctual/multi-watch/channel` | The channel itself, one of Google's WebChannels (`VER=8`): a `POST` with the list of watches opens it and answers with a session id (`SID`), then long `GET`s (`RID=rpc`, `TYPE=xmlhttp`) receive the messages |

- **One channel covers every class.** The page sends numbered watches: one for you (`pu.<user id>`), one for every class you're in (`pc.<course id>`, hidden and archived ones too), and one more for the class that's open (`pm.`). Changes have come on yours and on the classes'; the open class's extra one never had any. A channel opened with only some of the watches works too, so ClassDash asks for yours and your current classes', without skipped and archived ones.
- **Reading a message:** `[[[["4", …]]]]` is about watch number 4. It's the watch's number in your list, not a type of message.
- **Signing in:** your Google cookies, plus an `Authorization` header made from them: `SAPISIDHASH <time>_<SHA-1 of "<time> <SAPISID cookie> https://classroom.google.com">`. It works from plain Node, without a browser.
- **Routine messages** for many watches at once come about every 20 seconds and mean nothing changed.
- **It has to be reopened.** About every 20 minutes the server sends `[[null,[1]]]`. After that the connection stays open but only `noop`s arrive, so a listener that doesn't open a new channel goes deaf without any error. A listener should also reopen when no real message has come for 90 seconds, without counting `noop`s.
- **The copied sign-in runs out** well within an hour (see [Without a browser](#without-a-browser)). Copying a new one 14 minutes after each opening, for the next opening to use, kept a listener going through whole school days, with about one refusal a day.

### What ClassDash does with it

"Something changed" is enough: a message starts an ordinary quick check about 3 seconds later, and that check finds what's new and tells you, the same as any other.

- **Copying the sign-in:** a hidden browser opens one class page for about 6 seconds, roughly every 15 minutes, and notes what the page sends to open its channel. The cookies stay in ClassDash's memory: they're never saved to a file or written to a log. The channel itself needs no browser.
- **Checks come first.** If a check or the sign-in window needs the browser while a sign-in is being copied, the copy stops right away and is tried again later.
- **Drafts send a lot of messages,** so checks started this way are at least a minute apart, and one more always follows the last message.
- **When it listens:** while the app is open, outside quiet hours and pauses, and not on battery if you've chosen **Only while charging**. It listens with the regular checks turned off too.
- **Catching up:** if it wasn't listening for more than 5 minutes (the computer was asleep, or quiet hours just ended), one check runs once it's listening again, unless there was one in the last 10 minutes.
- **When the internet goes away,** it asks every 15 seconds whether it's back, without opening a browser, and then connects again right away.
- **The regular checks stay,** as you've set them, for everything else.

Classroom's page in Settings → Services shows how it's going under the switch, and programs get the same from [`/api/status`](api.md) as `classroomPush`.

### What isn't known yet

- **Whether grades and returned work** send anything. None was seen while listening.
- **Whether an assignment's messages carry anything about the assignment itself.** Part of each message is encoded, and nothing readable was seen.
- **How it does over weeks,** on other accounts and at other schools.

### Google's official push

The official Classroom API has push of its own: [push notifications](https://developers.google.com/workspace/classroom/guides/push-notifications) through Google Cloud Pub/Sub, for changes to a class's coursework and your submissions, usually within a few minutes. They carry only ids, so the app fetches the changes itself. They also need a Google Cloud project with billing, a registration renewed every week, and the official API itself, which locked-down schools block. Google's page doesn't say whether a student can sign up for them.

### Working on it

**A good reference:** [Nest Legacy](https://github.com/tronikos/nest_legacy) by [tronikos](https://github.com/tronikos), a Home Assistant custom integration for Nest devices that Google's official API doesn't cover, like Nest Protect. It uses the same unofficial APIs as the Nest app and website, with a Google sign-in copied from a browser, and gets live updates by keeping connections to Nest open. How it keeps that sign-in working (it saves the cookies Google rotates while it runs) and how it listens for changes is the closest existing example of what a Classroom push listener needs.

If you want to work on push, [open an issue](https://github.com/vemboy200/ClassDash/issues/new/choose) first so we can plan it together.

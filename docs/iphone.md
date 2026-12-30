# ClassDash on iPhone and iPad

The iPhone and iPad app, **ClassDash Companion** on the App Store (just ClassDash on your home screen), is a companion to ClassDash on your computer, like Home Assistant's companion app. It shows what ClassDash on your computer found: what's due, your reminders, your grades and your schedule. Your computer still does the checking and keeps your sign-ins and keys; the phone gets a copy of the results, so it also opens with no signal.

It needs ClassDash v3 or newer on a Mac or Windows computer, and iOS or iPadOS 26 or newer.

From version 3.5 it's a real iPad app too: the tabs sit along the top or in a sidebar, and pages go two columns wide when there's room. Earlier versions run on an iPad in iPhone mode, in a phone-sized window you can enlarge. Where this page says phone, an iPad works the same way.

## Getting it

[Get ClassDash Companion on the App Store](https://apps.apple.com/app/id6840798140). It's free, with no account and no ads.

### Trying new versions early

New versions come out first in a public beta on TestFlight, Apple's app for trying apps before they're on the App Store:

1. Install **TestFlight** from the App Store.
2. Open [ClassDash Companion's TestFlight link](https://testflight.apple.com/join/p7stF6Rb) on your phone and tap **Accept**, then **Install**. It replaces the App Store version.

TestFlight updates the app when a new build comes out. Each build lasts 90 days, and there's always a newer one before then. To go back, install it from the App Store again.

## Connecting to your computer

1. On your computer, in ClassDash: **Settings → API**, turn on **Allow LAN access**. The phone can only find and reach your computer with it on.
2. Open the app on your phone with it on the same Wi-Fi. It looks for ClassDash on the network and lists your computer. Tap it. (If it doesn't show up, type the computer's address under **Or type its address** instead, like `192.168.1.20:8734`, or a tunnel's address.)
3. On your computer: **Settings → API → Pair a Device**. Type the code it shows (like `K7M-4QX`) into the phone and tap **Connect**. (On a [server without the app](server.md), run `npm run pair` in ClassDash's folder instead.)

The phone gets a key of its own, listed under **Devices** in Settings → API on your computer, where you can remove it. It trusts only your computer's own certificate, checked when you pair, so nothing else on the network can pass as your computer.

**Try it with sample data** on the first screen shows the app with made-up schoolwork, without connecting anything.

## Away from home

At home, the phone talks to your computer over your Wi-Fi. To keep it working on cellular or other Wi-Fi, give it an address that reaches your computer from anywhere, such as a [Cloudflare tunnel](api.md):

- In the app: **Settings → Connection → Away from home → Change**, type the address, and **Save**. It's tested before it's saved: it has to reach the same computer you paired with.

The phone then picks whichever works: home first, the away address when home doesn't answer. While it's away it tries home again every minute, and if your computer's home address changes, it finds it again on the Wi-Fi. **Settings → Connection** shows which one it's using.

## Using it

- **Today:** what's due soon, missing work, what's coming up, and your reminders. **+** adds a reminder.
- **Swipe a card** for its actions, like on the computer: on a reminder, **Done** and **Edit** to the right, **Hide** and **Delete** to the left; on an assignment, **Open** and **Link** (or **Unlink**) to the right, and to the left **Not urgent** on work with no due date, or **Hide** and, once it's closed, **Delete** on missing work. Swipe all the way to run the outermost one. You can change all of this: see [Choosing your swipes](#choosing-your-swipes).
- **Grades:** a card for each class with its grade over time. Tap one for every graded assignment. With **Guess my grade** on, a hidden grade has **Guess it**, and a finished one has **Let someone else guess**: see [Grades](grades.md).
- **Schedule:** your class schedule and school calendar from ClassDash.
- **Posts:** your classes' Google Classroom announcements, newest first, with **New** on the ones your computer's last check brought (**New only** shows just those). Attachments open, and photos show right on the card (tap one to see it whole). Swipe a post right for **Open** (in the Classroom app), or, with an AI set up on your computer for announcements, left for **Scan** (swipe all the way to run either right away): the AI reads the post for homework and adds what it finds as reminders, and the card then says what it added. A scan started on your computer or another device shows on the card too. Needs a ClassDash on your computer newer than 3.1.0.
- **Pull down to sync.** While the app is open, changes on your computer show up within a moment by themselves.
- **Settings → Notifications:** see below.
- **Settings → Live Activity:** see below.
- **Settings → Reminders and Calendar:** see below.
- **Settings → Swipes:** see below.
- **Settings → Display:** **Call it Announcements** renames the Posts tab (off by default: the longer name makes every tab narrower), **Tab names** turns the words under the tab icons on or off (on by default; on an iPad it's off, and swaps the icons in the bar at the top for words), and the Clottie sound when the app opens, off unless you turn it on. It stays quiet with the phone on silent.

What you do on the phone (a reminder done, an assignment hidden) happens on your computer, the same as doing it there.

## Choosing your swipes

**Settings → Swipes** sets what swiping does on each kind of card: due work (also what's coming up and Not urgent), missing work, reminders and posts. The card at the top is a preview: it opens on the side you change, and you can swipe it to try things, since its buttons don't do anything.

- **Which buttons, and where:** each side holds up to three. The top one in the list is at the edge of the screen; the arrows move a button, the red ✕ takes it off, and **Swipe right** or **Swipe left** under **Not on a side** puts it back. A button is on one side at a time.
- **Full swipe:** what swiping all the way runs, or **Nothing** to only show the buttons. **Delete** still asks before it deletes anything on a full swipe.
- **What you take off isn't gone:** touch and hold a card for it. Posts show it as a button on the card instead.
- **Back to normal** undoes your changes for the kind of card you're looking at.

Only buttons that fit a card show up on it, so **Delete** is there only on closed work, and **Link**, **Hide** and **Not urgent** become **Unlink**, **Restore** and **Urgent** where that's already done. On a side you've changed, a full swipe never runs a different action than the one you chose: where it doesn't fit, you just get the buttons. A side you haven't changed runs whichever button is at the edge.

Your choices are saved on this phone only. They aren't sent to your computer or your other devices.

## Changes with no signal

When the phone can't reach your computer, you can still hide and restore work, mark it not urgent or urgent, link and unlink, delete, and add, edit, finish or delete reminders. The change shows right away, its card says **Pending** while it's still on the page, and the phone sends it once your computer can be reached again: when you open the app, when the connection comes back while it's open, or when you pull down to sync. Waiting changes are saved on the phone, so closing the app doesn't lose them, and they go out in the order you made them. The phone can't send them while the app is closed.

- **See what's waiting:** tap **2 changes waiting** under the sync line, or **Settings → Changes waiting**. The red ✕ cancels one before it's sent. Cancelling a new reminder also cancels the changes you made to it.
- **If something changed on your computer meanwhile, your computer wins.** When an assignment or reminder was edited there, or is gone, the phone leaves it alone and tells you which change wasn't applied. It stays listed under **Not applied** until you clear it.
- **Some things need your computer:** Quick check and Full check, Stop, the AI's **Scan** and Guess my grade don't wait. They say your computer can't be reached.
- **Forget this computer** throws away what's waiting. The changes belong to that computer, so they never go to another one.

## Notifications

Turn them on in **Settings → Notifications** (the phone asks for permission the first time). Then when a check on your computer shows a notification there, your phone gets it too, even with the app closed, at home or away. Each kind has its own switch:

- **New work:** new assignments, courses and teacher posts found by a check.
- **Due soon:** what's due soon, at the summary hours set on your computer (Settings → Notifications there).
- **Grades:** a grade posted or changed, as chosen in Settings → Grades → Grade alerts on your computer. While **Guess my grade** is on, it never says the numbers.

Sign-in trouble and schedule heads-ups stay on the computer.

They come from your computer, so it has to be on, with ClassDash running and online. Your computer seals each one with a key your phone made and only the two of them have, and sends it through ClassDash's push relay to Apple, which delivers it to your phone; the phone opens it there. The relay and Apple see that a notification went to your phone, but not what it says. More in [Your data](data-handling.md#the-iphone-and-ipad-app).

Turning notifications off, **Forget this computer**, or removing the phone under Settings → API → Devices on your computer stops them. After **Forget this computer**, they come back on by themselves when you pair again, if they were on before.

## Live Activity

The class you're in on the Lock Screen and in the Dynamic Island: a countdown to the bell, a progress bar, up to two things due in that class, and what's next. It needs bell times on your computer (Settings → Schedule → Bell times).

With **Start on its own** (on unless you turn it off), your computer starts it a set time before your first class, 30 minutes unless you change it, moves it on at each bell, and ends it after the last class. Before then nothing shows, and on a day without school it doesn't start. If you swipe it away it stays away until the next school day. Your computer has to be on (or wake up) for this: one that was asleep starts it when it wakes, if classes aren't over. **Show today's** starts it by hand at any time.

If a bell's update doesn't arrive (your computer is off or offline, or Apple held it back), two minutes after the bell it says **Tap** in red instead of a clock stuck at 0:00, and the Lock Screen card says it's out of date. Tapping it opens ClassDash, which moves it on to the class that's on now.

The pushes go through ClassDash's push relay and Apple like notifications do, but a Live Activity's push can't be sealed (iOS hands it straight to the Live Activity), so they carry only period numbers and bell times. Class names and work due stay on your phone, which fills them in from its last sync.

## Reminders and Calendar

**Settings → Reminders and Calendar** can put your schoolwork in Apple's own apps. There are two switches, both off until you turn them on. iOS asks for permission when you do; if you said no, the page has a button to the phone's Settings to change it.

- **Work in Reminders** makes a list called ClassDash with everything still to do: missing work, what's due, what's coming up and your own ClassDash reminders, each with its class, due date and time, and link. Work your computer sees as turned in is ticked off, and work that's hidden, deleted or closed is taken out. Ticking off one of **your own** ClassDash reminders there marks it done in ClassDash too. Ticking off an assignment only ticks it there, since ClassDash can't turn work in for you, and unticking something isn't sent back.
- **Schedule in Calendar** makes a calendar called ClassDash with your classes today and on the next school day at their bell times, whether it's an A or B day, and the days off in the next two weeks. Classes need bell times on your computer (Settings → Schedule → Bell times). Days that are over stay.

Both update when you open ClassDash and each time it syncs while open, not while it's closed. While a class's grade is hidden by Guess my grade, nothing new about that class is written.

ClassDash changes only what it added. If you rename one of its reminders or change its date, the next sync puts it back, but alerts, flags and priorities you set stay. One you delete stays deleted. If you delete the whole list or calendar, ClassDash turns that switch off instead of making it again. Turning a switch off asks whether to remove what it added; anything you put in the list yourself stays. **Forget this computer** leaves both as they are, so turn the switches off first if you want them gone.

Calendar needs **Full Access**: with iOS's "add only" permission an app can't find the events it added, so it couldn't move a class when your bell times change. On a second device with the same iCloud and paired with the same computer, turning the switches on uses the same list and calendar.

## Apple Watch

From version 3.5, ClassDash Companion comes with an app for Apple Watch (watchOS 11 or newer). If your watch installs iPhone apps by itself, it turns up there; otherwise install it from the Watch app on your iPhone.

It has four pages, turned with the Digital Crown: **Now** (the class you're in, how long until the bell, the work due in it and what's next), **Due**, your classes for the day, and **Grades**. It's for looking: marking things done, hiding work and starting checks stay on the phone and computer.

Two complications can go on a watch face or in the Smart Stack: **Class** and **Due soon**. Neither shows grades, since a watch face is in view of everyone around you.

The watch gets everything from your iPhone, never from the computer itself. Opening the watch app asks the iPhone to sync first (its app can be closed), and the iPhone also passes on each sync of its own. Away from the iPhone the watch shows its last copy, with when it's from. The copy has today's classes and the next school day's, so after a few days without opening ClassDash on either, open it once to get the next ones.

Classes need bell times on your computer (**Settings → Schedule → Bell times**).

## Not built yet

- Changing your computer's settings from the phone.
- The workspace.

## Your data

The phone stores the pairing (your computer's addresses and certificate), its key in the phone's keychain (kept to this phone: it doesn't move to a new one), the last copy of your schoolwork, so it opens offline, and changes that wait for your computer. It connects only to your computer. More in [Your data](data-handling.md#the-iphone-and-ipad-app).

## Troubleshooting

**It doesn't find my computer.** Check **Allow LAN access** is on, the phone is on the same Wi-Fi, and the phone allowed ClassDash to find devices on the local network (**Settings → Privacy & Security → Local Network → ClassDash** on the phone). Typing the computer's address works too.

**The code doesn't work.** A code works once, for 10 minutes. Make a new one with **Pair a Device**.

**It doesn't sync away from home.** The phone needs an away address (above), and your computer has to be on with ClassDash running.

**No notifications.** Check **Settings → Notifications** is on in the app and ClassDash is allowed to send notifications in the phone's own Settings. Your computer has to be on and online when the check runs; a check that finds nothing new sends nothing. If one says only "Something new. Open ClassDash to see it.", the phone couldn't open it: turn notifications off and on again in the app.

**Reminders or Calendar isn't updating.** Open **Settings → Reminders and Calendar** in the app: it says what's wrong, like a permission that was turned off. It makes its list and calendar in iCloud, or on the phone if iCloud isn't used for them, never in another account such as a school one.

**Forgetting the computer.** **Settings → Connection → Forget this computer** removes the key from the phone. Remove the phone under **Settings → API → Devices** on your computer to cut it off there too.

# Using multiple computers

Got a slow laptop? Let a faster computer at home do the checking, and the laptop just shows the results. ClassDash can keep your computers in sync, so what's due, your grades and your reminders match, and your school sites are only checked once.

One computer is the **master**: it signs in to your school sites and does the checking. The others **follow** it and keep their own copy, so they still work when they can't reach the master.

A master can have several followers. A computer can only follow one, and a follower can't have followers of its own. Sync has been tested between a Mac and a Windows laptop.

Only want to look at your schoolwork from another device? You don't need sync for that. Open ClassDash [in a browser](api.md) or in the [iPhone app](iphone.md).

## Setting it up

For the master, pick the computer that's on most of the time, like a desktop at home. Start with them on the same network, and repeat steps 2 to 4 for each computer you add:

1. **On the master,** turn on **Allow LAN access** in **Settings → API**.
2. **On the master,** open **Settings → Sync** and choose **Make a pairing code**.
3. **On the other computer,** open **Settings → Sync**. Pick the master from the list or type its address, then enter the code and choose **Connect**.
4. **Choose which one is the master.** If you choose the computer you typed the code on, it needs **Allow LAN access** too, and you have to say yes on the other one, since that's the one whose data gets replaced.

The follower then copies everything, and its sidebar shows how it's connected. What it had before is set aside, not deleted: **Stop following** can put it back.

## When they can't reach each other

While they're connected, what you do on the follower happens on the master: hiding work, adding reminders, changing shared settings, starting a check.

When they aren't, because the master is off or you're out without an address for it:

- **The follower uses its own copy.** You can still see everything from the last time it synced.
- **Your changes wait** and are sent when it's back.
- **If the same thing changed on both,** the master's version stays, and a banner on the follower's dashboard says which change wasn't used. Everything else goes through. This goes by item: one reminder, one setting, one day of the calendar.
- **The follower can check by itself** if its own automatic checks are turned on. It needs its own sign-ins for that.

Importing a calendar PDF only works on the master.

## Away from home

The follower can keep a second address for when you're out, in **Settings → Sync → Address away from home**. It's tested before it's saved. The follower tries your home network first and switches by itself.

You need something that makes the master reachable from outside, such as a [Cloudflare tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/). The tunnel can run on anything that can reach the master, like a NAS. Point it at `https://<the master's address>:8734` with `noTLSVerify: true`, since the master makes its own certificate.

> [!NOTE]
> Traffic through a Cloudflare tunnel is decrypted at Cloudflare, so Cloudflare could read your schoolwork and keys there. On your home network, the follower checks the master's certificate itself.

## What's copied

- **Your schoolwork:** assignments, announcements and their photos, grades, the calendar and schedule, reminders, and what you've hidden, muted or linked.
- **Shared settings:** skipped and linked classes, which services are on and their addresses, when checks run, what notifications are about, and which dashboard cards are hidden. Changing one on any computer changes it on all of them.
- **Workspace PDFs** and what you write on them, both ways, within a few seconds. If you wrote on the same PDF on both while they were apart, you keep both: the follower's version is saved beside it as "Worksheet (from *computer*)". Removing a PDF removes it everywhere, unless it was written on since.

## What stays on each computer

- **Sign-ins and keys:** your school sign-ins, the Q username and password, the Canvas token, AI keys and the access key.
- **How it's set up:** the language, the browser it uses, the window, the port, the AI for chats, and whether grades are hidden.
- **AI chats,** and the workspace's layout and bookmarks.

On the follower, the sign-ins and the announcement scan's AI are greyed out, since the master does that part.

## Notifications

Only the master notifies you, unless you turn on **Notifications here too** in **Settings → Sync** on the follower. Then the follower and the phones paired with it get them as well, with the same settings. After some time apart, you get one notification for everything that's new.

- A grade you're still guessing in [Guess my grade](grades.md) never shows its numbers.
- Sign-ins that ran out are only announced on the master, where you fix them.
- On Windows, ClassDash can't show notifications on screen yet, so there it's only for paired phones.

## Different accounts

Sync is for one person's computers. When you pair two, ClassDash compares the school email and Canvas address in their Settings (as a fingerprint, never the address itself) and warns you if they differ. If the master changes accounts later, copying stops, and the follower won't check by itself under a different account. It goes by what's in Settings, not by who's actually signed in.

## For developers

The routes behind it are on the [API page](api.md#sync-between-two-computers).

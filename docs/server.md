# Running it as a server

ClassDash can run on a computer without the Mac or Windows app: a Linux computer, or one that's always on in a corner. It checks your school sites on a schedule, and you open it from a browser on another device, or in the [iPhone app](iphone.md).

This takes some comfort with a terminal. On a Mac or Windows computer, the [app](getting-started.md) does all of this for you.

> [!NOTE]
> This is new. It's been tested on Debian 13, on ARM and on an AMD Synology NAS (both in a container), with a real Google Classroom sign-in from a personal account. A school account hasn't been tried yet. If something doesn't work, please [open an issue](https://github.com/vemboy200/ClassDash/issues).

## What you need

- [Node.js](https://nodejs.org) 18 or newer, and `git`.
- **Google Chrome or Brave**, from its own website, not a snap or Flatpak. ClassDash finds either one and uses it with a profile folder of its own. If you only use Canvas with an [access token](services/canvas.md), you don't need a browser.
- **A desktop on that computer, for signing in.** Google Classroom and Edpuzzle sign-ins happen in a real browser window. After that, quick checks don't need the screen.

## Setting it up

```bash
git clone https://github.com/vemboy200/ClassDash.git
cd ClassDash
npm install
cp src/settings.example.json settings.json
```

Open `settings.json` in a text editor and fill in:

- `email`: your school email.
- `canvas`: your school's Canvas address, or `""` if it doesn't use Canvas.
- `freshCheckAwakeMinutes`: how often to check, in minutes, like `30`. The smallest is 10, and `0` means never.

Then sign in, from the computer's own desktop and not over SSH:

```bash
npm run login
```

Sign in in each tab that opens, then close the window: ClassDash can't use the browser while it's open. To sign in to just one, add its name: `npm run login -- google` or `npm run login -- edpuzzle`.

## Starting it

```bash
npm run server -- --network
```

`--network` lets other devices on your network reach it. Without it, only that computer can. It prints its addresses, like `192.168.1.20`, and the certificate's fingerprint.

On another device, open `https://` that address `:8734`. The browser warns about the certificate the first time, because it's ClassDash's own: check that its fingerprint matches the one the server printed.

> [!WARNING]
> Keep it on a network you trust. Don't open port 8734 to the internet on your router.

## Pairing a device

In ClassDash's folder on the server, in another terminal:

```bash
npm run pair
```

It shows a code like `K7M-4QX`. Type it on the sign-in page, or in the iPhone app. A code works once, for 10 minutes, and each device needs its own.

To see your devices, or remove a lost one:

```bash
npm run devices
npm run devices -- remove "Safari on iPhone"
```

A removed device is signed out right away. A paired device can't make codes or remove others, so a lost phone can't let itself back in.

## Starting by itself

So it comes back after a restart, on a Linux with systemd (Debian, Ubuntu, Fedora and most others). Save this as `/etc/systemd/system/classdash.service`, with your own user name and folder:

```ini
[Unit]
Description=ClassDash
After=network-online.target
Wants=network-online.target

[Service]
User=you
ExecStart=/usr/bin/node /home/you/ClassDash/src/17-api.js --headless --network
Restart=always
RestartSec=10

[Install]
WantedBy=multi-user.target
```

If `which node` doesn't say `/usr/bin/node`, use what it says. Then:

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now classdash
```

`systemctl status classdash` says whether it's running, and `journalctl -u classdash` shows what it's been doing.

## What's different without the app

- **Edpuzzle isn't checked automatically.** It needs a browser window, and automatic checks on a server are quick ones, without a window. Run `npm run full` from the computer's desktop to read it.
- **No notifications on the server itself.** A paired iPhone still gets them.
- **Saved keys are in a file.** Linux has no keychain ClassDash can count on, so your Canvas token and AI keys are in `secrets.json` in ClassDash's folder, readable only by your account. See [Your data](data-handling.md).
- **Updating is by hand:** `git pull`, `npm install`, then `sudo systemctl restart classdash`.

Next: [Using the dashboard](dashboard.md).

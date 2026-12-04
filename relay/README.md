# ClassDash push relay

Passes ClassDash's iPhone notifications from your computer to Apple. Apple only delivers to the app with its push key, which can't ship inside an open-source app, so this small server holds the key and Clottie runs it at `https://sussynotifications.clottie.com`. Everything else stays on your computer and phone.

It only ever sees a phone's push token and a sealed box: your computer seals each notification with a key made by your phone, which this never has. It doesn't keep tokens, addresses or notifications. It keeps per-hour counters in memory for its rate limits (30 an hour to one phone, and 5,000 from one address, set high because a school's Wi-Fi puts thousands of laptops behind one address), and anonymous, aggregated statistics, for everyone together, per day, for 90 days: how many notifications went through and how each ended (sent, gone, limited, refused, failed), the bytes sent, sandbox or production, and how many different phones (counted in memory by hashing tokens with a key that's never saved). Those are at `GET /stats`, which answers only on the relay's own network: through a Cloudflare tunnel (anything with a `cf-connecting-ip` header) it's a 404. Details: [src/68-push.js](../src/68-push.js) (the computer's side), [mobile/ios/NotifyService](../mobile/ios/NotifyService) (the phone's), and [Your data](../docs/data-handling.md#the-iphone-and-ipad-app).

## Running it

Node 18 or newer, no dependencies.

```sh
APNS_KEY_FILE=/run/secrets/AuthKey.p8 APNS_KEY_ID=ABC123DEFG APNS_TEAM_ID=<team> \
  node relay/push-relay.js
```

- `APNS_KEY_FILE`: a key from developer.apple.com → Certificates, IDs & Profiles → Keys, with Apple Push Notifications service (APNs) on, for Sandbox & Production. Keep it out of the repository.
- `APNS_KEY_ID`, `APNS_TEAM_ID`: that key's ID and its team's.
- `APNS_TOPIC`: the app's bundle ID, `com.clottie.classdash` unless you build your own.
- `STATS_FILE`: where the statistics are saved, so a restart keeps them (optional).
- `PORT`: 8091 by default. Put it behind HTTPS (Clottie's goes through a Cloudflare tunnel).

If you build the app yourself under your own team, run your own relay with your own key, and point your computer at it with `CLASSDASH_PUSH_RELAY=https://your-relay/v1/push`.

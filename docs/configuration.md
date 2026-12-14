# Configuration

The server reads a few environment variables at start. Everything else is set in the app, under Settings, and stored in the database; each change saves as it is made and reaches every open tab. Three choices are kept in each browser's storage instead and apply to that browser only: whether it shows [browser notifications](#browser-notifications), which standby boards are open, and the height of the standby split.

- [Environment variables](#environment-variables)
- [Time zone](#time-zone)
- [Reaching Slipstream from other devices](#reaching-slipstream-from-other-devices)
- [Host names](#host-names)
- [HTTPS](#https)
- [Browser notifications](#browser-notifications)
- [ntfy](#ntfy)
- [Quiet hours](#quiet-hours)
- [Passcode and sessions](#passcode-and-sessions)
- [Backups](#backups)

## Environment variables

| Variable | Default with `npm start` | Default in the image | Description |
|---|---|---|---|
| `PORT` | `4780` | `4780` | TCP port, 1 to 65535. A value that isn't a number in that range stops the server at start. |
| `HOST` | `127.0.0.1` | `0.0.0.0` | Address to listen on. Anything other than `127.0.0.1`, `::1` or `localhost` counts as reachable from other devices (see [below](#reaching-slipstream-from-other-devices)). |
| `DATA_DIR` | `./data` | `/data` | Directory for the database and `backups/`, created if missing. A relative path is relative to the working directory. |
| `SLIPSTREAM_PASSCODE` | unset | unset | Passcode to set at start when none is stored yet, 4 to 128 characters. A value outside that range stops the server at start. See [Passcode and sessions](#passcode-and-sessions). |
| `PUBLIC_URL` | unset | unset | The address the instance is reached at, such as `https://slipstream.example.com`. Used for the click-through link and the Acknowledge button in ntfy notifications, and for the [host names](#host-names) the server answers to. Whitespace around it and trailing slashes are removed. A value that isn't an `http://` or `https://` URL with a host stops the server at start. |
| `TZ` | the system time zone | unset (UTC) | IANA time zone name, such as `Europe/Amsterdam`, for the server's wall-clock times. An unknown name logs a warning, and the server uses UTC. See [Time zone](#time-zone). |
| `TRUST_PROXY` | unset (off) | unset (off) | Which reverse proxies' `X-Forwarded-For` and `X-Forwarded-Proto` headers to trust. A value it doesn't accept stops the server at start. See [`TRUST_PROXY`](#trust_proxy). |

`deploy/compose.yaml` sets `PUBLIC_URL` to `http://localhost:4780` and lists the others as commented entries. `deploy/k8s/deployment.yaml` sets `HOST`, `PORT` and `DATA_DIR`, reads `SLIPSTREAM_PASSCODE` from an optional Secret, and has a commented `TRUST_PROXY` entry.

### `TRUST_PROXY`

Off by default. The server then uses the address of the TCP connection as the client's address. That address keys the [sign-in back-off](#sign-in-back-off); behind a reverse proxy every client has the proxy's address, so they share one back-off.

| Value | Effect |
|---|---|
| unset, empty, `false`, `off` or `0` | Off. |
| a whole number N, such as `1` | Trust N proxy hops, counted from the TCP connection. The client's address is the Nth `X-Forwarded-For` entry from the right: with `1`, the entry the proxy added. |
| a comma-separated list of IP addresses, CIDR ranges and the names `loopback`, `linklocal` and `uniquelocal`, such as `10.0.0.0/8` or `loopback, 10.0.0.0/8` | Trust the proxies at those addresses. The client's address is the right-most `X-Forwarded-For` entry that is not in the list. |
| `true` | Trust every hop. The client's address is the left-most `X-Forwarded-For` entry. |

Any other value stops the server at start with a one-line message that names `TRUST_PROXY`. `true`, `false`, `off` and the address names are case-insensitive.

A proxy adds the address it received the request from at the right of `X-Forwarded-For`, after any entries the client sent. A hop count and an address list read the entry the proxy added, so a client can't choose its own address. With `true`, a client chooses the left-most entry by sending the header itself, so use `true` only behind a proxy that replaces `X-Forwarded-For` instead of appending to it. A hop count trusts the TCP connection's peer whatever its address: use one only when clients can reach Slipstream through the proxy alone, and otherwise list the proxy's addresses.

`X-Forwarded-Proto` is read when the TCP connection's peer is trusted. A request that a trusted proxy forwards with `X-Forwarded-Proto: https` gets a `Secure` session cookie (see [Passcode and sessions](#passcode-and-sessions)).

## Time zone

Times you see and type in the browser (ETAs, quick add, the clock) use Settings → Appearance → **Time zone**, or the browser's zone when it is left at **System**. On **System**, the hint under the field names the browser's zone and the server's zone (below), or the one zone when both are the same.

The server works out wall-clock times for quiet hours, the daily cleanup, scheduled backups, the next ETA of a repeating task and the times in notification messages. It uses the Settings time zone when one is chosen, else `TZ`, else the zone of the host. The image has no zone configured, so a container uses UTC unless `TZ` is set.

When the browser and the server are in different zones, choose a time zone in Settings so that every part uses the same one. Until then, the next date a card's Repeat tile shows is worked out in the server's zone, as landing the task will, and shown in the browser's: with the server on UTC, "At a set time 09:00" shows as 10:00 in Amsterdam in winter.

## Reaching Slipstream from other devices

`npm start` listens on `127.0.0.1` only. To accept connections from other devices, set `HOST=0.0.0.0` (or a specific address), and set a passcode.

While `HOST` is not a loopback address and no passcode is set, a banner across the top of the app reads "Slipstream is reachable from other devices and has no passcode", with **Set a passcode** (opens Settings → Security). Dismissing it hides it in this tab, reloads included, since the dismissal is kept in the tab's session storage; a new tab shows it again. It goes away once a passcode is set. The check looks at `HOST` only: in a container `HOST` is `0.0.0.0`, so the banner shows even when the published port is bound to `127.0.0.1`.

## Host names

The server checks the `Host` header of every request before any route runs, the page and `/api/ack/<token>` included. A request with a host name it doesn't answer to gets status 403 and `{"error":"invalid_host"}`. This keeps a web page on another site from reaching the API through DNS rebinding, where the page's own name is made to resolve to the Slipstream address. Without a passcode, such a page could otherwise read and change every task.

- With `HOST` set to `127.0.0.1`, `::1` or `localhost` (the `npm start` default), the server answers `localhost`, `127.0.0.1` and `[::1]` on any port, and the host of `PUBLIC_URL` when it is set.
- With any other `HOST`, the server answers every host name, since names on a LAN or behind a proxy vary, unless `PUBLIC_URL` is set. With `PUBLIC_URL` set, it answers the host of `PUBLIC_URL`, `localhost`, `127.0.0.1`, `[::1]` and IP addresses, so health checks and Kubernetes probes that use an address still get through.

In a container `HOST` is `0.0.0.0`, so there is no check until `PUBLIC_URL` is set. When the published port is bound to `127.0.0.1`, set `PUBLIC_URL=http://localhost:4780` to turn the check on; `deploy/compose.yaml` does.

A reverse proxy in front of Slipstream must pass the original `Host` header. Caddy, Traefik and the Kubernetes ingress-nginx controller do. With plain nginx, add `proxy_set_header Host $host;`.

## HTTPS

Slipstream serves plain HTTP. For HTTPS, put it behind a reverse proxy that terminates TLS (Caddy, nginx, Traefik, a Kubernetes ingress) and forward all paths to port 4780. Then:

- set `PUBLIC_URL` to the HTTPS address; the server then answers that [host name](#host-names), so the proxy must pass the original `Host` header;
- set [`TRUST_PROXY`](#trust_proxy) so the sign-in back-off sees each client and the session cookie is marked `Secure`.

Every response except the `/api/events` stream carries `X-Frame-Options: DENY` and `Content-Security-Policy: frame-ancestors 'none'`, so no other page can show Slipstream in a frame. A proxy that sets a Content-Security-Policy of its own should keep `frame-ancestors 'none'` in it.

The proxy must not buffer `/api/events`, the server-sent event stream that keeps tabs up to date. The stream sends `X-Accel-Buffering: no`, which nginx honours by default, so nginx needs no setting for it. It also sends a keep-alive comment every 25 s.

A minimal Caddy site, for example:

```text
slipstream.example.com {
	reverse_proxy 127.0.0.1:4780
}
```

## Browser notifications

Browsers show notifications only in a secure context: a page served over HTTPS, or from `localhost` / `127.0.0.1`. Opened over plain HTTP at any other address, Settings → Notifications says "Browser notifications need HTTPS or localhost — use ntfy for other devices", and the switch is disabled. Use [HTTPS](#https), or [ntfy](#ntfy) for other devices.

They are opt-in per browser. Settings → Notifications → **Browser notifications**:

- **Show notifications in this browser** asks the browser for permission and turns them on for this browser only. The choice is kept in the browser's storage, so each browser is turned on separately.
- **Send a test** shows a test notification once permission is granted.
- If the browser has blocked notifications for the site, allow them in the site settings next to the address bar and reload.

With several tabs open, one tab per browser shows each notification: the oldest open tab, and when it closes, the next one. Clicking a notification focuses the tab and opens the task. Inside [quiet hours](#quiet-hours) no browser notification is shown, except for an Urgent task while **Urgent tasks still notify** is on.

## ntfy

[ntfy](https://docs.ntfy.sh/) delivers notifications to phones and other computers through a server and a topic. It is the only outbound connection Slipstream makes, and only when it is turned on. Settings → Notifications → **ntfy**:

| Setting | Default | Notes |
|---|---|---|
| Server | `https://ntfy.sh` | An `http://` or `https://` URL: the public server, or your own, such as `https://ntfy.example.com`. |
| Topic | empty | Letters, digits, `-` and `_`, up to 64 characters. Needed before the channel can be turned on. On a public server, anyone who knows the topic can read it, so pick one that is hard to guess. |
| Access token | none | For a server with access control. Write-only: once saved, the field shows that a token is stored, the API returns it as `••••`, and typing a new one replaces it. **Remove token** clears it. The token belongs to its server: saving another server URL removes it, unless a new token is saved with it. |
| ntfy priority | Low 2, Normal 3, High 4, Urgent 5 | The ntfy priority (1 to 5) sent for each task priority. |
| Send to ntfy | off | Turns the channel on. Alarms and the notifications at each ETA (see [Notify at ETA](usage.md#notifications)) then go to the topic. |

**Send test** posts a test message to the configured topic with the priority mapped for Normal.

Each notification is sent as a JSON `POST` to the server URL, with a 10 s timeout and the token, if any, as `Authorization: Bearer …`. It carries:

- the topic;
- the task's title as the title;
- the notification text ("Pay rent — ETA 15:30" for an alarm, "Pay rent is overdue (ETA 15:30)" at the ETA), followed by up to 140 characters of the task's notes;
- the priority from the map above;
- with `PUBLIC_URL` set: a click-through link to `PUBLIC_URL/#/task/<id>`, and an **Acknowledge** action button that posts to `PUBLIC_URL/api/ack/<token>`. The token is signed for that one notification, so the button works without a session. It works only if the device that shows the notification can reach `PUBLIC_URL`.

Each notification records whether its delivery to ntfy succeeded. Inside [quiet hours](#quiet-hours) a notification goes to ntfy only for an Urgent task with **Urgent tasks still notify** on.

## Quiet hours

Settings → Notifications → **Quiet hours**:

| Setting | Default |
|---|---|
| Quiet hours | off |
| From | `22:00` |
| Until | `08:00` |
| Urgent tasks still notify | on |

Inside the window, Slipstream sends nothing to ntfy, shows no browser notifications and plays no chime. The app still shows each notification as a snackbar, counts it on the bell and pulses the task. With **Urgent tasks still notify** on, notifications for Urgent tasks go through as usual.

Times are 24-hour, `HH:MM`, in the server's [time zone](#time-zone). The window runs from the start minute up to the end minute: 22:00 to 08:00 covers 22:00 through 07:59. When **From** is later than **Until** the window crosses midnight; equal times mean no quiet hours.

## Passcode and sessions

With no passcode, there is no sign-in: anyone who can reach the server can use it. With a passcode, every API route except the health check, the sign-in routes and the ntfy Acknowledge callback needs a session, and the app shows a sign-in screen.

A passcode is 4 to 128 characters and is stored as a scrypt hash. Set it in one of two ways:

- **`SLIPSTREAM_PASSCODE`:** at start, if no passcode is stored yet, the server stores this one. When a passcode is already stored, the variable has no effect, so later changes in Settings stick. If you remove the passcode in Settings while the variable is still set, the next start sets it again.
- **Settings → Security:** **Set passcode** (type it twice), **Change passcode** (needs the current one), or **Remove passcode** (asks first). Setting or changing it signs every other browser out and keeps this one signed in. Removing it opens the app to anyone who can reach it.

| Setting | Default | Range |
|---|---|---|
| A sign-in lasts (days) | 30 | 1 to 365 |

A sign-in expires that many days after it was made, using the length currently set, so shortening or lengthening it applies to existing sign-ins as well. **Sign out everywhere** (only with a passcode set) ends every sign-in in every browser, this one included.

The session cookie is `slipstream_session`: `HttpOnly`, `SameSite=Strict`, path `/`, and a `Max-Age` of 365 days, the longest a sign-in can last, so the server's check alone ends a sign-in. It is `Secure` when a proxy trusted by [`TRUST_PROXY`](#trust_proxy) forwards the request with `X-Forwarded-Proto: https`. Over plain HTTP it is not, so signing in works on `localhost` and on a LAN address.

### Sign-in back-off

Failed sign-ins are counted per client address (see [`TRUST_PROXY`](#trust_proxy) behind a proxy). The first five attempts are checked straight away. After the fifth failure, each further attempt waits: 1 s, then 2, 4, 8 and 16 s, then 30 s for every attempt after that. The sign-in screen shows "Too many tries. Try again in Ns" and turns **Sign in** off until then. A successful sign-in clears the count; so do 15 minutes without a failure.

## Backups

A backup is one JSON file with every table: boards, sectors, fields, tasks, alarms, notifications, templates, channels and settings, plus secrets if chosen. Backups are written to `$DATA_DIR/backups/` as `slipstream-YYYYMMDD-HHmmss.json`, named by the UTC time they were taken (`-2`, `-3` … for more in the same second). Settings → **Backup & restore**:

| Setting | Default | Notes |
|---|---|---|
| Back up | Off | Off, Every day, or Every week. Weekly backups run on the first day of the week (Settings → Appearance → Week starts on, Monday by default). |
| At | `03:00` | 24-hour time, in the server's [time zone](#time-zone). |
| Backups kept | 14 | 1 to 365. After each scheduled backup, Slipstream keeps the newest N files in `backups/` and deletes the rest, counting every backup there, including ones from **Back up now** and safety backups. It keeps at least one. |
| Include secrets | off | See below. |

- **Back up now** writes a backup straight away, following **Include secrets**.
- The list shows every backup, newest first, with its time and size, and **Download**, **Restore** and **Delete**.
- A scheduled backup that was missed while the server was down runs once when it starts again. In the same way, turning a schedule on when no scheduled backup has run since the latest **At** time takes one within about 15 s.

### Secrets

The secrets are the passcode hash, the server secret (it signs sessions and ntfy Acknowledge links), the session counter, and the ntfy access token. With **Include secrets** off they are left out of backups. A backup with secrets is as sensitive as the passcode; store it accordingly.

### Restore

Restore either a backup from the list (**Restore**) or a file from this or another Slipstream instance (**Choose a backup file…**, up to 50 MB). A restore:

1. validates the whole file first, and refuses a backup with a newer schema version (made by a newer Slipstream); a backup with an older schema version is upgraded;
2. takes a safety backup of the current data into `backups/`, with secrets whatever **Include secrets** says, so the restore can be undone by restoring it;
3. replaces all data in one transaction. If any step fails, the data stays as it was, and a safety backup already written is removed again.

Every open tab then reloads the restored data.

- A backup **without secrets** keeps the current passcode, sessions, server secret and ntfy token. The token is kept only when the restored ntfy channel names the same server as the current one.
- A backup **with secrets** signs out every session, this browser's included. If the backup has a passcode, every browser signs in again with the passcode that was set when it was taken. If it has none, the current passcode stays, and signing in again uses that one.

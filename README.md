# Slipstream

Slipstream is a self-hosted task manager for one person, modelled on the flight progress strip boards used in air traffic control. Each task is a strip on a board; its place, colour, countdown and pulse show its state. It is a Svelte 5 web app served by a Node.js server that keeps all data in one SQLite file, and it runs with `npm start`, Docker, Docker Compose or Kubernetes.

![The board in light mode: three main boards, the standby row along the bottom](docs/images/board-light.png)

## Quick start

With Docker, from the published image ([`rjaadi001/slipstream`](https://hub.docker.com/r/rjaadi001/slipstream) on Docker Hub, linux/amd64):

```bash
docker run -d --name slipstream \
  -p 127.0.0.1:4780:4780 \
  -v slipstream-data:/data \
  -e PUBLIC_URL=http://localhost:4780 \
  rjaadi001/slipstream:alpha-1.0
```

Open <http://localhost:4780>. The data is kept in the named volume `slipstream-data`.

With Docker Compose, from a clone of this repository, the same image:

```bash
docker compose -f deploy/compose.yaml up -d
```

This starts `rjaadi001/slipstream:alpha-1.0` with port 4780 published on `127.0.0.1` and `PUBLIC_URL=http://localhost:4780`, and stores the data in a named volume.

From a clone, with Node.js 22.13 or later:

```bash
npm ci && npm run build && npm start
```

The server listens on `127.0.0.1:4780` and keeps its data in `./data`.

To build the image yourself, and for Kubernetes, see [Install](docs/install.md).

## Features

- Main boards side by side, and standby boards tucked in a row along the bottom that open as full boards on click.
- Boards sort their tasks by ETA, priority, ETA + priority, or by hand. Pinned tasks stay on top, overdue tasks come next.
- Drag and drop between any two boards, including onto a tucked standby header.
- Quick add parses one line for the ETA or a timer, priority, sector and board (`Pay rent @fri 15:30 !! #fin >HOM`). Templates prefill new tasks.
- A task opens into a card with its ETA or timer, priority, state, link, Markdown notes, checklist, alarms, repeat rule, time tracking, progress and custom fields (11 types).
- Attention states from the clock: Due soon, Alert and Overdue, each with its own pulse until acknowledged.
- Holding: a task leaves the active list until a set time, with its notifications held back.
- Notifications in the app, as browser notifications (one tab per browser) and through ntfy, with quiet hours. Alarms are scheduled on the server, so ntfy notifications go out with no tab open.
- Search across the boards, the archive and the trash.
- Cleanup rules for landed, archived and trashed tasks and the notification log.
- Backups as JSON files, on demand or on a schedule; a restore takes a safety backup first.
- An optional passcode with sessions of 1 to 365 days.
- Themes: four presets and a custom key colour, light, dark or automatic, high contrast; density, motion, text size, clock format and time zone settings.
- Every open tab and device updates live over a server-sent event stream.
- Fonts, icons and assets are bundled. The only outbound connection is to an ntfy server, when one is configured.

## Vocabulary

The interface uses five aviation terms.

| Term | Meaning |
|---|---|
| ETA | A task's due date and time. |
| Holding | Snoozed: the task is set aside until a time ("Holding until 16:00"). |
| Landed | Done. |
| Sector | A task's category. It sets the task's colour and icon. |
| Standby | The row of tucked-away boards at the bottom of the screen. |

The collapsed form of a task on a board is called a strip in these docs.

## Documentation

- [Install](docs/install.md): requirements, npm, Docker, Compose, Kubernetes, upgrading, where the data lives.
- [Configuration](docs/configuration.md): environment variables, HTTPS, browser notifications, ntfy, quiet hours, the passcode, backups.
- [Usage](docs/usage.md): boards, standby, tasks and fields, quick-add syntax, keyboard shortcuts, attention states, notifications, cleanup.

## Development

The repository is an npm workspaces monorepo: `shared/` (domain logic used by both sides), `server/` (Fastify, `node:sqlite`, the scheduler), `web/` (Svelte 5 and Vite), `e2e/` (Playwright) and `deploy/`.

```bash
npm ci
npm run build       # web into server/public, server bundle into server/dist
npm test            # Vitest: shared, server and web
npm run typecheck   # tsc over the sources and the tests, and svelte-check
npm run e2e         # Playwright, Chromium, against the built app
npm run dev         # server on :4780 (data in ./data-dev) and the Vite dev server
```

`npm run e2e` (or `npx playwright test`) runs the end-to-end suite against `server/dist` and `server/public`, so run `npm run build` first. Each worker starts its own server on a free port with a temporary data directory. The suite needs Playwright's Chromium: `npx playwright install chromium` downloads it.

## Licence

MIT; see [LICENSE](LICENSE). Commits before the switch to MIT, the `alpha` tag among them, were published under the Apache License 2.0. The bundled Google Sans Flex font is under the SIL Open Font License 1.1 ([licence](web/src/assets/fonts/LICENSE-google-sans-flex.txt)), and the Material Symbols icons are under the Apache License 2.0 ([licence](web/src/assets/icons/LICENSE-material-symbols.txt)).

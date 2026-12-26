# Evening Study Planner

[Tiếng Việt](README.vi.md)

A web app for people who work all day and study in the evenings. Tell it when you are free and what you are learning, and it builds the week for you, tracks your progress and offers a catch-up session when you miss one.

The interface is in Vietnamese, where the app is called *Mỗi Tối* ("every evening").

![A week in the planner, with sample data](docs/tuan.png)

## Features

- **A schedule built around your free time.** Drag sessions to move them. The hours you spend at work are folded away.
- **Your own subjects.** You choose the name, icon, topics, target score and exam date. Paste a book's table of contents to create a topic list.
- **No growing backlog.** Miss one session and it can move to a spare slot that week. Miss more and the app suggests letting them go.
- **A study timer that keeps counting** through page reloads and past midnight.
- **Progress you can check.** Weekly hours, sessions kept, practice test scores and certificate expiry dates.
- **Vietnamese calendar.** Lunar dates, and one button to take Tết off.
- **Phone calendar feed.** Sessions show up in Google Calendar or on an iPhone, with a reminder 10 minutes before.

You can start without an account, and add an email later to open the plan on another device.

## Run it

You need [uv](https://docs.astral.sh/uv/). The interface is already built, so Node is not required.

```bash
git clone https://github.com/juno-kyojin/evening-study-planner.git
cd evening-study-planner
uv sync
uv run moi-toi serve
```

Open http://127.0.0.1:8600 and press **Xem lịch mẫu** to look around with sample data. Your own data is stored in `data/moitoi.db`.

## How the schedule is built

Free slots of 2.5 hours or more are split between two subjects; shorter ones hold one. The planner gives the longest session to the subject that is furthest behind, then keeps changing and swapping sessions while the result improves. It balances three things: hours close to what you asked for, no repeated subject within a day, and few back-to-back days on the same subject. The same input always gives the same week.

The code is in [`moi_toi/planner.py`](moi_toi/planner.py) and has no dependencies.

## Tests

```bash
uv run pytest -n 6
```

The suite covers the core logic, the API, weeks of random actions checked against rules that must always hold, and full user flows in a real Chrome: desktop, phone, dark mode, enlarged text, accessibility (axe) and lost connections. Browser tests are skipped if Chrome is not installed.

## Project layout

The server uses Python, FastAPI and SQLite. The interface uses React, TypeScript, Tailwind, Radix, Recharts and dnd-kit.

| Path | Purpose |
|---|---|
| `moi_toi/planner.py` | Places subjects into free slots |
| `moi_toi/service.py` | Plans, sessions, catch-up, progress, calendar feed |
| `moi_toi/stats.py` | Practice scores and certificate dates |
| `moi_toi/lunar.py` | Lunar calendar and Tết |
| `moi_toi/app.py` | HTTP routes and input validation |
| `moi_toi/auth.py` | Passwords, sessions, rate limits |
| `moi_toi/db.py` | SQLite schema, migrations, backups |
| `ui/src/` | Interface source |
| `moi_toi/web/` | Built interface, generated from `ui/` |

To work on the interface you need Node 22 or newer. Start the Python server first, then:

```bash
cd ui
npm install
npm run dev      # live preview
npm run build    # type-check and write to moi_toi/web
npm test
```

## Hosting it for others

Nothing needs configuring for personal use. Settings for a public server are listed in the [Vietnamese README](README.vi.md#cấu-hình), and the [deployment guide](TRIEN-KHAI.md), also in Vietnamese, covers systemd and Caddy. Neither that setup nor the `Dockerfile` has been tried on a real server yet.

## License

[MIT](LICENSE). Third-party parts keep their own licenses:

- Hanken Grotesk font: SIL Open Font License 1.1, see `ui/public/font-OFL.txt`
- Phosphor icons: MIT
- axe-core, used only in tests: MPL 2.0

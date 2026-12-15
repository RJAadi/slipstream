# Usage

- [The screen](#the-screen)
- [Boards](#boards)
- [Standby](#standby)
- [Drag and drop](#drag-and-drop)
- [Tasks and fields](#tasks-and-fields)
- [Quick add](#quick-add)
- [Keyboard and pointer](#keyboard-and-pointer)
- [Attention states](#attention-states)
- [Notifications](#notifications)
- [Search](#search)
- [Archive, trash and cleanup](#archive-trash-and-cleanup)
- [Settings](#settings)

## The screen

![The board in light mode](images/board-light.png)

- **Top bar:** the name, the clock (local time and UTC; click it to show only local time, only UTC, or both again), the search field, the bell with the count of notifications waiting, **Themes** (opens Settings → Appearance) and **Settings**.
- **Main boards** side by side, one to four columns depending on the window width. More boards than columns scroll sideways.
- **Standby** along the bottom: tucked boards, each shown as a slim header.
- **New task** at the bottom right opens quick add.

Dark mode, with the same data:

![The board in dark mode](images/board-dark.png)

## Boards

A board header shows the board's name, its code (an optional short tag such as `OPS`), a summary ("5 tasks · overdue +12m", "3 tasks · next Wed 20:00"), the sort chip and the board menu (⋮).

From top to bottom, a board holds:

1. **Holding**, collapsed: the count of held tasks and when the next one returns ("Holding 2 · until 18:32"). Click it to expand.
2. The active tasks, sorted.
3. **Landed**, dimmed: tasks done recently, with the time until they move to the archive ("to archive in 1h 54m").

When a task that needs attention is scrolled out of view, the board shows a marker on that edge, such as "1 alert".

When the main boards don't all fit side by side, a row of chips above them names each one with its task count. Chips for boards in view are filled, and a ring marks a board with overdue or due-soon tasks. Click a chip to bring its board into view; `[` and `]` step one board, and `Shift`+`1`–`9` go to board 1–9. When the names don't fit in the row, the chips show the boards' codes.

### Sorting

The sort chip opens the sort menu: **ETA**, **Priority**, **ETA + priority** or **Manual**. Tasks are ordered by:

1. Pinned tasks first.
2. Overdue tasks next.
3. The sort mode:
   - **ETA:** ETA ascending; equal ETAs by priority, highest first.
   - **Priority:** priority, highest first; then ETA.
   - **ETA + priority:** each task counts as due earlier by its priority's lead, then by that time ascending. The leads default to Low 0, Normal 2 h, High 8 h, Urgent 24 h (Settings → Notifications → Priority leads). An Urgent task due in 20 h counts as due 4 h ago, so it sorts above a Normal one due in an hour, which counts as due an hour ago.
   - **Manual:** the order you drag the tasks into.
4. In the first three modes, tasks without an ETA come after the tasks with one, oldest first.

### The board menu and board settings

The board menu has **Move to standby** (on a main board), **Show on main** (on a standby board), **Tuck away** (on an open standby board) and **Board settings…**. The last main board can't be moved to standby.

Settings → Boards lists every board (drag, or use the arrow keys, to reorder). Each board has:

- name and code (up to 6 characters);
- **Shows on**: Main or Standby;
- **Sort**;
- **On the card**: the fields its tasks' cards show, in order;
- **On the strip**: up to three of those, shown on the collapsed strip;
- its own **Due soon** window, **Landed tasks stay** time and **Notify at ETA**, each defaulting to the app-wide setting;
- **Delete**: it counts the board's tasks (archive and trash included) and asks whether to move them to another board or to the trash. The only main board can't be deleted.

## Standby

![A standby board open below the main boards, the other standby headers in a rail at the right](images/standby-open.png)

Standby boards wait in the row along the bottom ("Standby · 4 boards"). Each tucked header shows the board's name, code and summary.

- Click a header to open that board as a full board in a split below the main boards. Several can be open side by side; the headers still tucked move to a rail beside them.
- Click the open board's header again, or use **Tuck away** in its menu, to tuck it. **Tuck all**, the arrow next to "Standby" at the top of the rail, tucks every open board at once.
- Drag the divider above the split to change its height.
- The **+** after the headers adds a standby board.
- A tucked header pulses at the highest attention level among its tasks (held tasks aside), so an overdue task in a tucked board is visible.

Which boards are open and the split's height are kept in this browser.

## Drag and drop

Drag a strip to any board: a main board, an open standby board, or a tucked standby header.

- A mouse or pen starts a drag after moving 6 px with the button held down. On a touch screen, long-press the strip (its menu opens), then move.
- While dragging, a gap opens where the task will land. Board lists scroll near their edges.
- On a board sorted by **Manual**, the task stays where you drop it. On any other board it moves to its sorted place.
- Dragging within a board that isn't sorted by hand changes nothing; the snackbar offers **Switch to manual**, which keeps the order on screen with the task where you dropped it.
- Dropping on a tucked header moves the task into that board; the header flashes and its count changes. Holding the pointer on a tucked header for 600 ms opens it.
- **Esc** cancels a drag.

A move to another board shows a snackbar with **Undo**. Without a pointer, use **Move to…** in the task menu.

## Tasks and fields

### Strips

A strip shows the sector's icon and colour, the title, a pin if pinned, the priority unless it is Normal, up to three fields chosen for the board, an **In progress** marker, and the ETA pill with the countdown and the time. A task without an ETA shows "No ETA".

### The task card

Click a strip (or press **Enter** on a focused one) and it opens into a card. **Esc**, the close button or a click outside the card closes it. Changes save as you make them.

![An open task card](images/task-card.png)

Every card shows **Title**, **ETA**, **State**, **Link** and **Created**, and **Priority** unless that field is turned off. It also shows the fields the board lists for its cards, any field the task has a value in, and fields added with **+ Field**. The footer has **Trash**, **Hold 1 h**, **Pin** and **Land**.

| Field | What it holds |
|---|---|
| Title | Up to 500 characters. |
| ETA | A date and time, or a timer: a duration that sets the ETA to now plus the duration and counts down. **Clear** removes it. |
| Priority | Low, Normal, High or Urgent. New tasks are Normal. |
| State | To do, In progress or Landed; also shows a hold. |
| Link | One `http`, `https` or `mailto` link; it opens in a new tab. |
| Created | When the task was made; on a card without a Repeat tile, also whether the task repeats. |
| Notes | Markdown, rendered safely. Click the text to edit the source. |
| Checklist | Items to tick, reorder and delete. |
| Alarms | The automatic notification at the ETA, and alarms of the task's own: a time before the ETA (5, 15, 30, 60 min or another) or a fixed time. |
| Repeat | Every n days, weeks or months (n from 1 to 99); weekdays for weekly rules; a day of the month or the last day for monthly rules; counted from the ETA or from landing; an optional time of day. |
| Time tracked | A stopwatch. Landing the task stops it. |
| Progress | 0 to 100 %. |

Custom fields are created in Settings → Fields: Text, Long text, Number (with a unit, lowest and highest value, step), Select and Multi select (options with Fluent colours), Checkbox, Date, Date and time, Duration, URL and Rating (up to 10). Every field, built-in or custom, can be turned off and renamed; built-in fields can't be deleted. Deleting a custom field first says how many tasks hold a value in it.

### Task actions

Right-click a strip, long-press it, or press the Menu key or **Shift+F10** on a focused strip, to open its menu:

![The task menu](images/task-menu.png)

| Item | Effect |
|---|---|
| Land | Marks the task done. It moves to the board's Landed section. |
| In progress / Back to To do | Sets or clears the optional In progress state. |
| Hold ▸ | **15 min**, **1 h**, **Tomorrow 09:00** or **Pick time…**; **Stop holding** on a held task. |
| Move to… ▸ | Every other board, main boards first, then standby boards. Board codes show as hints. |
| Priority ▸ | Low, Normal, High, Urgent. |
| Pin / Unpin | A pinned task stays at the top of its board. |
| Acknowledge | Shown while the task pulses. See [Attention states](#attention-states). |
| Duplicate | A copy on the same board, titled "… (copy)". The copy starts over as a new task: a copy of a landed task is To do, a hold that has ended is dropped, and alarms whose time has passed come over as gone off and acknowledged. A copy of a held task keeps the hold, and its alarms whose time has passed go off when the hold ends, as the original's do; one that already went off on the original comes over gone off. |
| Save as template | A template from the task's values. |
| Move to trash | Asks first when Settings → Behaviour → **Confirm before moving to trash** is on (the default). |

Land, Move, Move to trash and Restore show a snackbar with **Undo**.

### Holding

A held task keeps its state, leaves the active list for the board's Holding section, and its alarms and its ETA notification wait until the hold ends. When the hold ends, the task returns to the active list; if its ETA passed meanwhile, it returns as Overdue.

### Repeat

Landing a task that has a repeat rule creates the next one at once: the same fields, the checklist unticked, and a new ETA from the rule. Repeats are made only on landing; a repeating task that isn't landed becomes Overdue. Landing a task that has already landed, from a second tab for example, makes no second occurrence.

A weekly rule with days repeats on each chosen day. With an interval of 2 or more, it skips the weeks between: "Every 2 weeks on Mon, Thu" is the Monday and Thursday of every second week, counted from the week of the ETA, or of the landing for a rule counted from landing. Weeks run Monday to Sunday.

The next occurrence gets the task's alarms. An alarm before the ETA keeps its offset. A fixed-time alarm moves with the ETA and keeps its distance from it: at 09:30 on a task due at 10:00 every week, it is at 09:30 on the next week's day. A fixed-time alarm is left out when the task had no ETA. An alarm whose time on the next occurrence has already passed comes over as gone off and acknowledged, so it sends nothing at the landing and goes off as usual on the occurrence after: a daily task due at 14:00 with an alarm at 12:00, landed the next day at 13:00, gets its next alarm at 12:00 the day after.

### Sectors and templates

- **Sectors** (Settings → Sectors): one per task, setting its colour and icon. Each has a name, one of 49 Fluent colours and an icon. Deleting one first says how many tasks use it. First run creates Work, Home, Health, Learning and Finance.
- **Templates** (Settings → Templates): a name, the board its tasks go to, a title for when none is typed, and defaults: priority, sector, a timer, field values and alarms before the ETA. Quick add shows the templates in a row; picking one prefills the task.

## Quick add

**New task** or `n` opens a one-line bar. As you type, it parses the line and shows what the task will get as chips: ETA or timer, priority, sector and board.

![Quick add with a parsed line](images/quick-add.png)

- **Enter** adds the task.
- **Shift+Enter**, or **Full form**, opens the card with what has been parsed so far.
- **Esc**, the close button or a click outside closes the bar.

### Syntax

| Token | Examples | Result |
|---|---|---|
| `@H:MM` or `@HH:MM` | `@9:00`, `@15:30` | ETA today at that time. If the time has passed today, tomorrow. |
| `@tomorrow [H:MM]` | `@tomorrow`, `@tomorrow 9:30` | ETA tomorrow, at 09:00 when no time is given. |
| `@weekday [H:MM]` | `@fri`, `@friday 15:30` | ETA on the next such day after today (a week ahead when it is that day today), at 09:00 when no time is given. Days: `sun`–`sat` or `sunday`–`saturday`. |
| `@YYYY-MM-DD [H:MM]` | `@2026-12-24`, `@2026-12-24 18:00` | ETA on that date, at 09:00 when no time is given. |
| `+[Nd][Nh][Nm]` | `+45m`, `+2h`, `+1h30m`, `+3d` | A timer: the ETA is now plus the duration. At least one part, in the order d, h, m. |
| `!` | `Call back !`, `Call back!` | Priority High. |
| `!!` or `!!!` | `Fix the build !!` | Priority Urgent. |
| `!low` | `Tidy the desk !low` | Priority Low. |
| `#name` | `#fin`, `#home-tasks` | The first sector whose name starts with `name`; a `-` stands for a space. |
| `>name` | `>HOM`, `>ops` | The board whose code is `name`, else the first board whose name starts with it. |

Rules:

- Tokens are case-insensitive and can go anywhere in the line. They are removed from the title, and the spaces left behind collapse.
- A time is 24-hour, from `0:00` to `23:59`: one or two digits for the hour, two for the minutes. Times are in the display time zone (Settings → Appearance → Time zone, else the browser's).
- A time outside that range (`@25:70`) or a date that doesn't exist (`@2026-02-31`, `@2027-02-29`) is not a token and stays in the title as typed, together with the day it follows (`@fri 24:00`).
- When the line has several ETA or timer tokens, the last one wins, and the earlier ones are not tokens: they stay in the title as typed, so nothing you typed is dropped unseen (`Book @tomorrow 9:30 +45m` is a 45 min timer titled "Book @tomorrow 9:30"). Several priority, sector or board tokens are different: the last one wins and all of them are removed from the title.
- A priority token may follow a word directly (`Call back!`), but may not be followed by a letter, digit or `_`: in `!important` the `!` stays in the title.
- A timer needs its units: `+45min` and `+90` stay in the title. A timer longer than 100 years (`+36501d`) is not a token either.
- A `#name` or `>name` that matches no sector or board stays in the title.
- Without a `>board` token, the task goes to the template's board, else the board quick add was opened from, else Settings → Behaviour → **Quick add files tasks on**, else the first main board.
- Typed tokens win over a template's values. When nothing but tokens is typed, the title comes from the template's title, else its name; with no template, quick add asks for a title.

Examples from the parser's tests, typed at 11:00 on a Sunday in Europe/Amsterdam unless noted, with a sector Finance and a board Home with code HOM:

| Typed | Title | Result |
|---|---|---|
| `Task @09:00`, typed at 08:00 | Task | ETA 09:00 today |
| `Morning task @09:00` | Morning task | ETA 09:00 tomorrow |
| `Pay rent @fri 15:30 !! #fin >HOM` | Pay rent | ETA Friday 15:30, Urgent, sector Finance, board Home |
| `Quick task +1h30m` | Quick task | Timer of 1 h 30 min: ETA 12:30 |
| `Task @tomorrow` | Task | ETA 09:00 tomorrow |
| `Task with #unknown-sector` | Task with #unknown-sector | No sector |
| `Task   with   @09:00   spaces` | Task with spaces | ETA 09:00 tomorrow |
| `Task @09:00 +1h` | Task @09:00 | Timer of 1 h (the last token wins; the earlier one stays in the title) |
| `Task +1h @09:00` | Task +1h | ETA 09:00 tomorrow (the last token wins; the earlier one stays in the title) |
| `@09:00 !!` | (empty) | ETA 09:00 tomorrow, Urgent |
| `Call @25:70` | Call @25:70 | No ETA |
| `Pay @2026-02-31` | Pay @2026-02-31 | No ETA |

## Keyboard and pointer

Press `?` for the shortcut sheet.

### On the board

These work when no text field, menu or dialog has focus. Task keys act on the focused strip.

| Key | Action |
|---|---|
| `n` | New task (quick add, on the focused strip's board) |
| `/` | Search |
| `j` / `k` | Next / previous task, across boards |
| `↓` / `↑` | Next / previous task on the same board |
| `Home` / `End` | First / last task on the board |
| `[` / `]` | Previous / next main board |
| `Shift`+`1`–`9` | Main board 1–9 (where Shift and a digit type `1`–`4`, `/` or `?`, those keep their meaning) |
| `Enter` or `Space` | Open the task's card |
| `l` | Land (not on a landed task) |
| `h` | Hold for 1 h (not on a landed task) |
| `p` | Pin or unpin (active tasks only) |
| `1`–`4` | Priority: Low, Normal, High, Urgent |
| `a` | Acknowledge (while the task pulses) |
| `Delete` | Move to trash |
| Menu key or `Shift+F10` | The task's menu |
| `?` | The shortcut sheet |

### In a task card

| Key | Action |
|---|---|
| `Esc` | Close the card. In a field being edited, `Esc` first puts the field's value back. |
| `1`–`4` | Set the priority (when not typing in a field) |
| `Tab` / `Shift+Tab` | Move between controls; focus stays in the card |

Editing fields in the card:

| Field | Save | Cancel |
|---|---|---|
| Title, Link, Text, Number and other one-line fields | `Enter`, or leave the field | `Esc` |
| Notes, Long text | `Ctrl+Enter` (`⌘+Enter` on macOS), or leave the field | `Esc` |
| Checklist: new item | `Enter` adds it | `Esc` |
| Checklist: an item | `Enter`; `Alt+↑` / `Alt+↓` moves it; `Backspace` in an empty item deletes it | `Esc` |

### In quick add

| Key | Action |
|---|---|
| `Enter` | Add the task |
| `Shift+Enter` | Open the full form |
| `Esc` | Close |

### In search

| Key | Action |
|---|---|
| `↓` / `↑` | Open the results, then move through them |
| `Enter` | Open the highlighted task (the first one on the boards when none is highlighted); on an archive or trash result, restore it |
| `Esc` | Clear the search and leave the field |

### In menus and dialogs

| Key | Action |
|---|---|
| `↓` / `↑` | Next / previous item (wraps) |
| `Home` / `End` | First / last item |
| `→` | Open a submenu |
| `←` or `Esc` | Close a submenu |
| `Esc` | Close the menu, a dialog or the Settings sheet |
| Letters | Jump to the item that starts with the letters typed |
| `Tab` | Close the menu |

### Pointer and touch

- **Click** a strip to open its card.
- **Right-click** a strip, or **long-press** it, for its menu. The long-press time is 0.5 s by default (Settings → Behaviour → **Long-press**: 0.3, 0.5, 0.8 or 1.2 s); moving more than 8 px cancels it.
- **Drag** a strip to move it; see [Drag and drop](#drag-and-drop).

## Attention states

Each task's attention state follows from the clock, its ETA and its alarms. The server tracks it for notifications; each tab works it out for display.

| State | When | Look |
|---|---|---|
| Due soon | Inside the due-soon window before the ETA (default 15 min), or within the alarm lead (default 5 min) before an alarm that hasn't gone off yet | Gentle pulse in the warning colour |
| Alert | One of the task's alarms went off and hasn't been acknowledged | Faster pulse and a bell on the strip; the card's ETA tile reads "Alert" |
| Overdue | The ETA has passed and the task hasn't landed | Danger colour and a slow, strong pulse; the ETA pill shows the time past, such as `+12m` |

- Overdue takes precedence over Alert, and Alert over Due soon.
- Held, landed, archived and trashed tasks have no attention state.
- The due-soon window is set in Settings → Notifications → **Due soon**, per board in Settings → Boards. For a timer task the window is the smaller of that and 25 % of the timer's duration.
- The alarm lead is Settings → Notifications → **Before an alarm**.
- Priority alone does not make a task pulse.

An Alert ends when:

- the task is acknowledged, which marks its alarms acknowledged;
- the ETA changes so that the alarm's time is in the future again, which re-arms the alarm;
- the task lands;
- the ETA passes, which makes the task Overdue.

**Acknowledge** stops the pulse and leaves a static marker in the state's colour; a higher state later pulses again. Changing the ETA, or a hold ending, clears the acknowledgement. Acknowledge with `a` on the strip, from the task menu, from the alarm in the card, from the snackbar or the bell panel, or from the ntfy Acknowledge button. Acknowledging in one place acknowledges everywhere.

Elsewhere on the screen:

- A tucked standby header pulses at the highest state among its tasks.
- A board shows an edge marker for tasks that need attention and are scrolled out of view.
- The tab title and favicon carry the count of notifications waiting: "(3) Slipstream".

With Settings → Appearance → **Motion** set to Reduced or Off, or to Same as the system with the system's reduce-motion setting on, the pulses are replaced by static markers and colour.

## Notifications

A notification is created when:

- an alarm goes off: "Pay rent — ETA 15:30";
- a task's ETA passes and it hasn't landed: "Pay rent is overdue (ETA 15:30)". This is **Notify at ETA**: on by default (Settings → Notifications), per board in Settings → Boards, and per task by removing or adding the At ETA entry in the card's Alarms.

Due soon is visual only and sends nothing.

Turning **Notify at ETA** on, in Settings or for a board, making the notification log keep notifications longer (Settings → Cleanup rules), or restoring a backup doesn't announce the tasks that were already overdue. Tasks that go overdue afterwards are announced, and so are a held task whose hold ends afterwards and a task added afterwards with an ETA already past.

Settings → Notifications → **Repeat an alarm**: when set to **Repeat**, an alarm that has gone off and isn't acknowledged goes off again every 10 min (5, 10, 15 or 30 min, or another interval). It is off by default.

Alarms are scheduled on the server, so they fire with no tab open. When the server starts after being down, each alarm missed meanwhile fires once, marked late ("Missed while offline: …"), with no burst of repeats.

Where a notification shows:

- **In the app**, for every notification: a snackbar with **Acknowledge** in every open tab, the bell's count, and the tab title. The bell opens a panel with the newest 50 notifications, each with **Acknowledge**, a **Late** tag for missed ones, and **Acknowledge all**. A row opens its task.
- **Chime**: one tab plays a short chime (Settings → Notifications → Chime, on by default, with a volume and **Play**). Browsers keep audio silent until you have clicked or typed in the page once.
- **Browser notifications**, per browser, opt-in. See [Browser notifications](configuration.md#browser-notifications).
- **ntfy**, for phones and other computers. See [ntfy](configuration.md#ntfy).

[Quiet hours](configuration.md#quiet-hours) silence ntfy, browser notifications and the chime inside a daily window, optionally letting Urgent tasks through. The snackbar, the bell and the pulses still show.

## Search

`/` or a click puts the cursor in the search field. Search matches, case-insensitively, a task's title, notes, sector name, text and URL field values, and select option labels.

![Search results for "renew"](images/search.png)

- On the boards, matching strips are ringed and the others dimmed.
- The results list has three groups: **On boards**, **Archive** and **Trash**. Archive and trash results come from the server and offer **Restore**.
- `↓` / `↑` move through the results, `Enter` opens or restores, `Esc` clears.

## Archive, trash and cleanup

A task's life: **To do** → **In progress** (optional) → **Landed** → **Archive** → **Trash** → deleted. **Move to trash** takes a task to the trash from any state, and the trash can be restored from until cleanup deletes it.

Settings → **Cleanup rules**:

| Rule | Default | Range |
|---|---|---|
| Landed tasks stay on the board for | 2 h | 30 min, 1 h, 2 h, 8 h, 1 day, or another duration; boards can set their own |
| Archived tasks go to the trash | after 90 days | After a while (1 to 3650 days) or **Never** |
| The trash is deleted after | 30 days | 1 to 3650 days, counted from when a task went in |
| The notification log keeps | 30 days | 1 to 3650 days |
| Cleanup runs every day at | 03:00 | 24-hour time, in the server's [time zone](configuration.md#time-zone) |

- Landed tasks move to the archive when their time on the board is up; the server checks at least every 15 s.
- The other three rules run once a day at the set time, and act on items older than their setting. Deleting a task also deletes its alarms and notifications. A daily run missed while the server was down runs once when it starts.
- **Clean up now** first counts what the rules would do ("2 tasks from the archive go to the trash. 1 task in the trash is deleted for good.") and asks before doing it. With nothing to do it says "Nothing to clean up right now".

Settings → **Archive & Trash** lists the tasks in each, with a search field. **Restore** takes a task one step back, out of the archive onto its board, or out of the trash to where it was, with **Undo**. **Delete forever**, in the trash only, asks first.

## Settings

![Settings, open at Appearance](images/settings.png)

Settings opens as a sheet from the right; the board stays live behind it. Each change saves at once.

| Section | Contents |
|---|---|
| Boards | Add, rename, reorder, code, main or standby, sort, card and strip fields, per-board due-soon window, landed time and Notify at ETA, delete |
| Sectors | Name, colour, icon, order, delete |
| Fields | Built-in fields on or off, custom fields by type, rename, delete |
| Templates | Name, board, title, defaults |
| Notifications | Due soon, before an alarm, Notify at ETA, priority leads, repeat an alarm, chime, browser notifications, ntfy, quiet hours |
| Appearance | Theme (Communication, Teal, Sunset, Berry, or Custom from a key colour), mode (Light, Dark, Same as the system), high contrast, density, motion, text size, 12- or 24-hour clock, what the clock shows, week start, time zone |
| Behaviour | Long-press time, the board quick add files tasks on, confirm before moving to trash |
| Cleanup rules | See [above](#archive-trash-and-cleanup) |
| Backup & restore | See [Backups](configuration.md#backups) |
| Security | See [Passcode and sessions](configuration.md#passcode-and-sessions) |
| Archive & Trash | See [above](#archive-trash-and-cleanup) |
| About | Version, data directory, database size, counts of boards, tasks and backups; links to the project repository, the licence, the ntfy documentation, Material Symbols and Fluent 2 colour |

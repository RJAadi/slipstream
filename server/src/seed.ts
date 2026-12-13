/**
 * Database seed: initial boards, sectors, fields, and demo content
 */

import { ulid } from 'ulid';
import { randomBytes } from 'node:crypto';
import { generateKeyBetween } from 'fractional-indexing';
import { TZDate } from '@date-fns/tz';
import { tx, type DatabaseSync } from './db/db.ts';
import { effectiveTimeZone, serverTimeZone, type Clock } from './scheduler/clock.ts';
import { BUILTIN_FIELDS } from '../../shared/src/defaults.ts';
import type { Board, FieldDef, FluentColorKey, Id, Priority, SortMode, Task } from '../../shared/src/types.ts';
import * as boardsRepo from './repo/boards.ts';
import * as sectorsRepo from './repo/sectors.ts';
import * as fieldsRepo from './repo/fields.ts';
import * as tasksRepo from './repo/tasks.ts';
import * as alarmsRepo from './repo/alarms.ts';
import * as notificationsRepo from './repo/notifications.ts';
import * as settingsRepo from './repo/settings.ts';
import * as secretsRepo from './repo/secrets.ts';
import * as templatesRepo from './repo/templates.ts';
import { hashPasscode } from './security/passcode.ts';
import { alarmMessage, type ClockFormat } from './notify/messages.ts';

/**
 * Real ids of the built-in fields a board lists, by key. 'link' is the task's own
 * Link field, which has no field definition, so it keeps a fixed id. `extra` maps
 * further keys to the ids of fields created alongside.
 */
function fieldIds(db: DatabaseSync, keys: string[], extra: Record<string, Id> = {}): string[] {
  const fields = fieldsRepo.list(db);
  return keys.map((key) => {
    if (key in extra) return extra[key];
    if (key === 'link') return 'builtin:link';
    const field = fields.find((f) => f.builtin && f.key === key);
    if (!field) throw new Error(`Built-in field "${key}" is missing`);
    return field.id;
  });
}

/**
 * The fields of a board's expanded card, in the order of its tiles: Title, ETA,
 * Priority, Checklist, State, Link, Alarms, Notes, Created, Progress, Time
 * tracked. Title, ETA, State and Created are the task's own and always show.
 */
const CARD_FIELDS = ['priority', 'checklist', 'link', 'alarms', 'notes', 'progress', 'time_tracked'];

/** Manual ranks in display order: each call returns a key after the previous one. */
function rankSequence(): () => string {
  let last: string | null = null;
  return () => (last = generateKeyBetween(last, null));
}

/**
 * First-run seed: creates initial boards, sectors, fields, and secrets if database is empty
 * Also handles env passcode hashing if provided and no hash exists yet
 *
 * The first run is one transaction, the env passcode hashed before it (hashing
 * is async), so a crash part-way leaves an empty database that the next start
 * seeds again, rather than boards with no server secret.
 */
export async function seed(db: DatabaseSync, clock: Clock, envPasscode?: string | null): Promise<void> {
  const boards = boardsRepo.list(db);
  if (boards.length > 0) {
    // Already seeded, but still check for env passcode
    if (envPasscode) {
      await seedEnvPasscode(db, envPasscode);
    }
    return;
  }

  if (envPasscode) checkEnvPasscode(envPasscode);
  const passcodeHash = envPasscode ? await hashPasscode(envPasscode) : null;
  const now = new Date(clock.now()).toISOString();
  tx(db, () => seedFirstRun(db, now, passcodeHash));
}

/** The first run's rows and secrets; runs inside the caller's transaction. */
function seedFirstRun(db: DatabaseSync, now: string, passcodeHash: string | null): void {

  // Create built-in fields
  for (const field of BUILTIN_FIELDS) {
    fieldsRepo.insert(db, field, now);
  }

  // Create sectors
  const sectors = [
    { name: 'Work', color: 'blue' as const, icon: 'work', position: 0 },
    { name: 'Home', color: 'green' as const, icon: 'home', position: 1 },
    { name: 'Health', color: 'berry' as const, icon: 'favorite', position: 2 },
    { name: 'Learning', color: 'purple' as const, icon: 'school', position: 3 },
    { name: 'Finance', color: 'teal' as const, icon: 'payments', position: 4 },
  ];

  for (const sector of sectors) {
    sectorsRepo.insert(db, sector, now);
  }

  // Create main board "Tasks"
  boardsRepo.insert(
    db,
    {
      name: FIRST_RUN_BOARDS.main,
      code: null,
      position: 0,
      placement: 'main',
      sortMode: 'blend',
      faceFields: fieldIds(db, ['checklist', 'progress', 'link']),
      cardFields: fieldIds(db, CARD_FIELDS),
      landedLingerMs: null,
      dueSoonWindowMs: null,
      notifyAtEta: null,
    },
    now
  );

  // Create standby board "Someday"
  boardsRepo.insert(
    db,
    {
      name: FIRST_RUN_BOARDS.standby,
      code: null,
      position: 1,
      placement: 'standby',
      sortMode: 'eta',
      faceFields: fieldIds(db, ['checklist', 'progress', 'link']),
      cardFields: fieldIds(db, CARD_FIELDS),
      landedLingerMs: null,
      dueSoonWindowMs: null,
      notifyAtEta: null,
    },
    now
  );

  // Generate server secret (32 random bytes, base64url)
  const serverSecret = randomBytes(32).toString('base64url');
  secretsRepo.put(db, 'server_secret', serverSecret);

  // Store the env passcode's hash if one was given
  if (passcodeHash && !secretsRepo.get(db, 'passcode_hash')) secretsRepo.put(db, 'passcode_hash', passcodeHash);
}

/** An env passcode outside 4 to 128 characters stops the server. */
function checkEnvPasscode(passcode: string): void {
  if (passcode.length < 4 || passcode.length > 128) {
    console.error(`Error: SLIPSTREAM_PASSCODE must be between 4 and 128 characters (got ${passcode.length})`);
    process.exit(1);
  }
}

/**
 * Hash and store the env passcode if no hash exists
 */
async function seedEnvPasscode(db: DatabaseSync, passcode: string): Promise<void> {
  checkEnvPasscode(passcode);

  const existingHash = secretsRepo.get(db, 'passcode_hash');
  if (existingHash) {
    // Hash already exists, don't replace it
    return;
  }

  const hash = await hashPasscode(passcode);
  secretsRepo.put(db, 'passcode_hash', hash);
}

// ---- Demo content ---------------------------------------------------------

const MIN = 60_000;

const iso = (ms: number) => new Date(ms).toISOString();
const isoOrNull = (ms: number | null | undefined) => (ms == null ? null : iso(ms));

/** The names of the boards a first run creates, by placement. */
const FIRST_RUN_BOARDS: Record<Board['placement'], string> = { main: 'Tasks', standby: 'Someday' };

/** The position after the highest existing one. */
const nextPosition = (items: { position: number }[]) =>
  items.reduce((max, item) => Math.max(max, item.position), -1) + 1;

/** A demo alarm, some minutes before its task's ETA; a `fired` one has gone off. */
interface DemoAlarm {
  beforeEtaMin: number;
  fired?: boolean;
}

/**
 * A demo task. `select` is the label of its option in the demo Status field,
 * `tags` the labels of its Tags options, `changeRef` its Change ref text.
 */
interface DemoTask {
  title: string;
  sector: keyof typeof DEMO_SECTORS;
  priority: Priority;
  eta: number | null;
  status?: 'in_progress' | 'landed';
  pinned?: boolean;
  select?: string;
  tags?: Array<(typeof DEMO_TAGS)[number]>;
  changeRef?: string;
  progress?: number;
  checklist?: Array<[text: string, done: 0 | 1]>;
  link?: string;
  notes?: string;
  repeatWeekly?: boolean;
  holdUntil?: number;
  landedAt?: number;
  trackingSince?: number;
  alarms?: DemoAlarm[];
}

interface DemoBoard {
  name: string;
  code: string | null;
  placement: 'main' | 'standby';
  sortMode: SortMode;
  /** Face field keys, as for fieldIds; 'status' is the demo Status field. */
  face: string[];
  /** In display order. */
  tasks: DemoTask[];
}

/** Times relative to the load time; wall-clock times are on the clock of the effective zone. */
interface DemoTime {
  /** `minutes` from now. */
  m(minutes: number): number;
  /** `dayOffset` days from today, at h:mi. */
  at(dayOffset: number, h: number, mi: number): number;
  /** The next given weekday (0 = Sunday) at h:mi, never today. */
  nextWeekday(weekday: number, h: number, mi: number): number;
  /** Today at h:mi when that is over 40 minutes away, else `fallbackMin` from now. */
  todayOr(h: number, mi: number, fallbackMin: number): number;
}

function demoTime(now: number, tz: string): DemoTime {
  const m = (minutes: number) => now + minutes * MIN;
  const at = (dayOffset: number, h: number, mi: number) => {
    const d = new TZDate(now, tz);
    d.setDate(d.getDate() + dayOffset);
    d.setHours(h, mi, 0, 0);
    return d.getTime();
  };
  const nextWeekday = (weekday: number, h: number, mi: number) =>
    at((weekday - new TZDate(now, tz).getDay() + 7) % 7 || 7, h, mi);
  const todayOr = (h: number, mi: number, fallbackMin: number) => {
    const today = at(0, h, mi);
    return today > now + 40 * MIN ? today : m(fallbackMin);
  };
  return { m, at, nextWeekday, todayOr };
}

/** The demo sectors by key. A sector with the same name that already exists is reused. */
const DEMO_SECTORS = {
  infra: { name: 'Infra', color: 'teal', icon: 'dns' },
  review: { name: 'Review', color: 'lavender', icon: 'rate_review' },
  incident: { name: 'Incident', color: 'magenta', icon: 'bolt' },
  meetings: { name: 'Meetings', color: 'lightGreen', icon: 'groups' },
  health: { name: 'Health', color: 'berry', icon: 'favorite' },
  errands: { name: 'Errands', color: 'lightTeal', icon: 'shopping_bag' },
  house: { name: 'House', color: 'brown', icon: 'home' },
  garden: { name: 'Garden', color: 'forest', icon: 'potted_plant' },
  certs: { name: 'Certs', color: 'cyan', icon: 'workspace_premium' },
  reading: { name: 'Reading', color: 'grape', icon: 'menu_book' },
  finance: { name: 'Finance', color: 'green', icon: 'payments' },
  travel: { name: 'Travel', color: 'cornflower', icon: 'flight' },
  ideas: { name: 'Ideas', color: 'gold', icon: 'lightbulb' },
} satisfies Record<string, { name: string; color: FluentColorKey; icon: string }>;

/** The options of the demo Status select field, with their Fluent colours. */
const DEMO_STATUS_OPTIONS: Array<[label: string, color: FluentColorKey]> = [
  ['Draft', 'platinum'],
  ['Booked', 'teal'],
  ['Waiting', 'lavender'],
  ['Drafting', 'gold'],
  ['In review', 'cyan'],
  ['Done', 'teal'],
  ['Phone', 'platinum'],
  ['Post office', 'gold'],
  ['Market', 'teal'],
  ['Ready', 'teal'],
  ['Comparing', 'cyan'],
];

/** The options of the demo Tags field; tags are neutral chips. */
const DEMO_TAGS = ['vendor', 'certs', 'infra', 'incident', 'review'] as const;

/** The demo's own fields on the card, after the built-ins. */
const DEMO_CARD_FIELDS = [...CARD_FIELDS, 'tags', 'change_ref', 'status'];

/** The demo boards and their tasks. */
function demoBoards({ m, at, nextWeekday, todayOr }: DemoTime): DemoBoard[] {
  return [
    {
      name: 'Operations',
      code: 'OPS',
      placement: 'main',
      sortMode: 'blend',
      face: ['checklist', 'status', 'link'],
      tasks: [
        {
          title: 'Vendor sync call',
          sector: 'meetings',
          priority: 1,
          pinned: true,
          eta: at(1, 10, 0),
          select: 'Booked',
          tags: ['vendor'],
          checklist: [
            ['Draft questions on SLA credits', 1],
            [`Pull last quarter's incident list`, 0],
            ['Send agenda', 0],
          ],
          link: 'https://meet.example.com/vendor-sync',
          notes: 'Quarterly sync. Ask about the **SLA credit** for the 3 Nov outage before renewal talks.',
          alarms: [{ beforeEtaMin: 15 }],
        },
        {
          title: 'Renew infra certificates',
          sector: 'infra',
          priority: 2,
          status: 'in_progress',
          eta: m(-12),
          select: 'Waiting',
          tags: ['certs', 'infra'],
          changeRef: 'CHG-4471',
          progress: 60,
          trackingSince: m(-72),
          checklist: [
            ['Export current certificate expiry list', 1],
            ['Request renewals from PKI', 1],
            ['Stage on the test cluster', 1],
            ['Swap on staging', 0],
            ['Confirm monitors are green', 0],
          ],
          link: 'https://tickets.example.com/CHG-4471',
          notes:
            'Wildcard cert for `*.int.example.net` expires **Monday**. The vendor portal needs the CSR re-signed with the new key size.\n\n' +
            'Staging swap is blocked until their reply.',
        },
        {
          title: 'Write up the DNS outage',
          sector: 'incident',
          priority: 3,
          status: 'in_progress',
          eta: m(190),
          select: 'Drafting',
          tags: ['incident'],
          progress: 15,
          trackingSince: m(-35),
          checklist: [
            ['Timeline from alerts and chat', 1],
            ['Five whys with on-call', 0],
            ['Draft corrective actions', 0],
            ['Review with team lead', 0],
            ['Publish', 0],
            ['Book follow-up', 0],
          ],
          link: 'https://wiki.example.com/rca/2026-12-12',
          notes: `Write-up for this morning's DNS outage. Keep it blameless; the corrective actions matter more than the timeline.`,
          alarms: [{ beforeEtaMin: 60 }],
        },
        {
          title: 'Review the orders migration',
          sector: 'review',
          priority: 1,
          eta: m(24),
          select: 'In review',
          tags: ['review'],
          checklist: [
            ['Read the migration', 1],
            ['Run it against a copy', 1],
            ['Check rollback path', 0],
            ['Leave review', 0],
          ],
          link: 'https://git.example.com/platform/api/pull/312',
          notes: 'Schema change on the `orders` table. Check the rollback path before approving.',
          alarms: [{ beforeEtaMin: 30, fired: true }],
        },
        {
          title: 'Standup notes',
          sector: 'meetings',
          priority: 0,
          eta: m(125),
          select: 'Draft',
          notes: 'Three lines: yesterday, today, blocked. Mention the vendor wait on the certificate renewal.',
        },
        {
          title: 'Renew example.net domain',
          sector: 'infra',
          priority: 0,
          eta: m(30 * 60),
          holdUntil: m(85),
          select: 'Draft',
        },
        {
          title: 'Submit November expenses',
          sector: 'finance',
          priority: 1,
          eta: at(2, 17, 0),
          holdUntil: m(110),
          checklist: [
            ['Receipts', 1],
            ['Mileage', 0],
            ['Submit', 0],
          ],
        },
        {
          title: 'Deploy API v18',
          sector: 'infra',
          priority: 1,
          status: 'landed',
          eta: m(-15),
          landedAt: m(-5),
          select: 'Done',
          checklist: [
            ['Tag', 1],
            ['Roll out', 1],
            ['Smoke test', 1],
          ],
          link: 'https://git.example.com/platform/api/releases/v18',
        },
      ],
    },
    {
      name: 'Home',
      code: 'HOM',
      placement: 'main',
      sortMode: 'eta',
      face: ['status', 'checklist', 'link'],
      tasks: [
        {
          title: 'Call the dentist',
          sector: 'health',
          priority: 1,
          eta: m(11),
          select: 'Phone',
          link: 'https://dentist.example.com/booking',
          notes: 'Reschedule the check-up; ask for a slot after 16:00.',
          alarms: [{ beforeEtaMin: 5 }],
        },
        {
          title: 'Pick up the parcel',
          sector: 'errands',
          priority: 0,
          eta: m(100),
          select: 'Post office',
          notes: 'Bring ID. Closes at 18:00.',
        },
        {
          title: 'Groceries',
          sector: 'errands',
          priority: 0,
          eta: todayOr(18, 0, 210),
          select: 'Market',
          checklist: [
            ['Oats', 1],
            ['Coffee', 1],
            ['Lemons', 0],
            ['Rice', 0],
            ['Spinach', 0],
            ['Yoghurt', 0],
            ['Eggs', 0],
            ['Bread', 0],
            ['Dish soap', 0],
          ],
        },
        {
          title: 'Boiler service',
          sector: 'house',
          priority: 1,
          eta: nextWeekday(1, 9, 0),
          link: 'https://heating.example.com/appointments/88213',
          notes: 'Annual service. Clear the cupboard the night before.',
        },
        {
          title: 'Water the plants',
          sector: 'garden',
          priority: 0,
          eta: null,
          repeatWeekly: true,
          checklist: [
            ['Balcony', 0],
            ['Kitchen herbs', 0],
            ['Fern', 0],
          ],
        },
      ],
    },
    {
      name: 'Learning',
      code: 'LRN',
      placement: 'main',
      sortMode: 'priority',
      face: ['progress', 'checklist', 'link'],
      tasks: [
        {
          title: 'Kubernetes exam prep',
          sector: 'certs',
          priority: 2,
          status: 'in_progress',
          eta: nextWeekday(5, 9, 0),
          progress: 45,
          checklist: [
            ['Cluster architecture', 1],
            ['Workloads', 1],
            ['Services & networking', 1],
            ['Storage', 1],
            ['Troubleshooting', 0],
            ['Mock exam 1', 0],
            ['Mock exam 2', 0],
            ['Security contexts', 0],
            ['RBAC drills', 0],
            ['etcd backup drill', 0],
            ['Exam room check', 0],
            ['Book retake window', 0],
          ],
          link: 'https://training.example.com/exam/cka',
          notes: 'Exam booked. Do one mock exam per evening this week.',
        },
        {
          title: 'Learn Svelte 5 runes',
          sector: 'reading',
          priority: 1,
          eta: at(3, 20, 0),
          progress: 20,
          link: 'https://svelte.dev/docs/svelte/what-are-runes',
        },
        {
          title: 'Read RFC 9110',
          sector: 'reading',
          priority: 0,
          eta: null,
          progress: 40,
          link: 'https://www.rfc-editor.org/rfc/rfc9110',
          notes: 'HTTP semantics. Sections 9 and 15 first.',
        },
      ],
    },
    {
      name: 'Finance',
      code: 'FIN',
      placement: 'standby',
      sortMode: 'eta',
      face: ['status', 'checklist', 'link'],
      tasks: [
        {
          title: 'Pay the tax instalment',
          sector: 'finance',
          priority: 2,
          eta: todayOr(17, 0, 150),
          select: 'Ready',
          link: 'https://tax.example.com/payments',
          notes: 'Reference number is on the October letter.',
        },
        {
          title: 'Compare insurance quotes',
          sector: 'finance',
          priority: 1,
          eta: at(2, 12, 0),
          checklist: [
            ['Current policy', 1],
            ['Two new quotes', 0],
            ['Decide', 0],
          ],
        },
        { title: 'January budget', sector: 'errands', priority: 0, eta: at(5, 19, 0) },
      ],
    },
    {
      name: 'Travel',
      code: 'TRV',
      placement: 'standby',
      sortMode: 'eta',
      face: ['checklist', 'status', 'link'],
      tasks: [
        {
          title: 'Check in for the flight',
          sector: 'travel',
          priority: 2,
          eta: m(-34),
          checklist: [
            ['Passport', 1],
            ['Seat', 0],
            ['Boarding pass to phone', 0],
          ],
          link: 'https://airline.example.com/check-in',
        },
        { title: 'Book airport parking', sector: 'travel', priority: 1, eta: at(1, 12, 0), select: 'Comparing' },
      ],
    },
    {
      name: 'Ideas',
      code: null,
      placement: 'standby',
      sortMode: 'manual',
      face: ['status', 'checklist', 'link'],
      tasks: [
        { title: 'Phone push bridge', sector: 'ideas', priority: 0, eta: null },
        { title: 'Blog post about the board', sector: 'ideas', priority: 0, eta: null },
        { title: 'Quick add from the terminal', sector: 'ideas', priority: 1, eta: null },
        { title: 'Swipe gestures on tablet', sector: 'ideas', priority: 0, eta: null },
        { title: 'Theme editor', sector: 'ideas', priority: 0, eta: null },
        { title: 'Smarter repeat rules', sector: 'ideas', priority: 0, eta: null },
        { title: 'Markers for off-screen tasks', sector: 'ideas', priority: 0, eta: null },
      ],
    },
    {
      name: 'Health',
      code: 'HLT',
      placement: 'standby',
      sortMode: 'eta',
      face: ['checklist', 'status', 'link'],
      tasks: [
        {
          title: 'Book a blood test',
          sector: 'health',
          priority: 1,
          eta: nextWeekday(1, 8, 30),
          link: 'https://clinic.example.com/booking',
        },
        {
          title: 'Running plan',
          sector: 'health',
          priority: 0,
          status: 'in_progress',
          eta: null,
          repeatWeekly: true,
          checklist: [
            ['Mon 5 km', 1],
            ['Wed intervals', 0],
            ['Sat long run', 0],
          ],
        },
      ],
    },
  ];
}

/** Ids of the demo sectors by key, creating the ones that don't exist yet. */
function ensureDemoSectors(db: DatabaseSync, now: string): Map<string, Id> {
  const existing = sectorsRepo.list(db);
  const byName = new Map(existing.map((s) => [s.name.toLowerCase(), s.id]));
  let position = nextPosition(existing);
  const ids = new Map<string, Id>();
  for (const [key, sector] of Object.entries(DEMO_SECTORS)) {
    const id = byName.get(sector.name.toLowerCase()) ?? sectorsRepo.insert(db, { ...sector, position: position++ }, now).id;
    ids.set(key, id);
  }
  return ids;
}

/** A demo field, added at the end of the field library. */
function insertDemoField(
  db: DatabaseSync,
  field: Pick<FieldDef, 'key' | 'label' | 'type' | 'config'>,
  now: string
): FieldDef {
  return fieldsRepo.insert(
    db,
    { ...field, builtin: false, enabled: true, position: nextPosition(fieldsRepo.list(db)) },
    now
  );
}

/** The demo's Status select, Tags multi select and Change ref text fields. */
function insertDemoFields(db: DatabaseSync, now: string): Record<'status' | 'tags' | 'changeRef', FieldDef> {
  const options = (choices: Array<[label: string, color: FluentColorKey]>) => ({
    options: choices.map(([label, color]) => ({ id: ulid(), label, color })),
  });
  const statusOptions = options(DEMO_STATUS_OPTIONS);
  const tagOptions = options(DEMO_TAGS.map((tag) => [tag, 'platinum']));
  return {
    status: insertDemoField(db, { key: 'status', label: 'Status', type: 'select', config: statusOptions }, now),
    tags: insertDemoField(db, { key: 'tags', label: 'Tags', type: 'multiselect', config: tagOptions }, now),
    changeRef: insertDemoField(db, { key: 'change_ref', label: 'Change ref', type: 'text', config: {} }, now),
  };
}

/** The id of the option with `label` in a demo select field. */
function optionId(field: FieldDef, label: string): Id {
  const option = field.config.options?.find((o) => o.label === label);
  if (!option) throw new Error(`Demo ${field.label} option "${label}" is missing`);
  return option.id;
}

/**
 * A demo alarm before its task's ETA. A fired one also gets the notification the
 * scheduler sends when an alarm fires, with the same wording and dedupe key, so
 * the scheduler neither fires it again nor repeats the notification.
 */
function insertDemoAlarm(
  db: DatabaseSync,
  task: Task,
  spec: DemoAlarm,
  ctx: { now: string; clock: ClockFormat }
): void {
  if (!task.eta) throw new Error(`Demo alarm on "${task.title}" needs an ETA`);
  const etaMs = Date.parse(task.eta);
  const offsetMs = spec.beforeEtaMin * MIN;
  const fireAt = etaMs - offsetMs;

  const alarm = alarmsRepo.insert(
    db,
    { taskId: task.id, kind: 'before_eta', offsetMs, firedAt: spec.fired ? iso(fireAt) : null },
    ctx.now
  );
  if (!spec.fired) return;

  notificationsRepo.insertDeduped(
    db,
    {
      taskId: task.id,
      alarmId: alarm.id,
      level: 2,
      message: alarmMessage(task, ctx.clock),
      late: false,
      dedupeKey: `alarm:${alarm.id}:${fireAt}`,
    },
    iso(fireAt)
  );
}

/**
 * Whether `board` is one of the two first-run boards, still as seeded: never
 * edited, with no task (in any scope) and no template pointing at it.
 */
function isUntouchedFirstRun(db: DatabaseSync, board: Board, templateBoards: ReadonlySet<Id | null>): boolean {
  return (
    board.name === FIRST_RUN_BOARDS[board.placement] &&
    board.version === 1 &&
    !templateBoards.has(board.id) &&
    tasksRepo.list(db, { scope: 'all', boardId: board.id }).length === 0
  );
}

/**
 * Load the demo content: boards with tasks in every state the board shows
 * (pinned, in progress, due soon, overdue, held, landed, a fired alarm, select
 * chips, tags, progress, checklists, weekly repeats). Every time is relative to the
 * clock's now; wall-clock times follow the effective time zone.
 *
 * The demo boards go in front, so the board opens on the demo's layout. The
 * first-run boards "Tasks" and "Someday" are removed when they are still empty
 * and untouched; every other board, sector and task stays, after the demo
 * boards. It loads once: when settings.onboarding.demoLoaded is set, it does
 * nothing.
 */
export async function loadDemo(
  db: DatabaseSync,
  clock: Clock,
  serverZone: string = serverTimeZone(null)
): Promise<void> {
  const settings = settingsRepo.get(db);
  if (settings.onboarding.demoLoaded) return;

  const now = clock.now();
  const isoNow = iso(now);
  const tz = effectiveTimeZone(settings, serverZone);
  const alarmCtx = { now: isoNow, clock: { tz, hour12: settings.display.clock.hour12 } };

  tx(db, () => {
    const sectorIds = ensureDemoSectors(db, isoNow);
    const fields = insertDemoFields(db, isoNow);
    const demoFieldIds = { status: fields.status.id, tags: fields.tags.id, change_ref: fields.changeRef.id };

    const existing = boardsRepo.list(db).sort((a, b) => a.position - b.position);
    let position = 0;
    for (const demo of demoBoards(demoTime(now, tz))) {
      const board = boardsRepo.insert(
        db,
        {
          name: demo.name,
          code: demo.code,
          position: position++,
          placement: demo.placement,
          sortMode: demo.sortMode,
          faceFields: fieldIds(db, demo.face, demoFieldIds),
          cardFields: fieldIds(db, DEMO_CARD_FIELDS, demoFieldIds),
          landedLingerMs: null,
          dueSoonWindowMs: null,
          notifyAtEta: null,
        },
        isoNow
      );

      const rank = rankSequence();
      for (const spec of demo.tasks) {
        const values: Record<Id, unknown> = {};
        if (spec.select) values[fields.status.id] = optionId(fields.status, spec.select);
        if (spec.tags) values[fields.tags.id] = spec.tags.map((tag) => optionId(fields.tags, tag));
        if (spec.changeRef) values[fields.changeRef.id] = spec.changeRef;
        if (spec.progress !== undefined) values['builtin:progress'] = spec.progress;

        const task = tasksRepo.insert(
          db,
          {
            boardId: board.id,
            title: spec.title,
            sectorId: sectorIds.get(spec.sector) ?? null,
            priority: spec.priority,
            status: spec.status ?? 'todo',
            pinned: spec.pinned ?? false,
            eta: isoOrNull(spec.eta),
            link: spec.link ?? null,
            notes: spec.notes ?? null,
            holdUntil: isoOrNull(spec.holdUntil),
            landedAt: isoOrNull(spec.landedAt),
            manualRank: rank(),
            values,
            checklist: (spec.checklist ?? []).map(([text, done]) => ({ id: ulid(), text, done: done === 1 })),
            repeat: spec.repeatWeekly ? { freq: 'week', interval: 1, anchor: 'landed' } : null,
            timeTracked: { runningSince: isoOrNull(spec.trackingSince), accumulatedMs: 0 },
          },
          isoNow
        );

        for (const alarm of spec.alarms ?? []) insertDemoAlarm(db, task, alarm, alarmCtx);
      }
    }

    // The empty first-run boards go; the others follow the demo boards, in their own order
    const templateBoards = new Set(templatesRepo.list(db).map((t) => t.boardId));
    const removed = new Set<Id>();
    for (const board of existing) {
      if (isUntouchedFirstRun(db, board, templateBoards)) {
        boardsRepo.remove(db, board.id);
        removed.add(board.id);
      } else {
        boardsRepo.update(db, board.id, { position: position++ }, board.version, isoNow);
      }
    }

    const defaultBoardId = settings.behaviour.defaultBoardId;
    settingsRepo.put(db, {
      ...settings,
      behaviour: { ...settings.behaviour, defaultBoardId: defaultBoardId && removed.has(defaultBoardId) ? null : defaultBoardId },
      onboarding: { ...settings.onboarding, demoLoaded: true },
    });
  });
}

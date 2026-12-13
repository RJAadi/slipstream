/**
 * Database seed: initial boards, sectors, fields, and demo content
 */

import { ulid } from 'ulid';
import { randomBytes } from 'node:crypto';
import { generateKeyBetween } from 'fractional-indexing';
import type { DatabaseSync } from './db/db.ts';
import type { Clock } from './scheduler/clock.ts';
import { BUILTIN_FIELDS } from '../../shared/src/defaults.ts';
import * as boardsRepo from './repo/boards.ts';
import * as sectorsRepo from './repo/sectors.ts';
import * as fieldsRepo from './repo/fields.ts';
import * as tasksRepo from './repo/tasks.ts';
import * as settingsRepo from './repo/settings.ts';
import * as secretsRepo from './repo/secrets.ts';
import { hashPasscode } from './security/passcode.ts';

/**
 * Real ids of the built-in fields a board shows on its strips, by key. 'link' is
 * the task's own Link field, which has no field definition, so it keeps a fixed id.
 */
function faceFieldIds(db: DatabaseSync, keys: string[]): string[] {
  const fields = fieldsRepo.list(db);
  return keys.map((key) => {
    if (key === 'link') return 'builtin:link';
    const field = fields.find((f) => f.builtin && f.key === key);
    if (!field) throw new Error(`Built-in field "${key}" is missing`);
    return field.id;
  });
}

/** Manual ranks in display order: each call returns a key after the previous one. */
function rankSequence(): () => string {
  let last: string | null = null;
  return () => (last = generateKeyBetween(last, null));
}

/**
 * First-run seed: creates initial boards, sectors, fields, and secrets if database is empty
 * Also handles env passcode hashing if provided and no hash exists yet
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

  const now = new Date(clock.now()).toISOString();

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
      name: 'Tasks',
      code: null,
      position: 0,
      placement: 'main',
      sortMode: 'blend',
      faceFields: faceFieldIds(db, ['checklist', 'progress', 'link']),
      cardFields: [],
      overdueFirst: false,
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
      name: 'Someday',
      code: null,
      position: 1,
      placement: 'standby',
      sortMode: 'eta',
      faceFields: faceFieldIds(db, ['checklist', 'progress', 'link']),
      cardFields: [],
      overdueFirst: false,
      landedLingerMs: null,
      dueSoonWindowMs: null,
      notifyAtEta: null,
    },
    now
  );

  // Generate server secret (32 random bytes, base64url)
  const serverSecret = randomBytes(32).toString('base64url');
  secretsRepo.put(db, 'server_secret', serverSecret);

  // Hash and store env passcode if provided
  if (envPasscode) {
    await seedEnvPasscode(db, envPasscode);
  }
}

/**
 * Hash and store the env passcode if no hash exists
 */
async function seedEnvPasscode(db: DatabaseSync, passcode: string): Promise<void> {
  // Validate passcode length
  if (passcode.length < 4 || passcode.length > 128) {
    console.error(`Error: SLIPSTREAM_PASSCODE must be between 4 and 128 characters (got ${passcode.length})`);
    process.exit(1);
  }

  const existingHash = secretsRepo.get(db, 'passcode_hash');
  if (existingHash) {
    // Hash already exists, don't replace it
    return;
  }

  const hash = await hashPasscode(passcode);
  secretsRepo.put(db, 'passcode_hash', hash);
}

/**
 * Load demo content (boards, sectors, tasks from the v2 mockup)
 */
export async function loadDemo(db: DatabaseSync, clock: Clock): Promise<void> {
  const now = clock.now();
  const isoNow = new Date(now).toISOString();

  const MIN = 60000;
  const m = (n: number) => now + n * MIN;
  const at = (dayOffset: number, h: number, mi: number) => {
    const d = new Date(now);
    d.setDate(d.getDate() + dayOffset);
    d.setHours(h, mi, 0, 0);
    return d.getTime();
  };
  const nextWeekday = (wd: number, h: number, mi: number) => {
    const d = new Date(now);
    const add = (wd - d.getDay() + 7) % 7 || 7;
    d.setDate(d.getDate() + add);
    d.setHours(h, mi, 0, 0);
    return d.getTime();
  };
  const todayOr = (h: number, mi: number, fallbackMin: number) => {
    const t = at(0, h, mi);
    return t > now + 40 * MIN ? t : m(fallbackMin);
  };

  // Get existing sectors and fields
  const allSectors = sectorsRepo.list(db);
  const allFields = fieldsRepo.list(db);

  // Create additional sectors for demo
  const newSectors = [
    { name: 'Infra', color: 'teal' as const, icon: 'dns' },
    { name: 'Review', color: 'lavender' as const, icon: 'rate_review' },
    { name: 'Incident', color: 'magenta' as const, icon: 'bolt' },
    { name: 'Meetings', color: 'lightGreen' as const, icon: 'groups' },
    { name: 'Errands', color: 'lightTeal' as const, icon: 'shopping_bag' },
    { name: 'House', color: 'brown' as const, icon: 'home' },
    { name: 'Garden', color: 'forest' as const, icon: 'potted_plant' },
    { name: 'Certs', color: 'cyan' as const, icon: 'workspace_premium' },
    { name: 'Reading', color: 'grape' as const, icon: 'menu_book' },
    { name: 'Travel', color: 'cornflower' as const, icon: 'flight' },
    { name: 'Ideas', color: 'gold' as const, icon: 'lightbulb' },
  ];

  const sectorMap: Record<string, string> = {};
  for (const existing of allSectors) {
    sectorMap[existing.name.toLowerCase()] = existing.id;
  }

  for (const sector of newSectors) {
    if (!sectorMap[sector.name.toLowerCase()]) {
      const position = allSectors.length + Object.keys(sectorMap).length;
      const created = sectorsRepo.insert(db, { ...sector, position }, isoNow);
      sectorMap[sector.name.toLowerCase()] = created.id;
    }
  }

  // Helper: get sector ID by name
  const getSectorId = (name: string) => sectorMap[name.toLowerCase()] || null;

  // Helper: checklist
  const ck = (list: [string, number][]) =>
    list.map(([text, done]) => ({ id: ulid(), text, done: done === 1 }));

  // Helper: create a custom select field value
  const selectField = (value: string, color: string) => ({
    value,
    color,
  });

  // Create demo boards
  const boards = [
    {
      code: 'OPS',
      name: 'Operations',
      sortMode: 'blend' as const,
      placement: 'main' as const,
      face: ['checklist', 'link'],
    },
    {
      code: 'HOM',
      name: 'Home',
      sortMode: 'eta' as const,
      placement: 'main' as const,
      face: ['checklist', 'link'],
    },
    {
      code: 'LRN',
      name: 'Learning',
      sortMode: 'priority' as const,
      placement: 'main' as const,
      face: ['progress', 'checklist', 'link'],
    },
    {
      code: 'FIN',
      name: 'Finance',
      sortMode: 'eta' as const,
      placement: 'standby' as const,
      face: ['checklist', 'link'],
    },
    {
      code: 'TRV',
      name: 'Travel',
      sortMode: 'eta' as const,
      placement: 'standby' as const,
      face: ['checklist', 'link'],
    },
    {
      code: 'IDEAS',
      name: 'Ideas',
      sortMode: 'manual' as const,
      placement: 'standby' as const,
      face: ['checklist', 'link'],
    },
    {
      code: 'HLT',
      name: 'Health',
      sortMode: 'eta' as const,
      placement: 'standby' as const,
      face: ['checklist', 'link'],
    },
  ];

  const boardMap: Record<string, string> = {};
  const existingBoards = boardsRepo.list(db);
  let position = existingBoards.length;

  for (const board of boards) {
    const created = boardsRepo.insert(
      db,
      {
        name: board.name,
        code: board.code,
        position: position++,
        placement: board.placement,
        sortMode: board.sortMode,
        faceFields: faceFieldIds(db, board.face),
        cardFields: [],
        overdueFirst: false,
        landedLingerMs: null,
        dueSoonWindowMs: null,
        notifyAtEta: null,
      },
      isoNow
    );
    boardMap[board.code] = created.id;
  }

  // Create tasks for Operations board
  const opsTasks = [
    {
      title: 'Vendor sync call',
      sectorId: getSectorId('meetings'),
      priority: 1 as 1,
      pinned: true,
      status: 'todo' as const,
      eta: new Date(at(1, 10, 0)).toISOString(),
      checklist: ck([
        ['Draft questions on SLA credits', 1],
        [`Pull last quarter's incident list`, 0],
        ['Send agenda', 0],
      ]),
      link: 'https://meet.example.com/vendor-sync',
      notes: `<p>Quarterly sync. Ask about the <strong>SLA credit</strong> for the 3 Nov outage before renewal talks.</p>`,
    },
    {
      title: 'Renew infra certificates',
      sectorId: getSectorId('infra'),
      priority: 2 as 2,
      status: 'in_progress' as const,
      eta: new Date(m(-12)).toISOString(),
      checklist: ck([
        ['Export current certificate expiry list', 1],
        ['Request renewals from PKI', 1],
        ['Stage on the test cluster', 1],
        ['Swap on staging', 0],
        ['Confirm monitors are green', 0],
      ]),
      link: 'https://tickets.example.com/CHG-4471',
      notes: `<p>Wildcard cert for <code>*.int.example.net</code> expires <strong>Monday</strong>. The vendor portal needs the CSR re-signed with the new key size.</p><p>Staging swap is blocked until their reply.</p>`,
    },
    {
      title: 'Write up the DNS outage',
      sectorId: getSectorId('incident'),
      priority: 3 as 3,
      status: 'in_progress' as const,
      eta: new Date(m(190)).toISOString(),
      checklist: ck([
        ['Timeline from alerts and chat', 1],
        ['Five whys with on-call', 0],
        ['Draft corrective actions', 0],
        ['Review with team lead', 0],
        ['Publish', 0],
        ['Book follow-up', 0],
      ]),
      link: 'https://wiki.example.com/rca/2026-12-12',
      notes: `<p>Write-up for this morning's DNS outage. Keep it blameless; the corrective actions matter more than the timeline.</p>`,
    },
    {
      title: 'Review the orders migration',
      sectorId: getSectorId('review'),
      priority: 1 as 1,
      status: 'todo' as const,
      eta: new Date(m(24)).toISOString(),
      checklist: ck([
        ['Read the migration', 1],
        ['Run it against a copy', 1],
        ['Check rollback path', 0],
        ['Leave review', 0],
      ]),
      link: 'https://git.example.com/platform/api/pull/312',
      notes: `<p>Schema change on the <code>orders</code> table. Check the rollback path before approving.</p>`,
    },
    {
      title: 'Standup notes',
      sectorId: getSectorId('meetings'),
      priority: 0 as 0,
      status: 'todo' as const,
      eta: new Date(m(125)).toISOString(),
      notes: `<p>Three lines: yesterday, today, blocked. Mention the vendor wait on the certificate renewal.</p>`,
    },
  ];

  const opsRank = rankSequence();
  for (const task of opsTasks) {
    tasksRepo.insert(db, { ...task, boardId: boardMap['OPS'], manualRank: opsRank() }, isoNow);
  }

  // Create tasks for Home board
  const homeTasks = [
    {
      title: 'Call the dentist',
      sectorId: getSectorId('health'),
      priority: 1 as 1,
      status: 'todo' as const,
      eta: new Date(m(11)).toISOString(),
      link: 'https://dentist.example.com/booking',
      notes: `<p>Reschedule the check-up; ask for a slot after 16:00.</p>`,
    },
    {
      title: 'Pick up the parcel',
      sectorId: getSectorId('errands'),
      priority: 0 as 0,
      status: 'todo' as const,
      eta: new Date(m(100)).toISOString(),
      notes: `<p>Bring ID. Closes at 18:00.</p>`,
    },
    {
      title: 'Groceries',
      sectorId: getSectorId('errands'),
      priority: 0 as 0,
      status: 'todo' as const,
      eta: new Date(todayOr(18, 0, 210)).toISOString(),
      checklist: ck([
        ['Oats', 1],
        ['Coffee', 1],
        ['Lemons', 0],
        ['Rice', 0],
        ['Spinach', 0],
        ['Yoghurt', 0],
        ['Eggs', 0],
        ['Bread', 0],
        ['Dish soap', 0],
      ]),
    },
    {
      title: 'Boiler service',
      sectorId: getSectorId('house'),
      priority: 1 as 1,
      status: 'todo' as const,
      eta: new Date(nextWeekday(1, 9, 0)).toISOString(),
      link: 'https://heating.example.com/appointments/88213',
      notes: `<p>Annual service. Clear the cupboard the night before.</p>`,
    },
    {
      title: 'Water the plants',
      sectorId: getSectorId('garden'),
      priority: 0 as 0,
      status: 'todo' as const,
      eta: null,
      checklist: ck([
        ['Balcony', 0],
        ['Kitchen herbs', 0],
        ['Fern', 0],
      ]),
    },
  ];

  const homRank = rankSequence();
  for (const task of homeTasks) {
    tasksRepo.insert(db, { ...task, boardId: boardMap['HOM'], manualRank: homRank() }, isoNow);
  }

  // Create tasks for Learning board
  const lrnTasks = [
    {
      title: 'Kubernetes exam prep',
      sectorId: getSectorId('certs'),
      priority: 2 as 2,
      status: 'in_progress' as const,
      eta: new Date(nextWeekday(5, 9, 0)).toISOString(),
      checklist: ck([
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
      ]),
      link: 'https://training.example.com/exam/cka',
      notes: `<p>Exam booked. Do one mock exam per evening this week.</p>`,
    },
    {
      title: 'Learn Svelte 5 runes',
      sectorId: getSectorId('reading'),
      priority: 1 as 1,
      status: 'todo' as const,
      eta: new Date(at(3, 20, 0)).toISOString(),
      link: 'https://svelte.dev/docs/svelte/what-are-runes',
    },
    {
      title: 'Read RFC 9110',
      sectorId: getSectorId('reading'),
      priority: 0 as 0,
      status: 'todo' as const,
      eta: null,
      link: 'https://www.rfc-editor.org/rfc/rfc9110',
      notes: `<p>HTTP semantics. Sections 9 and 15 first.</p>`,
    },
  ];

  const lrnRank = rankSequence();
  for (const task of lrnTasks) {
    tasksRepo.insert(db, { ...task, boardId: boardMap['LRN'], manualRank: lrnRank() }, isoNow);
  }

  // Create tasks for Finance board
  const finTasks = [
    {
      title: 'Pay the tax instalment',
      sectorId: getSectorId('finance'),
      priority: 2 as 2,
      status: 'todo' as const,
      eta: new Date(todayOr(17, 0, 150)).toISOString(),
      link: 'https://tax.example.com/payments',
      notes: `<p>Reference number is on the October letter.</p>`,
    },
    {
      title: 'Compare insurance quotes',
      sectorId: getSectorId('finance'),
      priority: 1 as 1,
      status: 'todo' as const,
      eta: new Date(at(2, 12, 0)).toISOString(),
      checklist: ck([
        ['Current policy', 1],
        ['Two new quotes', 0],
        ['Decide', 0],
      ]),
    },
    {
      title: 'January budget',
      sectorId: getSectorId('errands'),
      priority: 0 as 0,
      status: 'todo' as const,
      eta: new Date(at(5, 19, 0)).toISOString(),
    },
  ];

  const finRank = rankSequence();
  for (const task of finTasks) {
    tasksRepo.insert(db, { ...task, boardId: boardMap['FIN'], manualRank: finRank() }, isoNow);
  }

  // Create tasks for Travel board
  const trvTasks = [
    {
      title: 'Check in for the flight',
      sectorId: getSectorId('travel'),
      priority: 2 as 2,
      status: 'todo' as const,
      eta: new Date(m(-34)).toISOString(),
      checklist: ck([
        ['Passport', 1],
        ['Seat', 0],
        ['Boarding pass to phone', 0],
      ]),
      link: 'https://airline.example.com/check-in',
    },
    {
      title: 'Book airport parking',
      sectorId: getSectorId('travel'),
      priority: 1 as 1,
      status: 'todo' as const,
      eta: new Date(at(1, 12, 0)).toISOString(),
    },
  ];

  const trvRank = rankSequence();
  for (const task of trvTasks) {
    tasksRepo.insert(db, { ...task, boardId: boardMap['TRV'], manualRank: trvRank() }, isoNow);
  }

  // Create tasks for Ideas board
  const ideasTasks = [
    { title: 'Phone push bridge', priority: 0 as 0, status: 'todo' as const, eta: null },
    { title: 'Blog post about the board', priority: 0 as 0, status: 'todo' as const, eta: null },
    { title: 'Quick add from the terminal', priority: 1 as 1, status: 'todo' as const, eta: null },
    { title: 'Swipe gestures on tablet', priority: 0 as 0, status: 'todo' as const, eta: null },
    { title: 'Theme editor', priority: 0 as 0, status: 'todo' as const, eta: null },
    { title: 'Smarter repeat rules', priority: 0 as 0, status: 'todo' as const, eta: null },
    { title: 'Markers for off-screen tasks', priority: 0 as 0, status: 'todo' as const, eta: null },
  ];

  const ideasRank = rankSequence();
  for (const task of ideasTasks) {
    tasksRepo.insert(
      db,
      { ...task, sectorId: getSectorId('ideas'), boardId: boardMap['IDEAS'], manualRank: ideasRank() },
      isoNow
    );
  }

  // Create tasks for Health board
  const hltTasks = [
    {
      title: 'Book a blood test',
      sectorId: getSectorId('health'),
      priority: 1 as 1,
      status: 'todo' as const,
      eta: new Date(nextWeekday(1, 8, 30)).toISOString(),
      link: 'https://clinic.example.com/booking',
    },
    {
      title: 'Running plan',
      sectorId: getSectorId('health'),
      priority: 0 as 0,
      status: 'in_progress' as const,
      eta: null,
      checklist: ck([
        ['Mon 5 km', 1],
        ['Wed intervals', 0],
        ['Sat long run', 0],
      ]),
    },
  ];

  const hltRank = rankSequence();
  for (const task of hltTasks) {
    tasksRepo.insert(db, { ...task, boardId: boardMap['HLT'], manualRank: hltRank() }, isoNow);
  }

  // Set demoLoaded flag
  const settings = settingsRepo.get(db);
  settingsRepo.put(db, {
    ...settings,
    onboarding: { demoLoaded: true },
  });
}

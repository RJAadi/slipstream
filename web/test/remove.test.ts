import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../src/lib/api.ts', async (importOriginal) => {
  const actual = (await importOriginal()) as any;
  return {
    ...actual,
    api: {
      tasks: { list: vi.fn() },
      sectors: { delete: vi.fn() },
      fields: { delete: vi.fn() },
      templates: { delete: vi.fn() },
    },
  };
});

import { api, ApiError } from '../src/lib/api.ts';
import { AppState } from '../src/lib/state.svelte.ts';
import { askAndRemove } from '../src/settings/remove.ts';
import { confirms } from '../src/ui/confirm.svelte.ts';
import { boardsBootstrap, sector, task } from './fixtures/boards.ts';

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('asking, then deleting a sector, field or template', () => {
  let state: AppState;
  beforeEach(() => {
    vi.clearAllMocks();
    state = new AppState({ ...boardsBootstrap(), sectors: [sector('s1', 'Infra')] });
    vi.mocked(api.tasks.list).mockResolvedValue([task('a', { sectorId: 's1' }), task('b', { sectorId: 's1', trashedAt: '2026-12-01T00:00:00Z' }), task('c')]);
  });

  const options = { uses: (t: { sectorId: string | null }) => t.sectorId === 's1', message: (n: number) => `${n} use it` };

  it('counts every task it touches, asks with that count, then deletes and says so', async () => {
    vi.mocked(api.sectors.delete).mockResolvedValueOnce({ ok: true });
    const done = askAndRemove(state, 'sector', { id: 's1' }, 'Infra', options as any);
    await flush();
    expect(api.tasks.list).toHaveBeenCalledWith({ scope: 'all' });
    expect(confirms.current).toMatchObject({ title: 'Delete Infra?', message: '2 use it', confirmLabel: 'Delete sector', danger: true });
    confirms.current!.answer(true);
    expect(await done).toBe(true);
    expect(api.sectors.delete).toHaveBeenCalledWith('s1');
    expect(state.sectors).toEqual([]);
    expect(state.snackbarMessage).toBe('Infra deleted');
  });

  it('Cancel deletes nothing', async () => {
    const done = askAndRemove(state, 'sector', { id: 's1' }, 'Infra', options as any);
    await flush();
    confirms.current!.answer(false);
    expect(await done).toBe(false);
    expect(api.sectors.delete).not.toHaveBeenCalled();
    expect(state.sectors).toHaveLength(1);
  });

  it('a refusal keeps it and says why; without `uses` nothing is counted', async () => {
    vi.mocked(api.templates.delete).mockRejectedValueOnce(new ApiError(404, 'not_found'));
    const done = askAndRemove(state, 'template', { id: 't1' }, 'Weekly', { message: () => 'Sure?' });
    await flush();
    expect(api.tasks.list).not.toHaveBeenCalled();
    confirms.current!.answer(true);
    expect(await done).toBe(false);
    expect(state.snackbarMessage).not.toBeNull();
  });
});

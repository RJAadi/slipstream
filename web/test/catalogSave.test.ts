import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Sector } from '@slipstream/shared';

vi.mock('../src/lib/api.ts', async (importOriginal) => {
  const actual = (await importOriginal()) as any;
  return {
    ...actual,
    api: {
      tasks: { get: vi.fn(), patch: vi.fn() },
      boards: { get: vi.fn(), patch: vi.fn(), reorder: vi.fn() },
      sectors: { get: vi.fn(), patch: vi.fn(), reorder: vi.fn() },
      fields: { get: vi.fn(), patch: vi.fn(), reorder: vi.fn() },
      templates: { get: vi.fn(), patch: vi.fn(), reorder: vi.fn() },
    },
  };
});

import { api, ApiError } from '../src/lib/api.ts';
import { AppState } from '../src/lib/state.svelte.ts';
import { boardsBootstrap, sector } from './fixtures/boards.ts';

const flush = () => new Promise((r) => setTimeout(r, 0));

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => ((resolve = res), (reject = rej)));
  return { promise, resolve, reject };
}

describe('saving a board, sector, field or template as you go', () => {
  let state: AppState;
  const sectors = () => state.sectors.map((s) => ({ id: s.id, name: s.name, color: s.color, version: s.version, position: s.position }));

  beforeEach(() => {
    vi.clearAllMocks();
    state = new AppState({
      ...boardsBootstrap(),
      sectors: [sector('s1', 'Infra', { version: 3, position: 0 }), sector('s2', 'Review', { color: 'lavender', position: 1 })],
    });
  });

  it('shows the change at once and sends it with the version', async () => {
    const answer = deferred<Sector>();
    vi.mocked(api.sectors.patch).mockReturnValueOnce(answer.promise);
    const done = state.patchCatalog('sector', 's1', { name: 'Infrastructure' });
    expect(state.sectorsById.get('s1')!.name).toBe('Infrastructure');
    expect(api.sectors.patch).toHaveBeenCalledWith('s1', { name: 'Infrastructure', version: 3 });
    answer.resolve({ ...state.sectorsById.get('s1')!, name: 'Infrastructure', version: 4 });
    expect(await done).toBe(true);
    expect(state.sectorsById.get('s1')).toMatchObject({ name: 'Infrastructure', version: 4 });
  });

  it('sends a second change only after the first, with the version the first came back with, and shows both meanwhile', async () => {
    const first = deferred<Sector>();
    vi.mocked(api.sectors.patch)
      .mockReturnValueOnce(first.promise)
      .mockImplementationOnce(async (_id, p: any) => ({ ...state.sectorsById.get('s1')!, ...p, name: 'Infrastructure', version: 5 }));
    const a = state.patchCatalog('sector', 's1', { name: 'Infrastructure' });
    const b = state.patchCatalog('sector', 's1', { color: 'pumpkin' });
    expect(api.sectors.patch).toHaveBeenCalledTimes(1);
    expect(state.sectorsById.get('s1')).toMatchObject({ name: 'Infrastructure', color: 'pumpkin' });

    // The first answer (without the colour) doesn't take the colour off the screen
    first.resolve({ ...sector('s1', 'Infrastructure'), version: 4 });
    await flush();
    expect(state.sectorsById.get('s1')!.color).toBe('pumpkin');
    expect(api.sectors.patch).toHaveBeenLastCalledWith('s1', { color: 'pumpkin', version: 4 });
    expect(await a).toBe(true);
    expect(await b).toBe(true);
    expect(state.sectorsById.get('s1')).toMatchObject({ name: 'Infrastructure', color: 'pumpkin', version: 5 });
  });

  it('a pushed copy while a change is on its way becomes the base, the change stays on top', async () => {
    const answer = deferred<Sector>();
    vi.mocked(api.sectors.patch).mockReturnValueOnce(answer.promise);
    const done = state.patchCatalog('sector', 's1', { color: 'pumpkin' });
    state.apply({ type: 'upsert', entity: 'sector', data: { ...sector('s1', 'Renamed elsewhere'), version: 4 } });
    expect(state.sectorsById.get('s1')).toMatchObject({ name: 'Renamed elsewhere', color: 'pumpkin' });
    answer.resolve({ ...sector('s1', 'Renamed elsewhere'), color: 'pumpkin', version: 5 });
    await done;
    expect(state.sectorsById.get('s1')).toMatchObject({ name: 'Renamed elsewhere', color: 'pumpkin', version: 5 });
  });

  it('a 409 refreshes from the server and says so; the change gives way', async () => {
    vi.mocked(api.sectors.patch).mockRejectedValueOnce(new ApiError(409, 'version_conflict', 7));
    vi.mocked(api.sectors.get).mockResolvedValueOnce({ ...sector('s1', 'Changed elsewhere'), version: 7 });
    expect(await state.patchCatalog('sector', 's1', { name: 'Mine' })).toBe(false);
    expect(state.sectorsById.get('s1')).toMatchObject({ name: 'Changed elsewhere', version: 7 });
    expect(state.snackbarMessage).toBe('Updated elsewhere — refreshed');
  });

  it('another refusal puts the row back and passes the error on', async () => {
    const refusal = new ApiError(400, 'invalid');
    vi.mocked(api.sectors.patch).mockRejectedValueOnce(refusal);
    await expect(state.patchCatalog('sector', 's1', { name: 'Mine' })).rejects.toBe(refusal);
    expect(state.sectorsById.get('s1')).toMatchObject({ name: 'Infra', version: 3 });
  });

  it('reorders at once and puts the old order back when the server refuses', async () => {
    vi.mocked(api.sectors.reorder).mockResolvedValueOnce({ ok: true, moved: [] });
    expect(await state.reorderCatalog('sector', ['s2', 's1'])).toBe(true);
    expect(api.sectors.reorder).toHaveBeenCalledWith(['s2', 's1']);
    expect(sectors().map((s) => [s.id, s.position])).toEqual([['s1', 1], ['s2', 0]]);

    vi.mocked(api.sectors.reorder).mockRejectedValueOnce(new ApiError(400, 'invalid_order'));
    expect(await state.reorderCatalog('sector', ['s1', 's2'])).toBe(false);
    expect(sectors().map((s) => [s.id, s.position])).toEqual([['s1', 1], ['s2', 0]]);
    expect(state.snackbarMessage).toBe('Couldn’t save the new order');
  });

  describe('a reorder and the changes around it', () => {
    beforeEach(() => {
      state = new AppState({
        ...boardsBootstrap(),
        sectors: [
          sector('s1', 'Infra', { version: 3, position: 0 }),
          sector('s2', 'Review', { version: 1, position: 1 }),
          sector('s3', 'Garden', { version: 1, position: 2 }),
        ],
      });
    });
    const moved = () => [
      { ...state.sectorsById.get('s2')!, position: 0, version: 2 },
      { ...state.sectorsById.get('s1')!, position: 1, version: 4 },
    ];
    const echo = (version: number) => async (id: string, p: any) => ({ ...state.sectorsById.get(id)!, ...p, version });

    it('a change to a row that did not move goes out with its own version, so no 409', async () => {
      vi.mocked(api.sectors.reorder).mockResolvedValueOnce({ ok: true, moved: moved() });
      vi.mocked(api.sectors.patch).mockImplementationOnce(echo(2));
      expect(await state.reorderCatalog('sector', ['s2', 's1', 's3'])).toBe(true);
      expect(await state.patchCatalog('sector', 's3', { name: 'Garden jobs' })).toBe(true);
      expect(api.sectors.patch).toHaveBeenCalledWith('s3', { name: 'Garden jobs', version: 1 });
      expect(state.snackbarMessage).toBeNull();
    });

    it('the moved rows take the versions the reorder gave them', async () => {
      vi.mocked(api.sectors.reorder).mockResolvedValueOnce({ ok: true, moved: moved() });
      vi.mocked(api.sectors.patch).mockImplementationOnce(echo(5));
      await state.reorderCatalog('sector', ['s2', 's1', 's3']);
      expect(state.sectorsById.get('s1')).toMatchObject({ position: 1, version: 4 });
      expect(state.sectorsById.get('s2')).toMatchObject({ position: 0, version: 2 });
      await state.patchCatalog('sector', 's1', { name: 'Infrastructure' });
      expect(api.sectors.patch).toHaveBeenCalledWith('s1', { name: 'Infrastructure', version: 4 });
    });

    it('a change to a moved row made while the reorder is on its way waits for it, then goes with the new version', async () => {
      const answer = deferred<{ ok: boolean; moved: Sector[] }>();
      vi.mocked(api.sectors.reorder).mockReturnValueOnce(answer.promise);
      vi.mocked(api.sectors.patch).mockImplementationOnce(echo(5));
      const reorder = state.reorderCatalog('sector', ['s2', 's1', 's3']);
      const change = state.patchCatalog('sector', 's1', { name: 'Infrastructure' });
      await flush();
      expect(api.sectors.patch).not.toHaveBeenCalled();
      // Shown at once, in its new place
      expect(state.sectorsById.get('s1')).toMatchObject({ name: 'Infrastructure', position: 1 });
      answer.resolve({ ok: true, moved: moved() });
      expect(await reorder).toBe(true);
      expect(await change).toBe(true);
      expect(api.sectors.patch).toHaveBeenCalledWith('s1', { name: 'Infrastructure', version: 4 });
      expect(state.sectorsById.get('s1')).toMatchObject({ name: 'Infrastructure', position: 1, version: 5 });
    });

    it('a reorder waits for a change already on its way, and keeps the new order on screen meanwhile', async () => {
      const first = deferred<Sector>();
      vi.mocked(api.sectors.patch).mockReturnValueOnce(first.promise);
      const change = state.patchCatalog('sector', 's1', { name: 'Infrastructure' });
      vi.mocked(api.sectors.reorder).mockImplementationOnce(async () => ({
        ok: true,
        moved: [
          { ...state.sectorsById.get('s2')!, position: 0, version: 2 },
          { ...state.sectorsById.get('s1')!, position: 1, version: 5 },
        ],
      }));
      const reorder = state.reorderCatalog('sector', ['s2', 's1', 's3']);
      await flush();
      expect(api.sectors.reorder).not.toHaveBeenCalled();
      // The change comes back with the old place; the new order stays on screen
      first.resolve({ ...sector('s1', 'Infrastructure'), position: 0, version: 4 });
      expect(await change).toBe(true);
      expect(state.sectorsById.get('s1')!.position).toBe(1);
      expect(await reorder).toBe(true);
      expect(api.sectors.reorder).toHaveBeenCalledWith(['s2', 's1', 's3']);
      expect(state.sectorsById.get('s1')).toMatchObject({ name: 'Infrastructure', position: 1, version: 5 });
    });

    it('an older pushed copy of a row does not replace a newer one', () => {
      state.apply({ type: 'upsert', entity: 'sector', data: { ...sector('s1', 'Old copy'), version: 2 } });
      expect(state.sectorsById.get('s1')).toMatchObject({ name: 'Infra', version: 3 });
    });
  });
});

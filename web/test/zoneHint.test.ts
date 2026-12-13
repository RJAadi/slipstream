import { afterEach, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import { AppState } from '../src/lib/state.svelte.ts';
import Appearance from '../src/settings/sections/Appearance.svelte';
import { zoneHint } from '../src/settings/zoneHint.ts';
import { boardsBootstrap } from './fixtures/boards.ts';

describe('the time zone hint', () => {
  it('on System with different zones, names both and what each one times', () => {
    expect(zoneHint(null, 'Europe/Amsterdam', 'America/New_York')).toBe(
      'Board times use this browser’s zone (Europe/Amsterdam). Repeat times, the times in notification messages, quiet hours, cleanup and backups use the server’s zone (America/New\u00a0York).'
    );
  });

  it('keeps a zone name with spaces on one line', () => {
    expect(zoneHint(null, 'America/Los_Angeles', 'America/Los_Angeles')).toBe('This browser and the server both use America/Los\u00a0Angeles.');
  });

  it('on System with one zone on both sides, says so in one short line', () => {
    expect(zoneHint(null, 'Europe/Amsterdam', 'Europe/Amsterdam')).toBe('This browser and the server both use Europe/Amsterdam.');
  });

  it('with a zone chosen, says that every part uses it', () => {
    expect(zoneHint('Asia/Tokyo', 'Europe/Amsterdam', 'America/New_York')).toBe(
      'ETAs, alarms, quiet hours and the local clock use it.'
    );
  });
});

describe('Settings → Appearance → Time zone', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('labels the option System and names both zones under it', async () => {
    const browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const serverZone = browserZone === 'Pacific/Auckland' ? 'America/New_York' : 'Pacific/Auckland';
    const app = new AppState({ ...boardsBootstrap(), serverTimeZone: serverZone });
    render(Appearance, { props: { state: app } });
    await tick();

    const select = screen.getByLabelText('Time zone') as HTMLSelectElement;
    expect(select.value).toBe('');
    expect(select.selectedOptions[0].textContent).toBe('System');
    expect(screen.getByText(zoneHint(null, browserZone, serverZone))).toBeTruthy();
  });
});

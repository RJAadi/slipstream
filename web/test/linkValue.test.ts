import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/svelte';
import { tick } from 'svelte';
import LinkValue from '../src/card/LinkValue.svelte';

const props = (value: string | null) => ({ value, label: 'Spec', emptyText: 'No link.', onsave: () => {} });

describe('LinkValue', () => {
  it('links an http value, opening in a new tab', () => {
    const { container } = render(LinkValue, props('https://example.com/spec'));
    const a = container.querySelector('a');
    expect(a?.getAttribute('href')).toBe('https://example.com/spec');
    expect(a?.getAttribute('rel')).toBe('noopener noreferrer');
  });

  it.each(['javascript:alert(1)', 'data:text/html,<script>alert(1)</script>', 'vbscript:msgbox(1)'])(
    'shows %s as plain text, never a link',
    (value) => {
      const { container } = render(LinkValue, props(value));
      expect(container.querySelector('a')).toBeNull();
      expect(container.textContent).toContain(value);
    }
  );

  it('opens the editor on the whole address, selected, with its start in view', async () => {
    const url = 'https://changes.example.com/CHG-4471';
    const { component, getByRole } = render(LinkValue, props(url));
    (component as unknown as { edit: () => void }).edit();
    await tick();
    await new Promise((r) => setTimeout(r, 0));
    const input = getByRole('textbox', { name: 'Spec' }) as HTMLInputElement;
    expect(document.activeElement).toBe(input);
    expect([input.selectionStart, input.selectionEnd, input.selectionDirection]).toEqual([0, url.length, 'backward']);
    expect(input.scrollLeft).toBe(0);
  });
});

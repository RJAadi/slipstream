import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render } from '@testing-library/svelte';
import { tick } from 'svelte';
import TemplateValue from '../src/settings/TemplateValue.svelte';
import { field } from './fixtures/boards.ts';

afterEach(() => {
  document.body.innerHTML = '';
});

describe('a template’s URL value', () => {
  it('a refused link keeps what was typed, with the reason, until it is fixed; clearing gives null', async () => {
    const onchange = vi.fn();
    render(TemplateValue, { props: { field: { ...field('f-url', 'url'), label: 'Runbook' }, value: null, onchange, onremove: vi.fn() } });
    const input = document.querySelector('input')!;
    input.focus();
    await fireEvent.focus(input);
    await fireEvent.input(input, { target: { value: 'ftp://example.com/x' } });
    await fireEvent.keyDown(input, { key: 'Enter' });
    await fireEvent.blur(input);
    await tick();
    expect(onchange).not.toHaveBeenCalled();
    expect(input.value).toBe('ftp://example.com/x');
    expect(document.body.textContent).toContain('Use an http://, https:// or mailto: link');

    await fireEvent.focus(input);
    await fireEvent.input(input, { target: { value: 'example.com/runbook' } });
    await tick();
    expect(document.body.textContent).not.toContain('Use an http://');
    await fireEvent.keyDown(input, { key: 'Enter' });
    expect(onchange).toHaveBeenLastCalledWith('https://example.com/runbook');
  });

  it('clearing a link sends null', async () => {
    const onchange = vi.fn();
    render(TemplateValue, { props: { field: { ...field('f-url', 'url'), label: 'Runbook' }, value: 'https://example.com', onchange, onremove: vi.fn() } });
    const input = document.querySelector('input')!;
    await fireEvent.focus(input);
    await fireEvent.input(input, { target: { value: '' } });
    await fireEvent.keyDown(input, { key: 'Enter' });
    expect(onchange).toHaveBeenCalledWith(null);
  });
});

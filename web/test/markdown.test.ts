import { describe, expect, it } from 'vitest';
import { renderMarkdown } from '../src/lib/markdown.ts';

describe('renderMarkdown', () => {
  it('escapes raw HTML', () => {
    const html = renderMarkdown('<img src=x onerror=alert(1)>');
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
  });

  it('javascript: link not linked', () => {
    const html = renderMarkdown('[click](javascript:alert(1)) and javascript:alert(2)');
    expect(html).not.toContain('<a');
    expect(html).not.toContain('href="javascript');
  });

  it('renders markdown and opens links in a new tab without an opener', () => {
    const html = renderMarkdown('Wildcard cert for `*.int.example.net` expires **Monday**. See https://example.com/x');
    expect(html).toContain('<code>*.int.example.net</code>');
    expect(html).toContain('<strong>Monday</strong>');
    expect(html).toContain('<a href="https://example.com/x" rel="noopener noreferrer" target="_blank">');
  });

  it('renders nothing for empty notes', () => {
    expect(renderMarkdown('')).toBe('');
    expect(renderMarkdown(null)).toBe('');
  });
});

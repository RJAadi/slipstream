/**
 * PUBLIC_URL is checked at start, as PORT and TRUST_PROXY are: a value that
 * isn't an http(s) URL with a host stops the server with one line naming it,
 * rather than giving broken ntfy links and a Host check that answers nothing.
 */
import { describe, it, expect } from 'vitest';
import { ConfigError, loadConfig } from '../src/config.ts';

const publicUrl = (value: string | undefined) => loadConfig({ PUBLIC_URL: value }).publicUrl;

describe('PUBLIC_URL', () => {
  it('unset, empty or blank is null', () => {
    expect(publicUrl(undefined)).toBeNull();
    expect(publicUrl('')).toBeNull();
    expect(publicUrl('   ')).toBeNull();
  });

  it('is trimmed, so no whitespace reaches the ntfy links', () => {
    expect(publicUrl('https://tasks.example.com  ')).toBe('https://tasks.example.com');
    expect(publicUrl(' https://tasks.example.com\n')).toBe('https://tasks.example.com');
  });

  it('an http or https URL with a host passes as given', () => {
    for (const value of ['https://tasks.example.com', 'http://localhost:4780', 'https://example.com/slipstream/', 'http://192.168.1.20:4780']) {
      expect(publicUrl(value), value).toBe(value);
    }
  });

  it('anything else fails loadConfig with one line naming PUBLIC_URL', () => {
    for (const value of ['slipstream.example.com', 'host:4780', 'localhost:4780', 'ftp://tasks.example.com', 'http://', 'https:tasks', '//tasks.example.com', 'file:///data']) {
      let error: unknown;
      try {
        loadConfig({ PUBLIC_URL: value });
      } catch (e) {
        error = e;
      }
      expect(error, value).toBeInstanceOf(ConfigError);
      const message = (error as Error).message;
      expect(message, value).toMatch(/^Invalid PUBLIC_URL /);
      expect(message, value).toContain(JSON.stringify(value));
      expect(message, value).not.toContain('\n');
    }
  });
});

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { Router } from '../src/lib/router.svelte.ts';

describe('router.test.ts', () => {
  let router: Router;
  let originalHash: string;

  beforeEach(() => {
    originalHash = window.location.hash;
    window.location.hash = '';
  });

  afterEach(() => {
    window.location.hash = originalHash;
  });

  it('parses #/search?q=hello%20world', () => {
    window.location.hash = '#/search?q=hello%20world';
    router = new Router();
    expect(router.route).toEqual({ name: 'search', q: 'hello world' });
  });

  it('parses #/task/<id>', () => {
    window.location.hash = '#/task/task-123';
    router = new Router();
    expect(router.route).toEqual({ name: 'task', id: 'task-123' });
  });

  it('parses #/settings/<section>', () => {
    window.location.hash = '#/settings/theme';
    router = new Router();
    expect(router.route).toEqual({ name: 'settings', section: 'theme' });
  });

  it('defaults to board for empty hash', () => {
    window.location.hash = '';
    router = new Router();
    expect(router.route).toEqual({ name: 'board' });
  });

  it('defaults to board for #/', () => {
    window.location.hash = '#/';
    router = new Router();
    expect(router.route).toEqual({ name: 'board' });
  });
});

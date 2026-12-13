import { describe, expect, it } from 'vitest';
import { alarmWhat, cleanLink, dayAndTime, dayWord, durationWords, linkParts, stopwatch } from '../src/card/format.ts';

const tz = 'Europe/Amsterdam';
const clock = { tz, hour12: false };
// Sunday 13 December 2026, 14:32 in Amsterdam
const now = Date.UTC(2026, 11, 13, 13, 32);

describe('card words', () => {
  it('names days relative to today in the effective zone', () => {
    expect(dayWord(now, now, tz)).toBe('Today');
    expect(dayWord(now - 864e5, now, tz)).toBe('Yesterday');
    expect(dayWord(now + 864e5, now, tz)).toBe('Tomorrow');
    expect(dayWord(Date.UTC(2026, 11, 15, 9), now, tz)).toBe('Tue 15 Dec');
    // 23:30 UTC is already the next day in Amsterdam
    expect(dayWord(Date.UTC(2026, 11, 13, 23, 30), now, tz)).toBe('Tomorrow');
    expect(dayAndTime(Date.UTC(2026, 11, 13, 13, 20), now, clock)).toBe('Today 14:20');
  });

  it('puts durations in words and stopwatch figures', () => {
    expect(durationWords(5 * 60e3)).toBe('5 min');
    expect(durationWords(60 * 60e3)).toBe('1 h');
    expect(durationWords(90 * 60e3)).toBe('1 h 30 min');
    expect(durationWords(51 * 3600e3)).toBe('2 d 3 h');
    expect(stopwatch(72 * 60e3)).toBe('01:12:00');
    expect(stopwatch(-5)).toBe('00:00:00');
  });

  it('describes alarms', () => {
    expect(alarmWhat({ kind: 'before_eta', offsetMs: 30 * 60e3, at: null }, now, clock)).toBe('30 min before ETA');
    expect(alarmWhat({ kind: 'before_eta', offsetMs: 0, at: null }, now, clock)).toBe('At ETA');
    expect(alarmWhat({ kind: 'at', offsetMs: null, at: '2026-12-13T15:00:00.000Z' }, now, clock)).toBe('At 16:00');
    expect(alarmWhat({ kind: 'at', offsetMs: null, at: '2026-12-14T08:00:00.000Z' }, now, clock)).toBe('At 09:00 Tomorrow');
  });
});

describe('links', () => {
  it('accepts http, https and mailto, and adds https to a bare domain', () => {
    expect(cleanLink(' https://tickets.example.com/CHG-4471 ')).toBe('https://tickets.example.com/CHG-4471');
    expect(cleanLink('mailto:ops@example.com')).toBe('mailto:ops@example.com');
    expect(cleanLink('example.com/x')).toBe('https://example.com/x');
    expect(cleanLink('javascript:alert(1)')).toBeNull();
    expect(cleanLink('ftp://example.com')).toBeNull();
    expect(cleanLink('not a link')).toBeNull();
    expect(cleanLink('')).toBeNull();
  });

  it('splits a link into host and the rest', () => {
    expect(linkParts('https://tickets.example.com/CHG-4471')).toEqual({ host: 'tickets.example.com', rest: '/CHG-4471' });
    expect(linkParts('https://example.com/')).toEqual({ host: 'example.com', rest: '' });
    expect(linkParts('mailto:ops@example.com')).toEqual({ host: 'ops@example.com', rest: '' });
  });
});

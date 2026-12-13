import { format } from 'date-fns';
import { TZDate } from '@date-fns/tz';

const pad2 = (n: number) => n.toString().padStart(2, '0');

/**
 * Format a countdown duration.
 * - Positive: time remaining (e.g., "11m 00s", "2h 05m", "5d 18h")
 * - Negative: overdue with "+" prefix, coarse (e.g., "+12m", "+2h 05m", "+1d 2h")
 */
export function formatCountdown(ms: number): string {
  if (ms < 0) {
    // Overdue - format with "+" prefix, coarse (no seconds)
    const absMs = Math.abs(ms);
    const totalMinutes = Math.floor(absMs / 60000);
    const totalHours = Math.floor(absMs / 3600000);
    const days = Math.floor(absMs / 86400000);

    if (days > 0) {
      const hours = totalHours % 24;
      return `+${days}d ${hours}h`;
    } else if (totalHours > 0) {
      const minutes = totalMinutes % 60;
      return `+${totalHours}h ${pad2(minutes)}m`;
    } else {
      return `+${totalMinutes}m`;
    }
  }

  const totalSeconds = Math.floor(ms / 1000);
  const totalMinutes = Math.floor(ms / 60000);
  const totalHours = Math.floor(ms / 3600000);
  const days = Math.floor(ms / 86400000);

  if (days > 0) {
    // >= 24 hours: "Dd Hh"
    const hours = totalHours % 24;
    return `${days}d ${hours}h`;
  } else if (totalHours > 0) {
    // < 24 hours: "Hh MMm"
    const minutes = totalMinutes % 60;
    return `${totalHours}h ${pad2(minutes)}m`;
  } else {
    // < 1 hour: "Mm SSs"
    const minutes = totalMinutes;
    const seconds = totalSeconds % 60;
    return `${minutes}m ${pad2(seconds)}s`;
  }
}

/**
 * Format a clock time in the specified timezone.
 * - hour12=false: "HH:MM" (e.g., "16:30")
 * - hour12=true: "h:MM AM/PM" (e.g., "4:30 PM")
 */
export function formatClock(
  epochMs: number,
  opts: { tz: string; hour12: boolean }
): string {
  const { tz: timeZone, hour12 } = opts;
  const formatString = hour12 ? 'h:mm a' : 'HH:mm';
  const date = new TZDate(epochMs, timeZone);
  return format(date, formatString);
}

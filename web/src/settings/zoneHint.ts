/**
 * The hint under Settings → Appearance → Time zone. A chosen zone is used
 * everywhere. On System the board uses this browser's zone and the server its
 * own (TZ, else the host's) for repeat times, the times in notification
 * messages, quiet hours, cleanup and backups, and the two can differ.
 */
export function zoneHint(chosen: string | null, browserZone: string, serverZone: string): string {
  if (chosen) return 'ETAs, alarms, quiet hours and the local clock use it.';
  if (browserZone === serverZone) return `This browser and the server both use ${inline(browserZone)}.`;
  return (
    `Board times use this browser’s zone (${inline(browserZone)}). ` +
    `Repeat times, the times in notification messages, quiet hours, cleanup and backups use the server’s zone (${inline(serverZone)}).`
  );
}

/** A zone as the zone list shows it: America/New_York as America/New York. */
export function zoneLabel(zone: string): string {
  return zone.replaceAll('_', ' ');
}

/** A zone's label inside running text, kept on one line (America/New York doesn't break after New). */
function inline(zone: string): string {
  return zoneLabel(zone).replaceAll(' ', '\u00a0');
}

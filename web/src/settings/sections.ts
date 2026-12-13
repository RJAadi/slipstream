/**
 * The Settings sections, in the order the rail lists them, each routed as
 * `#/settings/<id>`.
 */

export type SectionId =
  | 'boards'
  | 'sectors'
  | 'fields'
  | 'templates'
  | 'notifications'
  | 'appearance'
  | 'behaviour'
  | 'cleanup'
  | 'backup'
  | 'security'
  | 'archive'
  | 'about';

export interface Section {
  id: SectionId;
  label: string;
  icon: string;
}

export const SECTIONS: Section[] = [
  { id: 'boards', label: 'Boards', icon: 'view_kanban' },
  { id: 'sectors', label: 'Sectors', icon: 'category' },
  { id: 'fields', label: 'Fields', icon: 'list_alt' },
  { id: 'templates', label: 'Templates', icon: 'description' },
  { id: 'notifications', label: 'Notifications', icon: 'notifications' },
  { id: 'appearance', label: 'Appearance', icon: 'palette' },
  { id: 'behaviour', label: 'Behaviour', icon: 'tune' },
  { id: 'cleanup', label: 'Cleanup rules', icon: 'cleaning_services' },
  { id: 'backup', label: 'Backup & restore', icon: 'settings_backup_restore' },
  { id: 'security', label: 'Security', icon: 'lock' },
  { id: 'archive', label: 'Archive & Trash', icon: 'archive' },
  { id: 'about', label: 'About', icon: 'info' },
];

/** The section a route names; one it doesn't know opens the first. */
export function sectionFor(id: string): Section {
  return SECTIONS.find((s) => s.id === id) ?? SECTIONS[0];
}

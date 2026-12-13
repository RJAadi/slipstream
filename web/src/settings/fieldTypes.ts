/** Field types in words and icons, for Settings → Fields and a board's card fields. */

import type { FieldType } from '@slipstream/shared';

/** The types a custom field can be (the built-ins each have their own). */
export const CUSTOM_TYPES: FieldType[] = [
  'text',
  'longtext',
  'number',
  'select',
  'multiselect',
  'checkbox',
  'date',
  'datetime',
  'duration',
  'url',
  'rating',
];

export const TYPE_LABELS: Record<FieldType | 'link', string> = {
  priority: 'Priority',
  alarms: 'Alarms',
  notes: 'Notes',
  checklist: 'Checklist',
  repeat: 'Repeat',
  time_tracked: 'Time tracked',
  progress: 'Progress',
  text: 'Text',
  longtext: 'Long text',
  number: 'Number',
  select: 'Select',
  multiselect: 'Multi select',
  checkbox: 'Checkbox',
  date: 'Date',
  datetime: 'Date and time',
  duration: 'Duration',
  url: 'URL',
  rating: 'Rating',
  link: 'Link',
};

export const TYPE_ICONS: Record<FieldType | 'link', string> = {
  priority: 'priority_high',
  alarms: 'alarm',
  notes: 'notes',
  checklist: 'checklist',
  repeat: 'repeat',
  time_tracked: 'timer',
  progress: 'percent',
  text: 'text_fields',
  longtext: 'notes',
  number: '123',
  select: 'arrow_drop_down_circle',
  multiselect: 'library_add_check',
  checkbox: 'check_box-fill',
  date: 'calendar_month',
  datetime: 'event',
  duration: 'schedule',
  url: 'link',
  rating: 'star',
  link: 'link',
};

/**
 * The icons a sector can take (Settings → Sectors): a curated set of Material
 * Symbols, each one in the bundled sprite (assets/icons/material-symbols.svg).
 */

export const SECTOR_ICONS = [
  'sell',
  'work',
  'home',
  'groups',
  'payments',
  'savings',
  'account_balance',
  'shopping_bag',
  'shopping_cart',
  'school',
  'menu_book',
  'science',
  'code',
  'dns',
  'bug_report',
  'build',
  'construction',
  'bolt',
  'lightbulb',
  'rate_review',
  'workspace_premium',
  'mail',
  'call',
  'flight',
  'directions_car',
  'fitness_center',
  'local_hospital',
  'favorite',
  'restaurant',
  'potted_plant',
  'eco',
  'pets',
  'celebration',
  'music_note',
  'sports_esports',
  'star',
] as const;

/** Names that say what an icon shows better than its Material Symbols name. */
const NAMES: Record<string, string> = {
  sell: 'Tag',
  account_balance: 'Bank',
  menu_book: 'Book',
  dns: 'Servers',
  bug_report: 'Bug',
  bolt: 'Lightning',
  rate_review: 'Review',
  workspace_premium: 'Certificate',
  directions_car: 'Car',
  fitness_center: 'Fitness',
  local_hospital: 'Hospital',
  potted_plant: 'Plant',
  eco: 'Leaf',
  music_note: 'Music',
  sports_esports: 'Games',
};

/** An icon's name in words, for its button: `shopping_bag` → "Shopping bag", `dns` → "Servers". */
export function iconName(icon: string): string {
  if (NAMES[icon]) return NAMES[icon];
  const words = icon.replace(/_/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

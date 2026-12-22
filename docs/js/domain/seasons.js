export const SEASONS = { spring: 'Printemps', summer: 'Été', autumn: 'Automne', winter: 'Hiver' };

/** Meteorological season in Belgium for a date. */
export function currentSeason(date = new Date()) {
  return ['winter', 'winter', 'spring', 'spring', 'spring', 'summer', 'summer', 'summer', 'autumn', 'autumn', 'autumn', 'winter'][date.getMonth()];
}

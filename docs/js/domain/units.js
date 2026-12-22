// Units and quantities. Units that share a dimension can be added together.

export const UNITS = {
  g: { dimension: 'mass', factor: 1, label: 'g' },
  kg: { dimension: 'mass', factor: 1000, label: 'kg' },
  ml: { dimension: 'volume', factor: 1, label: 'ml' },
  cl: { dimension: 'volume', factor: 10, label: 'cl' },
  dl: { dimension: 'volume', factor: 100, label: 'dl' },
  l: { dimension: 'volume', factor: 1000, label: 'l' },
  tsp: { dimension: 'spoon', factor: 1, label: 'càc' },
  tbsp: { dimension: 'spoon', factor: 3, label: 'càs' },
  piece: { dimension: 'piece', factor: 1, label: '' },
  clove: { dimension: 'clove', factor: 1, label: 'gousse', plural: 'gousses' },
  slice: { dimension: 'slice', factor: 1, label: 'tranche', plural: 'tranches' },
  bunch: { dimension: 'bunch', factor: 1, label: 'botte', plural: 'bottes' },
  sprig: { dimension: 'sprig', factor: 1, label: 'brin', plural: 'brins' },
  stalk: { dimension: 'stalk', factor: 1, label: 'branche', plural: 'branches' },
  leaf: { dimension: 'leaf', factor: 1, label: 'feuille', plural: 'feuilles' },
  handful: { dimension: 'handful', factor: 1, label: 'poignée', plural: 'poignées' },
  pinch: { dimension: 'pinch', factor: 1, label: 'pincée', plural: 'pincées' },
  can: { dimension: 'can', factor: 1, label: 'boîte', plural: 'boîtes' },
  head: { dimension: 'head', factor: 1, label: 'tête', plural: 'têtes' },
  cm: { dimension: 'length', factor: 1, label: 'cm' },
  square: { dimension: 'square', factor: 1, label: 'carré', plural: 'carrés' },
  block: { dimension: 'block', factor: 1, label: 'bloc', plural: 'blocs' },
  chunk: { dimension: 'chunk', factor: 1, label: 'morceau', plural: 'morceaux' },
  glass: { dimension: 'glass', factor: 1, label: 'verre', plural: 'verres' },
  pot: { dimension: 'pot', factor: 1, label: 'pot', plural: 'pots' },
  knob: { dimension: 'knob', factor: 1, label: 'noix', plural: 'noix' },
  packet: { dimension: 'packet', factor: 1, label: 'sachet', plural: 'sachets' },
};

/** "0.5" -> "½", "1.25" -> "1,25". */
export function formatNumber(value) {
  const rounded = value >= 100 ? Math.round(value) : value >= 10 ? Math.round(value * 10) / 10 : Math.round(value * 100) / 100;
  const whole = Math.floor(rounded);
  const fraction = { 0.25: '¼', 0.33: '⅓', 0.5: '½', 0.67: '⅔', 0.75: '¾' }[Math.round((rounded - whole) * 100) / 100];
  if (fraction && whole < 10) return whole ? `${whole} ${fraction}` : fraction;
  return String(rounded).replace('.', ',');
}

/** Human-readable quantity: (1500, "g") -> "1,5 kg". Empty when there is no quantity. */
export function formatQuantity(quantity, unit) {
  if (quantity == null) return '';
  const def = UNITS[unit] ?? UNITS.piece;
  if (def.dimension === 'mass' || def.dimension === 'volume') {
    const base = quantity * def.factor;
    const [small, large] = def.dimension === 'mass' ? ['g', 'kg'] : ['ml', 'l'];
    return base >= 1000 ? `${String(Math.round(base / 10) / 100).replace('.', ',')} ${large}`
      : `${formatNumber(base >= 10 ? Math.round(base) : base).replace(/^(\d+) [¼⅓½⅔¾]$/, '$1')} ${small}`;
  }
  const label = quantity >= 2 && def.plural ? def.plural : def.label;
  return label ? `${formatNumber(quantity)} ${label}` : formatNumber(quantity);
}

/** Adds quantities by dimension and returns readable parts, e.g. ["300 g", "2 bottes"]. */
export class QuantitySum {
  #totals = new Map();

  add(quantity, unit) {
    if (quantity == null) return this;
    const def = UNITS[unit] ?? UNITS.piece;
    this.#totals.set(def.dimension, (this.#totals.get(def.dimension) ?? 0) + quantity * def.factor);
    return this;
  }

  parts() { return this.#format((_, total) => total); }

  /** Rounded up to what can actually be bought: whole onions, weights in steps of 5 g. */
  partsToBuy() {
    return this.#format((dimension, total) => {
      if (dimension === 'spoon') return total;
      const step = dimension === 'mass' || dimension === 'volume' ? (total > 50 ? 5 : 1) : 1;
      return Math.ceil(total / step - 1e-6) * step;
    });
  }

  #format(round) {
    return [...this.#totals].map(([dimension, exact]) => {
      const total = round(dimension, exact);
      if (dimension === 'spoon') return total >= 3 ? formatQuantity(total / 3, 'tbsp') : formatQuantity(total, 'tsp');
      const unit = Object.keys(UNITS).find((key) => UNITS[key].dimension === dimension && UNITS[key].factor === 1);
      return formatQuantity(total, unit);
    });
  }
}

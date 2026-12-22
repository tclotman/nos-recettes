// Small helpers to build the interface. Text is always inserted as text, never as HTML.
const SVG = 'http://www.w3.org/2000/svg';

function build(element, props, children) {
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value == null || value === false) continue;
    if (key.startsWith('on')) element.addEventListener(key.slice(2), value);
    else if (key === 'value' || key === 'checked' || key === 'selected' || key === 'disabled') element[key] = value;
    else element.setAttribute(key, value === true ? '' : value);
  }
  element.append(...children.flat(3).filter((child) => child != null && child !== false));
  return element;
}

export const h = (tag, props, ...children) => build(document.createElement(tag), props, children);
export const s = (tag, props, ...children) => build(document.createElementNS(SVG, tag), props, children);

const ICONS = {
  book: 'M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zM5 17a3 3 0 0 1 3-3h11M9 8h6',
  menu: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z',
  cart: 'M3 5h2l2.4 10.2h10.2L20 8H6M9 20h.01M16 20h.01',
  gear: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.5v5M9 14.5v5',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5',
  folder: 'M3 7a2 2 0 0 1 2-2h4l2.5 3H19a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  back: 'M15 5l-7 7 7 7', plus: 'M12 5v14M5 12h14', minus: 'M5 12h14', cross: 'M6 6l12 12M18 6L6 18',
  shuffle: 'M4 7h3c5 0 5 10 10 10h3M4 17h3c1.500 0 2.500-.8 3.300-2M13.700 9c.8-1.200 1.800-2 3.300-2h3M17.500 4.500L20 7l-2.500 2.500M17.500 14.500L20 17l-2.500 2.500',
  sync: 'M20 11a8 8 0 0 0-14.500-3.500L4 9M4 4v5h5M4 13a8 8 0 0 0 14.500 3.500L20 15M20 20v-5h-5',
};
export const icon = (name) => s('svg', { viewBox: '0 0 24 24', class: 'icon', 'aria-hidden': 'true' }, s('path', { d: ICONS[name] }));

/** Number with minus and plus buttons, easier than a keyboard on a phone. */
export function stepper({ id, label, value, min = 0, max = 50, onchange }) {
  let current = value;
  const output = h('output', { id }, String(current));
  const less = h('button', { type: 'button', 'aria-label': `Moins (${label})`, onclick: () => set(current - 1) }, icon('minus'));
  const more = h('button', { type: 'button', 'aria-label': `Plus (${label})`, onclick: () => set(current + 1) }, icon('plus'));
  function refresh() { output.textContent = String(current); less.disabled = current <= min; more.disabled = current >= max; }
  function set(next) { current = Math.min(max, Math.max(min, next)); refresh(); onchange(current); }
  refresh();
  const node = h('div', { class: 'stepper', role: 'group', 'aria-label': label }, less, output, more);
  node.setLimit = (limit) => { max = limit; if (current > max) set(max); else refresh(); };
  return node;
}

export const chip = (label, pressed, onclick) => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(Boolean(pressed)), onclick }, label);

/** Several on/off choices; calls onchange with the list of selected keys. */
export function chips(options, selected, onchange) {
  const active = new Set(selected);
  return h('div', { class: 'chips' }, Object.entries(options).map(([key, label]) => {
    const button = chip(label, active.has(key), () => {
      if (active.has(key)) active.delete(key); else active.add(key);
      button.setAttribute('aria-pressed', String(active.has(key)));
      onchange([...active]);
    });
    return button;
  }));
}

export const check = (id, label, checked, onchange) => h('label', { class: 'check', for: id }, h('input', { type: 'checkbox', id, checked, onchange: (event) => onchange(event.target.checked) }), h('span', null, label));

export const field = (label, input, hint) => h('div', { class: 'field' }, h('label', { for: input.id }, label), hint && h('p', { class: 'hint' }, hint), input);

/** Runs an action, disabling the button meanwhile so that a double tap does nothing twice. */
export const busy = (action, onerror) => async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  try { await action(event); } catch (error) { onerror(error); } finally { button.disabled = false; }
};

/** Replaces the content of an element, ignoring empty values. */
export const fill = (element, ...children) => { element.replaceChildren(); return build(element, null, children); };

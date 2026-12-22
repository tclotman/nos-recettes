import { h, fill, field, busy, icon } from '../dom.js';
import { capitalize } from '../../domain/text.js';
import { ShoppingItem } from '../../domain/ShoppingItem.js';

export function shoppingView(app) {
  const node = h('div', { class: 'shopping' });
  const body = h('div');
  const picker = h('div');
  const extra = h('input', { id: 'extra', type: 'text', maxlength: 100, placeholder: 'Pain, essuie-tout…', autocomplete: 'off', 'aria-label': 'Ajouter une ligne' });
  const current = () => app.repository.get('plan', app.state.planId) ?? app.repository.plans()[0];

  const add = h('form', { class: 'inline', onsubmit: async (event) => {
    event.preventDefault();
    const label = extra.value.trim();
    if (!label) return;
    extra.value = '';
    try { await app.repository.save('item', new ShoppingItem({ planId: current().id, label })); } catch (error) { app.fail(error); }
  } }, extra, h('button', { class: 'button' }, 'Ajouter'));

  function update() {
    const plan = current();
    add.hidden = !plan;
    if (!plan) {
      picker.replaceChildren();
      body.replaceChildren(h('div', { class: 'empty' }, h('h2', null, 'Pas encore de liste'), h('p', null, 'Compose un menu : sa liste de courses se fera toute seule.'), h('a', { class: 'button primary', href: '#menu' }, 'Composer un menu')));
      return;
    }
    const plans = app.repository.plans();
    if (document.activeElement?.id !== 'plan') {
      picker.replaceChildren(field('Menu', h('select', { id: 'plan', onchange: (event) => { app.state.planId = event.target.value; event.target.blur(); update(); } }, plans.map((entry) => h('option', { value: entry.id, selected: entry.id === plan.id }, entry.name)))));
    }
    const list = app.repository.shoppingList(plan);
    const text = () => list.toText(plan.name);
    fill(body,
      h('p', { class: 'progress' }, list.remaining ? h('strong', null, String(list.remaining)) : null, list.remaining ? ` article${list.remaining > 1 ? 's' : ''} à acheter sur ${list.total}` : list.total ? 'Tout est dans le panier.' : plan.listCleared ? 'La liste est vidée.' : 'Cette liste est vide.'),
      plan.listCleared && h('button', { type: 'button', class: 'button', onclick: busy(() => app.repository.restoreShopping(plan), app.fail) }, 'Remettre les ingrédients du menu'),
      list.missingRecipes > 0 && h('p', { class: 'warning' }, 'Une recette de ce menu a été supprimée : ses ingrédients manquent dans la liste.'),
      ...list.groups.map((group) => h('section', { class: 'aisle' }, h('h2', null, group.title), h('ul', null, group.lines.map((line) => h('li', { class: line.checked ? 'done' : '' },
        h('label', { for: `line-${line.id}` }, h('input', { type: 'checkbox', id: `line-${line.id}`, checked: line.checked, onchange: () => app.repository.toggleItem(line, plan.id).catch(app.fail) }),
          h('span', { class: 'what' }, capitalize(line.label), line.recipes.length > 0 && h('small', null, line.recipes.join(', '))), h('span', { class: 'amount' }, line.quantity)),
        line.manual && h('button', { type: 'button', class: 'round', 'aria-label': `Enlever ${line.label}`, onclick: () => app.repository.remove('item', line.id).catch(app.fail) }, icon('cross'))))))),
      h('div', { class: 'buttons' },
        list.total > 0 && navigator.share && !app.demo && h('button', { type: 'button', class: 'button', onclick: busy(() => navigator.share({ text: text() }).catch((error) => { if (error.name !== 'AbortError') throw error; }), app.fail) }, 'Envoyer la liste'),
        list.total > 0 && h('button', { type: 'button', class: 'button', onclick: () => app.copy(text(), 'Liste copiée.') }, 'Copier la liste'),
        list.total > 0 && h('button', { type: 'button', class: 'button', onclick: busy(async () => {
          if (!await app.confirm('Vider la liste ?', 'Tout disparaît pour ton foyer, y compris les articles ajoutés à la main. Le menu reste enregistré.', 'Vider la liste', true)) return;
          await app.repository.clearShopping(plan);
        }, app.fail) }, 'Vider la liste'),
        h('button', { type: 'button', class: 'button danger', onclick: busy(() => app.deletePlan(plan), app.fail) }, 'Supprimer ce menu')),
    );
  }
  // Keep the keyboard focus on the box that was just ticked.
  const refresh = () => { const id = document.activeElement?.id; update(); if (id?.startsWith('line-')) document.getElementById(id)?.focus({ preventScroll: true }); };
  update();
  node.append(picker, body, add);
  return { title: 'Courses', tab: 'courses', node, update: refresh };
}

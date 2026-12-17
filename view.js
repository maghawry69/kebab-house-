// Rendering: turns (state, derived) into DOM. No business logic here.
import { h, $, formatEGP, row, fmtTime, keepFocus } from '../dom.js';
import { MAX_QTY } from './state.js';

const last = { visible: null, menuStatus: null };

export function render(s, d) {
  renderMenu(s);
  renderCart(s, d);
  renderCheckout(s, d);
  renderTracking(s);
  $('cart-count').textContent = String(d.count);
  $('cart-live').textContent = s.announcement;
}

function renderMenu(s) {
  const status = $('menu-status');
  status.textContent = s.menuStatus === 'loading' ? 'Loading menu…'
    : s.menuStatus === 'error' ? 'Could not load the menu. Check that the server is running, then reload.'
    : s.visible.length === 0 ? 'No dishes match your search.'
    : `${s.visible.length} dish${s.visible.length === 1 ? '' : 'es'} shown.`;
  if (last.visible === s.visible && last.menuStatus === s.menuStatus) return; // keep the grid (and focus) untouched
  last.visible = s.visible; last.menuStatus = s.menuStatus;
  $('menu-grid').replaceChildren(...s.visible.map((item) =>
    h('article', { class: 'card' },
      h('span', { class: 'icon', 'aria-hidden': 'true' }, item.icon),
      h('h3', {}, item.name),
      h('p', { class: 'grow' }, item.description),
      h('p', { class: 'price' }, formatEGP(item.price)),
      h('button', { type: 'button', class: 'btn btn-primary', dataset: { action: 'add', id: item.id }, 'aria-label': `Add ${item.name} to cart` }, 'Add to cart'),
    )));
}

function renderCart(s, d) {
  const list = $('cart-lines');
  keepFocus($('cart'), $('cart-title'), () => {
    list.replaceChildren(...d.lines.map(({ item, quantity, lineTotal }) =>
      h('li', {},
        h('span', {}, item.name),
        h('span', { class: 'qty' },
          h('button', { type: 'button', class: 'btn btn-sm', dataset: { action: 'dec', id: item.id }, 'aria-label': `Decrease quantity of ${item.name}` }, '−'),
          h('span', {}, String(quantity)),
          h('button', { type: 'button', class: 'btn btn-sm', dataset: { action: 'inc', id: item.id }, 'aria-label': `Increase quantity of ${item.name}`, disabled: quantity >= MAX_QTY }, '+'),
        ),
        h('span', {}, formatEGP(lineTotal)),
        h('button', { type: 'button', class: 'btn btn-sm btn-quiet', dataset: { action: 'remove', id: item.id }, 'aria-label': `Remove ${item.name} from cart` }, 'Remove'),
      )));
  });
  $('cart-empty').hidden = d.lines.length > 0;
  $('cart-totals').hidden = d.lines.length === 0;
  $('cart-subtotal').textContent = formatEGP(d.subtotal);
  $('open-checkout').disabled = d.lines.length === 0;
}

function renderCheckout(s, d) {
  const dlg = $('checkout');
  const c = s.checkout;
  if (c.open && !dlg.open) dlg.showModal();
  if (!c.open && dlg.open) dlg.close();

  $('checkout-form-view').hidden = !!c.confirmation;
  $('checkout-done-view').hidden = !c.confirmation;

  // Conditional fields: hidden AND disabled so they are neither validated nor submitted when not needed.
  const delivery = c.fulfilment === 'delivery';
  $('address-field').hidden = !delivery;
  $('address').disabled = !delivery;
  $('address').required = delivery;
  const card = c.paymentMethod === 'card';
  $('card-fields').hidden = !card;
  $('card-fields').disabled = !card;

  $('delivery-label').textContent = `Delivery (+${formatEGP(s.config.deliveryFee)}, free from ${formatEGP(s.config.freeDeliveryFrom)})`;

  $('summary-lines').replaceChildren(...d.lines.map(({ item, quantity, lineTotal }) =>
    h('li', {}, h('span', {}, `${quantity} × ${item.name}`), h('span', {}, formatEGP(lineTotal)))));
  $('summary-totals').replaceChildren(
    row('Subtotal', formatEGP(d.subtotal)),
    row('Delivery', d.deliveryFee ? formatEGP(d.deliveryFee) : 'Free'),
    row('Total', formatEGP(d.total), 'grand'));

  const btn = $('place-order');
  btn.disabled = c.submitting || d.lines.length === 0;
  btn.textContent = c.submitting ? 'Placing order…' : `Place order · ${formatEGP(d.total)}`;

  // Server-side validation messages next to their fields
  const form = $('checkout-form');
  for (const span of form.querySelectorAll('[data-error-for]')) {
    const name = span.dataset.errorFor;
    span.textContent = c.errors[name] ?? '';
    const control = form.elements.namedItem(name);
    if (control && !(control instanceof RadioNodeList)) {
      if (c.errors[name]) control.setAttribute('aria-invalid', 'true'); else control.removeAttribute('aria-invalid');
    }
  }
  const summary = $('form-error');
  summary.hidden = !c.formError;
  summary.textContent = c.formError;

  if (c.confirmation) {
    const o = c.confirmation;
    $('done-id').textContent = o.id;
    $('done-totals').replaceChildren(row('Items', formatEGP(o.subtotal)), row('Delivery', o.deliveryFee ? formatEGP(o.deliveryFee) : 'Free'), row('Total', formatEGP(o.total), 'grand'));
    $('done-payment').textContent = o.payment.method === 'card'
      ? `Paid by ${o.payment.brand} ending ${o.payment.last4}.`
      : `Pay in cash on ${o.fulfilment === 'delivery' ? 'delivery' : 'pickup'}.`;
  }
}

function renderTracking(s) {
  const t = s.tracking;
  const out = $('track-result');
  if (t.status === 'idle') return out.replaceChildren();
  if (t.status === 'loading') return out.replaceChildren(h('p', { class: 'muted' }, 'Checking…'));
  if (t.status === 'error') return out.replaceChildren(h('p', { class: 'field-error' }, t.error));
  const o = t.order;
  out.replaceChildren(
    h('h3', {}, `Order ${o.id} `, h('span', { class: `badge badge-${o.status}` }, o.status)),
    h('ul', { class: 'cart-lines' }, o.items.map((i) => h('li', {}, h('span', {}, `${i.quantity} × ${i.name}`), h('span', {}, formatEGP(i.lineTotal))))),
    h('dl', { class: 'totals' }, row('Total', formatEGP(o.total), 'grand')),
    h('p', {}, `Payment: ${o.payment.method} (${o.payment.status.replace('_', ' ')})`),
    h('ol', { class: 'timeline', 'aria-label': 'Order history' }, o.history.map((e) => h('li', {}, `${e.status} · ${fmtTime(e.at)}`))),
  );
}

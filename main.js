// Wires events to state changes. Uses event delegation for dynamic buttons.
import { request } from '../api.js';
import { $ } from '../dom.js';
import { state, update, subscribe, addItem, changeQty, removeItem } from './state.js';
import { render } from './view.js';

subscribe(render);

// ---- J1: browse / search / filter (GET /api/menu) ----
let menuRequestId = 0;
async function loadMenu(initial = false) {
  const myId = ++menuRequestId;
  const params = new URLSearchParams();
  if (state.filters.q) params.set('q', state.filters.q);
  if (state.filters.category) params.set('category', state.filters.category);
  try {
    const data = await request('GET', `/api/menu?${params}`);
    if (myId !== menuRequestId) return; // a newer search already replaced this one
    update((s) => {
      s.visible = data.items; s.menuStatus = 'ready';
      if (initial) { s.catalog = data.items; s.config = { deliveryFee: data.deliveryFee, freeDeliveryFrom: data.freeDeliveryFrom }; }
    });
  } catch {
    if (myId === menuRequestId) update((s) => { s.menuStatus = 'error'; });
  }
}

let timer;
$('search').addEventListener('input', (e) => {
  clearTimeout(timer);
  const q = e.currentTarget.value;
  timer = setTimeout(() => { state.filters.q = q.trim(); loadMenu(); }, 250);
});
$('category').addEventListener('change', (e) => { state.filters.category = e.currentTarget.value; loadMenu(); });
$('filter-form').addEventListener('submit', (e) => e.preventDefault());

// ---- Cart (delegated clicks) ----
$('menu-grid').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-action="add"]');
  if (btn) update((s) => addItem(s, btn.dataset.id));
});
$('cart-lines').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-action]');
  if (!btn || !$('cart-lines').contains(btn)) return;
  const { action, id } = btn.dataset;
  update((s) => (action === 'inc' ? changeQty(s, id, 1) : action === 'dec' ? changeQty(s, id, -1) : removeItem(s, id)));
});

// ---- Checkout window ----
const form = $('checkout-form');
const clearCardFields = () => ['cardNumber', 'cardExpiry', 'cardCvv'].forEach((n) => { form.elements[n].value = ''; });

$('open-checkout').addEventListener('click', () => update((s) => { Object.assign(s.checkout, { open: true, confirmation: null, errors: {}, formError: '' }); }));
const closeCheckout = () => update((s) => { s.checkout.open = false; s.checkout.confirmation = null; s.checkout.errors = {}; s.checkout.formError = ''; });
$('close-checkout').addEventListener('click', closeCheckout);
$('cancel-checkout').addEventListener('click', closeCheckout);
$('done-close').addEventListener('click', closeCheckout);
$('checkout').addEventListener('close', () => { clearCardFields(); if (state.checkout.open) closeCheckout(); }); // Esc key

form.addEventListener('change', (e) => {
  if (e.target.name === 'fulfilment') update((s) => { s.checkout.fulfilment = e.target.value; });
  if (e.target.name === 'paymentMethod') update((s) => { s.checkout.paymentMethod = e.target.value; });
});

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (state.checkout.submitting) return;
  if (!form.reportValidity()) return; // browser check = convenience only; the server re-validates everything
  const body = Object.fromEntries(new FormData(form).entries());
  body.items = Object.entries(state.cart).map(([id, quantity]) => ({ id, quantity })); // no prices sent
  update((s) => { s.checkout.submitting = true; s.checkout.errors = {}; s.checkout.formError = ''; });
  try {
    const { order } = await request('POST', '/api/orders', body);
    form.reset();
    update((s) => { s.cart = {}; s.checkout = { ...s.checkout, submitting: false, fulfilment: 'pickup', paymentMethod: 'cash', confirmation: order, errors: {}, formError: '' }; s.announcement = `Order ${order.id} placed.`; });
    $('done-title').focus();
  } catch (err) {
    update((s) => {
      s.checkout.submitting = false;
      s.checkout.errors = err.fields ?? {};
      s.checkout.formError = err.status === 422
        ? `Please fix the highlighted fields.${err.fields?.items ? ' ' + err.fields.items : ''}`
        : err.message;
    });
    (form.querySelector('[aria-invalid="true"]') ?? $('form-error')).focus();
  }
});

// ---- Track an order (GET /api/orders/:id?phone=) ----
$('track-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.currentTarget;
  if (!f.reportValidity()) return;
  const id = f.elements.id.value.trim().toUpperCase();
  update((s) => { s.tracking = { status: 'loading', order: null, error: '' }; });
  try {
    const { order } = await request('GET', `/api/orders/${encodeURIComponent(id)}?phone=${encodeURIComponent(f.elements.phone.value)}`);
    update((s) => { s.tracking = { status: 'found', order, error: '' }; });
  } catch (err) {
    update((s) => { s.tracking = { status: 'error', order: null, error: err.message }; });
  }
});

update(() => {}); // first render
loadMenu(true);

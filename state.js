// Explicit application state for the customer page.
// Flow: event -> update(mutator) -> derive(state) -> render(state, derived).
export const MAX_QTY = 10;

export const state = {
  catalog: [],                           // every menu item (loaded once; used for cart lines)
  config: { deliveryFee: 0, freeDeliveryFrom: 0 },
  visible: [],                           // items matching the current search/filter (from GET /api/menu)
  filters: { q: '', category: '' },
  menuStatus: 'loading',                 // loading | ready | error
  cart: {},                              // item id -> quantity
  checkout: { open: false, submitting: false, fulfilment: 'pickup', paymentMethod: 'cash', errors: {}, formError: '', confirmation: null },
  tracking: { status: 'idle', order: null, error: '' }, // idle | loading | found | error
  announcement: '',
};

const listeners = new Set();
export const subscribe = (fn) => listeners.add(fn);

export function update(mutator) {
  mutator(state);
  const d = derive(state);
  listeners.forEach((fn) => fn(state, d));
}

// Derived data is computed from state, never stored separately, so the UI cannot disagree with the state.
// The server recalculates everything; this is only the preview shown to the customer.
export function derive(s) {
  const lines = Object.entries(s.cart)
    .map(([id, quantity]) => {
      const item = s.catalog.find((i) => i.id === id);
      return item ? { item, quantity, lineTotal: item.price * quantity } : null;
    })
    .filter(Boolean);
  const subtotal = lines.reduce((sum, l) => sum + l.lineTotal, 0);
  const count = lines.reduce((sum, l) => sum + l.quantity, 0);
  const deliveryFee = s.checkout.fulfilment === 'delivery' && subtotal > 0 && subtotal < s.config.freeDeliveryFrom ? s.config.deliveryFee : 0;
  return { lines, subtotal, count, deliveryFee, total: subtotal + deliveryFee };
}

// ---- state transitions (pure edits of the state object) ----
export function addItem(s, id) {
  const item = s.catalog.find((i) => i.id === id);
  if (!item) return;
  const q = s.cart[id] ?? 0;
  if (q >= MAX_QTY) { s.announcement = `You can order at most ${MAX_QTY} of ${item.name}.`; return; }
  s.cart[id] = q + 1;
  s.announcement = `${item.name} added. ${s.cart[id]} in cart.`;
}
export function changeQty(s, id, delta) {
  const q = (s.cart[id] ?? 0) + delta;
  if (q > MAX_QTY) return;
  if (q <= 0) delete s.cart[id]; else s.cart[id] = q;
  const item = s.catalog.find((i) => i.id === id);
  s.announcement = q <= 0 ? `${item?.name} removed from cart.` : `${item?.name}: ${q} in cart.`;
}
export function removeItem(s, id) {
  const item = s.catalog.find((i) => i.id === id);
  delete s.cart[id];
  s.announcement = `${item?.name} removed from cart.`;
}

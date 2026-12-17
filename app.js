import express from 'express';
import path from 'node:path';
import { promises as fs } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Store } from './store.js';
import { createAuth } from './auth.js';
import { validateOrder, normalisePhone } from './validate.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const STATUSES = ['received', 'preparing', 'ready', 'completed', 'cancelled'];
// Business rule: orders only move forward one step; they can be cancelled only before they are ready.
export const TRANSITIONS = {
  received: ['preparing', 'cancelled'],
  preparing: ['ready', 'cancelled'],
  ready: ['completed'],
  completed: [],
  cancelled: [],
};

const fail = (res, status, code, message, extra = {}) => res.status(status).json({ error: { code, message, ...extra } });

export async function createApp({ dataFile, menuFile, staffPassword, now = () => new Date() }) {
  const menu = JSON.parse(await fs.readFile(menuFile ?? path.join(root, 'data/menu.json'), 'utf8'));
  const menuById = new Map(menu.items.map((i) => [i.id, i]));
  const categories = [...new Set(menu.items.map((i) => i.category))];
  const store = new Store(dataFile);
  await store.init();
  const auth = createAuth(staffPassword);

  const app = express();
  app.disable('x-powered-by');

  // Security headers (CSP forbids inline scripts/styles, framing and third-party content).
  app.use((req, res, next) => {
    res.set({
      'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'; form-action 'self'; base-uri 'self'",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    });
    if (req.path.startsWith('/api')) res.set('Cache-Control', 'no-store');
    next();
  });

  app.use(express.json({ limit: '10kb' }));
  // CSRF defence in depth: state-changing requests must be JSON (a cross-site HTML form cannot send that).
  app.use('/api', (req, res, next) => {
    if (['POST', 'PATCH', 'PUT'].includes(req.method) && !req.is('application/json'))
      return fail(res, 415, 'UNSUPPORTED_MEDIA_TYPE', 'Send application/json.');
    next();
  });

  const publicOrder = (o) => ({
    id: o.id, status: o.status, fulfilment: o.fulfilment, items: o.items, subtotal: o.subtotal,
    deliveryFee: o.deliveryFee, total: o.total, payment: o.payment, history: o.history, createdAt: o.createdAt,
  });

  // ---- J1: browse / search / filter -------------------------------------------------------------
  app.get('/api/menu', (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase().slice(0, 50) : '';
    const category = typeof req.query.category === 'string' ? req.query.category : '';
    if (category && !categories.includes(category))
      return fail(res, 422, 'VALIDATION_FAILED', 'Unknown category.', { fields: { category: `Use one of: ${categories.join(', ')}.` } });
    const items = menu.items.filter((i) =>
      (!category || i.category === category) && (!q || `${i.name} ${i.description}`.toLowerCase().includes(q)));
    res.json({ currency: menu.currency, deliveryFee: menu.deliveryFee, freeDeliveryFrom: menu.freeDeliveryFrom, categories, items });
  });

  // ---- J2: create order (checkout) ------------------------------------------------------------------
  app.post('/api/orders', async (req, res, next) => {
    try {
      const { errors, value } = validateOrder(req.body, menuById, now());
      if (Object.keys(errors).length)
        return fail(res, 422, 'VALIDATION_FAILED', 'Please fix the highlighted fields.', { fields: errors });

      const order = await store.transaction((db) => {
        const stamp = now().toISOString();
        // Customer record (upsert by phone number)
        let customer = db.customers.find((c) => c.phone === value.phone);
        if (!customer) {
          customer = { id: `CUS-${String(++db.counters.customer).padStart(4, '0')}`, name: value.name, phone: value.phone, orderCount: 0, createdAt: stamp };
          db.customers.push(customer);
        }
        customer.name = value.name;
        customer.orderCount += 1;
        customer.lastOrderAt = stamp;

        // Prices and totals are calculated here from the menu, never taken from the browser.
        const subtotal = value.lines.reduce((s, l) => s + l.lineTotal, 0);
        const deliveryFee = value.fulfilment === 'delivery' && subtotal < menu.freeDeliveryFrom ? menu.deliveryFee : 0;
        const o = {
          id: `ORD-${String(++db.counters.order).padStart(4, '0')}`,
          customerId: customer.id, customerName: value.name, phone: value.phone,
          fulfilment: value.fulfilment, address: value.address, notes: value.notes,
          items: value.lines, subtotal, deliveryFee, total: subtotal + deliveryFee,
          // Only brand + last 4 digits are kept. Full card number / CVV are never stored.
          payment: value.paymentMethod === 'card'
            ? { method: 'card', status: 'paid', brand: value.card.brand, last4: value.card.last4 }
            : { method: 'cash', status: 'due' },
          status: 'received', history: [{ status: 'received', at: stamp }], createdAt: stamp, updatedAt: stamp,
        };
        db.orders.push(o);
        return o;
      });
      res.status(201).set('Location', `/api/orders/${order.id}`).json({ order: publicOrder(order) });
    } catch (e) { next(e); }
  });

  // ---- Read one order: customer needs order number + phone, staff can read any -----------------------
  app.get('/api/orders/:id', (req, res) => {
    const order = store.read((db) => db.orders.find((o) => o.id === req.params.id));
    const phoneOk = order && normalisePhone(req.query.phone) === order.phone;
    if (!order || !(auth.isStaff(req) || phoneOk)) // same answer for "missing" and "not yours": no order-number guessing
      return fail(res, 404, 'NOT_FOUND', 'No order found with that number and phone.');
    res.json({ order: auth.isStaff(req) ? order : publicOrder(order) });
  });

  // ---- Staff -----------------------------------------------------------------------------------------
  app.post('/api/staff/login', auth.login);
  app.post('/api/staff/logout', auth.logout);
  app.get('/api/staff/session', auth.requireStaff, (req, res) => res.json({ ok: true }));

  app.get('/api/orders', auth.requireStaff, (req, res) => {
    const status = typeof req.query.status === 'string' ? req.query.status : '';
    if (status && !STATUSES.includes(status))
      return fail(res, 422, 'VALIDATION_FAILED', 'Unknown status.', { fields: { status: `Use one of: ${STATUSES.join(', ')}.` } });
    const orders = store.read((db) => db.orders.filter((o) => !status || o.status === status)).slice().reverse();
    res.json({ orders, transitions: TRANSITIONS });
  });

  // ---- J3: staff progresses an order ------------------------------------------------------------------
  app.patch('/api/orders/:id/status', auth.requireStaff, async (req, res, next) => {
    try {
      const next_ = req.body?.status;
      if (!STATUSES.includes(next_))
        return fail(res, 422, 'VALIDATION_FAILED', 'Unknown status.', { fields: { status: `Use one of: ${STATUSES.join(', ')}.` } });
      const result = await store.transaction((db) => {
        const o = db.orders.find((x) => x.id === req.params.id);
        if (!o) return { notFound: true };
        if (!TRANSITIONS[o.status].includes(next_)) return { conflict: o.status };
        const at = now().toISOString();
        o.status = next_; o.updatedAt = at; o.history.push({ status: next_, at });
        if (next_ === 'completed' && o.payment.method === 'cash') o.payment.status = 'collected';
        if (next_ === 'cancelled') o.payment.status = o.payment.method === 'card' ? 'refund_pending' : 'void';
        return { order: o };
      });
      if (result.notFound) return fail(res, 404, 'NOT_FOUND', 'Order not found.');
      if (result.conflict)
        return fail(res, 409, 'INVALID_TRANSITION', `An order that is "${result.conflict}" cannot become "${next_}".`, { from: result.conflict, allowed: TRANSITIONS[result.conflict] });
      res.json({ order: result.order });
    } catch (e) { next(e); }
  });

  app.delete('/api/orders/:id', auth.requireStaff, async (req, res, next) => {
    try {
      const result = await store.transaction((db) => {
        const i = db.orders.findIndex((x) => x.id === req.params.id);
        if (i === -1) return { notFound: true };
        if (!['completed', 'cancelled'].includes(db.orders[i].status)) return { active: true };
        db.orders.splice(i, 1);
        return {};
      });
      if (result.notFound) return fail(res, 404, 'NOT_FOUND', 'Order not found.');
      if (result.active) return fail(res, 409, 'ORDER_ACTIVE', 'Only completed or cancelled orders can be deleted.');
      res.status(204).end();
    } catch (e) { next(e); }
  });

  app.get('/api/customers', auth.requireStaff, (req, res) =>
    res.json({ customers: store.read((db) => db.customers).slice().reverse() }));

  app.use('/api', (req, res) => fail(res, 404, 'NOT_FOUND', 'No such API route.'));
  app.use(express.static(path.join(root, 'public')));

  // Controlled errors: never leak stack traces.
  app.use((err, req, res, _next) => {
    if (err.type === 'entity.parse.failed') return fail(res, 400, 'BAD_JSON', 'Request body is not valid JSON.');
    if (err.type === 'entity.too.large') return fail(res, 413, 'PAYLOAD_TOO_LARGE', 'Request body is too large.');
    console.error(err);
    fail(res, 500, 'SERVER_ERROR', 'Something went wrong on the server.');
  });

  return { app, store };
}

// Re-creates the reproducible evidence in /evidence: HTTP transcripts for J1-J3 + data snapshots + test reports.
// Run with:  npm run evidence      (uses a temporary database, your real data/db.json is not touched)
import { mkdirSync, mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server/app.js';

const out = (p) => path.join('evidence', p);
for (const d of ['http', 'data', 'quality', 'security', 'ui']) mkdirSync(out(d), { recursive: true });

const dataFile = path.join(mkdtempSync(path.join(os.tmpdir(), 'evidence-')), 'db.json');
const { app } = await createApp({ dataFile, staffPassword: 'evidence-only-password' });
const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
const base = `http://127.0.0.1:${server.address().port}`;
let cookie = '';

async function step(file, title, method, url, body, { hideBody = false } = {}) {
  const res = await fetch(base + url, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let pretty = text; try { pretty = JSON.stringify(JSON.parse(text), null, 2); } catch { /* keep raw */ }
  const sc = res.headers.get('set-cookie');
  if (sc && url.endsWith('/login')) cookie = sc.split(';')[0];
  const block = [
    `### ${title}`, `REQUEST   ${method} ${url}`,
    body ? `BODY      ${hideBody ? '{ "password": "********" }' : JSON.stringify(body)}` : '',
    `RESPONSE  ${res.status} ${res.statusText}`,
    `HEADERS   content-type: ${res.headers.get('content-type')}${res.headers.get('location') ? ` | location: ${res.headers.get('location')}` : ''}${sc ? ' | set-cookie: sid=<redacted>; HttpOnly; SameSite=Strict' : ''}`,
    `BODY      ${pretty.replace(/\n/g, '\n          ')}`, '',
  ].filter((l) => l !== '').join('\n') + '\n\n';
  writeFileSync(out(`http/${file}`), block, { flag: 'a' });
  return { status: res.status, json: (() => { try { return JSON.parse(text); } catch { return null; } })() };
}
const reset = (f) => writeFileSync(out(`http/${f}`), `Generated ${new Date().toISOString()} by scripts/collect-evidence.js\n\n`);
['J1-browse.txt', 'J2-create.txt', 'J3-update.txt'].forEach(reset);

// J1
await step('J1-browse.txt', 'J1 all menu items', 'GET', '/api/menu');
await step('J1-browse.txt', 'J1 search "kebab"', 'GET', '/api/menu?q=kebab');
await step('J1-browse.txt', 'J1 filter category=drink', 'GET', '/api/menu?category=drink');
await step('J1-browse.txt', 'J1 negative: unknown category', 'GET', '/api/menu?category=dessert');

// J2
const good = { name: 'Ahmed Hassan', phone: '01012345678', fulfilment: 'delivery', address: '12 Pyramids Road, Giza', paymentMethod: 'card', cardNumber: '4242 4242 4242 4242', cardExpiry: '12/34', cardCvv: '123', items: [{ id: 'kebab', quantity: 1 }, { id: 'pepsi', quantity: 2 }] };
const created = await step('J2-create.txt', 'J2 valid order (card, delivery). Note: card number/CVV are NOT in the response', 'POST', '/api/orders', good);
await step('J2-create.txt', 'J2 invalid: bad phone + empty cart + delivery without address', 'POST', '/api/orders', { ...good, phone: '123', items: [], address: '' });
await step('J2-create.txt', 'J2 invalid: tampered price is ignored (client sends price=1, server charges 400)', 'POST', '/api/orders', { name: 'Mona Ali', phone: '01199998888', fulfilment: 'pickup', paymentMethod: 'cash', items: [{ id: 'kebab', quantity: 1, price: 1 }] });
await step('J2-create.txt', 'J2 invalid: card fails Luhn check', 'POST', '/api/orders', { ...good, cardNumber: '4242 4242 4242 4241' });
const id = created.json.order.id;
writeFileSync(out('data/db-after-J2.json'), readFileSync(dataFile, 'utf8'));

// J3
await step('J3-update.txt', 'J3 access rule: staff list without login -> 401', 'GET', '/api/orders');
await step('J3-update.txt', 'J3 access rule: status change without login -> 401', 'PATCH', `/api/orders/${id}/status`, { status: 'preparing' });
await step('J3-update.txt', 'J3 staff login', 'POST', '/api/staff/login', { password: 'evidence-only-password' }, { hideBody: true });
await step('J3-update.txt', 'J3 staff reads orders', 'GET', '/api/orders?status=received');
await step('J3-update.txt', 'J3 business rule: skipping a step (received -> ready) -> 409', 'PATCH', `/api/orders/${id}/status`, { status: 'ready' });
await step('J3-update.txt', 'J3 valid update: received -> preparing', 'PATCH', `/api/orders/${id}/status`, { status: 'preparing' });
await step('J3-update.txt', 'J3 valid update: preparing -> cancelled (card payment becomes refund_pending)', 'PATCH', `/api/orders/${id}/status`, { status: 'cancelled' });
await step('J3-update.txt', 'J3 customer view: needs order number + phone', 'GET', `/api/orders/${id}?phone=01012345678`);
await step('J3-update.txt', 'J3 delete finished order', 'DELETE', `/api/orders/${id}`);
writeFileSync(out('data/db-after-J3.json'), readFileSync(dataFile, 'utf8'));
server.close();

// Test reports
const run = (files, dest) => {
  let txt; try { txt = execSync(`node --test --test-reporter=spec ${files}`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }); }
  catch (e) { txt = (e.stdout ?? '') + (e.stderr ?? ''); }
  writeFileSync(out(dest), `Generated ${new Date().toISOString()}\n\n${txt}`);
  console.log(`${dest}: ${/# fail (\d+)|ℹ fail (\d+)/.exec(txt)?.[0] ?? 'see file'}`);
};
run('test/api.test.js test/restart.test.js test/ui.test.js test/a11y.test.js', 'quality/test-report.txt');
run('test/security.test.js', 'security/security-test-report.txt');
console.log('Evidence written to ./evidence');

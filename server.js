import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? '127.0.0.1';
const dataFile = process.env.DATA_FILE ?? path.join(root, 'data/db.json');

let staffPassword = process.env.STAFF_PASSWORD;
let generated = false;
if (!staffPassword) { staffPassword = crypto.randomBytes(6).toString('hex'); generated = true; }

const { app } = await createApp({ dataFile, staffPassword });
const server = app.listen(port, host, () => {
  const url = `http://${host}:${server.address().port}`; // real port (also correct when PORT=0)
  console.log(`Kebab House running at ${url}`);
  console.log(`Staff dashboard:      ${url}/staff.html`);
  if (generated) console.log(`No STAFF_PASSWORD set, so a temporary one was generated: ${staffPassword}`);
});

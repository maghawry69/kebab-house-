# Kebab House: Online Ordering System

ServiceHub project for **CSE362c / CSE5531, Fall 2026**.
A McDonald's-style ordering site: customers browse a 3-item menu, fill a cart, pay in a checkout window and track their order. Staff log in to move orders through the kitchen. Everything is saved in a JSON database file and survives a restart.

| Menu item | Price |
|---|---|
| Kebab | 400 EGP |
| Shorbet Kawar3 | 350 EGP |
| Pepsi | 30 EGP |

Delivery costs 40 EGP, free for orders of 800 EGP or more. Pickup is free.

## Prerequisites
- Node.js **20 or newer** (tested with Node 22.23.5 and npm 10.9.9)
- No database server needed

## Setup and run
```bash
npm install
STAFF_PASSWORD=choose-a-password npm start        # Windows PowerShell:  $env:STAFF_PASSWORD="choose-a-password"; npm start
```
- Customer site: http://127.0.0.1:3000
- Staff dashboard: http://127.0.0.1:3000/staff.html (log in with your `STAFF_PASSWORD`)
- If you do not set `STAFF_PASSWORD`, a random one is printed in the console. No password is stored in the code.
- Optional demo data: copy `data/db.sample.json` to `data/db.json` before the first start.
- Data lives in `data/db.json` (created automatically, ignored by git). Delete it to reset.

## Tests and evidence
```bash
npm test               # 79 automated tests (API, business rules, security, restart, UI, accessibility)
npm run evidence       # regenerates evidence/ (HTTP transcripts, data snapshots, test reports)
```

## The three user journeys
**J1 Browse.** Customer opens the site → `GET /api/menu` → search "kebab" or pick a category → `GET /api/menu?q=kebab` → cards re-render.

**J2 Create / submit (checkout).** Customer adds items → opens the checkout window → fills name, phone, pickup/delivery, cash/card → browser check → `POST /api/orders` → server validates everything, calculates prices itself, saves customer + order to `data/db.json` → `201` + order number → confirmation shown. Invalid input → `422` with a message next to each wrong field, nothing saved.

**J3 Review / update.** Staff log in (`POST /api/staff/login`) → `GET /api/orders` → press "Start preparing" → `PATCH /api/orders/:id/status` → server checks login and the allowed-steps rule → stored status + history updated → dashboard re-renders. The customer sees the new status under "Track your order".

## Project layout
```
server/        app.js (routes), store.js (JSON database), validate.js, auth.js, server.js
public/        index.html, staff.html, css/styles.css, js/ (api, dom, customer/*, staff/*)
data/          menu.json (menu + prices + delivery rule), db.sample.json (sample data)
test/          automated tests
scripts/       collect-evidence.js
evidence/      http/, data/, quality/, security/, ui/
docs/          API.md, DATA_SCHEMA.md, SECURITY.md, DIAGNOSIS.md, REPORT.md, DEMO_SCRIPT.md, MILESTONES.md
```

## Technology
Front end: HTML + CSS (Flexbox/Grid, mobile-first) + vanilla JavaScript ES modules. Server/API: Node.js + Express. Data: JSON file with atomic writes (a NoSQL-style document store). Prisma/SQL was considered; see `docs/REPORT.md` §3 for why a JSON store was chosen.

## Known limitations
Payment is a **simulated** gateway (it validates the card with the Luhn check and keeps only the brand and last 4 digits). Sessions are held in memory, so staff must log in again after a server restart. Single-restaurant, single-staff-password design. The server listens on localhost only by default (`HOST` can change this).

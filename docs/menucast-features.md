# MenuCast Features (ported 2026-12-04)

MenuCast is based on ScreenTinker (MIT licensed). Original copyright and
licence are preserved in LICENSE. This document describes the MenuCast
modules ported into this fork from the clean-room build
(Ycne/restaurant-tv-saas). **None of this code has been run inside the
fork yet** — the isolated-server trial must prove it before any claim
that it works.

## Modules added (additive files)

| File | What it is |
|---|---|
| `server/db/menucast-schema.sql` | Additive `mc_*` tables: menus, categories, items, item history, subscriptions, activation codes, billing events |
| `server/lib/menucast/ensure-schema.js` | Idempotent schema bootstrap on first use (upstream boot loads only `schema.sql`) |
| `server/lib/menucast/board-renderer.js` | Build A v2 design engine: fixed 1920×1080 / 1080×1920 stage scaled as one piece, floating SVG icons, 6 layouts, 6 themes, promo zone, dual-size pricing. Deterministic, self-contained HTML, no external calls |
| `server/lib/menucast/soft-lock.js` | Soft-lock state machine: ACTIVE → 5-day GRACE (edits locked, TVs play) → PAUSED board → recovery |
| `server/routes/menucast-menu.js` | Menu Catalog API (see routes below) |
| `server/routes/menucast-billing.js` | Activation codes (Option A) + subscription state |
| `frontend/menucast-menu.html` | Owner Menu Catalog page with live stage preview |

## Mount points (the only upstream edits)

- `server/config/api-surface.js`: two JWT-only routers with tenancy:
  - `/api/menucast` → `routes/menucast-menu`
  - `/api/menucast-billing` → `routes/menucast-billing`

## Tenant rule

Every MenuCast route filters by `req.workspaceId` (set by
`resolveTenancy`). A menu/category/item from another workspace answers
**404**. The supplied MenuCast kits omitted this check; that hole was
deliberately not ported.

## Routes

Menu (`/api/menucast`): `GET/POST /menus`, `GET/PATCH /menus/:id`,
`POST /menus/:id/categories`, `PATCH/DELETE /categories/:id`,
`POST /menus/:id/items`, `PATCH/DELETE /items/:id`,
`GET /menus/:id/board` (HTML board; `?theme=&layout=&orientation=&daypart=`),
`GET /menus/:id/version` (tiny no-store poll for cheap sticks).

Billing (`/api/menucast-billing`): `GET /subscription`,
`POST /redeem-code`, platform-admin only: `POST/GET /codes`,
`POST /codes/:id/revoke`, `POST /activate`.

Writes are soft-lock gated: in GRACE/PAUSED, writes answer 402;
reads and board renders keep working so TVs never blank mid-service.

## Billing integration notes

- Codes are sha256-hashed, single-use (atomic conditional UPDATE),
  stack on the later of now/period-end, and are audited in
  `mc_billing_events`. Plain codes are returned once at creation.
- `mc_subscriptions` is the MenuCast source of truth for code/manual
  periods. Upstream billing state lives on `users`/`organizations`
  rows (`middleware/subscription.js`, `billingTable()`), with Stripe
  checkout/portal in `routes/stripe.js`. Reconciling code periods with
  upstream `plan_id`/Stripe fields is an isolated-trial task.
- No webhook handler ships here. The kits' unsigned-webhook design was
  deliberately not ported; upstream Stripe webhooks stay upstream.
- Seller country for live auto-pay is still open (Stripe vs Paddle/Polar).

## What still needs the isolated-server trial to prove

1. Fork boots with the new mounts; `test/api.test.js` partition firewall
   accepts the two new routers.
2. Schema bootstrap creates `mc_*` tables on a real install.
3. Owner flow: create menu → dishes → board renders on a player;
   cross-workspace ids 404.
4. Code flow: admin creates batch → owner redeems → period extends;
   grace locks edits, TVs keep playing; paused board after grace.
5. Cheap-stick behaviour: board first paint, version polling cost,
   offline cache of last board.
6. APK: applicationId, hardcoded server URL, Madison's keystore (Build C).

Until that trial passes, treat every module above as unproven text.

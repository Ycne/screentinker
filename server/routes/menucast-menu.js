'use strict';
/* MenuCast Menu Catalog API (ported 2026-12-04 from the clean-room build).
 *
 * Mounted via config/api-surface.js as a JWT-only router WITH tenancy, so
 * requireAuth + resolveTenancy run first and attach req.workspaceId /
 * req.organizationId / req.isPlatformAdmin (lib/tenancy.js).
 *
 * TENANT RULE (non-negotiable, from our clean-room build): every route
 * filters by the caller's workspace; a menu/category/item from another
 * workspace answers 404, never 403-with-details. (The supplied MenuCast
 * kits omitted this check — deliberately NOT ported.)
 *
 * Writes are soft-lock gated (lib/menucast/soft-lock.js): grace/paused
 * lock edits, reads and board renders keep working.
 *
 * NOTE: not yet run inside this fork (isolated-server trial pending).
 */
const express = require('express');
const router = express.Router();
router.use(require('../lib/backstop-limiter'));
const { db } = require('../db/database');
const { ensureMenuCastSchema } = require('../lib/menucast/ensure-schema');
const { renderBoard, currentDaypart } = require('../lib/menucast/board-renderer');
const { subscriptionState, requireActiveSubscription } = require('../lib/menucast/soft-lock');

ensureMenuCastSchema();

const nowSec = () => Math.floor(Date.now() / 1000);
const clampPct = (v) => Math.max(0, Math.min(100, Number(v) || 50));

function getSub(req) {
  if (!req.organizationId) return null;
  return db.prepare('SELECT * FROM mc_subscriptions WHERE organization_id = ? ORDER BY id DESC LIMIT 1').get(String(req.organizationId)) || null;
}
const writeGate = requireActiveSubscription(getSub);

function ownMenu(req, menuId) {
  if (!req.workspaceId) return null;
  return db.prepare('SELECT * FROM mc_menus WHERE id = ? AND workspace_id = ?').get(Number(menuId), String(req.workspaceId)) || null;
}
function ownCategory(req, categoryId) {
  if (!req.workspaceId) return null;
  return db.prepare('SELECT * FROM mc_categories WHERE id = ? AND workspace_id = ?').get(Number(categoryId), String(req.workspaceId)) || null;
}
function ownItem(req, itemId) {
  if (!req.workspaceId) return null;
  return db.prepare('SELECT * FROM mc_items WHERE id = ? AND workspace_id = ?').get(Number(itemId), String(req.workspaceId)) || null;
}
const notFound = (res) => res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Not found' } });
const bumpVersion = (menuId) => db.prepare('UPDATE mc_menus SET content_version = content_version + 1, updated_at = ? WHERE id = ?').run(nowSec(), menuId);

/* ---- menus ---- */
router.get('/menus', (req, res) => {
  if (!req.workspaceId) return notFound(res);
  res.json({ menus: db.prepare('SELECT * FROM mc_menus WHERE workspace_id = ? ORDER BY id').all(String(req.workspaceId)) });
});

router.post('/menus', writeGate, (req, res) => {
  if (!req.workspaceId) return notFound(res);
  const b = req.body || {};
  const info = db.prepare(`INSERT INTO mc_menus (workspace_id, organization_id, name, theme, layout, orientation, ticker_text,
    promo_title, promo_subtitle, promo_price_cents, promo_media_id, reduced_motion, created_at, updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
    String(req.workspaceId), req.organizationId ? String(req.organizationId) : null,
    String(b.name || 'Menu'), String(b.theme || 'fast-food-dark'), String(b.layout || ''),
    b.orientation === 'portrait' ? 'portrait' : 'landscape', String(b.ticker_text || ''),
    String(b.promo_title || ''), String(b.promo_subtitle || ''),
    b.promo_price_cents == null ? null : Number(b.promo_price_cents),
    b.promo_media_id == null ? null : Number(b.promo_media_id),
    b.reduced_motion ? 1 : 0, nowSec(), nowSec());
  res.status(201).json({ menu: ownMenu(req, info.lastInsertRowid) });
});

router.get('/menus/:id', (req, res) => {
  const menu = ownMenu(req, req.params.id);
  if (!menu) return notFound(res);
  const categories = db.prepare('SELECT * FROM mc_categories WHERE menu_id = ? ORDER BY sort, id').all(menu.id);
  const items = db.prepare('SELECT * FROM mc_items WHERE menu_id = ? ORDER BY sort, id').all(menu.id);
  res.json({ menu, categories, items });
});

router.patch('/menus/:id', writeGate, (req, res) => {
  const menu = ownMenu(req, req.params.id);
  if (!menu) return notFound(res);
  const b = req.body || {};
  const fields = ['name', 'theme', 'layout', 'orientation', 'ticker_text', 'promo_title', 'promo_subtitle'];
  for (const f of fields) if (b[f] !== undefined) menu[f] = String(b[f]);
  if (b.promo_price_cents !== undefined) menu.promo_price_cents = b.promo_price_cents == null ? null : Number(b.promo_price_cents);
  if (b.promo_media_id !== undefined) menu.promo_media_id = b.promo_media_id == null ? null : Number(b.promo_media_id);
  if (b.reduced_motion !== undefined) menu.reduced_motion = b.reduced_motion ? 1 : 0;
  db.prepare(`UPDATE mc_menus SET name=?, theme=?, layout=?, orientation=?, ticker_text=?, promo_title=?, promo_subtitle=?,
    promo_price_cents=?, promo_media_id=?, reduced_motion=?, updated_at=? WHERE id=?`).run(
    menu.name, menu.theme, menu.layout, menu.orientation, menu.ticker_text, menu.promo_title, menu.promo_subtitle,
    menu.promo_price_cents, menu.promo_media_id, menu.reduced_motion, nowSec(), menu.id);
  bumpVersion(menu.id);
  res.json({ menu: ownMenu(req, menu.id) });
});

/* ---- categories ---- */
router.post('/menus/:id/categories', writeGate, (req, res) => {
  const menu = ownMenu(req, req.params.id);
  if (!menu) return notFound(res);
  const b = req.body || {};
  const info = db.prepare('INSERT INTO mc_categories (menu_id, workspace_id, name, sort, created_at) VALUES (?,?,?,?,?)')
    .run(menu.id, String(req.workspaceId), String(b.name || 'Category'), Number(b.sort) || 0, nowSec());
  bumpVersion(menu.id);
  res.status(201).json({ category: ownCategory(req, info.lastInsertRowid) });
});

router.patch('/categories/:id', writeGate, (req, res) => {
  const cat = ownCategory(req, req.params.id);
  if (!cat) return notFound(res);
  const b = req.body || {};
  if (b.name !== undefined) cat.name = String(b.name);
  if (b.sort !== undefined) cat.sort = Number(b.sort) || 0;
  db.prepare('UPDATE mc_categories SET name=?, sort=? WHERE id=?').run(cat.name, cat.sort, cat.id);
  bumpVersion(cat.menu_id);
  res.json({ category: ownCategory(req, cat.id) });
});

router.delete('/categories/:id', writeGate, (req, res) => {
  const cat = ownCategory(req, req.params.id);
  if (!cat) return notFound(res);
  db.prepare('DELETE FROM mc_categories WHERE id = ?').run(cat.id);
  bumpVersion(cat.menu_id);
  res.json({ ok: true });
});

/* ---- items ---- */
router.post('/menus/:id/items', writeGate, (req, res) => {
  const menu = ownMenu(req, req.params.id);
  if (!menu) return notFound(res);
  const b = req.body || {};
  if (b.category_id != null && !ownCategory(req, b.category_id)) return notFound(res);
  const info = db.prepare(`INSERT INTO mc_items (menu_id, workspace_id, category_id, name, description, price_cents,
    price_small_cents, price_large_cents, size_label_small, size_label_large, currency, badges, sold_out, highlight,
    sort, daypart, media_id, focal_x, focal_y, calories, allergens, created_at, updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
    menu.id, String(req.workspaceId), b.category_id == null ? null : Number(b.category_id),
    String(b.name || 'Dish'), String(b.description || ''), Number(b.price_cents) || 0,
    b.price_small_cents == null ? null : Number(b.price_small_cents),
    b.price_large_cents == null ? null : Number(b.price_large_cents),
    String(b.size_label_small || 'S'), String(b.size_label_large || 'L'),
    String(b.currency || 'USD'), JSON.stringify(Array.isArray(b.badges) ? b.badges.map(String).slice(0, 5) : []),
    b.sold_out ? 1 : 0, b.highlight ? 1 : 0, Number(b.sort) || 0, String(b.daypart || 'all'),
    b.media_id == null ? null : Number(b.media_id), clampPct(b.focal_x), clampPct(b.focal_y),
    b.calories == null ? null : Number(b.calories), String(b.allergens || ''), nowSec(), nowSec());
  bumpVersion(menu.id);
  res.status(201).json({ item: ownItem(req, info.lastInsertRowid) });
});

router.patch('/items/:id', writeGate, (req, res) => {
  const item = ownItem(req, req.params.id);
  if (!item) return notFound(res);
  const b = req.body || {};
  const before = { ...item };
  const strFields = ['name', 'description', 'size_label_small', 'size_label_large', 'currency', 'daypart', 'allergens'];
  for (const f of strFields) if (b[f] !== undefined) item[f] = String(b[f]);
  const numFields = ['price_cents', 'sort'];
  for (const f of numFields) if (b[f] !== undefined) item[f] = Number(b[f]) || 0;
  for (const f of ['price_small_cents', 'price_large_cents', 'media_id', 'calories']) {
    if (b[f] !== undefined) item[f] = b[f] == null ? null : Number(b[f]);
  }
  if (b.category_id !== undefined) {
    if (b.category_id != null && !ownCategory(req, b.category_id)) return notFound(res);
    item.category_id = b.category_id == null ? null : Number(b.category_id);
  }
  if (b.badges !== undefined) item.badges = JSON.stringify(Array.isArray(b.badges) ? b.badges.map(String).slice(0, 5) : []);
  if (b.sold_out !== undefined) item.sold_out = b.sold_out ? 1 : 0;
  if (b.highlight !== undefined) item.highlight = b.highlight ? 1 : 0;
  if (b.focal_x !== undefined) item.focal_x = clampPct(b.focal_x);
  if (b.focal_y !== undefined) item.focal_y = clampPct(b.focal_y);
  db.prepare(`UPDATE mc_items SET category_id=?, name=?, description=?, price_cents=?, price_small_cents=?, price_large_cents=?,
    size_label_small=?, size_label_large=?, currency=?, badges=?, sold_out=?, highlight=?, sort=?, daypart=?, media_id=?,
    focal_x=?, focal_y=?, calories=?, allergens=?, updated_at=? WHERE id=?`).run(
    item.category_id, item.name, item.description, item.price_cents, item.price_small_cents, item.price_large_cents,
    item.size_label_small, item.size_label_large, item.currency, item.badges, item.sold_out, item.highlight,
    item.sort, item.daypart, item.media_id, item.focal_x, item.focal_y, item.calories, item.allergens, nowSec(), item.id);
  for (const f of ['name', 'price_cents', 'sold_out']) {
    if (String(before[f]) !== String(item[f])) {
      db.prepare('INSERT INTO mc_item_history (item_id, user_id, field, old_value, new_value, created_at) VALUES (?,?,?,?,?,?)')
        .run(item.id, req.user ? String(req.user.id) : null, f, String(before[f]), String(item[f]), nowSec());
    }
  }
  bumpVersion(item.menu_id);
  res.json({ item: ownItem(req, item.id) });
});

router.delete('/items/:id', writeGate, (req, res) => {
  const item = ownItem(req, req.params.id);
  if (!item) return notFound(res);
  db.prepare('DELETE FROM mc_items WHERE id = ?').run(item.id);
  bumpVersion(item.menu_id);
  res.json({ ok: true });
});

/* ---- board render (TV + owner preview share this) ---- */
router.get('/menus/:id/board', (req, res) => {
  const menu = ownMenu(req, req.params.id);
  if (!menu) return notFound(res);
  const { state } = subscriptionState(getSub(req));
  const categories = db.prepare('SELECT * FROM mc_categories WHERE menu_id = ? ORDER BY sort, id').all(menu.id);
  const items = db.prepare('SELECT * FROM mc_items WHERE menu_id = ? ORDER BY sort, id').all(menu.id);
  const workspace = { name: menu.name, currency: 'USD', locale: 'en-US', content_version: menu.content_version };
  const out = renderBoard({
    workspace, categories, items,
    themeId: req.query.theme || menu.theme,
    layout: req.query.layout || menu.layout || undefined,
    orientation: req.query.orientation || menu.orientation,
    daypart: req.query.daypart || currentDaypart(new Date().getHours()),
    paused: state === 'paused',
    reducedMotion: !!menu.reduced_motion,
    tickerText: menu.ticker_text,
    promo: menu.promo_title ? { title: menu.promo_title, subtitle: menu.promo_subtitle, price_cents: menu.promo_price_cents, media_id: menu.promo_media_id } : null,
    mediaById: {},
  });
  res.set('X-MenuCast-Content-Version', String(menu.content_version));
  res.set('X-MenuCast-Board-Hash', out.hash);
  res.type('html').send(out.html);
});

/* Lightweight version poll for cheap sticks (idea adopted from the kits;
 * tenant-checked here, unlike the kit's public-by-id version route). */
router.get('/menus/:id/version', (req, res) => {
  const menu = ownMenu(req, req.params.id);
  if (!menu) return notFound(res);
  res.set('Cache-Control', 'no-store');
  res.json({ v: menu.content_version });
});

module.exports = router;

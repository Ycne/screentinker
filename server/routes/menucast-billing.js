'use strict';
/* MenuCast billing: activation codes (Option A) + soft-lock state
 * (ported 2026-12-04 from the clean-room build, src/app.js).
 *
 * Madison's worldwide billing model:
 *   Option A — Madison gives the restaurant a code (no gateway needed).
 *   Option B — automatic pay (upstream Stripe routes; seller-country
 *              decision still open). Codes and auto-pay write the same
 *              MenuCast subscription record (mc_subscriptions).
 *
 * Codes are stored HASHED (sha256 of the normalised code), single-use,
 * redeemed atomically (conditional UPDATE ... WHERE redeemed_at IS NULL),
 * extend current_period_end by stacking on the later of now/period end,
 * and every action is audited in mc_billing_events.
 *
 * Deliberately NOT ported from the supplied kits: unsigned webhooks.
 * No webhook handler ships here; upstream Stripe webhooks stay upstream.
 *
 * Mounted via config/api-surface.js as JWT-only WITH tenancy.
 * Code creation/revocation requires platform admin (req.isPlatformAdmin).
 *
 * NOTE: not yet run inside this fork (isolated-server trial pending).
 */
const express = require('express');
const router = express.Router();
router.use(require('../lib/backstop-limiter'));
const crypto = require('node:crypto');
const { db } = require('../db/database');
const { ensureMenuCastSchema } = require('../lib/menucast/ensure-schema');
const { subscriptionState, DAY } = require('../lib/menucast/soft-lock');

ensureMenuCastSchema();

const nowSec = () => Math.floor(Date.now() / 1000);
const normalizeCode = (c) => String(c || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const newPlainCode = () => {
  const raw = crypto.randomBytes(9).toString('base64').replace(/[^A-Za-z0-9]/g, '').slice(0, 12).toUpperCase();
  return raw.replace(/(.{4})(.{4})(.{4})/, '$1-$2-$3');
};

function logBilling(orgId, event, actor, details) {
  db.prepare('INSERT INTO mc_billing_events (organization_id, event, actor, details, created_at) VALUES (?,?,?,?,?)')
    .run(orgId ? String(orgId) : null, event, actor ? String(actor) : null, JSON.stringify(details || {}), nowSec());
}
function getSub(orgId) {
  if (!orgId) return null;
  return db.prepare('SELECT * FROM mc_subscriptions WHERE organization_id = ? ORDER BY id DESC LIMIT 1').get(String(orgId)) || null;
}
function extendSubscription(orgId, { planTier, screensLimit, durationDays, source }) {
  const now = nowSec();
  const sub = getSub(orgId);
  const base = sub ? Math.max(now, sub.current_period_end) : now;
  const end = base + durationDays * DAY;
  if (sub) {
    db.prepare('UPDATE mc_subscriptions SET plan_tier=?, current_period_end=?, status=?, source=?, screens_limit=?, grace_ends_at=NULL, updated_at=? WHERE id=?')
      .run(planTier, end, 'active', source, screensLimit, now, sub.id);
    return getSub(orgId);
  }
  db.prepare(`INSERT INTO mc_subscriptions (organization_id, plan_tier, interval_name, current_period_start, current_period_end,
    status, source, screens_limit, grace_ends_at, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,NULL,?,?)`)
    .run(String(orgId), planTier, 'code', now, end, 'active', source, screensLimit, now, now);
  return getSub(orgId);
}
const requirePlatformAdmin = (req, res, next) =>
  (req.isPlatformAdmin ? next() : res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Platform admin only' } }));

/* Current subscription + soft-lock state for the caller's organization. */
router.get('/subscription', (req, res) => {
  const sub = getSub(req.organizationId);
  const { state, graceEnds } = subscriptionState(sub);
  res.json({ subscription: sub, state, grace_ends_at: graceEnds || null });
});

/* Redeem an activation code (Option A). */
router.post('/redeem-code', (req, res) => {
  const orgId = req.organizationId;
  if (!orgId) return res.status(400).json({ error: { code: 'NO_ORG', message: 'Choose a workspace first' } });
  const hash = sha256(normalizeCode((req.body || {}).code));
  const code = db.prepare('SELECT * FROM mc_activation_codes WHERE code_hash = ?').get(hash);
  const now = nowSec();
  if (!code || code.redeemed_at || code.revoked_at || (code.redeem_by && code.redeem_by < now) ||
      (code.org_lock && String(code.org_lock) !== String(orgId))) {
    return res.status(400).json({ error: { code: 'INVALID_CODE', message: 'Code invalid' } });
  }
  // Atomic single-use claim: only one concurrent redeem can win.
  const claimed = db.prepare('UPDATE mc_activation_codes SET redeemed_by=?, redeemed_at=? WHERE id=? AND redeemed_at IS NULL AND revoked_at IS NULL')
    .run(req.user ? String(req.user.id) : null, now, code.id);
  if (claimed.changes !== 1) return res.status(400).json({ error: { code: 'INVALID_CODE', message: 'Code invalid' } });
  const sub = extendSubscription(orgId, {
    planTier: code.plan_tier, screensLimit: code.screens_limit, durationDays: code.duration_days, source: 'code',
  });
  logBilling(orgId, 'code_redeemed', req.user && req.user.id, { code_id: code.id, duration_days: code.duration_days });
  res.json({ subscription: sub, state: 'active' });
});

/* Platform admin: create a batch of codes. Plain codes are returned ONCE. */
router.post('/codes', requirePlatformAdmin, (req, res) => {
  const b = req.body || {};
  const count = Math.max(1, Math.min(200, Number(b.count) || 1));
  const batchId = 'batch_' + crypto.randomBytes(6).toString('hex');
  const plains = [];
  const insert = db.prepare(`INSERT INTO mc_activation_codes (code_hash, plan_tier, screens_limit, duration_days, redeem_by,
    org_lock, batch_id, created_by, note, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)`);
  for (let i = 0; i < count; i++) {
    const plain = newPlainCode();
    insert.run(sha256(normalizeCode(plain)), String(b.plan_tier || 'starter'), Number(b.screens_limit) || 2,
      Number(b.duration_days) || 90, b.redeem_by == null ? null : Number(b.redeem_by),
      b.org_lock == null ? null : String(b.org_lock), batchId,
      req.user ? String(req.user.id) : null, String(b.note || ''), nowSec());
    plains.push(plain);
  }
  logBilling(b.org_lock || null, 'codes_created', req.user && req.user.id, { batch_id: batchId, count });
  res.status(201).json({ batch_id: batchId, codes: plains });
});

/* Platform admin: list codes (hashes never leave the server). */
router.get('/codes', requirePlatformAdmin, (req, res) => {
  const rows = db.prepare(`SELECT id, plan_tier, screens_limit, duration_days, redeem_by, org_lock, batch_id,
    created_by, redeemed_by, redeemed_at, revoked_at, note, created_at FROM mc_activation_codes ORDER BY id DESC LIMIT 500`).all();
  res.json({ codes: rows });
});

/* Platform admin: revoke an unredeemed code. */
router.post('/codes/:id/revoke', requirePlatformAdmin, (req, res) => {
  const info = db.prepare('UPDATE mc_activation_codes SET revoked_at=? WHERE id=? AND redeemed_at IS NULL AND revoked_at IS NULL')
    .run(nowSec(), Number(req.params.id));
  if (info.changes !== 1) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Code not found or already used' } });
  logBilling(null, 'code_revoked', req.user && req.user.id, { code_id: Number(req.params.id) });
  res.json({ ok: true });
});

/* Platform admin: manual activation (cash/bank transfer received). */
router.post('/activate', requirePlatformAdmin, (req, res) => {
  const b = req.body || {};
  if (!b.organization_id) return res.status(400).json({ error: { code: 'NO_ORG', message: 'organization_id required' } });
  const sub = extendSubscription(String(b.organization_id), {
    planTier: String(b.plan_tier || 'starter'),
    screensLimit: Number(b.screens_limit) || 2,
    durationDays: Number(b.duration_days) || 90,
    source: 'manual',
  });
  logBilling(b.organization_id, 'manual_activate', req.user && req.user.id, { duration_days: Number(b.duration_days) || 90, note: String(b.note || '') });
  res.json({ subscription: sub, state: 'active' });
});

module.exports = router;

'use strict';
/* MenuCast soft-lock state machine (ported 2026-12-04 from the clean-room
 * build, src/app.js subscriptionState).
 *
 * Madison's locked policy:
 *   ACTIVE  — within paid period: edits allowed, TVs play.
 *   GRACE   — 5 days after period end: edits LOCKED, TVs keep playing.
 *   PAUSED  — after grace: TVs show the polite paused board (never blank).
 * Recovery: redeeming a code or a successful payment returns to ACTIVE.
 *
 * Pure functions over an mc_subscriptions row + epoch-seconds clock,
 * so the same logic can be unit-tested without the fork running.
 * NOTE: not yet run inside this fork (isolated-server trial pending).
 */

const GRACE_DAYS = 5;
const DAY = 86400;

function subscriptionState(sub, nowSec = Math.floor(Date.now() / 1000)) {
  if (!sub) return { state: 'none', sub: null, graceEnds: null };
  if (nowSec <= sub.current_period_end) return { state: 'active', sub, graceEnds: null };
  const graceEnds = sub.grace_ends_at || (sub.current_period_end + GRACE_DAYS * DAY);
  if (nowSec <= graceEnds) return { state: 'grace', sub, graceEnds };
  return { state: 'paused', sub, graceEnds };
}

/* Express middleware factory: block writes unless ACTIVE.
 * Reads (board render, menu GET) stay allowed in grace/paused so TVs
 * keep playing and owners can see their data; only edits lock. */
function requireActiveSubscription(getSub) {
  return (req, res, next) => {
    if (req.method === 'GET' || req.method === 'HEAD') return next();
    const { state } = subscriptionState(getSub(req));
    if (state === 'active') return next();
    return res.status(402).json({
      error: {
        code: 'SUBSCRIPTION_' + state.toUpperCase(),
        message: state === 'grace'
          ? 'Subscription in grace period: edits are locked, TVs keep playing. Redeem a code or pay to unlock editing.'
          : 'Subscription paused: redeem a code or pay to resume.',
      },
    });
  };
}

module.exports = { GRACE_DAYS, DAY, subscriptionState, requireActiveSubscription };

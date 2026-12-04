-- MenuCast additive schema (ported 2026-12-04 from the clean-room build).
-- Applied idempotently by server/lib/menucast/ensure-schema.js on first use.
-- workspace_id / organization_id are TEXT to match the fork's tenancy ids
-- (lib/tenancy.js: req.workspaceId / req.organizationId are strings).
-- Timestamps are INTEGER epoch seconds, matching upstream billing columns.

CREATE TABLE IF NOT EXISTS mc_menus (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  workspace_id TEXT NOT NULL,
  organization_id TEXT,
  name TEXT NOT NULL DEFAULT 'Menu',
  theme TEXT NOT NULL DEFAULT 'fast-food-dark',
  layout TEXT NOT NULL DEFAULT '',
  orientation TEXT NOT NULL DEFAULT 'landscape',
  ticker_text TEXT NOT NULL DEFAULT '',
  promo_title TEXT NOT NULL DEFAULT '',
  promo_subtitle TEXT NOT NULL DEFAULT '',
  promo_price_cents INTEGER,
  promo_media_id INTEGER,
  reduced_motion INTEGER NOT NULL DEFAULT 0,
  content_version INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS mc_categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  menu_id INTEGER NOT NULL REFERENCES mc_menus(id),
  workspace_id TEXT NOT NULL,
  name TEXT NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS mc_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  menu_id INTEGER NOT NULL REFERENCES mc_menus(id),
  workspace_id TEXT NOT NULL,
  category_id INTEGER,
  name TEXT NOT NULL,
  description TEXT DEFAULT '',
  price_cents INTEGER NOT NULL DEFAULT 0,
  price_small_cents INTEGER,
  price_large_cents INTEGER,
  size_label_small TEXT NOT NULL DEFAULT 'S',
  size_label_large TEXT NOT NULL DEFAULT 'L',
  currency TEXT DEFAULT 'USD',
  badges TEXT DEFAULT '[]',
  sold_out INTEGER NOT NULL DEFAULT 0,
  highlight INTEGER NOT NULL DEFAULT 0,
  sort INTEGER NOT NULL DEFAULT 0,
  daypart TEXT DEFAULT 'all',
  media_id INTEGER,
  focal_x INTEGER NOT NULL DEFAULT 50,
  focal_y INTEGER NOT NULL DEFAULT 50,
  calories INTEGER,
  allergens TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS mc_item_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  item_id INTEGER NOT NULL,
  user_id TEXT,
  field TEXT,
  old_value TEXT,
  new_value TEXT,
  created_at INTEGER NOT NULL
);

-- MenuCast subscription record (Option A codes + manual activation).
-- Integration note: upstream billing state lives on users/organizations rows
-- (middleware/subscription.js billingTable()). This table is the MenuCast
-- source of truth for code-based periods; reconciling it with upstream
-- plan_id/stripe fields is an isolated-trial task (see docs/menucast-features.md).
CREATE TABLE IF NOT EXISTS mc_subscriptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  organization_id TEXT NOT NULL,
  plan_tier TEXT NOT NULL DEFAULT 'trial',
  interval_name TEXT NOT NULL DEFAULT 'trial',
  current_period_start INTEGER NOT NULL,
  current_period_end INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  source TEXT NOT NULL DEFAULT 'trial',
  screens_limit INTEGER NOT NULL DEFAULT 1,
  grace_ends_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS mc_activation_codes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code_hash TEXT UNIQUE NOT NULL,
  plan_tier TEXT NOT NULL,
  screens_limit INTEGER NOT NULL,
  duration_days INTEGER NOT NULL,
  redeem_by INTEGER,
  org_lock TEXT,
  batch_id TEXT,
  created_by TEXT,
  redeemed_by TEXT,
  redeemed_at INTEGER,
  revoked_at INTEGER,
  note TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS mc_billing_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  organization_id TEXT,
  event TEXT NOT NULL,
  actor TEXT,
  details TEXT,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_mc_items_menu ON mc_items(menu_id, category_id, sort);
CREATE INDEX IF NOT EXISTS idx_mc_categories_menu ON mc_categories(menu_id, sort);
CREATE INDEX IF NOT EXISTS idx_mc_subs_org ON mc_subscriptions(organization_id);

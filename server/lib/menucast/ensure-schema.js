'use strict';
/* MenuCast schema bootstrap (ported 2026-12-04).
 * Upstream loads only server/db/schema.sql at boot (db/database.js).
 * To keep upstream edits minimal, MenuCast tables are created idempotently
 * here on first use by the MenuCast routers. CREATE TABLE IF NOT EXISTS
 * only — never alters upstream tables.
 * NOTE: not yet run inside this fork (isolated-server trial pending).
 */
const fs = require('fs');
const path = require('path');
const { db } = require('../../db/database');

let applied = false;
function ensureMenuCastSchema() {
  if (applied) return;
  const sql = fs.readFileSync(path.join(__dirname, '..', '..', 'db', 'menucast-schema.sql'), 'utf8');
  db.exec(sql);
  applied = true;
}

module.exports = { ensureMenuCastSchema };

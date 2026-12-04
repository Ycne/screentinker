'use strict';
const crypto = require('node:crypto');

/* MenuCast board renderer — ported 2026-12-04 from the clean-room
 * Build A v2 Design Engine (Ycne/restaurant-tv-saas, src/themes.js).
 * Floating-icons design language + modern view design + rich detail,
 * implemented as small composable server-side components (Vue-style model,
 * zero framework weight on TVs). Fixed TV stage scaled as ONE piece.
 * Deterministic: same inputs -> same HTML -> same hash.
 * Cheap-stick safe: SVG + transform/opacity only, solid fallbacks for glass.
 * No external calls: boards are self-contained HTML.
 * NOTE: ported as text; not yet run inside this fork (isolated-server trial pending).
 */

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

const STAGES = {
  landscape: { width: 1920, height: 1080 },
  portrait: { width: 1080, height: 1920 },
};

const LAYOUTS = ['hero-list', 'columns', 'split-video', 'grid-cards', 'ticker', 'portrait-stack'];

/* Theme packs as design systems. Font pairs are strong system stacks
 * (display + text) — no woff2 files are bundled in this codebase and boards
 * must never call external font CDNs, so stacks are documented honestly. */
const THEMES = {
  'fast-food-dark': {
    name: 'Fast Food Dark', bg: '#111111', fg: '#ffffff', accent: '#ffb300', card: '#1d1d1d', sub: '#cfcfcf', glass: 'rgba(29,29,29,.82)',
    displayFont: '"Arial Black", "Helvetica Neue", Arial, sans-serif', bodyFont: '"Helvetica Neue", Arial, Helvetica, sans-serif',
    fontNote: 'Display: Arial Black stack · Text: Helvetica Neue stack (system, no external calls)',
    layout: 'hero-list', cardRadius: '24px', cardBorder: '1px solid rgba(255,179,0,.22)', cardShadow: '0 24px 60px rgba(0,0,0,.55)',
    badgeBg: '#ffb300', badgeFg: '#111111', motif: 'dots',
    background: 'radial-gradient(1400px 800px at 82% -12%, #3a2400 0%, #111111 58%)',
    heroGradient: 'linear-gradient(135deg,#3a2200,#ffb300)', motion: 'crossfade',
  },
  'cafe-warm': {
    name: 'Cafe Warm', bg: '#f7efe3', fg: '#3b2a1a', accent: '#b06a2c', card: '#fffaf2', sub: '#7a5c40', glass: 'rgba(255,250,242,.86)',
    displayFont: 'Georgia, "Playfair Display", "Times New Roman", serif', bodyFont: 'Georgia, "Times New Roman", serif',
    fontNote: 'Display: Georgia serif stack · Text: Georgia stack (system, no external calls)',
    layout: 'columns', cardRadius: '18px', cardBorder: '1px solid rgba(176,106,44,.25)', cardShadow: '0 18px 44px rgba(90,60,20,.16)',
    badgeBg: '#b06a2c', badgeFg: '#fffaf2', motif: 'lines',
    background: 'linear-gradient(180deg,#fbf4e8 0%, #f7efe3 58%, #efdfc6 100%)',
    heroGradient: 'linear-gradient(135deg,#e8d5b5,#b06a2c)', motion: 'crossfade',
  },
  'pizzeria-bold': {
    name: 'Pizzeria Bold', bg: '#1a0505', fg: '#fff3e6', accent: '#ff5a3c', card: '#2a0a08', sub: '#e8c9b8', glass: 'rgba(42,10,8,.84)',
    displayFont: '"Arial Black", "Helvetica Neue", Arial, sans-serif', bodyFont: '"Helvetica Neue", Arial, Helvetica, sans-serif',
    fontNote: 'Display: Arial Black stack · Text: Helvetica Neue stack (system, no external calls)',
    layout: 'columns', cardRadius: '22px', cardBorder: '1px solid rgba(255,90,60,.28)', cardShadow: '0 24px 58px rgba(0,0,0,.55)',
    badgeBg: '#ff5a3c', badgeFg: '#1a0505', motif: 'checks',
    background: 'radial-gradient(1300px 760px at 12% -12%, #4a0d05 0%, #1a0505 58%)',
    heroGradient: 'linear-gradient(135deg,#4a0d05,#ff5a3c)', motion: 'slide',
  },
  'split-video-price': {
    name: 'Split Video + Price List', bg: '#0d1526', fg: '#ffffff', accent: '#35c4ff', card: '#16223d', sub: '#b9cbe8', glass: 'rgba(22,34,61,.84)',
    displayFont: '"Arial Black", "Helvetica Neue", Arial, sans-serif', bodyFont: '"Helvetica Neue", Arial, Helvetica, sans-serif',
    fontNote: 'Display: Arial Black stack · Text: Helvetica Neue stack (system, no external calls)',
    layout: 'split-video', cardRadius: '22px', cardBorder: '1px solid rgba(53,196,255,.26)', cardShadow: '0 24px 58px rgba(0,0,0,.5)',
    badgeBg: '#35c4ff', badgeFg: '#0d1526', motif: 'grid',
    background: 'linear-gradient(120deg,#0d1526 0%, #13264a 55%, #0d1526 100%)',
    heroGradient: 'linear-gradient(135deg,#0b2a45,#35c4ff)', motion: 'crossfade',
  },
  'bakery-light': {
    name: 'Bakery Light', bg: '#fff8ee', fg: '#4a3421', accent: '#d98a3d', card: '#ffffff', sub: '#8a6a4d', glass: 'rgba(255,255,255,.88)',
    displayFont: 'Georgia, "Playfair Display", "Times New Roman", serif', bodyFont: '"Helvetica Neue", Arial, Helvetica, sans-serif',
    fontNote: 'Display: Georgia serif stack · Text: Helvetica Neue stack (system, no external calls)',
    layout: 'grid-cards', cardRadius: '28px', cardBorder: '1px solid rgba(217,138,61,.3)', cardShadow: '0 20px 48px rgba(120,80,30,.16)',
    badgeBg: '#d98a3d', badgeFg: '#ffffff', motif: 'dots',
    background: 'linear-gradient(180deg,#fffdf8 0%, #fff8ee 55%, #f9e8cf 100%)',
    heroGradient: 'linear-gradient(135deg,#f6ddba,#d98a3d)', motion: 'crossfade',
  },
  'sushi-minimal': {
    name: 'Sushi Minimal', bg: '#f4f4f2', fg: '#1c1c1c', accent: '#c73e2e', card: '#ffffff', sub: '#6f6f6a', glass: 'rgba(255,255,255,.9)',
    displayFont: '"Helvetica Neue", Arial, Helvetica, sans-serif', bodyFont: '"Helvetica Neue", Arial, Helvetica, sans-serif',
    fontNote: 'Display: Helvetica Neue stack · Text: Helvetica Neue stack (system, no external calls)',
    layout: 'grid-cards', cardRadius: '14px', cardBorder: '1px solid rgba(199,62,46,.22)', cardShadow: '0 14px 36px rgba(28,28,28,.10)',
    badgeBg: '#c73e2e', badgeFg: '#ffffff', motif: 'lines',
    background: 'linear-gradient(180deg,#fafaf8 0%, #f4f4f2 60%, #ececea 100%)',
    heroGradient: 'linear-gradient(135deg,#e8e8e2,#c73e2e)', motion: 'crossfade',
  },
};

/* ---- Contrast helpers (unchanged from v1) ---- */
function hexToRgb(hex) {
  const m = String(hex || '').trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!m) return null;
  let h = m[1];
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16) };
}
function relativeLuminance(hex) {
  const rgb = hexToRgb(hex);
  if (!rgb) return 0;
  const lin = (v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); };
  return 0.2126 * lin(rgb.r) + 0.7152 * lin(rgb.g) + 0.0722 * lin(rgb.b);
}
function contrastRatio(fg, bg) {
  const l1 = relativeLuminance(fg); const l2 = relativeLuminance(bg);
  const hi = Math.max(l1, l2); const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}
function checkContrast(fg, bg, min = 4.5) {
  const ratio = contrastRatio(fg, bg);
  return { ratio: Math.round(ratio * 100) / 100, safe: ratio >= min, min };
}
function themeContrastReport(themeId) {
  const t = THEMES[themeId] || THEMES['fast-food-dark'];
  return {
    theme: themeId,
    textOnBg: checkContrast(t.fg, t.bg),
    subOnBg: checkContrast(t.sub, t.bg, 3),
    accentOnBg: checkContrast(t.accent, t.bg, 3),
    badge: checkContrast(t.badgeFg, t.badgeBg, 3),
    textOnCard: checkContrast(t.fg, t.card),
  };
}

/* ---- Typography ---- */
const TYPE = { venue: 110, category: 72, dish: 48, price: 52, desc: 36, badge: 26 };
function autoFitSize(name, base = TYPE.dish) {
  const len = String(name || '').length;
  if (len <= 18) return base;
  if (len <= 26) return Math.max(36, base - 4);
  if (len <= 34) return Math.max(36, base - 8);
  return 36;
}
function formatPrice(cents, currency = 'USD', locale = 'en-US') {
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency }).format((cents || 0) / 100);
  } catch {
    return `${currency} ${((cents || 0) / 100).toFixed(2)}`;
  }
}
function currentDaypart(hour) {
  if (hour < 11) return 'breakfast';
  if (hour < 17) return 'lunch';
  return 'evening';
}
function safeBadges(v) {
  if (Array.isArray(v)) return v.map(String).slice(0, 5);
  try { const p = JSON.parse(v || '[]'); return Array.isArray(p) ? p.map(String).slice(0, 5) : []; } catch { return []; }
}

/* ---- Floating icon system (Rework 0): inline SVG, currentColor ---- */
const ICON_PATHS = {
  flame: 'M12 2c1 4-3 5.5-3 9a3 3 0 0 0 6 0c0-1-.5-2-.5-2s3.5 2 3.5 6a6 6 0 1 1-12 0C6 9 11 6 12 2z',
  star: 'M12 2l2.9 6.6 7.1.7-5.3 4.8 1.5 7-6.2-3.6-6.2 3.6 1.5-7L2 9.3l7.1-.7z',
  leaf: 'M5 19C5 10 11 4 20 4c0 9-5 15-13 15M5 19c3-6 7-9 11-11',
  chef: 'M7 13a4.5 4.5 0 1 1 .9-8.9A5.5 5.5 0 0 1 12 2a5.5 5.5 0 0 1 4.1 2.1A4.5 4.5 0 1 1 17 13v7H7z M7 17h10',
  tag: 'M3 3h8l10 10-8 8L3 11z M7.5 7.5h.01',
  clock: 'M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18z M12 7v5l3 2',
  cup: 'M5 8h11v6a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5z M16 9h2a3 3 0 0 1 0 6h-2 M8 2v3 M12 2v3',
  pizza: 'M12 21L3 5a13 13 0 0 1 18 0z M8.5 10h.01 M13 12h.01 M11 15h.01',
  burger: 'M4 9a8 8 0 0 1 16 0z M3 13h18 M4 17a8 4 0 0 0 16 0z',
  sushi: 'M4 15a8 5 0 0 1 16 0z M7 11h10 M9 8h6',
  dessert: 'M5 21h14 M6 21l6-11 6 11 M12 10a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
  drink: 'M6 3h12l-1.5 18h-9z M7 10h10 M12 3l3-2',
  sparkle: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z',
  check: 'M4 12.5l5 5L20 6.5',
};
function icon(name, size = 30) {
  const d = ICON_PATHS[name] || ICON_PATHS.sparkle;
  const fill = ['flame', 'star'].includes(name) ? 'currentColor' : 'none';
  return `<svg class="icon icon-${name}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="${fill}" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
}
const BADGE_ICONS = [
  [/spicy|hot|chilli|chili/i, 'flame'],
  [/best|seller|popular|top/i, 'star'],
  [/vegan|veggie|healthy|fresh/i, 'leaf'],
  [/chef|signature|special/i, 'chef'],
  [/new|limited/i, 'sparkle'],
  [/promo|deal|offer|sale/i, 'tag'],
];
function badgeIcon(label) {
  for (const [re, name] of BADGE_ICONS) if (re.test(String(label))) return name;
  return 'tag';
}
function categoryIcon(name) {
  const n = String(name || '').toLowerCase();
  if (/pizza/.test(n)) return 'pizza';
  if (/burger|sandwich/.test(n)) return 'burger';
  if (/sushi|seafood|fish/.test(n)) return 'sushi';
  if (/dessert|cake|sweet|bakery|pastry/.test(n)) return 'dessert';
  if (/coffee|tea|cafe/.test(n)) return 'cup';
  if (/drink|juice|soda|beverage/.test(n)) return 'drink';
  if (/salad|healthy|vegan/.test(n)) return 'leaf';
  return 'chef';
}

/* ---- Components (Vue-style, server-side, props-like inputs) ---- */
function FloatingBadge({ label, iconName, kind = 'badge', delay = 0 }) {
  return `<span class="float-chip ${kind}" style="animation-delay:${delay}s">${icon(iconName, 26)}<span>${escapeHtml(label)}</span></span>`;
}
function PriceChip({ item, workspace }) {
  const cur = item.currency || workspace.currency || 'USD';
  const loc = workspace.locale || 'en-US';
  return `<div class="float-chip price-chip">${icon('tag', 28)}<span>${escapeHtml(formatPrice(item.price_cents, cur, loc))}</span></div>`;
}
function priceHtml(item, workspace) {
  const cur = item.currency || workspace.currency || 'USD';
  const loc = workspace.locale || 'en-US';
  const hasSmall = item.price_small_cents !== null && item.price_small_cents !== undefined;
  const hasLarge = item.price_large_cents !== null && item.price_large_cents !== undefined;
  if (hasSmall || hasLarge) {
    const sLabel = escapeHtml(item.size_label_small || 'S');
    const lLabel = escapeHtml(item.size_label_large || 'L');
    const parts = [];
    if (hasSmall) parts.push(`<span class="size-price"><span class="size-label">${sLabel}</span> ${escapeHtml(formatPrice(item.price_small_cents, cur, loc))}</span>`);
    if (hasLarge) parts.push(`<span class="size-price"><span class="size-label">${lLabel}</span> ${escapeHtml(formatPrice(item.price_large_cents, cur, loc))}</span>`);
    return `<div class="price dual">${parts.join('')}</div>`;
  }
  return `<div class="price">${escapeHtml(formatPrice(item.price_cents, cur, loc))}</div>`;
}
function badgesHtml(item) {
  const out = [];
  safeBadges(item.badges).forEach((b, i) => out.push(FloatingBadge({ label: b, iconName: badgeIcon(b), delay: (i * 0.7).toFixed(1) })));
  if (item.sold_out) out.push('<span class="sold pulse-once">Sold Out</span>');
  return out.join(' ');
}
function metaHtml(item) {
  const bits = [];
  if (item.calories) bits.push(`<span class="meta">${icon('flame', 22)} ${escapeHtml(item.calories)} kcal</span>`);
  if (item.allergens) bits.push(`<span class="meta">${icon('leaf', 22)} ${escapeHtml(item.allergens)}</span>`);
  return bits.length ? `<div class="meta-row">${bits.join('')}</div>` : '';
}

/* ---- Media: focal point, scrims, designed placeholder art per theme ---- */
function mediaFor(item, mediaById) {
  if (!item || !item.media_id || !mediaById) return null;
  const m = mediaById[item.media_id] || mediaById[String(item.media_id)];
  if (!m || m.status !== 'ready') return null;
  return m;
}
function focalStyle(item) {
  const x = Math.min(100, Math.max(0, Number(item.focal_x ?? 50)));
  const y = Math.min(100, Math.max(0, Number(item.focal_y ?? 50)));
  return `object-position:${x}% ${y}%`;
}
function mediaHtml(item, mediaById, theme, cls) {
  const m = mediaFor(item, mediaById);
  const style = focalStyle(item || {});
  if (m && m.kind === 'video') {
    return `<video class="${cls}" style="${style}" src="${escapeHtml(m.url)}" poster="${escapeHtml(m.thumbUrl || '')}" muted loop autoplay playsinline></video>`;
  }
  if (m) {
    return `<img class="${cls}" src="${escapeHtml(m.url)}" style="${style}" alt="${escapeHtml(item.name)}">`;
  }
  const initial = escapeHtml(String(item.name || '?').trim().charAt(0).toUpperCase() || '?');
  return `<div class="${cls} media-placeholder motif-${theme.motif}" data-placeholder="${escapeHtml(theme.name)}" style="background:${theme.heroGradient}"><span class="ph-icon">${icon(categoryIcon(item.name), 90)}</span><span class="ph-initial">${initial}</span></div>`;
}
function mediaBytes(mediaById) {
  let total = 0;
  for (const m of Object.values(mediaById || {})) {
    if (m && m.status === 'ready') total += Number(m.size || 0) || Buffer.byteLength(String(m.url || ''), 'utf8');
  }
  return total;
}

function ItemRow({ item, workspace, theme, highlight = false, dishSize = TYPE.dish, index = 0 }) {
  const size = autoFitSize(item.name, dishSize);
  const desc = item.description ? `<div class="desc">${escapeHtml(item.description)}</div>` : '';
  const hl = highlight ? ' highlight' : '';
  return `<div class="row enter${hl}${item.sold_out ? ' is-sold' : ''}" style="animation-delay:${(index * 0.08).toFixed(2)}s"><div class="row-main"><span class="name" style="font-size:${size}px">${escapeHtml(item.name)}</span> ${badgesHtml(item)}${desc}${metaHtml(item)}</div><span class="leader" aria-hidden="true"></span>${priceHtml(item, workspace)}</div>`;
}
function ItemCard({ item, workspace, theme, mediaById, highlight = false, index = 0 }) {
  const size = autoFitSize(item.name, 44);
  const desc = item.description ? `<div class="desc">${escapeHtml(item.description)}</div>` : '<div class="desc">&nbsp;</div>';
  const hl = highlight ? ' highlight' : '';
  const ribbon = item.sold_out ? '<span class="sold-ribbon">Sold Out</span>' : '';
  return `<div class="card enter${hl}${item.sold_out ? ' is-sold' : ''}" style="animation-delay:${(index * 0.08).toFixed(2)}s"><div class="card-media">${mediaHtml(item, mediaById, theme, 'card-img')}<div class="media-scrim"></div>${ribbon}<div class="card-badges">${badgesHtml(item)}</div></div><div class="card-body"><span class="name" style="font-size:${size}px">${escapeHtml(item.name)}</span>${desc}${metaHtml(item)}${priceHtml(item, workspace)}</div></div>`;
}
function CategoryBlock({ category, workspace, theme, isHl, dishSize }) {
  return `<section class="cat-block"><h2><span class="cat-icon float-slow">${icon(categoryIcon(category.name), 44)}</span>${escapeHtml(category.name)}<span class="cat-ornament" aria-hidden="true">◆ ◆ ◆</span></h2>${category.items.map((i, ix) => ItemRow({ item: i, workspace, theme, highlight: isHl(i), dishSize, index: ix })).join('')}</section>`;
}
function HeroZone({ hero, workspace, theme, mediaById, top = false }) {
  if (!hero) return '';
  return `<div class="hero${top ? ' hero-top' : ''}" data-hero="1">${mediaHtml(hero, mediaById, theme, 'hero-img')}<div class="hero-scrim"><div class="hero-kicker">${icon('star', 30)} FEATURED</div><div class="hero-name">${escapeHtml(hero.name)}</div>${hero.description ? `<div class="hero-sub">${escapeHtml(hero.description)}</div>` : ''}</div>${PriceChip({ item: hero, workspace })}${hero.sold_out ? '<span class="sold-ribbon">Sold Out</span>' : ''}</div>`;
}
function PromoZone({ promo, workspace, theme, mediaById }) {
  if (!promo || !promo.title) return '';
  const price = promo.price_cents !== null && promo.price_cents !== undefined
    ? `<div class="promo-price">${escapeHtml(formatPrice(promo.price_cents, workspace.currency || 'USD', workspace.locale || 'en-US'))}</div>` : '';
  const sub = promo.subtitle ? `<div class="promo-sub">${escapeHtml(promo.subtitle)}</div>` : '';
  let media = '';
  if (promo.media_id && mediaById) {
    media = `<div class="promo-media">${mediaHtml({ name: promo.title, media_id: promo.media_id }, mediaById, theme, 'promo-img')}</div>`;
  }
  return `<aside class="promo-zone">${FloatingBadge({ label: 'PROMO', iconName: 'tag', kind: 'promo-badge' })}${media}<div class="promo-text"><div class="promo-title">${escapeHtml(promo.title)}</div>${sub}${price}</div></aside>`;
}
function TickerBar({ text, staticMode = false }) {
  if (!text) return '';
  return `<div class="ticker${staticMode ? ' ticker-static' : ''}"><div class="ticker-track">${escapeHtml(text)}</div></div>`;
}
function BrandZone({ workspace, daypart, contentVersion }) {
  const initial = escapeHtml(String(workspace.name || '?').trim().charAt(0).toUpperCase() || '?');
  const dayLabel = daypart && daypart !== 'all' ? daypart.charAt(0).toUpperCase() + daypart.slice(1) : 'All day';
  return `<header class="brand-zone"><div class="logo-slot" aria-hidden="true">${initial}</div><h1>${escapeHtml(workspace.name)}</h1><div class="brand-chips"><span class="float-chip daypart-chip">${icon('clock', 26)}<span>${escapeHtml(dayLabel)}</span></span><span class="float-chip fresh-chip">${icon('check', 24)}<span>Menu v${escapeHtml(contentVersion ?? 1)}</span></span></div></header>`;
}
function PageIndicator({ count, active = 0 }) {
  if (!count || count < 2) return '';
  const dots = Array.from({ length: count }, (_, i) => `<span class="page-dot${i === active ? ' active' : ''}"></span>`).join('');
  return `<div class="page-indicator" data-pages="${count}">${dots}</div>`;
}

/* ---- Layout engines (Rework 2). Rules enforced: max 1 hero, max 2
 * highlights, at most 1 moving element, scrim under text over media. ---- */
function pickHero(items, mediaById) {
  return items.find((i) => mediaFor(i, mediaById)) || items[0] || null;
}
function highlightSet(items) {
  const set = new Set();
  for (const i of items) {
    if (set.size >= 2) break;
    if (i.highlight || safeBadges(i.badges).length) set.add(i.id ?? i.name);
  }
  return set;
}
/* Greedy auto-balance: assign each category block to the lightest column. */
function balanceColumns(sections, cols) {
  const buckets = Array.from({ length: cols }, () => ({ sections: [], weight: 0 }));
  for (const s of sections) {
    const w = s.items.length + 1;
    let target = buckets[0];
    for (const b of buckets) if (b.weight < target.weight) target = b;
    target.sections.push(s); target.weight += w;
  }
  return buckets;
}

function layoutBody(layout, ctx) {
  const { workspace, sections, allItems, theme, mediaById, promo, tickerText, orientation } = ctx;
  const highlights = highlightSet(allItems);
  const isHl = (i) => highlights.has(i.id ?? i.name);
  const promoZone = PromoZone({ promo, workspace, theme, mediaById });

  if (layout === 'portrait-stack' || orientation === 'portrait') {
    const hero = pickHero(allItems, mediaById);
    const secs = sections.map((c) => CategoryBlock({ category: c, workspace, theme, isHl })).join('');
    return `<div class="layout portrait-stack" data-layout="portrait-stack">${HeroZone({ hero, workspace, theme, mediaById, top: true })}${secs}${promoZone}</div>${PageIndicator({ count: sections.length })}`;
  }
  if (layout === 'columns') {
    const cols = Math.min(3, Math.max(2, sections.length || 2));
    const buckets = balanceColumns(sections, cols);
    const colsHtml = buckets.map((b, bi) => `<div class="col" data-col="${bi}" data-col-items="${b.sections.reduce((n, s) => n + s.items.length, 0)}">${b.sections.map((c) => CategoryBlock({ category: c, workspace, theme, isHl, dishSize: 44 })).join('')}</div>`).join('<div class="col-divider" aria-hidden="true"></div>');
    return `<div class="layout columns" data-layout="columns" data-columns="${cols}">${colsHtml}</div>${promoZone}`;
  }
  if (layout === 'split-video') {
    const hero = pickHero(allItems, mediaById);
    const videoSide = promo && promo.media_id
      ? `<div class="split-media">${mediaHtml({ name: promo.title || 'Promo', media_id: promo.media_id }, mediaById, theme, 'hero-img')}<div class="hero-scrim"><div class="hero-kicker">${icon('tag', 30)} PROMO</div><div class="hero-name">${escapeHtml(promo.title || '')}</div>${promo.subtitle ? `<div class="hero-sub">${escapeHtml(promo.subtitle)}</div>` : ''}</div></div>`
      : `<div class="split-media">${hero ? mediaHtml(hero, mediaById, theme, 'hero-img') : ''}${hero ? `<div class="hero-scrim"><div class="hero-kicker">${icon('star', 30)} FEATURED</div><div class="hero-name">${escapeHtml(hero.name)}</div></div>${PriceChip({ item: hero, workspace })}` : ''}</div>`;
    const secs = sections.map((c) => CategoryBlock({ category: c, workspace, theme, isHl })).join('');
    return `<div class="layout split-video" data-layout="split-video">${videoSide}<div class="split-list">${secs}</div></div>`;
  }
  if (layout === 'grid-cards') {
    const cards = allItems.map((i, ix) => ItemCard({ item: i, workspace, theme, mediaById, highlight: isHl(i), index: ix })).join('');
    return `<div class="layout grid-cards" data-layout="grid-cards">${cards}</div>${promoZone}`;
  }
  if (layout === 'ticker') {
    const secs = sections.map((c) => CategoryBlock({ category: c, workspace, theme, isHl })).join('');
    const hasVideo = allItems.some((i) => { const m = mediaFor(i, mediaById); return m && m.kind === 'video'; });
    const text = tickerText || (promo ? [promo.title, promo.subtitle].filter(Boolean).join(' · ') : '');
    return `<div class="layout ticker-layout" data-layout="ticker">${secs}${promoZone}</div>${TickerBar({ text, staticMode: hasVideo })}`;
  }
  /* hero-list (default): 45% full-bleed hero + list zone */
  const hero = pickHero(allItems, mediaById);
  const secs = sections.map((c) => CategoryBlock({ category: c, workspace, theme, isHl })).join('');
  return `<div class="layout hero-list" data-layout="hero-list">${HeroZone({ hero, workspace, theme, mediaById })}<div class="hero-list-main">${secs}${promoZone}</div></div>`;
}

/* Stage scaler: one transform scales the whole fixed stage. */
function stageScript(stage) {
  return `<script>(function(){var s=document.querySelector('.stage');function fit(){var vw=window.innerWidth,vh=window.innerHeight;var k=Math.min(vw/${stage.width},vh/${stage.height});s.style.transform='scale('+k+')';s.style.left=((vw-${stage.width}*k)/2)+'px';s.style.top=((vh-${stage.height}*k)/2)+'px';}window.addEventListener('resize',fit);fit();})();</script>`;
}

function boardCss(theme, stage, orientation, reducedMotion) {
  const padY = orientation === 'portrait' ? 96 : 54;
  const padX = orientation === 'portrait' ? 54 : 96;
  const motionCss = reducedMotion ? '' : `
@keyframes boardIn{from{opacity:0}to{opacity:1}}
@keyframes enterUp{from{opacity:0;transform:translateY(18px)}to{opacity:1;transform:translateY(0)}}
@keyframes pulseOnce{0%{transform:scale(1)}30%{transform:scale(1.12)}100%{transform:scale(1)}}
@keyframes floaty{0%,100%{transform:translateY(0)}50%{transform:translateY(-4px)}}
@keyframes tickerMove{from{transform:translateX(0)}to{transform:translateX(-50%)}}
.stage{animation:boardIn .55s ease-out}
.enter{animation:enterUp .5s ease-out both}
.pulse-once{animation:pulseOnce .6s ease-out 1}
.float-chip,.float-slow{animation:floaty 5s ease-in-out infinite}
.ticker-track{animation:tickerMove 30s linear infinite}`;
  const motifCss = theme.motif === 'dots'
    ? 'background-image:radial-gradient(rgba(127,127,127,.14) 2px, transparent 2.4px);background-size:44px 44px;'
    : theme.motif === 'lines'
      ? 'background-image:repeating-linear-gradient(0deg, rgba(127,127,127,.06) 0 2px, transparent 2px 46px);'
      : theme.motif === 'checks'
        ? 'background-image:repeating-conic-gradient(rgba(127,127,127,.07) 0% 25%, transparent 0% 50%);background-size:56px 56px;'
        : 'background-image:linear-gradient(rgba(127,127,127,.08) 1px, transparent 1px),linear-gradient(90deg, rgba(127,127,127,.08) 1px, transparent 1px);background-size:52px 52px;';
  return `
*{box-sizing:border-box}
html,body{margin:0;padding:0;background:#000;height:100%;overflow:hidden}
.stage{position:absolute;left:0;top:0;width:${stage.width}px;height:${stage.height}px;transform-origin:0 0;overflow:hidden;background:${theme.background};color:${theme.fg};font-family:${theme.bodyFont}}
.stage-inner{position:relative;width:100%;height:100%;padding:${padY}px ${padX}px;display:flex;flex-direction:column}
.stage-inner::before{content:"";position:absolute;inset:0;${motifCss}pointer-events:none}
.stage-inner::after{content:"";position:absolute;inset:0;background:radial-gradient(120% 90% at 50% 40%, transparent 55%, rgba(0,0,0,.18) 100%);pointer-events:none}
.stage-inner>*{position:relative;z-index:1}
.brand-zone{display:flex;align-items:center;gap:28px;margin-bottom:14px}
.logo-slot{width:104px;height:104px;flex:none;border-radius:26px;background:${theme.heroGradient};color:#fff;display:flex;align-items:center;justify-content:center;font-family:${theme.displayFont};font-size:56px;font-weight:900;box-shadow:${theme.cardShadow}}
h1{font-family:${theme.displayFont};font-size:${TYPE.venue}px;line-height:1.02;margin:0;letter-spacing:.5px;flex:1}
.brand-chips{display:flex;flex-direction:column;gap:10px;align-items:flex-end}
.float-chip{display:inline-flex;align-items:center;gap:8px;background:${theme.badgeBg};color:${theme.badgeFg};padding:6px 16px;border-radius:999px;font-size:${TYPE.badge}px;font-weight:800;vertical-align:middle;white-space:nowrap;box-shadow:0 10px 24px rgba(0,0,0,.28)}
.float-chip .icon{flex:none}
.price-chip{position:absolute;top:26px;right:26px;font-size:44px;padding:12px 24px;background:${theme.accent};color:#111;z-index:3}
.daypart-chip,.fresh-chip{background:${theme.glass};color:${theme.fg};border:${theme.cardBorder}}
h2{font-family:${theme.displayFont};font-size:${TYPE.category}px;line-height:1.05;color:${theme.accent};margin:26px 0 12px;display:flex;align-items:center;gap:16px}
.cat-icon{display:inline-flex;color:${theme.accent}}
.cat-ornament{font-size:22px;letter-spacing:6px;opacity:.55}
.layout{flex:1;min-height:0}
.row{display:flex;justify-content:space-between;align-items:baseline;gap:24px;background:${theme.glass};border:${theme.cardBorder};box-shadow:${theme.cardShadow};padding:20px 26px;margin:10px 0;border-radius:${theme.cardRadius}}
@supports (backdrop-filter: blur(8px)){.row,.promo-zone,.daypart-chip,.fresh-chip{backdrop-filter:blur(8px)}}
.row.highlight{outline:3px solid ${theme.accent}}
.row.is-sold{opacity:.72}
.leader{flex:1;border-bottom:4px dotted ${theme.sub};opacity:.5;transform:translateY(-8px)}
.name{font-weight:800;line-height:1.12}
.desc{font-size:${TYPE.desc}px;font-weight:400;color:${theme.sub};margin-top:4px}
.meta-row{display:flex;gap:18px;margin-top:6px}
.meta{display:inline-flex;align-items:center;gap:6px;font-size:26px;color:${theme.sub};font-weight:700}
.price{font-size:${TYPE.price}px;font-weight:900;font-variant-numeric:tabular-nums;white-space:nowrap;color:${theme.accent}}
.price.dual{display:flex;gap:34px}
.size-label{font-size:30px;font-weight:800;color:${theme.sub};vertical-align:middle}
.sold{background:#c62828;color:#fff;padding:5px 16px;border-radius:999px;font-size:${TYPE.badge}px;font-weight:800;vertical-align:middle;white-space:nowrap;display:inline-block}
.sold-ribbon{position:absolute;top:34px;left:-58px;transform:rotate(-32deg);background:#c62828;color:#fff;font-size:30px;font-weight:900;padding:10px 70px;box-shadow:0 12px 28px rgba(0,0,0,.4);z-index:4;letter-spacing:1px}
.hero-list{display:flex;gap:38px}
.hero{position:relative;flex:0 0 45%;height:780px;border-radius:32px;overflow:hidden;background:${theme.heroGradient};box-shadow:${theme.cardShadow}}
.hero-top{width:100%;height:620px;margin-bottom:20px;flex:none}
.hero-img,.card-img,.promo-img{width:100%;height:100%;object-fit:cover;display:block}
.media-placeholder{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;color:rgba(255,255,255,.92)}
.ph-initial{font-family:${theme.displayFont};font-size:150px;font-weight:900;line-height:1}
.card-media .ph-initial{font-size:84px}
.hero-scrim{position:absolute;left:0;right:0;bottom:0;background:linear-gradient(transparent,rgba(0,0,0,.82));padding:110px 38px 34px;color:#fff}
.hero-kicker{display:flex;align-items:center;gap:10px;font-size:30px;font-weight:900;color:${theme.accent};letter-spacing:2px}
.hero-name{font-family:${theme.displayFont};font-size:66px;font-weight:900;line-height:1.05}
.hero-sub{font-size:38px;color:#eee}
.hero-list-main{flex:1;min-width:0}
.columns{display:flex;gap:0}
.col{flex:1;min-width:0;padding:0 22px}
.col:first-child{padding-left:0}.col:last-child{padding-right:0}
.col-divider{width:2px;background:${theme.sub};opacity:.3;margin:12px 0}
.grid-cards{display:grid;grid-template-columns:repeat(3,1fr);gap:26px;align-content:start}
.card{position:relative;background:${theme.card};border:${theme.cardBorder};box-shadow:${theme.cardShadow};border-radius:${theme.cardRadius};overflow:hidden}
.card.highlight{outline:3px solid ${theme.accent}}
.card.is-sold{opacity:.78}
.card-media{position:relative;height:270px;background:${theme.heroGradient}}
.media-scrim{position:absolute;left:0;right:0;bottom:0;height:45%;background:linear-gradient(transparent,rgba(0,0,0,.45))}
.card-badges{position:absolute;top:16px;left:16px;display:flex;gap:10px;flex-wrap:wrap;z-index:3}
.card-body{padding:20px 24px}
.card-body .price{margin-top:8px}
.split-video{display:flex;gap:38px}
.split-media{position:relative;flex:0 0 50%;border-radius:32px;overflow:hidden;background:${theme.heroGradient};box-shadow:${theme.cardShadow}}
.split-list{flex:1;min-width:0}
.promo-zone{position:relative;display:flex;gap:26px;align-items:center;background:${theme.glass};border:3px solid ${theme.accent};border-radius:${theme.cardRadius};padding:22px 28px;margin-top:22px;box-shadow:${theme.cardShadow}}
.promo-badge{position:absolute;top:-22px;left:26px;z-index:3}
.promo-media{width:300px;height:190px;flex:none;border-radius:18px;overflow:hidden}
.promo-title{font-family:${theme.displayFont};font-size:56px;font-weight:900;line-height:1.05}
.promo-sub{font-size:36px;color:${theme.sub}}
.promo-price{font-size:52px;font-weight:900;font-variant-numeric:tabular-nums;color:${theme.accent}}
.ticker{position:absolute;left:0;right:0;bottom:0;background:${theme.accent};color:#111;font-size:38px;font-weight:800;padding:18px 0;overflow:hidden;white-space:nowrap;z-index:5}
.ticker-track{display:inline-block;padding-left:100%}
.ticker-static .ticker-track{animation:none;padding-left:96px}
.portrait-stack section{margin-bottom:10px}
.page-indicator{display:flex;gap:12px;justify-content:center;padding:16px 0 4px}
.page-dot{width:16px;height:16px;border-radius:999px;background:${theme.sub};opacity:.4}
.page-dot.active{background:${theme.accent};opacity:1;width:40px}
.empty{font-size:44px}
@media (prefers-reduced-motion:reduce){.stage,.enter,.pulse-once,.float-chip,.float-slow,.ticker-track{animation:none!important}}
${motionCss}`;
}

function renderBoard(opts) {
  const { workspace, categories, items, themeId, daypart, paused = false } = opts;
  const theme = THEMES[themeId] || THEMES['fast-food-dark'];
  const orientation = opts.orientation === 'portrait' ? 'portrait' : 'landscape';
  const stage = STAGES[orientation];
  const reducedMotion = !!opts.reducedMotion;
  const layout = LAYOUTS.includes(opts.layout) ? opts.layout : (orientation === 'portrait' ? 'portrait-stack' : theme.layout);
  const mediaById = opts.mediaById || {};
  const promo = opts.promo || null;
  const tickerText = opts.tickerText || '';

  if (paused) {
    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Paused</title><style>${boardCss(theme, stage, orientation, true)}</style></head><body><div class="stage" data-stage-width="${stage.width}" data-stage-height="${stage.height}" data-orientation="${orientation}"><div class="stage-inner" style="align-items:center;justify-content:center;text-align:center"><h1 style="font-size:84px">Subscription paused</h1><p style="font-size:36px">Please contact the restaurant team.</p></div></div>${stageScript(stage)}</body></html>`;
    return { html, hash: crypto.createHash('sha256').update(html).digest('hex'), stage, layout, orientation };
  }

  const visible = items.filter((i) => !daypart || daypart === 'all' || !i.daypart || i.daypart === 'all' || i.daypart === daypart);
  const byCat = new Map();
  for (const c of categories) byCat.set(c.id, { ...c, items: [] });
  for (const i of visible) {
    if (!byCat.has(i.category_id)) byCat.set(i.category_id, { id: i.category_id, name: 'Menu', items: [] });
    byCat.get(i.category_id).items.push(i);
  }
  const sections = [...byCat.values()].filter((c) => c.items.length);
  const body = sections.length
    ? layoutBody(layout, { workspace, sections, allItems: visible, theme, mediaById, promo, tickerText, orientation })
    : '<p class="empty">Menu coming soon</p>';

  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(workspace.name)} Menu</title><style>${boardCss(theme, stage, orientation, reducedMotion)}</style></head><body><div class="stage" data-stage-width="${stage.width}" data-stage-height="${stage.height}" data-orientation="${orientation}" data-layout="${layout}"><div class="stage-inner">${BrandZone({ workspace, daypart, contentVersion: workspace.content_version })}${body}</div></div>${stageScript(stage)}</body></html>`;
  return { html, hash: crypto.createHash('sha256').update(html).digest('hex'), stage, layout, orientation };
}

module.exports = {
  THEMES, LAYOUTS, STAGES, TYPE, ICON_PATHS,
  renderBoard, formatPrice, currentDaypart, escapeHtml,
  autoFitSize, contrastRatio, checkContrast, themeContrastReport,
  icon, balanceColumns, mediaBytes, focalStyle,
};

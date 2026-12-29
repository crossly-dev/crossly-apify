// Shared by the repo scripts. No dependencies.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const ACTORS_DIR = join(ROOT, 'actors');
export const SHARED_DIR = join(ROOT, 'shared');

export const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));
export const readText = (file) => readFileSync(file, 'utf8');
export const isDir = (p) => existsSync(p) && statSync(p).isDirectory();

/** Every Actor folder: a directory under actors/ that holds .actor/actor.json. Discovered, never listed by hand. */
export function listActors() {
  if (!isDir(ACTORS_DIR)) return [];
  return readdirSync(ACTORS_DIR)
    .filter((name) => existsSync(join(ACTORS_DIR, name, '.actor', 'actor.json')))
    .sort();
}

export const actorDir = (name) => join(ACTORS_DIR, name);

/** The files of /shared that are copied into every Actor (tests stay in /shared/test). */
export const sharedFiles = () => readdirSync(SHARED_DIR).filter((f) => f.endsWith('.js')).sort();

/** What the scripts know about one Actor. */
export function loadActor(name) {
  const dir = actorDir(name);
  const pkg = readJson(join(dir, 'package.json'));
  return {
    name,
    dir,
    actor: readJson(join(dir, '.actor', 'actor.json')),
    listing: readJson(join(dir, 'store-listing.json')),
    pkg,
    mode: pkg.crossly?.mode,
  };
}

// Limits for the Apify Store listing fields (https://docs.apify.com/academy/build-and-publish/apify-store/actor-description).
export const LIMITS = {
  title: [3, 50],
  seoTitle: [40, 50],
  seoDescription: [140, 156],
  description: [20, 300],
};

// Keys of ACTOR_CATEGORIES in apify-shared-js (packages/consts/src/consts.ts): the values `categories` accepts.
export const CATEGORIES = [
  'AI', 'AGENTS', 'AUTOMATION', 'BUSINESS', 'DEVELOPER_EXAMPLES', 'DEVELOPER_TOOLS', 'ECOMMERCE', 'FOR_CREATORS',
  'GAMES', 'JOBS', 'LEAD_GENERATION', 'MARKETING', 'NEWS', 'SEO_TOOLS', 'SOCIAL_MEDIA', 'TRAVEL', 'VIDEOS',
  'REAL_ESTATE', 'SPORTS', 'EDUCATION', 'INTEGRATIONS', 'OTHER', 'OPEN_SOURCE', 'MCP_SERVERS',
];

// Marketplace and sales-channel names (GET /v1/platforms, 2026-12-29). Public listing text must not name one:
// say "the marketplaces you sell on". They may appear only as data values inside code examples.
const MARKETPLACES = [
  'eBay', 'Etsy', 'Shopify', 'WooCommerce', 'StockX', 'TikTok', 'Instagram', 'Google Shopping', 'Reverb', 'Bonanza',
  'BigCommerce', 'Wix', 'Discogs', 'TCGplayer', 'Mana Pool', 'Cardmarket', 'BrickLink', 'OnBuy', 'Allegro',
  'Trade Me', 'Kaufland', 'Brick Owl', 'GoDaddy', 'Squarespace', 'Amazon', 'Walmart', 'Poshmark', 'Mercari',
  'Facebook', 'Depop', 'Grailed', 'Vinted', 'Whatnot', 'Vestiaire', 'OfferUp', 'Curtsy', 'POIZON', 'Stadium Goods',
  'eBid', 'CardNexus', 'Lightspeed', 'Sellstream',
];
const MARKETPLACE_RE = new RegExp(`\\b(${MARKETPLACES.map((m) => m.replace(/\s+/g, '\\s*')).join('|')})\\b|\\bGOAT\\b`, 'i');
// No claim of partnership with a marketplace or with Apify.
const PARTNER_RE = /\b(official|authori[sz]ed|certified|approved|preferred)\s+(\w+\s+)?partner\b|\bin partnership with\b|\bpartnered with\b|\bendorsed by\b/i;
// Never describe how Crossly connects to a marketplace.
const MECHANISM_RE = /\bcookies?\b|\b(browser|chrome|firefox|edge|safari)\s+extension\b|\bsession\s+tokens?\b|\byour\s+(marketplace\s+)?(password|login|credentials)\b/i;

/** Problems with one piece of public text. `names` = also refuse marketplace names (titles and descriptions). */
export function wordingProblems(text, { names = true } = {}) {
  const problems = [];
  const s = String(text ?? '');
  const hit = names && s.match(MARKETPLACE_RE);
  if (hit) problems.push(`names a marketplace ("${hit[0]}"): say "the marketplaces you sell on"`);
  const partner = s.match(PARTNER_RE);
  if (partner) problems.push(`claims a partnership ("${partner[0]}")`);
  const how = s.match(MECHANISM_RE);
  if (how) problems.push(`describes how Crossly connects to a marketplace ("${how[0]}")`);
  return problems;
}

/** A README with its fenced code blocks removed: examples may carry marketplace ids as data values. */
export const withoutCodeBlocks = (markdown) => markdown.replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '');

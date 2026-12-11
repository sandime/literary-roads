#!/usr/bin/env node
// Strip ", United States" (and ", USA" / ", US") from startCity, endCity, and
// routeName in every savedRoutes document across all users.
//
// Usage:
//   node scripts/cleanup-united-states.mjs            → dry run (shows what would change)
//   node scripts/cleanup-united-states.mjs --apply    → write changes to Firestore

import { readFileSync, existsSync } from 'fs';
import { homedir } from 'os';
import { join } from 'path';

// ── CLI ───────────────────────────────────────────────────────────────────────
const DRY_RUN = !process.argv.includes('--apply');

// ── Firebase CLI OAuth2 auth ──────────────────────────────────────────────────
const CLI_CLIENT_ID     = '563584335869-fgrhgmd47bqnekij5i8b5pr03ho849e6.apps.googleusercontent.com';
const CLI_CLIENT_SECRET = 'j9iVZfS8kkCEFUPaAeJV0sAi';

function getCliRefreshToken() {
  const configFile = join(homedir(), '.config', 'configstore', 'firebase-tools.json');
  if (!existsSync(configFile)) return null;
  try {
    return JSON.parse(readFileSync(configFile, 'utf8')).tokens?.refresh_token || null;
  } catch { return null; }
}

async function getFirebaseToken(refreshToken) {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type:    'refresh_token',
      refresh_token: refreshToken,
      client_id:     CLI_CLIENT_ID,
      client_secret: CLI_CLIENT_SECRET,
    }),
  });
  const data = await res.json();
  if (!data.access_token) throw new Error(`Token refresh failed: ${data.error_description || JSON.stringify(data)}`);
  return data.access_token;
}

// ── Firestore REST ────────────────────────────────────────────────────────────
const PROJECT_ID = 'the-literary-roads';
const FS_ROOT    = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents`;

async function fetchAllSavedRoutes(token) {
  const res = await fetch(`${FS_ROOT}:runQuery`, {
    method:  'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: 'savedRoutes', allDescendants: true }],
      },
    }),
  });
  if (!res.ok) throw new Error(`runQuery savedRoutes → ${res.status}: ${await res.text()}`);
  const rows = await res.json();
  return rows
    .filter(r => r.document)
    .map(r => {
      const f   = r.document.fields || {};
      const str = (k) => f[k]?.stringValue ?? null;
      return {
        path:      r.document.name,
        startCity: str('startCity'),
        endCity:   str('endCity'),
        routeName: str('routeName'),
      };
    });
}

async function batchWrite(writes, token) {
  const res = await fetch(`${FS_ROOT}:batchWrite`, {
    method:  'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body:    JSON.stringify({ writes }),
  });
  if (!res.ok) throw new Error(`batchWrite → ${res.status}: ${await res.text()}`);
  const data = await res.json();
  const errs = (data.status || []).filter(s => s.code && s.code !== 0);
  if (errs.length) throw new Error(`batchWrite partial failure: ${JSON.stringify(errs)}`);
}

// ── Helpers ───────────────────────────────────────────────────────────────────
const COUNTRY_RE = /,\s*(United States|USA|US)\b/gi;

function strip(s) {
  return s ? s.replace(COUNTRY_RE, '').trim() : s;
}

function buildWrite(doc) {
  const fields      = {};
  const fieldPaths  = [];

  for (const key of ['startCity', 'endCity', 'routeName']) {
    const orig    = doc[key];
    const cleaned = strip(orig);
    if (orig !== null && orig !== cleaned) {
      fields[key]  = { stringValue: cleaned };
      fieldPaths.push(key);
    }
  }

  if (!fieldPaths.length) return null;

  return {
    update: { name: doc.path, fields },
    updateMask: { fieldPaths },
  };
}

// ── Main ──────────────────────────────────────────────────────────────────────
console.log('='.repeat(60));
console.log('  Literary Roads — Strip "United States" from savedRoutes');
console.log(`  Mode: ${DRY_RUN ? 'DRY RUN (add --apply to write changes)' : 'LIVE WRITE'}`);
console.log('='.repeat(60));

const refreshToken = getCliRefreshToken();
if (!refreshToken) {
  console.error('\n✗ Firebase CLI credentials not found. Run: firebase login');
  process.exit(1);
}

let token;
try {
  token = await getFirebaseToken(refreshToken);
  console.log('\n✓ Firebase auth OK\n');
} catch (err) {
  console.error(`\n✗ Auth failed: ${err.message}`);
  console.error('  Try: firebase login --reauth');
  process.exit(1);
}

console.log('Fetching all savedRoutes documents...');
const docs = await fetchAllSavedRoutes(token);
console.log(`Found ${docs.length} total documents\n`);

const writes = docs.map(buildWrite).filter(Boolean);

if (!writes.length) {
  console.log('No documents contain "United States" — nothing to do.');
  process.exit(0);
}

console.log(`${writes.length} document(s) need cleaning:\n`);

for (const w of writes) {
  const path  = w.update.name.replace(`projects/${PROJECT_ID}/databases/(default)/documents/`, '');
  const parts = [];
  for (const key of w.updateMask.fieldPaths) {
    const orig    = docs.find(d => d.path === w.update.name)?.[key] ?? '';
    const cleaned = w.update.fields[key].stringValue;
    parts.push(`  ${key}: "${orig}" → "${cleaned}"`);
  }
  console.log(`${path}`);
  parts.forEach(p => console.log(p));
  console.log();
}

if (DRY_RUN) {
  console.log(`Dry run complete. ${writes.length} document(s) would be updated.`);
  console.log('Run with --apply to write changes.\n');
  process.exit(0);
}

// Chunk into batches of 400
const CHUNK = 400;
let updated = 0;
for (let i = 0; i < writes.length; i += CHUNK) {
  const chunk = writes.slice(i, i + CHUNK);
  await batchWrite(chunk, token);
  updated += chunk.length;
  console.log(`  Wrote batch ${Math.floor(i / CHUNK) + 1}: ${chunk.length} doc(s)`);
}

console.log(`\n✓ Done — ${updated} document(s) updated.\n`);

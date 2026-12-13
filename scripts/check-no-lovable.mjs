#!/usr/bin/env node
// Fails if any Lovable dependency, URL path or env var is reintroduced.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = process.cwd();
const skipDirs = new Set(['node_modules', '.git', '.output', 'dist', '.tanstack']);
const allowed = new Set(['scripts/check-no-lovable.mjs', 'README.md', 'SETUP.md', 'AGENTS.md', 'roadmap.md']);
const patterns = [/@lovable\.dev/i, /lovable\.(app|dev)/i, /LOVABLE_[A-Z_]+/, /__l5e/, /ai-gateway/i, /cloud-auth-js/i];
const hits = [];
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    if (skipDirs.has(name)) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) { walk(full); continue; }
    const rel = relative(root, full).replaceAll('\\', '/');
    if (allowed.has(rel) || /\.(png|jpg|ico|woff2?)$/.test(rel)) continue;
    const text = readFileSync(full, 'utf8');
    for (const re of patterns) if (re.test(text)) hits.push(`${rel}: ${re}`);
    if (/lovable/i.test(text) && !/check:lovable/.test(text)) hits.push(`${rel}: mentions "lovable"`);
  }
})(root);
if (hits.length) { console.error('Lovable references found:\n' + hits.join('\n')); process.exit(1); }
console.log('OK: no Lovable references outside migration notes.');

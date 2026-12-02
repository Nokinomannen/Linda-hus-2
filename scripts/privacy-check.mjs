// Integritetskontroll. Kors fore varje publicering och i "npm run check".
//
// Orden som inte far forekomma lases fran testdata/privat/integritet.txt
// (en term per rad: adressen, gatunamnet, namnen, annonsens id). Filen ligger
// i den privata mappen, sa kontrollen sjalv avslojar ingenting.
//
// Kontrollerar: app/src, app/tests, app/dist*, appens filer i app/, tools/, docs/,
// scripts/, README.md och alla commit-meddelanden. testdata/privat/ ar den enda
// plats dar orden far finnas. gammalt/ (den gamla appen, sparad som underlag)
// kontrolleras inte och foljer aldrig med i nagot bygge.

import { execSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// fileURLToPath klarar mellanslag och andra tecken i sokvagen.
const root = fileURLToPath(new URL('..', import.meta.url));
const termsFile = join(root, 'testdata/privat/integritet.txt');
const problems = [];

let terms = [];
if (existsSync(termsFile)) {
  terms = readFileSync(termsFile, 'utf8')
    .split('\n')
    .map((l) => l.trim().toLowerCase())
    .filter((l) => l && !l.startsWith('#'));
}
if (terms.length === 0) {
  // Utan termer bevisar kontrollen ingenting. Da ska den inte kunna bli gron.
  console.error('INTEGRITETSKONTROLLEN KAN INTE KORAS: testdata/privat/integritet.txt saknas eller ar tom.');
  process.exit(2);
}

const SKIP = new Set(['node_modules', '.git', 'privat', 'gammalt', 'test-results', 'test-results-house', 'playwright-report', '__pycache__']);
function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

const app = join(root, 'app');
// Alla byggen: app/dist, app/dist-artifact och vad som an heter dist*.
const builds = existsSync(app)
  ? readdirSync(app).filter((n) => n.startsWith('dist') && statSync(join(app, n)).isDirectory()).map((n) => join(app, n))
  : [];
const files = [join(app, 'src'), join(app, 'tests'), ...builds, join(root, 'tools'), join(root, 'docs'), join(root, 'scripts')].flatMap((d) => walk(d));
// Appens egna filer i roten av app/ (index.html, package.json, konfiguration, .env).
if (existsSync(app)) {
  for (const name of readdirSync(app)) {
    const p = join(app, name);
    if (statSync(p).isFile() && !name.endsWith('.local')) files.push(p);
  }
}
if (existsSync(join(root, 'README.md'))) files.push(join(root, 'README.md'));

for (const file of files) {
  if (file.endsWith('privacy-check.mjs')) continue;
  const text = readFileSync(file).toString('latin1').toLowerCase();
  const utf = readFileSync(file, 'utf8').toLowerCase();
  for (const t of terms) {
    if (text.includes(t) || utf.includes(t)) problems.push(`${file.replace(root, '')}: innehaller en skyddad term`);
  }
  if (/testdata\/privat/.test(utf) && /\/app\/(src|dist[^/]*)\//.test(file)) problems.push(`${file.replace(root, '')}: pekar pa den privata mappen`);
}

// Inget ur den privata mappen far ha foljt med i bygget.
for (const file of builds.flatMap((d) => walk(d))) {
  if (/\.(jpe?g|png|webp|avif|pdf|heic)$/i.test(file)) problems.push(`${file.replace(root, '')}: bildfil i bygget`);
}

try {
  const log = execSync('git log --format=%B --all', { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).toLowerCase();
  for (const t of terms) if (log.includes(t)) problems.push('commit-meddelande: innehaller en skyddad term');
} catch {
  // Inga commits an.
}

if (problems.length) {
  console.error('INTEGRITETSKONTROLLEN MISSLYCKADES');
  for (const p of [...new Set(problems)]) console.error(' - ' + p);
  process.exit(1);
}
console.log(`Integritetskontroll ok: ${files.length} filer, ${terms.length} termer.`);

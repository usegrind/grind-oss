// russian-roulette: which CV version an application gets, dealt from a deck, never chosen on the day
// (references/russian-roulette.md; the person's own method comes from the resume-sensei skill).
//
//   node russian-roulette.mjs --family <family> --role <role-folder>   the CV variant to build for this application
//   node russian-roulette.mjs --release <role-folder>                  the application was not sent: put its card back
//   node russian-roulette.mjs --status                                 the counts so far and the cards left
//   add --workspace <dir> when not run from the workspace (default: the current folder)
//
// Everything personal comes from the workspace's profile/config.json, key cv, set with the resume-sensei skill
// (onboarding area E1). Nothing is built in:
//   "cv": {
//     "families": [{ "id": "<family>", "for": "<the roles it is for>", "group": "test" | "fixed" | "none" }],
//     "versions": [{ "id": "A", "name": "one page", "variant": "{family}-1p" }, ...],
//     "default_version": "<version id used when a family is not in the test>",
//     "test": { "enabled": true|false, "deck": { "<version id>": <cards>, ... }, "fixed_version": "<version id>" }
//   }
// - A family in group "test", with the test on, takes the next card from a shuffled deck holding exactly the counts in
//   cv.test.deck. Every full deck comes out in that split; it is reshuffled when it runs out and carries over between
//   runs and days. Changed counts apply from the next fresh deck.
// - A family in group "fixed" always gets cv.test.fixed_version (recorded as "<id>-fixed") and never draws.
// - Any other family, or every family while the test is off, gets cv.default_version ("<id>-untested").
// The same role folder always gets the same card. The deck and every card dealt live in data/russian-roulette.json.
// When resume/content/variants.mjs exists, the variant must be one of its ids. Exit 0 dealt, 1 refused, 3 not set up.
import { randomInt } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const argv = process.argv;
const arg = (name) => { const i = argv.indexOf(`--${name}`); return i > -1 ? argv[i + 1] : undefined; };
const has = (name) => argv.includes(`--${name}`);
const root = path.resolve(arg('workspace') || process.cwd());
const stop = (msg, code = 1) => { console.error(msg); process.exit(code); };

let cfg = {};
const cfgPath = path.join(root, 'profile', 'config.json');
if (existsSync(cfgPath)) { try { cfg = JSON.parse(readFileSync(cfgPath, 'utf8')); } catch (e) { stop(`profile/config.json could not be read (${e.message}).`); } }
const cv = cfg.cv || {};
const families = Array.isArray(cv.families) ? cv.families.filter((f) => f && typeof f.id === 'string') : [];
const versions = Array.isArray(cv.versions) ? cv.versions.filter((v) => v && typeof v.id === 'string' && /^[A-Za-z0-9]+$/.test(v.id)) : [];
if (!families.length || !versions.length) {
  stop([
    'No CV method is set yet, so there is nothing to deal from (this script has no built-in families, versions or split).',
    'Run the resume-sensei skill ("set up my CV method"), or answer onboarding area E1. It saves cv.families and cv.versions',
    'in profile/config.json, and cv.test if you choose to test versions against each other.',
  ].join('\n'), 3);
}
const test = cv.test || {};
const versionIds = versions.map((v) => v.id);
const deckCounts = Object.fromEntries(Object.entries(test.deck || {}).filter(([k, n]) => versionIds.includes(k) && Number.isInteger(n) && n >= 0));
const testOn = test.enabled === true && Object.values(deckCounts).reduce((a, b) => a + b, 0) > 0;
if (test.enabled === true && !testOn) stop('cv.test.enabled is true but cv.test.deck has no cards for the versions in cv.versions. Fix it with the resume-sensei skill.', 3);
const defaultVersion = versionIds.includes(cv.default_version) ? cv.default_version : versionIds.at(-1);
const fixedVersion = versionIds.includes(test.fixed_version) ? test.fixed_version : defaultVersion;

let variantIds = null;
const VARIANTS = path.join(root, 'resume', 'content', 'variants.mjs');
if (existsSync(VARIANTS)) {
  const mod = await import(pathToFileURL(VARIANTS).href);
  if (Array.isArray(mod.variants)) variantIds = mod.variants.map((v) => v.id);
}

const FILE = path.join(root, 'data', 'russian-roulette.json');
const load = () => (existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : {
  about: 'russian-roulette: the CV version deck and every card dealt. Written by the job-applications skill; do not edit by hand.',
  deck: [], deck_counts: null, dealt: [],
});
const save = (s) => { mkdirSync(path.dirname(FILE), { recursive: true }); writeFileSync(FILE, `${JSON.stringify(s, null, 1)}\n`); };
const shuffle = () => {
  const d = Object.entries(deckCounts).flatMap(([v, n]) => Array(n).fill(v));
  for (let i = d.length - 1; i > 0; i--) { const j = randomInt(i + 1); [d[i], d[j]] = [d[j], d[i]]; }
  return d;
};
const variantFor = (family, version) => (versions.find((v) => v.id === version)?.variant || '{family}').replaceAll('{family}', family);

const s = load();

if (has('status')) {
  const sent = s.dealt.filter((d) => !d.released);
  const count = (v) => sent.filter((d) => d.version === v).length;
  console.log(`Test: ${testOn ? `on, deck ${Object.entries(deckCounts).map(([v, n]) => `${n} ${v}`).join(', ')}` : 'off'}`);
  console.log(`In the test: ${versionIds.map((v) => `${v} ${count(v)}`).join(', ')}`);
  console.log(`Fixed (${fixedVersion}): ${count(`${fixedVersion}-fixed`)}; not compared (${defaultVersion}): ${count(`${defaultVersion}-untested`)}`);
  console.log(`Cards left in this deck: ${s.deck.length} (${s.deck.join(' ') || 'new deck on the next draw'})`);
  process.exit(0);
}

const release = arg('release');
if (release) {
  const d = s.dealt.find((x) => x.role === release && !x.released);
  if (!d) stop(`No card dealt to ${release}.`);
  d.released = new Date().toISOString();
  if (versionIds.includes(d.version)) s.deck.unshift(d.version); // the next application in the test gets it
  save(s);
  console.log(`Released ${d.version} from ${release}.`);
  process.exit(0);
}

const family = arg('family');
const role = arg('role');
if (!family || !role) stop('Usage: npm run russian-roulette -- --family <family> --role <role-folder> | --release <role-folder> | --status');
const fam = families.find((f) => f.id === family);
if (!fam) stop(`Unknown family "${family}". Families set: ${families.map((f) => f.id).join(', ')} (profile/config.json cv.families).`);

const known = s.dealt.find((x) => x.role === role && !x.released);
if (known) { console.log(JSON.stringify(known)); process.exit(0); }

let version;
let built;
if (testOn && fam.group === 'test') {
  if (!s.deck.length) { s.deck = shuffle(); s.deck_counts = deckCounts; }
  version = s.deck.shift();
  built = version;
} else if (testOn && fam.group === 'fixed') { built = fixedVersion; version = `${fixedVersion}-fixed`; }
else { built = defaultVersion; version = `${defaultVersion}-untested`; }

const variant = variantFor(family, built);
if (variantIds && !variantIds.includes(variant)) stop(`Variant ${variant} is not in resume/content/variants.mjs; build it before drawing.`);
const card = { role, family, version, variant, at: new Date().toISOString() };
s.dealt.push(card);
save(s);
console.log(JSON.stringify(card));

import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setting } from './profile-config.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const opt = (k) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : undefined; };
const id = argv.find((a, i) => !a.startsWith('--') && !argv[i - 1]?.startsWith('--'));
const company = opt('company'), role = opt('role');
if (!id || !company || !role) { console.error('Usage: npm run stage -- <application-folder> --company "<Company>" --role "<Role>"'); process.exit(1); }
if (!existsSync(path.join(root, 'applications', id))) { console.error(`No folder applications/${id}`); process.exit(1); }

// Same rule the builds use for file names (resume/build.mjs, resume/letter.mjs).
const folderName = (s) => String(s).replace(/[\/\\:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim();
const RESUME = path.join(root, '..', 'Resume');
// The name the built files and the upload copies start with (profile/config.json identity.file_prefix; build.mjs
// uses the same, and letter.mjs names letters after person.name in resume/content/base.mjs, which must match it).
const PREFIX = setting('identity.file_prefix', 'Your Name');
const files = [
  { kind: 'CV', src: path.join(RESUME, 'CV', folderName(company), `${PREFIX} - CV - ${folderName(company)} - ${folderName(role)}.pdf`), as: `${PREFIX} - Resume.pdf` },
  // --no-letter: the form takes no cover letter (no upload field, no text box), so none was built.
  ...(argv.includes('--no-letter') ? [] : [{ kind: 'Cover letter', src: path.join(RESUME, 'Cover Letters', folderName(company), `${PREFIX} - Cover Letter - ${folderName(company)} - ${folderName(role)}.pdf`), as: `${PREFIX} - Cover Letter.pdf` }]),
];

const jd = path.join(root, 'applications', id, 'job-description.md');
const heading = existsSync(jd) ? readFileSync(jd, 'utf8').split('\n')[0] : '';
const flatEarly = (s) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '');
if (!heading || !flatEarly(heading).includes(flatEarly(company)) || !flatEarly(heading).includes(flatEarly(role))) {
  console.error(`STOP: applications/${id}/job-description.md is "${heading || 'missing'}", not ${company}, ${role}. Nothing staged.`);
  process.exit(1);
}

const sha = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');
const deckFile = path.join(root, 'data', 'russian-roulette.json');
const dealtA = existsSync(deckFile)
  && (JSON.parse(readFileSync(deckFile, 'utf8')).dealt || []).some((d) => d.role === id && d.version === 'A');
// PDF text breaks lines and hyphenates; compare on letters and digits only.
const flat = (s) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '');
const outDir = path.join(root, 'private', 'uploads', id);
mkdirSync(outDir, { recursive: true });

let ok = true;
const rows = [];
for (const f of files) {
  if (!existsSync(f.src)) {
    ok = false;
    rows.push(`| ${f.kind} | missing: ${path.relative(root, f.src)} | | | FAIL |`);
    continue;
  }
  // Check the tailored file first; copy only when it passes, so a failure never replaces good staged files.
  const text = flat(execFileSync('pdftotext', ['-layout', f.src, '-'], { encoding: 'utf8' }));
  const oneP = f.kind === 'CV' && dealtA && !text.includes(flat(company));
  const hasCompany = oneP || text.includes(flat(company)), hasRole = oneP || text.includes(flat(role));
  const dest = path.join(outDir, f.as);
  if (hasCompany && hasRole) copyFileSync(f.src, dest);
  const same = existsSync(dest) && sha(f.src) === sha(dest);
  const pass = same && hasCompany && hasRole;
  ok &&= pass;
  const names = oneP
    ? `one-page CV (russian-roulette card A): no company line by design; built as ${folderName(company)} - ${folderName(role)}`
    : `names ${company}: ${hasCompany ? 'yes' : 'NO'}; names the role: ${hasRole ? 'yes' : 'NO'}`;
  rows.push(`| ${f.kind} | \`${path.relative(root, f.src)}\` | \`private/uploads/${id}/${f.as}\` | ${same ? sha(dest).slice(0, 16) : 'not copied'} | ${same ? 'identical' : 'DIFFERENT'}; ${names} | ${pass ? 'pass' : 'FAIL'} |`);
}

const report = `# Upload check: ${company}, ${role}

Staged ${new Date().toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })} by \`npm run stage\`. Upload only the files in \`private/uploads/${id}/\`.

| File | Tailored original | Uploaded as | SHA-256 (first 16) | Checks | Result |
|---|---|---|---|---|---|
${rows.join('\n')}

To check by hand: \`shasum -a 256\` on both files gives the same fingerprint, and the PDF's text names ${company} and the role.
`;
writeFileSync(path.join(root, 'applications', id, 'upload-check.md'), report);
console.log(report);
if (!ok) { console.error('Upload check FAILED: do not upload. Fix the build, then stage again.'); process.exit(1); }

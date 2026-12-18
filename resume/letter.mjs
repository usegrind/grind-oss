#!/usr/bin/env node
// Builds a cover letter as PDF (to upload) and TXT (to paste), in the CV's style.
//
//   npm run letter -- --file applications/<role>/cover-letter.md --company "Linear" --role "Design Engineer"
//
// The file is the letter as the person approved it: plain paragraphs separated by a blank line,
// links on their own lines. A first line starting "Subject:" is dropped from the PDF.
// Saved to ../Resume/Cover Letters/<Company>/the person - Cover Letter - <Company> - <Role>.pdf (and .txt).

import { LATO } from './fonts.mjs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { person } from './content/base.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const RESUME_DIR = process.env.RESUME_DIR ? path.resolve(process.env.RESUME_DIR) : path.resolve(root, '..', 'Resume');
const folderName = (s) => String(s).replace(/[\/\\:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim();
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function parseArgs(argv) {
  const a = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--file') a.file = argv[++i];
    else if (argv[i] === '--company') a.company = argv[++i];
    else if (argv[i] === '--role') a.role = argv[++i];
    else if (argv[i] === '--out') a.out = argv[++i];
    else throw new Error(`Unknown option ${argv[i]}`);
  }
  if (!a.file || !a.company || !a.role) throw new Error('Usage: --file <letter.md> --company "<Company>" --role "<Role>"');
  return a;
}

// Visible, underlined links, the same as on the CV.
const linkify = (line) => esc(line).replace(/https?:\/\/[^\s<]*[^\s<.,;:!?)]/g, (u) => `<a href="${u}">${u.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}</a>`);

function html(paragraphs) {
  const links = person.links.map((l) => `<a href="${l.url}">${esc(l.label)}</a>`).join(' <span class="sep">·</span> ');
  const body = paragraphs.map((p) => `<p>${p.split('\n').map(linkify).join('<br>')}</p>`).join('\n');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(person.name)} - Cover Letter</title>
${LATO}
<style>
  @page { size: A4; margin: 16mm 18mm; }
  body { margin: 0; font-family: Lato, 'Helvetica Neue', Arial, sans-serif; font-size: 10.2pt; line-height: 1.5; color: #1a1a1a; word-spacing: 0.06em; }
  a { color: #2546c9; text-decoration: underline; text-underline-offset: 1.5pt; }
  h1 { font-size: 22pt; font-weight: 900; letter-spacing: 0.08em; margin: 0 0 2pt; text-transform: uppercase; }
  .contact { color: #555; margin-top: 2pt; }
  .links { margin: 2pt 0 16pt; }
  .links a { font-weight: 700; white-space: nowrap; }
  .sep { color: #aaa; margin: 0 2pt; }
  p { margin: 0 0 8pt; }
</style></head><body>
<header><h1>${esc(person.name)}</h1>
<div class="contact">${esc(person.location)} · ${esc(person.phone)} · <a href="mailto:${person.email}">${esc(person.email)}</a></div>
<div class="links">${links}</div></header>
${body}
</body></html>`;
}

async function main() {
  const a = parseArgs(process.argv.slice(2));
  let text = (await readFile(path.resolve(root, a.file), 'utf8')).replace(/\r/g, '');
  text = text.replace(/^Subject:.*\n+/i, '').trim();
  const paragraphs = text.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const dir = a.out ? path.resolve(a.out) : path.join(RESUME_DIR, 'Cover Letters', folderName(a.company));
  await mkdir(dir, { recursive: true });
  const base = path.join(dir, `${person.name} - Cover Letter - ${folderName(a.company)} - ${folderName(a.role)}`);
  await writeFile(`${base}.txt`, `${text}\n`);
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.setContent(html(paragraphs), { waitUntil: 'load', timeout: 60000 }); await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => document.fonts.ready);
  await page.pdf({ path: `${base}.pdf`, format: 'A4', printBackground: true, preferCSSPageSize: true });
  await browser.close();
  console.log(`${base}.pdf`);
}

main().catch((e) => { console.error(e.message); process.exit(1); });

#!/usr/bin/env node
// Renders a meeting folder's markdown files to PDF: one PDF next to each .md,
// plus "<CODE> - Prep pack.pdf" (README, brief, guide, research, product, interaction) in read order.
// Usage: node to-pdf.mjs "<meeting folder>" [--no-pack]
// Needs pandoc (Homebrew) and Playwright (from the kit's own npm install).
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const PLAYWRIGHT_FROM = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/%20/g, ' ')), '..', '..', '..', 'package.json'); // the kit's own package.json

const dir = path.resolve(process.argv[2] || '.');
const makePack = !process.argv.includes('--no-pack');
if (!fs.existsSync(dir)) { console.error(`Not found: ${dir}`); process.exit(1); }

let chromium;
try {
  ({ chromium } = createRequire(PLAYWRIGHT_FROM)('playwright'));
} catch {
  console.error(`Playwright not found via ${PLAYWRIGHT_FROM}. Run npm install there, or change PLAYWRIGHT_FROM.`);
  process.exit(1);
}

const CSS = `
  @page { size: A4; margin: 18mm 16mm 18mm 16mm; }
  body { font: 10.5pt/1.5 -apple-system, "Helvetica Neue", Arial, sans-serif; color: #1a1a1a; }
  h1 { font-size: 18pt; line-height: 1.25; margin: 0 0 10pt; }
  h2 { font-size: 13pt; margin: 18pt 0 6pt; padding-bottom: 3pt; border-bottom: 1px solid #ddd; }
  h3 { font-size: 11pt; margin: 12pt 0 4pt; }
  h2, h3 { break-after: avoid; }
  p, li { margin: 0 0 5pt; }
  ul, ol { padding-left: 16pt; margin: 0 0 6pt; }
  blockquote { margin: 6pt 0; padding: 6pt 10pt; background: #f4f4f1; border-left: 3px solid #1a1a1a; }
  blockquote p { margin: 0; }
  table { border-collapse: collapse; width: 100%; margin: 6pt 0 10pt; font-size: 9.5pt; }
  th, td { border: 1px solid #d6d6d6; padding: 4pt 6pt; text-align: left; vertical-align: top; }
  th { background: #f4f4f1; }
  tr { break-inside: avoid; }
  code { font: 9pt Menlo, monospace; background: #f4f4f1; padding: 0 2pt; border-radius: 2px; }
  a { color: #1a1a1a; }
  hr { border: 0; border-top: 1px solid #ddd; margin: 14pt 0; }
  .doc + .doc { break-before: page; }
  .src { font-size: 8pt; color: #888; margin-bottom: 4pt; }
`;

const toHtml = (file) =>
  execFileSync('pandoc', ['-f', 'gfm', '-t', 'html', file], { encoding: 'utf8' });

const page = (body, title) =>
  `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title><style>${CSS}</style></head><body>${body}</body></html>`;

const mdFiles = [];
(function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    if (e.name.startsWith('.')) continue;
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (e.name.endsWith('.md')) mdFiles.push(p);
  }
})(dir);

const browser = await chromium.launch();
const tab = await browser.newPage();
const render = async (html, out) => {
  await tab.setContent(html, { waitUntil: 'load' });
  await tab.pdf({ path: out, format: 'A4', printBackground: true, preferCSSPageSize: true });
  console.log(path.relative(dir, out));
};

for (const f of mdFiles) {
  await render(page(toHtml(f), path.basename(f, '.md')), f.replace(/\.md$/, '.pdf'));
}

if (makePack) {
  // Read order: README, brief, guide, then research and product subfolders, then interaction. Notes stay separate.
  const rank = (f) => {
    const r = path.relative(dir, f);
    if (r === 'README.md') return 0;
    if (r === 'brief.md') return 1;
    if (r === 'conversation-guide.md') return 2;
    if (r.startsWith('interaction')) return 4;
    if (r === 'notes.md') return 9;
    return 3;
  };
  const parts = mdFiles.filter((f) => rank(f) < 9).sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  const body = parts
    .map((f) => `<section class="doc"><div class="src">${path.relative(dir, f)}</div>${toHtml(f)}</section>`)
    .join('\n');
  const code = path.basename(dir);
  await render(page(body, `${code} prep pack`), path.join(dir, `${code} - Prep pack.pdf`));
}

await browser.close();

#!/usr/bin/env node
// Builds tailored CVs as PDF (for sending) and TXT (for pasting into forms).
//
//   npm run build                                   all variants, with optional employer omitted cleanly
//   npm run cv -- design-engineer --company "Linear" --role "Design Engineer"
//                                                   one CV filled in, saved to ../Resume/CV/<Company>/
//   add --out <dir> to choose the folder, --jd <file> to rank evidence for a job description, --list to see variant ids

import { LATO } from './fonts.mjs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { person as defaultPerson, experience as defaultExperience, bullets as defaultBullets, projects as defaultProjects, recognition as defaultRecognition, education as defaultEducation } from './content/base.mjs';
import { variants, boldNumbers } from './content/variants.mjs';
import { setting } from './profile-config.mjs';
import { fillTemplate, validateSections, rankEvidence } from './validate.mjs';

const DEFAULT_DATA = {
  person: defaultPerson,
  experience: defaultExperience,
  bullets: defaultBullets,
  projects: defaultProjects,
  recognition: defaultRecognition,
  education: defaultEducation,
};

// The name the CV files start with (profile/config.json identity.file_prefix; stage.mjs uses the same).
const PREFIX = setting('identity.file_prefix', 'Your Name');

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');

// Projects/Resume, beside this repo. Set RESUME_DIR to use another folder.
const RESUME_DIR = process.env.RESUME_DIR ? path.resolve(process.env.RESUME_DIR) : path.resolve(root, '..', 'Resume');

// A company or role name that is safe as a folder or file name, keeping its spelling and capitals.
const folderName = (s) => String(s).replace(/[\/\\:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim();

function parseArgs(argv) {
  const args = { ids: [], company: null, role: null, out: null, jd: null, rank: false, list: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--company') args.company = argv[++i];
    else if (a === '--role') args.role = argv[++i];
    else if (a === '--out') args.out = argv[++i];
    else if (a === '--jd') { args.jd = argv[++i]; args.rank = true; }
    else if (a === '--rank') args.rank = true;
    else if (a === '--list') args.list = true;
    else if (a.startsWith('--')) throw new Error(`Unknown option ${a}`);
    else args.ids.push(a);
  }
  if ((args.company || args.role) && args.ids.length !== 1) {
    throw new Error('Pick exactly one variant when filling in --company or --role. Run with --list to see them.');
  }
  return args;
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const slug = (s) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// **bold** in bullets and summaries (bold the key number or phrase so a reviewer can skim).
// HTML gets <strong>; the plain-text copy drops the asterisks, so parsers and pasted forms see clean text.
const bold = (html) => html.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
const plain = (text) => String(text).replace(/\*\*(.+?)\*\*/g, '$1');

const link = (label, url) => (url ? `<a href="${esc(url)}">${esc(label)}</a>` : esc(label));

// The address as readable text ("github.com/user/repo"), because parsers read text, not link targets.
const bare = (url) => url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
const shownUrl = (url) => (url ? `<span class="url"><span class="sep">·</span>${link(bare(url), url)}</span>` : '');
const dateInline = (d) => (d ? `<span class="dsep">|</span><span class="date">${esc(d)}</span>` : '');

function bulletOf(bullets, id) {
  const text = bullets[id];
  if (!text) throw new Error(`Unknown bullet id "${id}"`);
  return text;
}

/** Resolve optional employer/role, optionally rank evidence for a target role/JD, and validate all sections
 *  for unresolved template tokens before rendering or exporting. */
export function prepareResume(v, ctx = {}, data = DEFAULT_DATA) {
  const d = { ...DEFAULT_DATA, ...data };
  d.bullets = Object.fromEntries(Object.entries(d.bullets).map(([id, text]) => [id, /\{\{/.test(text) && !(/\{\{\s*company\s*\}\}/i.test(text) && !String(ctx.company ?? '').trim()) ? fillTemplate(text, ctx) : text]));   // a bullet may name the employer or the role too; with no employer given it stays as it is, and the check below stops the CV
  const summary = fillTemplate(v.summary, ctx);
  const headline = fillTemplate(v.headline, ctx);
  const tagline = fillTemplate(v.tagline, ctx);

  let expMap = v.experience;
  let projIds = v.projects;
  let rankWarnings = [];
  let rankProfile = null;

  if (ctx.rank || ctx.jobDescription) {
    const ranked = rankEvidence({
      targetRole: ctx.role || v.headline,
      jobDescription: ctx.jobDescription || '',
      experience: v.experience,
      bullets: d.bullets,
      projects: v.projects,
      projectMap: d.projects,
    });
    expMap = ranked.experience;
    projIds = ranked.projects;
    rankWarnings = ranked.warnings;
    rankProfile = ranked.profile;
  }

  const resolved = { ...v, summary, headline, tagline, experience: expMap, projects: projIds };

  // Pre-export validation across every rendered section.
  const sections = [
    { section: 'header.name', text: d.person.name },
    { section: 'header.headline', text: resolved.headline },
    { section: 'header.tagline', text: resolved.tagline },
    { section: 'summary', text: resolved.summary },
  ];
  for (const c of d.experience) {
    const hasShown = c.roles.some((r) => r.id in resolved.experience);
    const isCompact = (resolved.compact || []).includes(c.id);
    if (!hasShown && !isCompact) continue;
    sections.push({ section: `experience.${c.id}`, text: `${c.company} ${c.location || ''} ${c.dates || ''} ${c.note || ''}` });
    for (const r of c.roles) {
      if (r.id in resolved.experience) {
        sections.push({ section: `experience.${c.id}.${r.id}.title`, text: `${r.title} ${r.dates || ''}` });
        for (const bid of resolved.experience[r.id]) {
          sections.push({ section: `experience.${c.id}.${r.id}.${bid}`, text: bulletOf(d.bullets, bid) });
        }
      }
    }
  }
  for (const pid of resolved.projects || []) {
    const p = d.projects[pid];
    if (p) sections.push({ section: `projects.${pid}`, text: `${p.name} ${p.meta || ''} ${p.text || ''}` });
  }
  for (const [k, val] of resolved.skills || []) {
    sections.push({ section: `skills.${k}`, text: `${k}: ${val}` });
  }

  for (const r of (d.recognition || []).filter((x) => (resolved.recognition || []).includes(x.id))) sections.push({ section: `recognition.${r.id}`, text: `${r.title} ${r.meta || ''} ${r.text || ''}` });
  for (const e of eduFor(resolved, d)) sections.push({ section: 'education', text: `${e.title} ${e.text || ''} ${e.meta || ''}` });

  const validation = validateSections(sections);
  return { variant: resolved, data: d, validation, rankWarnings, rankProfile };
}

function renderExperience(v, d) {
  const shown = d.experience.filter((c) => c.roles.some((r) => r.id in v.experience));
  const compact = d.experience.filter((c) => (v.compact || []).includes(c.id));

  const full = shown
    .map((c) => {
      const roles = c.roles
        .filter((r) => r.id in v.experience)
        .map((r) => {
          const items = v.experience[r.id]
            .map((id) => `<li><span class="dash">-</span> ${bold(esc(v.impact && !bulletOf(d.bullets, id).includes('**') ? boldNumbers(bulletOf(d.bullets, id)) : bulletOf(d.bullets, id)))}</li>`)
            .join('');
          const type = r.type ? `<span class="muted"> · ${esc(r.type)}</span>` : '';
          const loc = r.location ? `<span class="muted">, ${esc(r.location)}</span>` : '';
          return `<div class="role${r.sub ? ' sub' : ''}">
            <div class="row"><strong>${esc(r.title)}</strong>${loc}${type}${dateInline(r.dates)}</div>
            ${items ? `<ul>${items}</ul>` : ''}
          </div>`;
        })
        .join('');
      const note = c.note ? `<div class="note">${esc(c.note)}</div>` : '';
      return `<div class="company">
        <div class="row head"><strong class="co">${link(c.company, c.url)}</strong><span class="muted">, ${esc(c.location)}</span>${dateInline(c.dates)}</div>
        ${note}${roles}
      </div>`;
    })
    .join('');

  const earlier = compact.length
    ? `<div class="company compact"><div class="sublabel">Earlier roles</div>${compact
        .map((c) => {
          const titles = c.roles.filter((r) => !r.sub).map((r) => r.title).join(', ');
          const contracts = c.roles.filter((r) => r.sub).map((r) => r.title);
          const extra = contracts.length ? ` (${contracts.join(', ')})` : '';
          return `<div class="row"><strong>${esc(c.company)}</strong>, ${esc(titles)}${esc(extra)}<span class="muted"> · ${esc(c.location)}</span>${dateInline(c.dates)}</div>`;
        })
        .join('')}</div>`
    : '';

  return section('Experience', full + earlier);
}

function renderProjects(v, d) {
  const items = (v.projects || [])
    .map((id) => {
      const p = d.projects[id];
      if (!p) throw new Error(`Unknown project id "${id}"`);
      return `<div class="item">
        <div class="row"><strong>${link(p.name, p.url)}</strong>${shownUrl(p.url)}${dateInline(p.meta)}</div>
        <p>${esc(p.text)}</p>
      </div>`;
    })
    .join('');
  return section('Projects', items);
}

function renderRecognition(v, d) {
  const items = (d.recognition || [])
    .filter((r) => (v.recognition || []).includes(r.id))
    .map(
      (r) => `<div class="item">
        <div class="row"><strong>${link(r.title, r.url)}</strong>${shownUrl(r.url)}${dateInline(r.meta)}</div>
        <p>${esc(r.text)}</p>
      </div>`,
    )
    .join('');
  return section('Awards & recognition', items);
}

function renderSkills(v) {
  const rows = (v.skills || []).map(([k, val]) => `<p class="skill"><strong>${esc(k)}:</strong> ${esc(val)}</p>`).join('');
  return section('Skills', rows);
}

const eduFor = (v, d) => (v.education ? d.education.filter((e) => v.education.includes(e.title)) : d.education);

function renderEducation(v, d) {
  const rows = eduFor(v, d)
    .map((e) => `<div class="row"><strong>${esc(e.title)}</strong> · ${esc(e.text)}${dateInline(e.meta)}</div>`)
    .join('');
  return section('Education & certifications', rows);
}

const section = (title, body) => `<section><h2>${esc(title)}</h2>${body}</section>`;

export function renderHtml(v, ctx = {}, data = DEFAULT_DATA) {
  const { variant, data: d, validation } = prepareResume(v, ctx, data);
  if (!validation.ok) {
    const detail = validation.errors.map((e) => `${e.section}: unresolved token ${e.token} ("${e.excerpt}")`).join('; ');
    throw new Error(`Refusing to render résumé with unresolved placeholders: ${detail}`);
  }
  const renderers = {
    experience: () => renderExperience(variant, d),
    projects: () => renderProjects(variant, d),
    recognition: () => renderRecognition(variant, d),
    skills: () => renderSkills(variant),
    education: () => renderEducation(variant, d),
  };
  const links = (d.person.links || []).map((l) => link(l.label, l.url)).join(' <span class="sep">·</span> ');
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<title>${esc(d.person.name)} - Resume</title>
${LATO}
<style>
  @page { size: A4; margin: 13mm 16mm 13mm; }
  * { box-sizing: border-box; }
  html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { margin: 0; font-family: Lato, 'Helvetica Neue', Arial, sans-serif; font-size: 9.4pt; line-height: 1.38; color: #1a1a1a; word-spacing: 0.06em; }
  a { color: #2546c9; text-decoration: none; }
  header h1 { font-size: 25pt; font-weight: 900; letter-spacing: 0.08em; margin: 0 0 2pt; text-transform: uppercase; }
  .headline { font-size: 11.5pt; }
  .headline strong { font-weight: 700; }
  .contact { color: #555; margin-top: 2pt; }
  .links { margin-top: 2pt; }
  .links a { font-weight: 700; text-decoration: underline; text-underline-offset: 1.5pt; white-space: nowrap; }
  .links .sep { margin: 0 2pt; }
  .sep { color: #aaa; margin: 0 5pt; }
  .dsep { color: #bbb; margin: 0 5pt; }
  section { margin-top: 11pt; }
  h2 { font-size: 8.4pt; letter-spacing: 0.1em; text-transform: uppercase; color: #2546c9; font-weight: 700; margin: 0 0 5pt; padding-bottom: 3pt; border-bottom: 0.6pt solid #d6d9e2; break-after: avoid; }
  .summary p { margin: 0; }
  /* Single-stream semantic row: keeps title and date paired in standard PDF text extraction without column-splitting. */
  .row { display: block; }
  .date { color: #555; white-space: nowrap; }
  .muted { color: #666; }
  .company { margin-bottom: 7pt; break-inside: avoid; }
  .company .head { font-size: 10pt; }
  .co a, .co { color: #1a1a1a; }
  .co a { color: #2546c9; }
  .note { color: #555; font-style: italic; margin: 0 0 2pt; }
  .role { margin: 3pt 0 0 9pt; break-inside: avoid; }
  .role.sub { margin-left: 18pt; }
  ul { margin: 1.5pt 0 0; padding-left: 0; list-style: none; }
  li { margin: 0 0 1.5pt; padding-left: 10pt; text-indent: -7pt; }
  .dash { color: #2546c9; }
  .url { font-weight: 400; }
  .url a { text-decoration: underline; text-underline-offset: 1.5pt; }
  .item { margin-bottom: 5pt; break-inside: avoid; }
  .item p { margin: 1pt 0 0 9pt; }
  .skill { margin: 0 0 2.5pt; }
  .compact .row { margin: 0 0 1.5pt 9pt; }
  .sublabel { font-weight: 700; margin: 2pt 0 2pt; }
</style></head>
<body>
<header>
  <h1>${esc(d.person.name)}</h1>
  <div class="headline"><strong>${esc(variant.headline)}</strong>${variant.tagline ? `<span class="sep">·</span>${esc(variant.tagline)}` : ''}</div>
  <div class="contact">${esc(d.person.location)}<span class="sep">·</span>${esc(d.person.phone)}<span class="sep">·</span><a href="mailto:${esc(d.person.email)}">${esc(d.person.email)}</a></div>
  ${links ? `<div class="links">${links}</div>` : ''}
</header>
<section class="summary"><h2>Summary</h2><p>${bold(esc(variant.summary))}</p></section>
${variant.order.map((s) => renderers[s]()).join('\n')}
</body></html>`;
  return finished(html, unesc(html.slice(html.indexOf('<body>'))));
}

// The last check is on the finished CV itself, so an unfilled token is caught in any field, a phone number or a link too.
const unesc = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
function finished(out, text = out) {
  const { ok, errors } = validateSections([{ section: 'finished CV', text }]);
  if (!ok) throw new Error(`Refusing to export a résumé with unresolved placeholders: ${errors.map((e) => `${e.token} in "${e.excerpt.replace(/<[^>]*>?/g, ' ').trim()}"`).join('; ')}`);
  return out;
}

// Plain text in the same order, for pasting into application forms.
export function renderText(v, ctx = {}, data = DEFAULT_DATA) {
  const { variant, data: d, validation } = prepareResume(v, ctx, data);
  if (!validation.ok) {
    const detail = validation.errors.map((e) => `${e.section}: unresolved token ${e.token} ("${e.excerpt}")`).join('; ');
    throw new Error(`Refusing to export résumé text with unresolved placeholders: ${detail}`);
  }
  const out = [];
  const h = (t) => out.push('', t.toUpperCase(), '');
  out.push(d.person.name.toUpperCase());
  out.push([variant.headline, variant.tagline].filter(Boolean).join(' · '));
  out.push(`${d.person.location} · ${d.person.phone} · ${d.person.email}`);
  if (d.person.links?.length) out.push(d.person.links.map((l) => l.url).join(' · '));
  h('Summary');
  out.push(plain(variant.summary));

  const sections = {
    experience: () => {
      h('Experience');
      const shown = d.experience.filter((c) => c.roles.some((r) => r.id in variant.experience));
      for (const c of shown) {
        out.push(`${c.company}, ${c.location} | ${c.dates}`);
        if (c.note) out.push(c.note);
        for (const r of c.roles.filter((r) => r.id in variant.experience)) {
          const loc = r.location ? `, ${r.location}` : '';
          const type = r.type ? ` · ${r.type}` : '';
          out.push(`${r.title}${loc}${type}${r.dates ? ` | ${r.dates}` : ''}`);
          for (const id of variant.experience[r.id]) out.push(`- ${plain(bulletOf(d.bullets, id))}`);
        }
        out.push('');
      }
      const compact = d.experience.filter((c) => (variant.compact || []).includes(c.id));
      if (compact.length) {
        out.push('Earlier roles');
        for (const c of compact) out.push(`- ${c.company}, ${c.roles.filter((r) => !r.sub).map((r) => r.title).join(', ')} · ${c.location} | ${c.dates}`);
      }
    },
    projects: () => {
      h('Projects');
      for (const id of variant.projects || []) {
        const p = d.projects[id];
        out.push(`${p.name} | ${p.meta}${p.url ? ` | ${p.url}` : ''}`, p.text, '');
      }
    },
    recognition: () => {
      h('Awards & recognition');
      for (const r of (d.recognition || []).filter((r) => (variant.recognition || []).includes(r.id))) out.push(`${r.title} | ${r.meta}`, r.text, '');
    },
    skills: () => {
      h('Skills');
      for (const [k, val] of variant.skills || []) out.push(`${k}: ${val}`);
    },
    education: () => {
      h('Education & certifications');
      for (const e of eduFor(variant, d)) out.push(`${e.title} · ${e.text} | ${e.meta}`);
    },
  };
  for (const s of variant.order) sections[s]();
  return finished(out.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n');
}

export async function countPages(file) {
  const buf = await readFile(file, 'latin1');
  return (buf.match(/\/Type\s*\/Page[^s]/g) ?? []).length;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.list) {
    for (const v of variants) console.log(`${v.id.padEnd(26)} ${v.label}`);
    return;
  }
  const chosen = args.ids.length ? args.ids.map((id) => variants.find((v) => v.id === id) ?? fail(id)) : variants;
  const company = String(args.company ?? '').trim() || null;
  const roleArg = String(args.role ?? '').trim() || null;
  const jdText = args.jd ? await readFile(path.resolve(args.jd), 'utf8') : '';
  const filled = Boolean(company || roleArg);

  const browser = await chromium.launch();
  const page = await browser.newPage();
  try {
    for (const v of chosen) {
      const ctx = { company, role: roleArg ?? v.headline, rank: args.rank, jobDescription: jdText };
      const html = renderHtml(v, ctx);
      const txt = renderText(v, ctx);
      for (const w of prepareResume(v, ctx).rankWarnings) console.warn(`  check: ${w}`);
      const dir = args.out
        ? path.resolve(args.out)
        : company
          ? path.join(RESUME_DIR, 'CV', folderName(company))
          : filled
            ? path.join(root, 'applications', slug(`company-${ctx.role}`))
            : path.join(here, 'output', v.id);
      await mkdir(dir, { recursive: true });

      const base = company
        ? `${PREFIX} - CV - ${folderName(company)} - ${folderName(ctx.role)}`
        : filled ? `${PREFIX} - ${ctx.role} CV` : `${PREFIX} - ${v.label} CV`;
      await page.setContent(html, { waitUntil: 'load', timeout: 60000 });
      await page.evaluate(() => document.fonts.ready);
      const pdfPath = path.join(dir, `${base}.pdf`);
      await page.pdf({
        path: pdfPath,
        format: 'A4',
        printBackground: true,
        preferCSSPageSize: true,
        displayHeaderFooter: false,
      });
      await writeFile(path.join(dir, `${base}.txt`), txt);
      const pages = await countPages(pdfPath);
      console.log(`${v.id.padEnd(26)} ${pages} page${pages === 1 ? '' : 's'}  ${path.relative(root, pdfPath)}`);
    }
  } finally {
    await browser.close();
  }
}

function fail(id) {
  throw new Error(`No variant "${id}". Run with --list to see them.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}

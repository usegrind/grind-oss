
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { addSite, checkSite, listSites, limits as siteLimits } from '../runs/sites.mjs';
import { checkFolder, limits as xLimits } from '../runs/bookmarks.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const KIT = path.resolve(here, '..');
const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const has = (name) => args.includes(name);
const today = opt('--today') || new Date().toLocaleDateString('en-CA');
const fail = (msg, code = 2) => { console.error(msg); process.exit(code); };
const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
const writeJson = (p, v) => writeFileSync(p, JSON.stringify(v, null, 2) + '\n');

const MAP = readJson(path.join(here, 'areas.json'));
const FEATURES = readJson(path.join(here, 'optional-features.json')).features;
const RULES = readJson(path.join(here, 'starter-rules.json'));
const PACES = { steady: 3, fewer: 1, more: 15 };
const SETUP = readJson(path.join(here, 'setup.json'));
const RUNS = readJson(path.join(KIT, 'runs', 'catalogue.json'));
const SPACES = ['jobs', 'leads', 'grants', 'scholarships', 'hackathons'];
const LEAD_GROUPS = ['investors', 'clients', 'collaborations', 'speaking', 'press', 'mentoring', 'community', 'meetings', 'other'];
const LI_KEYS = { invites: 'invites', messages: 'messages', 'easy-apply': 'easyApply' };

function coverageTemplate() {
  const areas = {};
  for (const [id, a] of Object.entries(MAP.areas)) {
    const method = a.kind === 'M';
    areas[id] = {
      title: a.title,
      group: `${id[0]}. ${MAP.groups[id[0]]}`,
      kind: a.kind,
      tier: a.tier,
      status: method ? 'complete' : 'unknown',
      ...(a.tier <= 2 ? { gate_met: false } : {}),
      blocks: a.blocks,
      tracks: a.tracks,
      files: (a.writes || []).filter((w) => w.file).map((w) => ({ path: w.file, ...(w.section ? { section: w.section } : {}) })),
      question: a.question,
      ...(a.follow_ups ? { follow_ups: a.follow_ups } : {}),
      ...(method ? { evidence: 'Method: ships with the kit.' } : {}),
      stale_after_days: a.stale_after_days,
    };
  }
  return {
    _about: 'This person\'s coverage file: one entry per area of the 63-area map, its status, when it was last confirmed and the question for any gap. Made by onboarding from kit/onboarding/areas.json; read by npm run coverage and the gate.',
    version: 1,
    built: null,
    tracks: [],
    statuses: { complete: 'Answered fully enough for every action it covers.', partial: 'Part of it is answered; the question names what is missing.', unknown: 'Nothing on file answers it.', not_applicable: 'Belongs to a track this person is not pursuing.' },
    tiers: { 1: 'Nothing runs without it.', 2: 'Nothing is submitted or sent without it; search, ranking and drafts may run.', 3: 'A gap stops only the item that needs it.' },
    areas,
  };
}

// ---------- --make-coverage-template ----------
if (has('--make-coverage-template')) {
  const p = path.join(KIT, 'templates', 'profile', 'coverage.json');
  writeJson(p, coverageTemplate());
  console.log(`Wrote ${path.relative(process.cwd(), p)} (${Object.keys(MAP.areas).length} areas).`);
  process.exit(0);
}

const wsArg = opt('--workspace');
if (!wsArg) fail('--workspace <dir> is required.');
const ws = path.resolve(wsArg);
const P = (...p) => path.join(ws, ...p);

// ---------- --init ----------
if (has('--init')) {
  const prof = P('profile');
  if (existsSync(prof) && readdirSync(prof).some((f) => !f.startsWith('.'))) fail(`Refused: ${prof} already holds files. Onboarding never writes over a profile.`, 1);
  const src = path.join(KIT, 'templates');
  const copied = [];
  const walk = (from, to) => {
    for (const f of readdirSync(from)) {
      const a = path.join(from, f);
      const b = path.join(to, f);
      if (statSync(a).isDirectory()) { mkdirSync(b, { recursive: true }); walk(a, b); continue; }
      if (existsSync(b)) continue; // never overwrite
      copyFileSync(a, b);
      copied.push(path.relative(ws, b));
    }
  };
  mkdirSync(ws, { recursive: true });
  walk(src, ws);
  mkdirSync(P('applications', '_search'), { recursive: true });
  const cov = coverageTemplate();
  cov.built = today;
  writeJson(P('profile', 'coverage.json'), cov);
  console.log(`Workspace ready in ${ws}: ${copied.length} blank files copied, profile/coverage.json made (${Object.keys(cov.areas).length} areas, all personal ones unknown).`);
  console.log('Next: answer the first-run questions (kit/onboarding/first-run.json), then: node kit/gate/gate.mjs --action search');
  console.log('Runs start only when you ask: no background jobs are installed (scheduled runs are yours to install later; ONBOARDING.md, "Scheduled runs").');
  process.exit(0);
}

const covPath = P('profile', 'coverage.json');
const cfgPath = P('profile', 'config.json');
if (!existsSync(covPath)) fail('No profile/coverage.json: run --init first.');
const cov = readJson(covPath);
const cfg = existsSync(cfgPath) ? readJson(cfgPath) : {};
const setKey = (obj, keys, v) => { const ks = keys.split('.'); let o = obj; for (const k of ks.slice(0, -1)) o = o[k] = o[k] && typeof o[k] === 'object' ? o[k] : {}; o[ks.at(-1)] = v; };
const trackList = (t) => (t === 'all' ? null : t);
const fits = (rule, value) => rule === 'any' || (Array.isArray(rule) && (Array.isArray(value) ? value : [value]).some((v) => rule.some((r) => String(v || '').toLowerCase().includes(String(r).toLowerCase()))));

// ---------- --answers ----------
if (opt('--answers')) {
  const ans = readJson(path.resolve(opt('--answers')));
  const who = ans.confirmed_by || cfg.identity?.short_name || 'the person';
  const log = [];
  const written = new Set();

  if (Array.isArray(ans.tracks)) {
    cfg.tracks = ans.tracks;
    cov.tracks = ans.tracks;
    for (const [id, a] of Object.entries(cov.areas)) {
      const t = trackList(MAP.areas[id].tracks);
      if (t && !t.some((x) => ans.tracks.includes(x)) && a.status === 'unknown') a.status = 'not_applicable';
      if (t && t.some((x) => ans.tracks.includes(x)) && a.status === 'not_applicable') a.status = 'unknown';
    }
  }

  const label = (k) => k.replace(/_/g, ' ');
  const fmt = (v) => (Array.isArray(v) ? v.join(', ') : v && typeof v === 'object' ? Object.entries(v).map(([k, x]) => `${label(k)} ${fmt(x)}`).join('; ') : String(v));
  function appendSection(rel, section, lines) {
    const file = P(rel);
    mkdirSync(path.dirname(file), { recursive: true });
    let text = existsSync(file) ? readFileSync(file, 'utf8') : '';
    if (!section) { writeFileSync(file, text + (text && !text.endsWith('\n') ? '\n' : '') + lines.join('\n') + '\n'); written.add(rel); return; }
    const all = text.split('\n');
    const i = all.findIndex((l) => /^#{1,6}\s/.test(l) && l.replace(/^#+\s*/, '').startsWith(section));
    if (i < 0) text = `${text.replace(/\n*$/, '\n')}\n## ${section}\n\n${lines.join('\n')}\n`;
    else {
      const level = all[i].match(/^#+/)[0].length;
      let j = i + 1;
      while (j < all.length && !new RegExp(`^#{1,${level}}\\s`).test(all[j])) j++;
      while (j > i + 1 && all[j - 1].trim() === '') j--;
      all.splice(j, 0, ...lines);
      text = all.join('\n');
    }
    writeFileSync(file, text);
    written.add(rel);
  }

  for (const [id, a] of Object.entries(ans.answers || {})) {
    const area = cov.areas[id];
    const def = MAP.areas[id];
    if (!area || !def) { console.error(`Unknown area ${id}; skipped.`); continue; }
    area.last_asked = today;
    area.times_asked = (area.times_asked || 0) + 1;
    if (a.reply) { // later, skip, dont_know: the area stays as it is
      area.reply = a.reply;
      area.ask_again_after = a.reply === 'skip' ? new Date(Date.parse(`${today}T00:00:00Z`) + 30 * 86400000).toISOString().slice(0, 10) : a.reply === 'dont_know' ? 'after an outcome needs it' : today;
      log.push(`## ${today} · ${id} ${def.title}\n\nQ: ${def.question}\n\nA: (${a.reply})\n`);
      continue;
    }
    if (a.status === 'not_applicable') { area.status = 'not_applicable'; continue; }
    if (!['complete', 'partial'].includes(a.status)) { console.error(`${id}: status must be complete, partial or not_applicable (or a reply); skipped.`); continue; }
    area.status = a.status;
    if (def.tier <= 2) area.gate_met = a.status === 'complete' ? true : a.gate_met === true;
    if (a.status === 'partial' && a.missing) area.question = `${def.question} Still missing: ${a.missing}`;
    area.last_confirmed = today;
    area.last_confirmed_from = 'answer';
    area.evidence = `Answered by ${who}, ${today}.`;
    delete area.reply; delete area.ask_again_after;
    const values = a.values || {};
    const stamp = `(confirmed by ${who}, ${today})`;
    for (const w of def.writes || []) {
      if (w.file === 'profile/banned.txt' || (w.file && !w.section && w.file.endsWith('.txt'))) {
        if (Array.isArray(values.banned) && values.banned.length) appendSection(w.file, null, values.banned);
      } else if (w.file) {
        const lines = a.text ? [`- ${a.text} ${stamp}`] : Object.entries(values).filter(([k]) => k !== 'banned' && k !== 'cv').map(([k, v]) => `- ${label(k)}: ${fmt(v)} ${stamp}`);
        if (lines.length) appendSection(w.file, w.section, lines);
      } else if (w.config && values[w.value] !== undefined) setKey(cfg, w.config, values[w.value]);
      else if (w.json) {
        const jp = P(w.json);
        const doc = existsSync(jp) ? readJson(jp) : {};
        if (w.key === 'current' && values.city) doc.current = { city: values.city, country: values.country, since: today };
        else if (values[w.value || w.key] !== undefined) doc[w.key] = values[w.value || w.key];
        else continue;
        writeJson(jp, doc);
        written.add(w.json);
      }
    }
    // Search filters come from the person's own words: the titles they go for (D1) and what is close but not theirs (D2).
    const rx = (xs) => ({ source: `\\b(${xs.map((s) => String(s).toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})\\b`, flags: 'i' });
    if (id === 'D1' && Array.isArray(values.titles) && values.titles.length) for (const k of ['find_jobs', 'discover']) setKey(cfg, `search.${k}.want`, rx(values.titles));
    if (id === 'D2' && Array.isArray(values.titles) && values.titles.length) for (const k of ['find_jobs', 'discover']) setKey(cfg, `search.${k}.not`, rx(values.titles));
    if (id === 'D1' && values.field) cfg.field = values.field;
    if (id === 'G4' && Array.isArray(values.segments)) setKey(cfg, 'leads.segments', values.segments);
    if (id === 'J3' && cfg.mode !== 'manual' && cfg.scheduled?.installed !== true) {
      setKey(cfg, 'scheduled.wanted', cfg.scheduled?.wanted ?? true);
      cfg.mode = 'manual';
      console.log('J3: noted that scheduled runs are wanted; the mode stays manual until you install them yourself (ONBOARDING.md, "Scheduled runs").');
    }
    log.push(`## ${today} · ${id} ${def.title}\n\nQ: ${def.question}\n\nA: ${a.text || fmt(values) || a.status}\n\nWritten to: ${(def.writes || []).map((w) => w.file || w.json || `profile/config.json ${w.config}`).join(', ')}\n`);
  }

  for (const [fid, f] of Object.entries(ans.features || {})) {
    const def = FEATURES[fid];
    if (!def) { console.error(`Unknown feature ${fid}; skipped.`); continue; }
    cfg.features = cfg.features || {};
    cfg.features[fid] = { ...def.limits, ...f, enabled: f.enabled === true };
    log.push(`## ${today} · feature ${fid}\n\nQ: ${def.question}\n\nA: ${f.enabled === true ? 'yes' : 'no'}\n`);
  }
  const NOTICES = readJson(path.join(here, 'first-run.json')).notices || [];
  for (const [nid, told] of Object.entries(ans.notices || {})) {
    const n = NOTICES.find((x) => x.id === nid);
    if (!n) { console.error(`Unknown notice ${nid}; skipped.`); continue; }
    if (nid === 'scheduled_runs' && told) setKey(cfg, 'scheduled.told', today);
    log.push(`## ${today} · notice ${nid}\n\nTold: ${n.tell}\n\nThe person: ${told === true ? 'understood' : String(told)}\n`);
  }
  for (const [rid, choice] of Object.entries(ans.rules || {})) {
    const s = RULES.suggestions.find((r) => r.id === rid);
    if (!s) { console.error(`Unknown starter rule ${rid}; skipped.`); continue; }
    const kind = typeof choice === 'object' && choice.edit ? 'edited' : choice === 'accept' ? 'accepted' : 'rejected';
    cfg.rules = cfg.rules || {};
    cfg.rules[rid] = kind;
    if (kind !== 'rejected') appendSection('profile/corrections.md', 'Starter rules', [`- ${rid} (starter, ${kind} ${today}): ${kind === 'edited' ? choice.edit : s.rule}`]);
  }

  // ---------- set-up choices (setup.json): the board and the installer's starting answers ----------
  const refused = [];
  if (ans.setup && typeof ans.setup === 'object') {
    const su = ans.setup, done = [];
    const board = P('answer-board'); mkdirSync(board, { recursive: true });
    const sFile = path.join(board, 'settings.json'), bFile = path.join(board, 'config.json');
    const load = (f) => { try { return readJson(f); } catch { return {}; } };
    const settings = (change) => { const s = load(sFile); change(s); s.updated = new Date().toISOString(); writeJson(sFile, s); };
    const no = (key, why) => { refused.push(`${key}: ${why}`); };
    const clock = (t) => /^([01]\d|2[0-4]):[0-5]\d$/.test(String(t));
    const tracks = (cfg.tracks || []).map((t) => String(t));
    const show = (v) => (Array.isArray(v) ? (v.length ? v.map((x) => (x && typeof x === 'object' ? fmt(x) : String(x))).join('; ') : 'none') : fmt(v));

    // Spaces: the tracks chosen in question 2 are shown and the rest hidden, unless the person says otherwise.
    if (su.spaces !== undefined || tracks.length) {
      const given = su.spaces && typeof su.spaces === 'object' ? su.spaces : {};
      const bad = Object.entries(given).find(([k, v]) => !SPACES.includes(k) || !v || typeof v !== 'object' || (v.colour !== undefined && !SETUP.colours[String(v.colour)] && !Object.values(SETUP.colours).includes(v.colour)));
      if (bad) no('spaces', `"${bad[0]}" is not a space, or its colour is not one of ${Object.values(SETUP.colours).join(', ')}.`);
      else {
        settings((s) => { s.spaces = s.spaces || {}; for (const k of SPACES) { const g = given[k] || {}, cur = (s.spaces[k] = s.spaces[k] || {});
          if (k !== 'jobs') cur.on = g.on !== undefined ? g.on === true : cur.on !== undefined ? cur.on : tracks.some((t) => t === k || t.startsWith(`${k}:`));
          if (g.colour !== undefined) cur.hue = Number(SETUP.colours[String(g.colour)] ? g.colour : Object.entries(SETUP.colours).find(([, n]) => n === g.colour)[0]); } });
        if (su.spaces !== undefined) done.push('spaces');
      }
    }
    if (su.lead_groups !== undefined) {
      if (!Array.isArray(su.lead_groups) || su.lead_groups.some((g) => !LEAD_GROUPS.includes(g))) no('lead_groups', `a list from ${LEAD_GROUPS.join(', ')}.`);
      else { settings((s) => { s.leadGroups = Object.fromEntries(LEAD_GROUPS.map((g) => [g, g === 'other' || su.lead_groups.includes(g)])); }); done.push('lead_groups'); }
    }
    // The plan, hours and kinds of run: kept for the installer. Nothing is installed or switched on here.
    if (su.plan !== undefined) {
      if (!RUNS.plans[su.plan]) no('plan', `one of ${Object.keys(RUNS.plans).join(', ')}.`);
      else if (su.hours && !(clock(su.hours.from) && clock(su.hours.to))) no('plan', 'hours are given as { "from": "08:00", "to": "22:00" }.');
      else { setKey(cfg, 'scheduled.plan', su.plan); if (su.hours) setKey(cfg, 'scheduled.window', `${su.hours.from}-${su.hours.to}`); done.push('plan'); }
    }
    if (su.runs !== undefined) {
      const kinds = RUNS.kinds.map((k) => k.id);
      if (!Array.isArray(su.runs) || su.runs.some((k) => !kinds.includes(k))) no('runs', `a list from ${kinds.join(', ')}.`);
      else { setKey(cfg, 'scheduled.kinds', su.runs); setKey(cfg, 'scheduled.wanted', su.runs.length > 0); if (cfg.scheduled.installed !== true) cfg.mode = 'manual'; done.push('runs'); }
    }
    if (su.job_sites !== undefined) {
      const max = siteLimits().max_sites[cfg.scheduled?.plan] ?? 1, have = listSites(board);
      let sites = null;
      if (!Array.isArray(su.job_sites)) no('job_sites', 'a list of { "name", "address" }.');
      else { try { sites = su.job_sites.map((x) => ({ ...checkSite(x.name, x.address), given: x })); } catch (e) { no('job_sites', e.message); } }
      if (sites) {
        const fresh = sites.filter((c, i) => sites.findIndex((x) => x.id === c.id) === i && !have.some((h) => h.id === c.id));
        if (fresh.length && su.accept_site_risk !== true) no('job_sites', 'not added: the warning in setup.json has to be read to the person and accepted (accept_site_risk: true).');
        else if (have.length + fresh.length > max) no('job_sites', `${have.length + fresh.length} sites, and this plan's runs read ${max} at least once a day. Add fewer.`);
        else { for (const c of fresh) addSite(board, c.given.name, c.given.address, max); done.push('job_sites'); }
      }
    }
    if (su.linkedin_actions !== undefined) {
      if (!Array.isArray(su.linkedin_actions) || su.linkedin_actions.some((k) => !LI_KEYS[k])) no('linkedin_actions', `a list from ${Object.keys(LI_KEYS).join(', ')} (an empty list for none).`);
      else if (su.linkedin_actions.length && su.accept_linkedin_risk !== true) no('linkedin_actions', 'not turned on: the warning in setup.json has to be read to the person and accepted (accept_linkedin_risk: true).');
      else {
        settings((s) => { s.linkedin = Object.fromEntries(Object.entries(LI_KEYS).map(([k, key]) => [key, su.linkedin_actions.includes(k)])); });
        cfg.features = cfg.features || {};
        cfg.features.linkedin_requests = { ...FEATURES.linkedin_requests.limits, ...(cfg.features.linkedin_requests || {}), enabled: su.linkedin_actions.includes('invites') };
        done.push('linkedin_actions');
      }
    }
    if (su.mail_reading !== undefined) {
      cfg.features = cfg.features || {};
      cfg.features.mail_watcher = { ...FEATURES.mail_watcher.limits, ...(cfg.features.mail_watcher || {}), enabled: su.mail_reading === true };
      setKey(cfg, 'scheduled.mail', su.mail_reading === true); done.push('mail_reading');
    }
    if (su.x_bookmarks !== undefined) {
      let folders = null;
      if (!Array.isArray(su.x_bookmarks)) no('x_bookmarks', 'a list of folder names, as X shows them (an empty list for none).');
      else { try { folders = su.x_bookmarks.map((x) => checkFolder(x)).filter((n, i, l) => l.findIndex((x) => x.toLowerCase() === n.toLowerCase()) === i); } catch (e) { no('x_bookmarks', e.message); } }
      if (folders && folders.length > xLimits().max_folders) no('x_bookmarks', `up to ${xLimits().max_folders} folders.`);
      else if (folders && folders.length && su.accept_x_risk !== true) no('x_bookmarks', 'not turned on: the warning in setup.json has to be read to the person and accepted (accept_x_risk: true).');
      else if (folders) {
        settings((s) => { s.bookmarks = { folders, on: folders.length > 0, ...(folders.length ? { accepted: today } : {}) }; });
        cfg.features = cfg.features || {};
        cfg.features.x_bookmarks = { ...(cfg.features.x_bookmarks || {}), enabled: folders.length > 0, folders };
        if (Array.isArray(cfg.scheduled?.kinds)) setKey(cfg, 'scheduled.kinds', folders.length ? [...new Set([...cfg.scheduled.kinds, 'bookmarks'])] : cfg.scheduled.kinds.filter((k) => k !== 'bookmarks'));
        done.push('x_bookmarks');
      }
    }
    if (su.speech_model !== undefined) { cfg.features = cfg.features || {}; cfg.features.speech_model = { enabled: su.speech_model === true }; done.push('speech_model'); }
    if (su.person !== undefined) {
      const pr = su.person || {}, known = { 'she/her': ['she', 'her', 'her'], 'he/him': ['he', 'him', 'his'], 'they/them': ['they', 'them', 'their'] };
      const word = (w) => typeof w === 'string' && /^[\p{L}]{1,12}$/u.test(w);
      const pron = Array.isArray(pr.pronouns) ? pr.pronouns : known[String(pr.pronouns || '').toLowerCase().replace(/\s+/g, '')] || String(pr.pronouns || '').split('/').map((x) => x.trim());
      const list = (v) => (Array.isArray(v) ? v : v ? [v] : []).map((x) => String(x).replace(/\s+/g, ' ').trim()).filter(Boolean);
      const name = String(pr.name || ans.confirmed_by || cfg.identity?.file_prefix || cfg.identity?.short_name || '').trim();
      if (pr.pronouns !== undefined && !(pron.length === 3 && pron.every(word))) no('person', 'pronouns are she/her, he/him, they/them, or three words of your own such as "ze/zir/zir".');
      else if (!name) no('person', 'no name on file yet: answer question 1 first.');
      else if (list(pr.work).length > 12 || [...list(pr.work), ...list(pr.spell), pr.headline || ''].some((x) => String(x).length > 80)) no('person', 'up to 12 names of work, each under 80 characters.');
      else {
        const b = load(bFile), spell = [...new Set([...list(pr.work), ...list(pr.spell)])];
        b.person = { ...(b.person || {}), name, ...(pr.headline ? { headline: String(pr.headline).trim() } : {}), ...(pr.pronouns !== undefined ? { pronouns: pron.map((w) => w.toLowerCase()) } : {}), ...(pr.work !== undefined ? { work: list(pr.work) } : {}), ...(spell.length ? { spell: `${spell.join(', ')}.` } : {}) };
        writeJson(bFile, b); done.push('person');
      }
    }
    cfg.setup = { ...(cfg.setup || {}), ...Object.fromEntries(done.map((k) => [k, today])) };
    for (const k of done) { const q = SETUP.questions.find((x) => x.key === k); log.push(`## ${today} · set-up: ${k}\n\nQ: ${q.ask}${q.notice ? `\n\nNotice read: ${q.notice}` : ''}${q.warning ? `\n\nWarning read: ${q.warning}\n\nAccepted: ${su[q.accept] === true ? 'yes' : 'not needed (nothing turned on)'}` : ''}\n\nA: ${show(su[k])}${k === 'plan' && su.hours ? `; Mac on ${su.hours.from} to ${su.hours.to}` : ''}\n\nWritten to: ${q.records}\n`); }
    if (done.length) console.log(`Set-up recorded: ${done.join(', ')}.${done.includes('runs') && cfg.scheduled.wanted ? ' Nothing was installed: "npm run runs -- install" starts from these answers and asks before installing.' : ''}`);
    if (done.includes('speech_model')) console.log(cfg.features.speech_model.enabled ? 'Speech: run "npm run speech -- install --yes" now (the notice has been read), then "npm run speech".' : 'Speech: not fetched. "npm run speech -- install" fetches it whenever the person likes.');
  }

  cov.built = cov.built || today;
  writeJson(covPath, cov);
  writeJson(cfgPath, cfg);
  if (log.length) appendSection('profile/questions-log.md', null, log);
  console.log(`Recorded ${Object.keys(ans.answers || {}).length} answers for ${who}. Files written: ${[...written, 'profile/coverage.json', 'profile/config.json'].join(', ')}.`);
  if (refused.length) { console.error(`Set-up, not recorded:\n${refused.map((r) => `  - ${r}`).join('\n')}`); process.exit(1); }
  process.exit(0);
}

// ---------- --features ----------
if (has('--features')) {
  let where = [];
  try { where = [readJson(P('profile', 'location.json')).current?.country]; } catch { /* no location yet */ }
  for (const [fid, f] of Object.entries(FEATURES)) {
    const ok = (f.fits.tracks === 'any' || f.fits.tracks.some((t) => (cfg.tracks || []).includes(t))) && fits(f.fits.fields, cfg.field) && fits(f.fits.countries, where);
    const state = cfg.features?.[fid]?.enabled === true ? 'ON' : cfg.features?.[fid] ? 'off (answered no)' : 'off (not asked)';
    console.log(`${ok ? 'fits ' : 'n/a  '} ${fid.padEnd(19)} ${state.padEnd(18)} ${ok && !cfg.features?.[fid] ? f.question : ''}`);
  }
  process.exit(0);
}

// ---------- --setup ----------
if (has('--setup')) {
  const tracks = cfg.tracks || [], asked = cfg.setup || {};
  const fit = (q) => (q.id === 'lead_groups' ? tracks.some((t) => t === 'leads' || t.startsWith('leads:')) : ['linkedin_actions', 'x_bookmarks'].includes(q.id) ? tracks.includes('jobs') || tracks.some((t) => t === 'leads' || t.startsWith('leads:')) : true);
  const open = SETUP.questions.filter((q) => fit(q) && !asked[q.key]);
  console.log(open.length ? `Set-up: ${open.length} still to ask (a few at a time; each can be changed later on the board's Settings page).` : 'Set-up: everything has been asked. The board\'s Settings page changes any of it.');
  for (const q of SETUP.questions) {
    if (!fit(q)) continue;
    console.log(`  ${asked[q.key] ? `done ${asked[q.key]}` : 'to ask        '}  ${q.id}\n      ${q.ask}${q.notice && !asked[q.key] ? `\n      Read this first, in full: ${q.notice}` : ''}${q.warning && !asked[q.key] ? `\n      Read this first, in full: ${q.warning}\n      Record it only with their plain yes ("${q.accept}": true).` : ''}`);
  }
  process.exit(0);
}

// ---------- --next ----------
if (has('--next')) {
  const pace = opt('--pace') || cfg.questions?.pace || 'steady';
  if (!PACES[pace]) fail(`--pace must be one of ${Object.keys(PACES).join(', ')}.`);
  const run = spawnSync(process.execPath, [P('scripts', 'coverage.mjs'), '--json', '--today', today], { cwd: ws, encoding: 'utf8' });
  if (run.status !== 0) fail(`scripts/coverage.mjs failed: ${run.stderr || run.stdout}`);
  const gaps = JSON.parse(run.stdout).gaps;
  const qfile = P('applications', '_search', `${today}-questions.md`);
  const gateIds = existsSync(qfile) ? [...(readFileSync(qfile, 'utf8').match(/<!-- gate:start -->[\s\S]*?<!-- gate:end -->/)?.[0] || '').matchAll(/\*\*([A-J]\d{1,2})\*\*/g)].map((m) => m[1]) : [];
  const safety = readJson(path.join(KIT, 'gate', 'gate.json')).safety_critical.areas;
  const due = gaps.filter((g) => { const a = cov.areas[g.id]; return !(a.ask_again_after && a.ask_again_after !== today && (a.ask_again_after > today || !/^\d/.test(a.ask_again_after))); });
  const rank = (g) => [gateIds.includes(g.id) ? 0 : 1, g.tier, safety.includes(g.id) ? 0 : 1, -(g.blocks || []).length];
  due.sort((x, y) => { const a = rank(x); const b = rank(y); for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i]; return x.id.localeCompare(y.id, 'en', { numeric: true }); });
  const askedToday = Object.values(cov.areas).filter((a) => a.last_asked === today && a.status !== 'complete').length;
  const maxOpen = cfg.questions?.max_open ?? 6;
  const open = Object.values(cov.areas).filter((a) => a.last_asked && (a.status === 'unknown' || a.status === 'partial')).length;
  let room = pace === 'more' ? PACES.more : Math.max(0, PACES[pace] - askedToday);
  let pick = due.slice(0, room);
  if (pace !== 'more' && open >= maxOpen) pick = pick.filter((g) => g.tier <= 2); // the drip pauses; blocking questions still come
  if (!pick.length) { console.log(`No questions due now (pace ${pace}, ${askedToday} asked today, ${open} open).`); process.exit(0); }
  console.log(`Next ${pick.length} question(s), pace ${pace}${gateIds.length ? ', gate questions first' : ''}:`);
  for (const g of pick) {
    console.log(`  ${g.id.padEnd(3)} [tier ${g.tier}${safety.includes(g.id) ? ', safety-critical' : ''}] ${g.title}\n      ${g.question}\n      Why: it unblocks ${g.blocks?.length ? g.blocks.join(', ') : 'better drafts and ranking'}. You can also answer later, skip, not applicable, or don't know.`);
    if (!has('--dry')) { const a = cov.areas[g.id]; a.last_asked = today; a.times_asked = (a.times_asked || 0) + 1; }
  }
  if (!has('--dry')) writeJson(covPath, cov);
  process.exit(0);
}

fail('Nothing to do. Use --init, --answers <file>, --next, --setup, --features or --make-coverage-template (see the top of this file).');

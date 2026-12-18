// Pre-export content validation, optional-employer summary resolution, and role-aware evidence ranking
// for Grind's résumé renderer (resume/build.mjs). Pure module, zero side effects.

// Recognized unresolved template tokens (deliberately narrow so valid bracketed prose like "[B2B SaaS]"
// or "[Q2 2025]" is never blocked).
const TOKEN_PATTERNS = [
  /\{\{[^{}\n]{0,60}\}\}/g,
  /\[\s*(?:Your [^\]\n]{1,40}|Company|Role|Company Name|Role Title|Target Company|Target Role|Employer Name|Employer|Job Title|Hiring Manager|Insert [^\]]{1,40}|TBD|TODO|PLACEHOLDER)\s*\]/gi,
  /<\s*(?:Company Name|Role Title|Target Company|Target Role|Employer Name)\s*>/gi,
  // The starter CV's own words (kit/templates/resume/content), each exactly as it stands there, and its stand-in link.
  /\[(?:City, Country|City|Phone|you@example\.com|Portfolio|Year|Qualification|School|Skill group|Skills, comma separated|Current or last employer|Previous employer|The true title that fits|Two or three sentences in your own words\.|What you did[^\]\n]{0,80}|A second piece of work at this employer\.)\]/g,
  /https:\/\/example\.com(?![\w.-])/g,
];

/** Resolve {{company}} and {{role}} tokens cleanly. Target employer is optional:
 *  when missing or whitespace-only, omit the employer clause naturally instead of injecting "[Company Name]". */
export function fillTemplate(text, ctx = {}) {
  const company = String(ctx.company ?? '').trim();
  const role = String(ctx.role ?? '').trim();
  let out = String(text ?? '');

  if (company) {
    out = out.replace(/\{\{\s*company\s*\}\}/gi, () => company);
  } else {
    // Cleanly remove employer-dependent phrases without dropping the rest of the summary.
    out = out
      .replace(/\s+at\s+\{\{\s*company\s*\}\}/gi, '')
      .replace(/\s+for\s+\{\{\s*company\s*\}\}/gi, '')
      .replace(/\s+to\s+\{\{\s*company\s*\}\}/gi, '')
      .replace(/\{\{\s*company\s*\}\}/gi, '');
  }

  if (role) {
    out = out.replace(/\{\{\s*role\s*\}\}/gi, () => role);
  } else {
    // If neither role nor company is supplied, drop a trailing closing sentence that only served to name them.
    out = out
      .replace(/\s*[^.!?]*\{\{\s*role\s*\}\}[^.!?]*[.!?]?/gi, '')
      .replace(/\{\{\s*role\s*\}\}/gi, '');
  }

  // Clean up any double spaces or awkward "the <Role> role." -> "a <Role> role." when company was omitted.
  if (!company && role) {
    const escRole = role.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(`\\bto the (${escRole}) role\\b`, 'g'), `to ${/^(?:[aeio]|un(?!i))/i.test(role) ? 'an' : 'a'} $1 role`);
  }
  return out.replace(/\s{2,}/g, ' ').replace(/\s+([.,;!?])(?=\s|$)/g, '$1').trim();
}

/** Detect recognized unresolved template tokens across structured résumé sections before rendering/exporting.
 *  sections: Array<{ section: string, text: string }> */
export function validateSections(sections = []) {
  const errors = [];
  for (const item of sections) {
    if (!item || typeof item.text !== 'string' || !item.text) continue;
    for (const re of TOKEN_PATTERNS) {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(item.text)) !== null) {
        const start = Math.max(0, m.index - 24);
        const end = Math.min(item.text.length, m.index + m[0].length + 24);
        errors.push({
          section: item.section,
          token: m[0],
          excerpt: item.text.slice(start, end).trim(),
        });
      }
    }
  }
  return { ok: errors.length === 0, errors };
}

// ---- P1: Role-aware evidence ranking (facts, ownership, dates, metrics and product status never altered) ----

const ROLE_PROFILES = [
  {
    id: 'ai-product-design',
    match: /\b(ai[- ]?native|ai product|llm|agentic|machine learning|generative ai|copilot)\b/i,
    bulletTerms: [/\b(ai|llm|agent|prompt|mcp|model|workflow|transparen|research|user|evaluat|conversational)\b/gi],
    projectTerms: [/\b(ai|llm|agent|prompt|mcp|alpha|assistant|model|local-first)\b/gi],
    openingLead: 'AI product design',
  },
  {
    id: 'design-engineering',
    match: /\b(design engineer|ui engineer|frontend|prototyp|creative technologist|design technologist)\b/i,
    bulletTerms: [/\b(shipped|built|prototype|component|design system|ci|test|token|architecture|engineer|interactive|web|macos|code)\b/gi],
    projectTerms: [/\b(shipped|signed|notarized|ci|test|homebrew|live|web|macos|browser|design system|release|alpha|prototype)\b/gi],
    openingLead: 'design engineering',
  },
  {
    id: 'creative-leadership',
    match: /\b(creative director|chief creative|head of design|vp of design|vp,? design|design director|design leader|design manager|chief of staff)\b/i,
    bulletTerms: [/\b(team|led|directed|raised|budget|audience|community|hired|mentored|brand|strategy|creative direction|assets|growth|launch)\b/gi],
    projectTerms: [/\b(brand|campaign|community|lead|world|direction|launch)\b/gi],
    openingLead: 'creative leadership',
  },
  {
    id: 'senior-product-design',
    match: /\b(product designer|senior product|staff product|principal product|ux designer|b2b|saas|fintech|growth)\b/i,
    bulletTerms: [/\b(redesigned|onboarding|workflow|signup|approval|conversion|usability|research|dashboard|flow|outcome|reduced|increased|cut|lifted|%|\d+x)\b/gi],
    projectTerms: [/\b(platform|dashboard|workflow|system|screens|components|users|b2b|saas)\b/gi],
    openingLead: 'product design',
  },
];

export function detectRoleProfile(targetRole = '', jobDescription = '') {
  const combined = `${String(targetRole || '')} ${String(jobDescription || '')}`.trim();
  if (!combined) return null;
  // Check targetRole first so an explicit role title wins over incidental words in a long JD.
  for (const p of ROLE_PROFILES) if (p.match.test(String(targetRole || ''))) return p;
  for (const p of ROLE_PROFILES) if (p.match.test(combined)) return p;
  return null;
}

function scoreText(text, patterns, jdKeywords = []) {
  const s = String(text || '');
  let score = 0;
  for (const re of patterns) {
    re.lastIndex = 0;
    const hits = s.match(re);
    if (hits) score += hits.length * 3;
  }
  // Reward concrete action -> outcome signals (numbers / percentages) without penalizing missing metrics to 0.
  if (/\b\d+(?:[.,]\d+)?%|\$\d+|\b\d+\+/.test(s)) score += 2;
  const lower = s.toLowerCase();
  for (const kw of jdKeywords) if (kw && lower.includes(kw)) score += 2;
  return score;
}

function extractJdKeywords(jd = '') {
  const stop = new Set(['about', 'their', 'which', 'would', 'there', 'where', 'these', 'those', 'using', 'build', 'working', 'experience', 'years', 'strong', 'ability', 'skills', 'teams']);
  const words = String(jd || '').toLowerCase().match(/\b[a-z][a-z0-9-]{4,}\b/g) || [];
  const freq = new Map();
  for (const w of words) if (!stop.has(w)) freq.set(w, (freq.get(w) || 0) + 1);
  return [...freq.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([w]) => w);
}

/** Rank existing bullets and projects by relevance to the target role / JD without altering any fact,
 *  date, ownership, metric, or product status (prototype / private alpha / shipped).
 *  Also flags ambiguous or conflicting team counts in warnings for human review. */
export function rankEvidence({ targetRole = '', jobDescription = '', experience = {}, bullets = {}, projects = [], projectMap = {} } = {}) {
  const profile = detectRoleProfile(targetRole, jobDescription);
  const warnings = [];

  // Flag conflicting team-size claims across bullets for human review rather than silently editing facts.
  const teamCounts = new Set();
  for (const ids of Object.values(experience)) {
    for (const id of ids || []) {
      const t = String(bullets[id] || '');
      for (const m of t.matchAll(/\bteam of (\d+)\b/gi)) teamCounts.add(m[1]);
    }
  }
  if (teamCounts.size > 1) {
    warnings.push(`Conflicting team counts found (${[...teamCounts].join(', ')}): review source facts before exporting.`);
  }

  if (!profile) {
    return { profile: null, experience, projects, warnings };
  }

  const jdKeywords = extractJdKeywords(jobDescription);
  const rankedExperience = {};
  for (const [roleId, ids] of Object.entries(experience)) {
    rankedExperience[roleId] = [...(ids || [])]
      .map((id, idx) => ({ id, idx, score: scoreText(bullets[id] || '', profile.bulletTerms, jdKeywords) }))
      .sort((a, b) => b.score - a.score || a.idx - b.idx)
      .map((x) => x.id);
  }

  const rankedProjects = [...(projects || [])]
    .map((id, idx) => {
      const p = projectMap[id];
      const text = p ? `${p.name || ''} ${p.meta || ''} ${p.text || ''}` : '';
      return { id, idx, score: scoreText(text, profile.projectTerms, jdKeywords) };
    })
    .sort((a, b) => b.score - a.score || a.idx - b.idx)
    .map((x) => x.id);

  return { profile: profile.id, experience: rankedExperience, projects: rankedProjects, warnings };
}

// Your CV families and versions, as you defined them with the resume-sensei skill (profile/config.json cv): one entry
// per family and version, with the ids your cv.versions patterns give ({family}, {family}-1p, ...). Replace [brackets].

const general = {
  id: 'general',
  label: '[Your field] CV',
  headline: '[The true title that fits]',
  tagline: '',
  summary: '[Two or three sentences in your own words.]',
  order: ['experience', 'skills', 'education'],
  projectsTitle: 'Projects',
  projects: [],
  experience: { job1: ['job1.main', 'job1.second'], job2: ['job2.main'] },
  compact: [],
  recognition: [],
  skills: [['[Skill group]', '[Skills, comma separated]']],
};

export const variants = [
  general,
  { ...general, id: 'general-1p', label: '[Your field] CV, one page', experience: { job1: ['job1.main'], job2: ['job2.main'] } },
  { ...general, id: 'general-impact', label: '[Your field] CV, with impact', impact: true },
];

// Which families are in a version test, and the split, live in profile/config.json cv (russian-roulette reads them).

// Bold amounts, counts and percentages that carry a sign of scale (+, %, a currency, K or M, or a thousands comma).
export const boldNumbers = (t) => t.replace(/(?<![\w*$])(?<!out of )((?:US\$|€|£|\$)?\d(?:\d|,\d|\.\d)*(?:K|M)?\+?%?)(?![\w*]| out of)/g,
  (m, n) => (/^(US\$|€|£|\$)|[KM+%,]/.test(n) ? `**${n}**` : m));

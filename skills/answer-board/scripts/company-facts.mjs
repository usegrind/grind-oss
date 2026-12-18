
// Country names with the words that point to them: other names, big cities, and for the US and Canada the state and
// province codes as they are written after a city ("Redmond, WA"). Checked as whole words, case kept for the codes.
const PLACES = [
  ['United States', ['United States', 'USA', 'U.S.', 'US', 'New York', 'NYC', 'San Francisco', 'SF', 'Bay Area', 'Palo Alto', 'Mountain View', 'Seattle', 'Redmond', 'Austin', 'Boston', 'Chicago', 'Los Angeles', 'Denver', 'Atlanta', 'Miami', 'Washington DC', 'San Jose', 'San Diego', 'Portland', 'Dallas', 'Houston'], ['CA', 'NY', 'WA', 'TX', 'MA', 'IL', 'CO', 'GA', 'FL', 'OR', 'NC', 'VA', 'PA', 'NJ', 'UT', 'AZ', 'DC', 'MN', 'OH', 'MI']],
  ['Canada', ['Canada', 'Toronto', 'Vancouver', 'Montreal', 'Ottawa', 'Calgary', 'Waterloo'], ['ON', 'BC', 'QC', 'AB']],
  ['United Kingdom', ['United Kingdom', 'UK', 'U.K.', 'Britain', 'England', 'Scotland', 'Wales', 'London', 'Manchester', 'Bristol', 'Leeds', 'Edinburgh', 'Glasgow', 'Cambridge', 'Oxford', 'Birmingham', 'Belfast']],
  ['Ireland', ['Ireland', 'Dublin', 'Cork', 'Galway']],
  ['Australia', ['Australia', 'Sydney', 'Melbourne', 'Brisbane', 'Perth', 'Adelaide', 'Canberra'], ['NSW', 'VIC', 'QLD', 'SA', 'ACT']],
  ['New Zealand', ['New Zealand', 'Auckland', 'Wellington', 'Christchurch']],
  ['Singapore', ['Singapore']],
  ['United Arab Emirates', ['United Arab Emirates', 'UAE', 'Dubai', 'Abu Dhabi']],
  ['Germany', ['Germany', 'Berlin', 'Munich', 'Hamburg', 'Cologne', 'Frankfurt', 'Stuttgart', 'Düsseldorf', 'Dusseldorf', 'Erlangen']],
  ['France', ['France', 'Paris', 'Lyon']],
  ['Netherlands', ['Netherlands', 'Amsterdam', 'Rotterdam', 'Utrecht', 'The Hague', 'Eindhoven']],
  ['Spain', ['Spain', 'Madrid', 'Barcelona', 'Valencia', 'Malaga', 'Málaga']],
  ['Portugal', ['Portugal', 'Lisbon', 'Porto']],
  ['Italy', ['Italy', 'Milan', 'Rome']],
  ['Sweden', ['Sweden', 'Stockholm', 'Gothenburg', 'Malmö', 'Malmo']],
  ['Norway', ['Norway', 'Oslo']],
  ['Denmark', ['Denmark', 'Copenhagen', 'Aarhus']],
  ['Finland', ['Finland', 'Helsinki', 'Espoo']],
  ['Switzerland', ['Switzerland', 'Zurich', 'Zürich', 'Geneva', 'Basel']],
  ['Austria', ['Austria', 'Vienna']],
  ['Belgium', ['Belgium', 'Brussels', 'Antwerp', 'Ghent']],
  ['Poland', ['Poland', 'Warsaw', 'Krakow', 'Kraków', 'Wroclaw', 'Wrocław', 'Gdansk']],
  ['Czechia', ['Czechia', 'Czech Republic', 'Prague', 'Brno']],
  ['Lithuania', ['Lithuania', 'Vilnius', 'Kaunas']],
  ['Estonia', ['Estonia', 'Tallinn']],
  ['Latvia', ['Latvia', 'Riga']],
  ['Romania', ['Romania', 'Bucharest', 'Cluj']],
  ['Bulgaria', ['Bulgaria', 'Sofia']],
  ['Serbia', ['Serbia', 'Belgrade']],
  ['Greece', ['Greece', 'Athens']],
  ['Cyprus', ['Cyprus', 'Limassol', 'Nicosia']],
  ['Hungary', ['Hungary', 'Budapest']],
  ['Israel', ['Israel', 'Tel Aviv']],
  ['Turkey', ['Turkey', 'Türkiye', 'Istanbul']],
  ['Saudi Arabia', ['Saudi Arabia', 'Riyadh', 'Jeddah']],
  ['Qatar', ['Qatar', 'Doha']],
  ['India', ['India', 'Bengaluru', 'Bangalore', 'Mumbai', 'Delhi', 'Hyderabad', 'Pune', 'Gurgaon', 'Gurugram', 'Chennai']],
  ['Japan', ['Japan', 'Tokyo', 'Osaka']],
  ['South Korea', ['South Korea', 'Korea', 'Seoul']],
  ['China', ['China', 'Shanghai', 'Beijing', 'Shenzhen']],
  ['Hong Kong', ['Hong Kong']],
  ['Thailand', ['Thailand', 'Bangkok']],
  ['Malaysia', ['Malaysia', 'Kuala Lumpur']],
  ['Indonesia', ['Indonesia', 'Jakarta']],
  ['Philippines', ['Philippines', 'Manila']],
  ['Vietnam', ['Vietnam', 'Ho Chi Minh', 'Hanoi']],
  ['Mexico', ['Mexico', 'Mexico City', 'Guadalajara']],
  ['Brazil', ['Brazil', 'São Paulo', 'Sao Paulo', 'Rio de Janeiro']],
  ['Colombia', ['Colombia', 'Bogotá', 'Bogota', 'Medellín', 'Medellin']],
  ['Argentina', ['Argentina', 'Buenos Aires']],
  ['Chile', ['Chile', 'Santiago']],
  ['Nigeria', ['Nigeria', 'Lagos']],
  ['Kenya', ['Kenya']],
  ['South Africa', ['South Africa', 'Cape Town', 'Johannesburg']],
  ['Ghana', ['Ghana', 'Accra']],
  ['Egypt', ['Egypt', 'Cairo']],
];
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Short all-capital names (US, UK, UAE, SF, NYC) are matched with their case kept, so the word "us" is not a country.
const caps = (n) => /^[A-Z.]{2,4}$/.test(n);
const alt = (list) => list.map(esc).sort((a, b) => b.length - a.length).join('|');
const WORDS = PLACES.map(([c, names, codes]) => [c,
  new RegExp(`(?:^|[^\\p{L}])(?:${alt(names.filter((n) => !caps(n)))})(?![\\p{L}])`, 'iu'),
  names.some(caps) ? new RegExp(`(?:^|[^\\p{L}])(?:${alt(names.filter(caps))})(?![\\p{L}.])`, 'u') : null,
  codes ? new RegExp(`,\\s*(?:${codes.join('|')})(?![A-Za-z])`) : null]);

// The countries a place line names, in the order written.
export function countriesOf(text) {
  const t = String(text || ''); if (!t) return [];
  const found = [];
  for (const [c, words, acronyms, codes] of WORDS) {
    const at = [words, acronyms, codes].filter(Boolean).map((re) => re.exec(t)?.index ?? -1).filter((i) => i >= 0);
    if (at.length) found.push([Math.min(...at), c]);
  }
  return found.sort((a, b) => a[0] - b[0]).map((x) => x[1]);
}

const ANYWHERE = /\b(anywhere|worldwide|world-wide|globally|global remote|any country|any time ?zone|work from anywhere)\b/i;
const NOT_A_RULE = /regard(less)? (to|of)|discriminat|protected (class|characteristic|status)|equal opportunity|e-?verify|reasonable accommodation/i;
const ASKS = /\b(must|only|required|requires?|need(s|ed)? to|eligib|open to|restricted to|limited to|hold|have to be)\b/i;
const WHO = /\b(citizens?|citizenship|permanent residen(t|ts|cy)|green card|security clearance|(?:sc|dv|nv1|nv2|ts\/sci|baseline) clear(ed|ance)|nationals? only)\b/i;

export function citizenLine(text) {
  for (const s of String(text || '').split(/(?<=[.!?;])\s+|\n+/)) {
    if (s.length < 12 || s.length > 600 || !WHO.test(s) || NOT_A_RULE.test(s)) continue;
    if (ASKS.test(s)) return s.trim().replace(/\s+/g, ' ').slice(0, 220);
  }
  return '';
}

// One role's facts, from its queue entry (location, work mode, the runs' notes) and, when given, its saved posting.
export function roleFacts(e, { home = '', posting = '' } = {}) {
  if (!e) return {};
  const place = `${e.location || ''}`, mode = `${e.work_mode || ''}`, notes = [e.note, e.notes, e.score_note, e.status].filter(Boolean).join(' ');
  let countries = countriesOf(place);
  const remote = /remote/i.test(mode) || /\bremote\b/i.test(place);
  const fromHome = remote && home && countries.includes(home);
  if (fromHome) countries = countries.filter((c) => c !== home);
  let visa = '';   // '' = not known
  if (fromHome || /no visa needed(?! if\b)/i.test(notes) || (home && countries.length && countries.includes(home)) || (remote && ANYWHERE.test(`${place} ${notes}`) && !countries.length)) visa = 'none';
  else if (countries.length && home && !countries.includes(home)) visa = 'needs';
  const line = citizenLine(notes) || citizenLine(posting);
  return { ...(countries.length ? { countries } : {}), remote, ...(visa ? { visa } : {}), ...(line ? { citizen: line } : {}) };
}

// "$45M", "US$1.2 billion", "$720 million", "$900K" -> a number of US dollars. Only dollar figures are read.
export function dollars(text) {
  const m = String(text || '').match(/(?:US)?\$\s?(\d+(?:[.,]\d+)?)\s?(billion|bn|b|million|mn|m|thousand|k)?\b/i);
  if (!m) return 0;
  const n = Number(m[1].replace(',', '.')), u = (m[2] || '').toLowerCase();
  return Math.round(n * (/^b/.test(u) ? 1e9 : /^m/.test(u) ? 1e6 : /^(k|thousand)/.test(u) ? 1e3 : 1));
}

const key = (s) => String(s || '').toLowerCase().replace(/\(.*?\)/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();

// Companies on the board, each with what its roles say and what is on file about its money.
//   roles:   [{ company, facts }]  every role the board lists (open questions and held roles)
//   funding: { "<company>": { valuation, raised, lastDate, lastType, lastAmount, employees, source, url, checked } }  looked up by hand (Crunchbase)
//   news:    [{ company, why, published, source }]  funding news the feeds run found
export function buildCompanies({ roles = [], funding = {}, news = [] } = {}) {
  const out = {};
  for (const r of roles) {
    if (!r.company) continue;
    const c = (out[r.company] ||= { countries: [], remote: false, visa: '', citizen: '' }), f = r.facts || {};
    for (const x of f.countries || []) if (!c.countries.includes(x)) c.countries.push(x);
    if (f.remote) c.remote = true;
    if (f.visa === 'needs' || (f.visa === 'none' && !c.visa)) c.visa = f.visa;   // one role that needs a visa is enough
    if (f.citizen && !c.citizen) c.citizen = f.citizen;
  }
  const byKey = new Map(Object.keys(out).map((n) => [key(n), n]));
  for (const [name, f] of Object.entries(funding)) {
    const n = out[name] ? name : byKey.get(key(name)); if (!n || !f) continue;
    const c = out[n];
    // What it is "worth" for the size filters: a valuation when one is on file, otherwise the total it has raised. The
    // only valuation Crunchbase gives is the one at the IPO, which can be decades old, so the larger of the two is used
    // and the page says which it is.
    const val = Number(f.valuation) || 0, raised = Number(f.raised) || 0;
    if (val > 0 && val >= raised) { c.worth = val; c.worthBasis = f.valuationBasis ? `valuation ${f.valuationBasis}` : 'valuation'; }
    else if (raised > 0) { c.worth = raised; c.worthBasis = 'total raised'; }
    if (f.lastDate) c.lastRaise = { date: String(f.lastDate).slice(0, 10), ...(Number(f.lastAmount) > 0 ? { amount: Number(f.lastAmount) } : {}), ...(f.lastType ? { round: f.lastType } : {}), source: f.source || 'Crunchbase', ...(f.url ? { url: f.url } : {}) };
    if (f.employees) c.employees = f.employees;
    c.moneySource = f.source || 'Crunchbase'; if (f.checked) c.moneyChecked = f.checked;
  }
  for (const item of news) {   // newest funding news per company; it also gives a size when nothing else is on file
    const n = byKey.get(key(item.company)); if (!n || !item.published) continue;
    const c = out[n], date = String(item.published).slice(0, 10), amount = dollars(item.why);
    if (!c.lastRaise || date > c.lastRaise.date) c.lastRaise = { date, ...(amount ? { amount } : {}), source: item.source || 'news', note: String(item.why || '').slice(0, 160) };
    if (!c.worth && amount) { c.worth = amount; c.worthBasis = 'total raised'; c.moneySource = item.source || 'news'; }
  }
  return out;
}

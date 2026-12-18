// Reading and safely updating profile/outcomes.csv (no dependencies).
//
// The file uses CRLF line endings and RFC 4180 quoting. updateRow() rewrites one
// record and leaves every other byte of the file as it was, so a bad edit can never
// damage another row, and rows are never deleted.

// Parse into records that keep their raw text span, so one record can be replaced in place.
export function parseRecords(text) {
  const records = []; let fields = [], cell = '', q = false, start = 0;
  const end = (i) => { fields.push(cell); records.push({ fields, start, end: i }); fields = []; cell = ''; };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; }
    else if (c === '"') q = true;
    else if (c === ',') { fields.push(cell); cell = ''; }
    else if (c === '\r' && text[i + 1] === '\n') { end(i); i++; start = i + 1; }
    else if (c === '\n') { end(i); start = i + 1; }
    else cell += c;
  }
  if (cell || fields.length) end(text.length);
  return records.filter((r) => r.fields.some((x) => x.trim()));
}

export function parseCsv(text) {
  const [head, ...body] = parseRecords(text);
  if (!head) return [];
  const cols = head.fields.map((h) => h.trim());
  return body.map((r) => Object.fromEntries(cols.map((h, i) => [h, (r.fields[i] || '').trim()])));
}

export const csvField = (v) => {
  const s = String(v ?? '');
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

// Replace the fields named in `changes` on the row whose id matches. Unknown columns are an error
// (a typo must not silently do nothing). Returns the new file text.
export function updateRow(text, id, changes) {
  const records = parseRecords(text);
  const cols = records[0].fields.map((h) => h.trim());
  const unknown = Object.keys(changes).filter((k) => !cols.includes(k));
  if (unknown.length) throw new Error(`No such column(s) in outcomes.csv: ${unknown.join(', ')}`);
  const matches = records.slice(1).filter((r) => (r.fields[0] || '').trim() === id);
  if (matches.length !== 1) throw new Error(matches.length ? `${matches.length} rows have id ${id}; fix by hand` : `No row with id ${id}`);
  const rec = matches[0];
  const fields = cols.map((_, i) => rec.fields[i] ?? '');
  for (const [k, v] of Object.entries(changes)) fields[cols.indexOf(k)] = v;
  return text.slice(0, rec.start) + fields.map(csvField).join(',') + text.slice(rec.end);
}

// "2026-10-28T11:10Z" or any ISO time -> Date. A bare date is read as noon UTC.
export function parseTime(s) {
  if (!s) return null;
  const v = /^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s}T12:00:00Z` : s.replace(/^~/, '');
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

export const hoursBetween = (a, b) => Math.round(((b - a) / 3600000) * 10) / 10;

// Shorthand used in the CSV: minutes, UTC.
export const isoMinute = (d) => d.toISOString().slice(0, 16) + 'Z';

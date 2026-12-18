// node --test scripts/suggestion.test.mjs : a question never reaches the board with nothing to start from.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = mkdtempSync(path.join(os.tmpdir(), 'suggestion-')), file = path.join(dir, 'questions.json');
const add = (id, ...a) => spawnSync(process.execPath, [new URL('./add-question.mjs', import.meta.url).pathname, '--dir', dir, '--id', id, '--text', `About ${id}?`, '--help', 'A test.', '--company', 'Acme', '--title', 'Designer', '--url', `https://acme.example/${id}`, ...a], { encoding: 'utf8' });
const card = (id) => { try { return JSON.parse(readFileSync(file, 'utf8')).questions.find((q) => q.id === id); } catch { return undefined; } };

test('a written or number card without a suggestion is refused, and says what to give', () => {
  for (const [id, ...a] of [['plain'], ['typed', '--type', 'text'], ['number', '--type', 'number'], ['empty', '--draft', '  '], ['bare', '--draft', '', '--advice', ' '], ['hollow', '--advice', '{}'], ['spaces', '--advice', '{"text":"  ","figures":[]}']]) {
    const r = add(id, ...a); assert.equal(r.status, 1, id); assert.match(r.stderr, /Need a suggestion/); assert.equal(card(id), undefined, id);
  }
});

test('a draft, plain advice or advice with figures will do', () => {
  assert.equal(add('draft', '--draft', 'Seven years.', '--draft-kind', 'voice').status, 0); assert.equal(card('draft').draft, 'Seven years.');
  assert.equal(add('ways', '--advice', 'Name the album yourself. {On file}: none.').status, 0); assert.deepEqual(card('ways').advice, { text: 'Name the album yourself. {On file}: none.' });
  assert.equal(add('pay', '--type', 'number', '--advice', '{"text":"Ask for this.","figures":[{"label":"Ask","value":"90,000"}]}').status, 0); assert.equal(card('pay').advice.figures[0].value, '90,000');
  assert.match(add('odd', '--advice', '{"text": ').stderr, /must be plain words or JSON/); assert.equal(card('odd'), undefined);
});

test('a choice about the person gets a pick by itself and an action asks nothing; neither needs one', () => {
  for (const [id, ...a] of [['single', '--type', 'single', '--options', 'A|B'], ['yesno', '--type', 'yesno'], ['multi', '--type', 'multi', '--options', 'A|B'], ['code', '--blocker', 'code'], ['desk', '--group', 'At your desk'], ['signin-acme', '--type', 'single', '--options', 'Done|Skip it']]) assert.equal(add(id, ...a).status, 0, id);
});

test('a card no pick is prepared for brings its own: apply yourself or skip it, and a file to choose', () => {
  for (const [id, ...a] of [['x-acme', '--type', 'single', '--options', 'I applied myself|Skip it'], ['apply-yourself-acme', '--type', 'single', '--options', 'I applied|Skip'], ['sample', '--type', 'file']]) {
    const r = add(id, ...a); assert.equal(r.status, 1, id); assert.match(r.stderr, /Need a suggestion/); assert.equal(card(id), undefined, id);
    assert.equal(add(id, ...a, '--advice', 'Skip it: the pay is under your floor.').status, 0, id);
  }
  assert.match(add('y-acme', '--type', 'single', '--options', 'I applied myself|Skip it').stderr, /which option to pick/);
});

test('a role joins a card already there without one', () => {
  assert.equal(add('draft', '--company', 'Other').status, 0);   // same id
  for (const a of [' ', '{}', '{"text":""}']) { assert.equal(add('ways', '--company', 'Other', '--advice', a).status, 0); assert.match(card('ways').advice.text, /Name the album/, 'an empty one wipes nothing'); }
  assert.equal(add('new-id', '--text', 'About draft?').status === 1, true);   // another question needs its own
});

test('a draft with a blank in it is refused; a link is not a blank', () => {
  const r = add('blank', '--draft', 'My favourite is [name of the album].'); assert.equal(r.status, 1); assert.match(r.stderr, /\[name of the album\]/); assert.equal(card('blank'), undefined);
  assert.equal(add('link', '--draft', 'See [my work](https://acme.example) and note [1].').status, 0);
});

test('a recommendation keeps its paragraphs and its numbered ways in, and nothing in it runs as code', () => {
  const page = readFileSync(new URL('../board/index.html', import.meta.url), 'utf8'), cut = (a, b) => page.slice(page.indexOf(a), page.indexOf(b, page.indexOf(a)));
  const draw = new Function(`const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]), MAIL_URL = /(https?:\\/\\/[^\\s<>]+)/g, mailInline = esc;
    ${cut('function mailBody(', 'function mailCheck(')}\n${cut('function adviceBlock(', '// Explainers open as')}\nreturn adviceBlock;`)();
  const html = draw({ advice: { text: 'Two ways in:\n1. A film you saw.\n2. A <b>book</b>.\n\nWhat only you can add: the title.' } });
  assert.match(html, /<p>Two ways in:<\/p><ol><li>A film you saw\.<\/li><li>A &lt;b&gt;book&lt;\/b&gt;\.<\/li><\/ol><p>What only you can add: the title\.<\/p>/);
  for (const n of [0, 2, 7]) assert.match(draw({ advice: { text: `${n}. You already say so elsewhere.` } }), new RegExp(`<p>${n}\\. You already say so elsewhere\\.</p>`), 'the number is the answer');
  assert.match(draw({ advice: { text: 'Ways in:\n\n1. A film.\n\n2. A book.' } }), /<p>1\. A film\.<\/p><p>2\. A book\.<\/p>/); assert.match(draw({ advice: { text: '3. Three.\n4. Four.' } }), /<ol start="3"><li>Three\.<\/li><li>Four\.<\/li><\/ol>/);
  assert.match(draw({ advice: { text: 'Skip it.' } }), /<p>Skip it\.<\/p>/); assert.equal(draw({}), '');
});

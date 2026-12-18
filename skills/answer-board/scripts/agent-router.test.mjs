import test from 'node:test';
import assert from 'node:assert/strict';
import { askInTurn, atLimit, DEFAULT_ORDER, forgetLimits, isLimitError, limitEnds, limitUntil, lineup, modelNow, noteAnswer, noteLimit, normalizeOrder, saidEnd } from './agent-router.mjs';

const who = (o) => lineup(o).map((x) => x.agent), FULL = { limited: true }, agyFull = (m) => /^gemini/.test(m);

test('the order keeps what the person set, drops what is gone and adds the rest', () => {
  assert.deepEqual(normalizeOrder(['agy', 'gemini', 'claude', 'agy']), ['agy', 'claude', 'codex', 'grok']);
  assert.deepEqual(normalizeOrder(null), DEFAULT_ORDER);
});

test('only a connected agent ever stands in, in the person\'s order', () => {
  forgetLimits();
  const usage = { claude: FULL };
  assert.deepEqual(who({ preferred: 'claude', usage, connected: ['claude'] }), ['claude'], 'nobody else is connected');
  assert.deepEqual(who({ preferred: 'claude', usage, connected: ['claude', 'agy'] }), ['agy', 'claude']);
  assert.deepEqual(who({ preferred: 'claude', usage, order: ['claude', 'agy', 'codex'], connected: ['claude', 'codex', 'agy'] }), ['agy', 'codex', 'claude']);
  assert.deepEqual(who({ preferred: 'claude', usage: { claude: FULL, codex: FULL }, connected: ['claude', 'codex', 'agy'] }), ['agy', 'claude', 'codex']);
  assert.deepEqual(who({ preferred: 'claude', usage: {}, connected: ['claude', 'codex'] }), ['claude', 'codex'], 'under its limit, the one asked answers');
});

test('with switching off, only the agent asked is asked', () => {
  assert.deepEqual(who({ preferred: 'claude', usage: { claude: FULL }, autoSwitch: false, connected: ['claude', 'codex', 'agy'] }), ['claude']);
});

test('Antigravity moves to its other allowance before anybody else is asked', () => {
  forgetLimits();
  const usage = { agy: { limited: false, groups: { gemini: FULL, claudeGpt: { limited: false } } } };
  assert.equal(modelNow('agy', 'gemini-4-neon', usage), 'claude-opus-5-5');
  assert.equal(modelNow('agy', 'claude-sonnet-5-5', usage), 'claude-sonnet-5-5');
  assert.deepEqual(lineup({ preferred: 'agy', models: { agy: 'gemini-4-neon' }, usage, connected: ['claude', 'agy'] })[0], { agent: 'agy', model: 'claude-opus-5-5', standIn: false });
  const both = { agy: { limited: true, groups: { gemini: FULL, claudeGpt: FULL } } };
  assert.deepEqual(who({ preferred: 'agy', usage: both, connected: ['claude', 'agy'] }), ['claude', 'agy']);
});

test('with no live numbers, Antigravity\'s other allowance is asked when the first turns out to be used up', async () => {
  forgetLimits(); const asked = [], line = lineup({ preferred: 'agy', models: { agy: 'gemini-4-neon' }, connected: ['agy', 'claude'] });
  const r = await askInTurn(line, ({ agent, model }) => { asked.push(model); return agyFull(model) ? { ok: false, error: 'Individual quota reached.' } : { ok: true, text: `Hi from ${agent}` }; });
  assert.deepEqual([r.agent, r.model, r.standIn, asked], ['agy', 'claude-opus-5-5', false, ['gemini-4-neon', 'claude-opus-5-5']]);
  forgetLimits(); asked.length = 0;
  const both = await askInTurn(line, ({ agent, model }) => { asked.push(model); return agent === 'agy' ? { ok: false, error: 'Individual quota reached.' } : { ok: true, text: 'Hi' }; });
  assert.deepEqual([both.agent, asked.length], ['claude', 3], 'each allowance once, then the next agent');
  forgetLimits(); asked.length = 0;
  await askInTurn(line, ({ agent, model }) => { asked.push(model); return agent === 'agy' ? { ok: false, error: 'Individual quota reached.' } : { ok: true, text: 'Hi' }; }, { agy: { groups: { gemini: { limited: false }, claudeGpt: FULL } } });
  assert.equal(asked.length, 2, 'its live numbers say the other one is used up: not asked');
  forgetLimits();
});

test('Antigravity\'s other allowance is asked once, however short the limit, and its ordinary error ends nothing', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  for (const model of ['gemini-4-neon', 'gemini-4-carbon', 'claude-sonnet-5-5', 'claude-opus-5-5']) {
    forgetLimits(); const asked = [], line = lineup({ preferred: 'agy', models: { agy: model }, connected: ['agy', 'claude'] });
    const r = await askInTurn(line, ({ agent, model: m }) => { asked.push(`${agent} ${m || ''}`.trim()); if (asked.length > 6) return { ok: false, stopped: true }; t.mock.timers.tick(1200); return agent === 'agy' ? { ok: false, error: 'RESOURCE_EXHAUSTED (code 429): the quota will reset after 1s.' } : { ok: true, text: 'Hi' }; });
    assert.deepEqual([r.agent, asked.length], ['claude', 3], `${model}: ${asked}`);
  }
  for (const says of ['exit 1', 'Antigravity took too long']) {
    forgetLimits(); let n = 0; const line = lineup({ preferred: 'agy', models: { agy: 'gemini-4-neon' }, connected: ['agy', 'claude'] });
    assert.equal((await askInTurn(line, ({ agent }) => agent === 'claude' ? { ok: true, text: 'Hi' } : { ok: false, error: n++ ? says : 'Individual quota reached.' })).agent, 'claude', says);
  }
  forgetLimits();
});

test('one Claude model at its own limit leaves the others', async () => {
  const said = "You've reached your Fable limit for this week. Switch models", models = (m) => ({ claude: m }), first = (m) => lineup({ preferred: 'claude', connected: ['claude', 'codex'], models: models(m) })[0].agent;
  forgetLimits(); noteLimit('claude', 'claude-fable-5-2', said);
  assert.deepEqual([atLimit('claude', 'claude-fable-5-2'), atLimit('claude', 'claude-opus-5-5'), first('claude-fable-5-2'), first('claude-opus-5-5')], [true, false, 'codex', 'claude']);
  assert.ok(limitUntil('claude', 'claude-fable-5-2') && !limitUntil('claude', 'claude-opus-5-5'));
  noteAnswer('claude', 'claude-opus-5-5'); assert.ok(atLimit('claude', 'claude-fable-5-2'), 'an answer from Opus says nothing about Fable');
  noteAnswer('claude', 'claude-fable-5-2'); assert.ok(!atLimit('claude', 'claude-fable-5-2'));
  noteLimit('claude', 'claude-fable-5-2', "You've hit your limit"); assert.ok(atLimit('claude', 'claude-opus-5-5'), 'no model named: all of Claude');
  noteAnswer('claude', 'claude-opus-5-5'); assert.ok(!atLimit('claude', 'claude-fable-5-2'));
  noteLimit('claude', undefined, said); assert.ok(atLimit('claude', 'claude-opus-5-5'), 'not the model that was asked for: nothing is known about the rest');
  forgetLimits();
});

test('real limit messages are known, ordinary errors are not', () => {
  for (const e of ['Claude AI usage limit reached|1797001200', "You've hit your limit · resets 3am (Europe/Berlin)", "You've hit your session limit", "You've reached your workspace credit limit", 'You hit your spend cap', 'Your workspace has reached its spend limit', 'The organization has reached its monthly spend cap', "You've hit your usage limit. Try again in 3 hours 12 minutes.", 'Individual quota reached. Please upgrade your subscription to increase your limits. Resets in 12h36m47s.', 'HTTP 429 Too Many Requests', "You've hit your 5-hour limit · resets 7:20pm (Europe/Berlin)", "You've hit your monthly spend limit", "You're out of extra usage · resets 3am", "You're out of credits", '5-hour limit reached ∙ resets 3am']) assert.ok(isLimitError(e), e);
  for (const e of ['Claude took too long', 'Not logged in', 'The tool has reached its output token limit', 'exit 1', 'The reply was cut off at the 5-hour mark of the recording', 'Context limit reached · /compact or /clear to continue', 'You have reached your context limit', 'You have reached your context window limit', 'Prompt is too long', '']) assert.ok(!isLimitError(e), e);
});

test('a limit lasts as long as the message says', () => {
  const now = Date.parse('2026-12-13T00:00:00Z');
  assert.equal(limitEnds('Resets in 12h36m47s.', now) - now, (12 * 3600 + 36 * 60 + 47) * 1000);
  assert.equal(limitEnds('Try again in 3 hours 12 minutes.', now) - now, (3 * 60 + 12) * 60000);
  assert.equal(limitEnds(`limit reached|${now / 1000 + 600}`, now) - now, 600000);
  assert.equal(limitEnds("You've hit your limit", now) - now, 1800000);
  assert.equal(limitEnds('Rate limit reached. Please try again in 350ms.', now) - now, 350);
  assert.equal(limitEnds('Please try again in 11.5s.', now) - now, 11500);
  assert.equal(limitEnds('Try again in 4 days 3 hours 2 minutes.', now) - now, ((4 * 24 + 3) * 60 + 2) * 60000);
  const at = (text) => { const t = saidEnd(text, now); return t ? new Date(t).toISOString() : ''; };
  assert.equal(at("You've hit your 5-hour limit · resets 7:20pm (Europe/Berlin)"), '2026-12-13T18:20:00.000Z');
  assert.equal(at("You've hit your limit · resets 12am (America/New_York)"), '2026-12-13T05:00:00.000Z');
  assert.equal(at("You've hit your limit · resets 12:30am (Europe/Berlin)"), '2026-12-13T23:30:00.000Z', 'already past today, so tomorrow');
  assert.equal(at("You've hit your weekly limit · resets Dec 15, 3am (Asia/Tokyo)"), '2026-12-14T18:00:00.000Z');
  assert.equal(at("You've hit your weekly limit · resets Jan 2 at 3am (UTC)"), '2027-01-02T03:00:00.000Z');
  assert.equal(at('Try again at Dec 15th, 2026 3:05 PM (UTC).'), '2026-12-15T15:05:00.000Z');
  assert.equal(at('Resets in 99999999999999 days'), '', 'no such date'); assert.equal(at(`limit reached|9999999999`), '');
  assert.equal(at('Try again at 25:00 (UTC)'), ''); assert.equal(at('It resets 3 times'), '');
  const own = saidEnd('Try again at 3:05 PM.', now), d = new Date(own); assert.deepEqual([d.getHours(), d.getMinutes()], [15, 5], "the Mac's own clock when no zone is named");
});

test('the end shown is what the agent said, then its live numbers, and a guess only when there is nothing else', () => {
  const now = Date.parse('2026-12-13T00:00:00Z'), live = { claude: { limited: true, fiveHour: { usedPct: 100, resetsAt: '2026-12-13T04:00:00Z' }, weekly: { usedPct: 40, resetsAt: '2026-12-18T00:00:00Z' } } };
  forgetLimits(); noteLimit('claude', 'm', "You've hit your limit", now);
  assert.equal(limitUntil('claude', 'm', live, now), '2026-12-13T04:00:00Z');
  assert.equal(limitUntil('claude', 'm', {}, now), '2026-12-13T00:30:00.000Z');
  noteLimit('claude', 'm', "You've hit your limit · resets 5am (UTC)", now);
  assert.equal(limitUntil('claude', 'm', live, now), '2026-12-13T05:00:00.000Z');
  forgetLimits();
});

test('a limit that ends before its time: the agent is asked again within the hour, and its answer puts it first', async () => {
  forgetLimits();
  const t0 = Date.now(), h = 3600e3, said = "You've hit your weekly limit · resets in 5 days", free = { claude: { limited: false, weekly: { usedPct: 4, resetsAt: new Date(t0 + 120 * h).toISOString() } } };
  const first = (ms, usage = free) => who({ preferred: 'claude', usage, connected: ['claude', 'agy'], now: t0 + ms })[0];
  noteLimit('claude', undefined, said, t0);
  assert.deepEqual([first(0), first(h / 2), first(2 * h), first(24 * h)], ['agy', 'agy', 'claude', 'claude']);
  assert.equal(limitUntil('claude', undefined, free, t0), new Date(t0 + 120 * h).toISOString(), 'the page still says when it ends');
  assert.equal(first(2 * h, { claude: FULL }), 'agy', 'its own live numbers still count');
  noteLimit('claude', undefined, said, t0 + 2 * h); assert.equal(first(2.5 * h), 'agy', 'refused again: another hour');
  noteLimit('claude', undefined, 'Please try again in 20s.', t0); assert.equal(first(21e3), 'claude', 'a short one is not stretched to an hour');
  noteLimit('claude', undefined, said); await askInTurn([{ agent: 'claude', model: 'claude-opus-5-5', standIn: false }], () => ({ ok: true, text: 'Hi' })); assert.equal(first(0), 'claude', 'an answer clears it at once');
  forgetLimits();
});

test('once a limit is known, a stand-in that cannot answer does not end it either', async () => {
  forgetLimits();
  const line = () => lineup({ preferred: 'claude', connected: ['claude', 'codex', 'agy'] }), says = { claude: { ok: false, error: "You've hit your limit" }, codex: { ok: false, error: 'Not logged in' }, agy: { ok: true, text: 'Hello' } };
  for (const want of [['claude', 'codex', 'agy'], ['codex', 'agy'], ['codex', 'agy']]) {
    const asked = [], r = await askInTurn(line(), ({ agent }) => { asked.push(agent); return says[agent]; });
    assert.deepEqual([r.agent, asked], ['agy', want]);
  }
  const none = await askInTurn(line(), ({ agent }) => agent === 'claude' ? says.claude : says.codex);
  assert.deepEqual([none.agent, none.error], ['claude', "You've hit your limit"], 'nobody answered: the agent asked for says why');
  forgetLimits();
});

test('asking in turn: a limit moves on and is remembered, another error is the answer', async () => {
  forgetLimits();
  const line = [{ agent: 'claude', model: 'm' }, { agent: 'codex', model: 'm', standIn: true }, { agent: 'agy', model: 'gemini-4-neon', standIn: true }], asked = [];
  const says = { claude: { ok: false, error: "You've hit your limit" }, codex: { ok: false, error: 'Not logged in' }, agy: { ok: true, text: 'Hello' } };
  const r = await askInTurn(line, ({ agent }) => { asked.push(agent); return says[agent]; });
  assert.deepEqual([r.agent, r.text, asked], ['agy', 'Hello', ['claude', 'codex', 'agy']]);
  assert.ok(atLimit('claude', 'm') && !atLimit('codex', 'm'));
  assert.deepEqual(who({ preferred: 'claude', connected: ['claude', 'codex'] }), ['codex', 'claude'], 'the next ask goes straight to the one with room');

  const one = await askInTurn(line, ({ agent }) => { asked.push(agent); return { ok: false, error: 'Claude took too long' }; });
  assert.deepEqual([one.agent, one.error, asked.length], ['claude', 'Claude took too long', 4], 'nobody else is asked');
  const all = await askInTurn(line, ({ agent }) => ({ ok: false, error: agent === 'claude' ? "You've hit your limit" : 'Not logged in' }));
  assert.deepEqual([all.agent, all.error], ['claude', "You've hit your limit"], 'the person hears why their own choice did not answer');
  const stop = await askInTurn(line, () => ({ ok: false, stopped: true, error: 'Stopped' }));
  assert.ok(stop.stopped);
  forgetLimits();
});

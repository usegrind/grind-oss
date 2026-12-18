// node kit/runs/timetable.test.mjs : checks the timetable maker. Exit 0 when every check passes.
import assert from 'node:assert/strict';
import { suggest, smallestGap, toMin, toClock, catalogue, MIN_BLOCK } from './timetable.mjs';

let n = 0;
const check = (name, fn) => { fn(); n++; };
const cat = catalogue();
const windows = [['08:00', '22:00'], ['00:00', '00:00'], ['06:30', '23:30'], ['20:00', '06:00'], ['09:00', '11:00'], ['09:00', '13:00']];

check('clock helpers', () => {
  assert.equal(toMin('08:05'), 485); assert.equal(toClock(485), '08:05'); assert.equal(toClock(1440 + 62), '01:00'); assert.equal(toClock(1438), '00:00');
  assert.throws(() => toMin('25:00')); assert.throws(() => toMin('8am')); assert.throws(() => toMin('24:30'));
});

for (const plan of Object.keys(cat.plans)) for (const [from, to] of windows) {
  check(`${plan} ${from}-${to}`, () => {
    const t = suggest({ plan, from, to });
    const start = toMin(from), end = toMin(to) <= start ? toMin(to) + 1440 : toMin(to);
    const inside = (c) => { let m = toMin(c); if (m < start) m += 1440; return m >= start && m <= end; };
    for (const [id, list] of Object.entries(t.times)) {
      assert.ok(list.length > 0, `${id} has times`);
      assert.equal(new Set(list).size, list.length, `${id} has no repeated time`);
      for (const c of list) { assert.match(c, /^\d\d:\d[05]$/, `${id} ${c} is on a five-minute mark`); assert.ok(inside(c), `${id} ${c} is inside ${from}-${to}`); }
      assert.ok(list.length <= cat.kinds.find((k) => k.id === id).per_day[plan], `${id} is not above the plan's count`);
    }
    assert.ok(smallestGap(t.times) >= 15, `runs that use Claude start at least 15 minutes apart (got ${smallestGap(t.times)})`);
    if (t.times.apply?.length > 1) { const a = t.times.apply.map(toMin).map((m) => (m < start ? m + 1440 : m)).sort((x, y) => x - y); for (let i = 1; i < a.length; i++) assert.ok(a[i] - a[i - 1] >= MIN_BLOCK, 'application runs are at least two hours apart'); }
    if (t.times.wrapup) { const all = Object.values(t.times).flat().map(toMin).map((m) => (m < start ? m + 1440 : m)); assert.equal(Math.max(...all), toMin(t.times.wrapup[0]) < start ? toMin(t.times.wrapup[0]) + 1440 : toMin(t.times.wrapup[0]), 'the end-of-day run is last'); }
  });
}

check('the plans differ, and the author\'s own day comes out for the largest plan', () => {
  const pro = suggest({ plan: 'pro' }), big = suggest({ plan: 'max20', from: '00:00', to: '00:00' });
  assert.equal(pro.times.apply.length, 2);
  assert.deepEqual(big.times.apply, ['00:00', '03:00', '06:00', '09:00', '12:00', '15:00', '18:00', '21:00']);
  assert.equal(big.times.wrapup[0], '23:45');
});

check('a short window lowers the count and says so', () => {
  const t = suggest({ plan: 'max20', from: '09:00', to: '13:00' });
  assert.equal(t.times.apply.length, 2); assert.ok(t.notes.some((x) => /Apply runs: 2 a day, not 8/.test(x)));
});

check('only the chosen kinds get times', () => {
  const t = suggest({ plan: 'max5', kinds: ['search', 'feeds'] });
  assert.deepEqual(Object.keys(t.times).sort(), ['feeds', 'search']);
  const none = suggest({ plan: 'max5', kinds: ['apply'], counts: { apply: 0 } });
  assert.deepEqual(none.times, {});
});

check('own counts are used; bad input is refused', () => {
  assert.equal(suggest({ plan: 'pro', counts: { apply: 3 } }).times.apply.length, 3);
  assert.throws(() => suggest({ plan: 'team' })); assert.throws(() => suggest({ kinds: ['x'] })); assert.throws(() => suggest({ from: '09:00', to: '10:00' })); assert.throws(() => suggest({ counts: { apply: 99 } }));
});

check('job sites runs sit between the application run and the search run', () => {
  const t = suggest({ plan: 'max5' });
  assert.equal(t.times.sites.length, 2);
  for (const c of t.times.sites) { const before = t.times.apply.map(toMin).filter((m) => m < toMin(c)).at(-1); assert.ok(toMin(c) - before >= 30, 'at least 30 minutes after the application run'); }
  assert.equal(suggest({ plan: 'max5', kinds: ['apply', 'search'] }).times.sites, undefined);
});

check('X bookmarks runs come between the application run and the job sites run, and only when chosen', () => {
  const t = suggest({ plan: 'max20', from: '00:00', to: '00:00' });
  assert.equal(t.times.bookmarks.length, 4);
  for (const c of t.times.bookmarks) { const before = t.times.apply.map(toMin).filter((m) => m <= toMin(c)).at(-1); assert.ok(toMin(c) - before >= 15, 'at least 15 minutes after the application run'); }
  assert.equal(suggest({ plan: 'max5', kinds: ['apply', 'search'] }).times.bookmarks, undefined);
});

console.log(`timetable: ${n} checks passed`);

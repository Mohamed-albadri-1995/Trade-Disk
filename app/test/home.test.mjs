import assert from 'node:assert/strict';
import { test } from 'node:test';
import { home, latestDay } from '../api/home.mjs';
import { along, clock, looks, market, moment, when, within } from '../ui-station/src/day.js';
import { stats } from '../ui/src/lib.js';
import { fakeDb } from './helpers.mjs';

const R = 'Asia/Riyadh', utc = (s) => new Date(`2026-${s}Z`), W = (start, end) => [{ start, end, every: 5 }];
const row = (screener, ticker, day, a, b = a) => ({ day, screener, ticker, first_seen: `${day}T${a}Z`, last_live: `${day}T${b}Z` }), saved = (id, kind, name, w) => ({ id, kind, name, windows: w, timezone: 'America/New_York' });
const trade = (id, date, net, x = {}) => ({ id, symbol: 'MNQH7', side: 'Long', qty: 2, net, date, status: 'Closed', batch: null, ...x });
const NOW = utc('12-31T16:48:00');

test('home: the day that began last, from four in the morning in New York, and never a day without trading', () => {
  assert.equal(latestDay(NOW), '2026-12-31'); assert.equal(latestDay(utc('12-31T08:59:00')), '2026-12-30'); assert.equal(latestDay(utc('12-31T09:00:00')), '2026-12-31');
  assert.equal(latestDay(new Date('2027-01-01T15:00:00Z')), '2026-12-31', 'New Year’s Day'); assert.equal(latestDay(new Date('2027-01-03T20:00:00Z')), '2026-12-31', 'a Sunday'); assert.equal(latestDay(new Date('2027-01-04T09:00:00Z')), '2027-01-04');
});

test('home: every screener with what it found at its own times, newest first; other matches and other days stay out', async () => {
  const db = fakeDb({ radar_screener: [saved('trend-leaders', 'builtin', 'x', W('08:15', '08:20')), saved('volume-surges', 'builtin', 'x', W('09:00', '16:00')), saved('mine', 'custom', 'My own', W('09:45', '10:00'))],
    radar_register: [row('volume-surges', 'AAA', '2026-12-31', '14:00:07'), row('volume-surges', 'CCC', '2026-12-31', '15:00:07'), row('volume-surges', 'BBB', '2026-12-31', '15:00:09'), row('trend-leaders', 'OPENED', '2026-12-31', '15:10:00'), row('trend-leaders', 'EARLY', '2026-12-31', '12:00:00', '13:20:05'), row('mine', 'NVDA', '2026-12-31', '14:45:10'), row('gone', 'ZZZ', '2026-12-31', '14:45:10'), row('mine', 'OLD', '2026-12-29', '14:45:10')] });
  const h = await home(db, { now: NOW }), of = (id) => h.screeners.find((s) => s.id === id); assert.equal(h.day, '2026-12-31'); assert.equal(h.earlier, '2026-12-29');
  assert.deepEqual(of('volume-surges').finds.map((f) => f[0]), ['BBB', 'CCC', 'AAA']); assert.deepEqual(of('trend-leaders').finds, [['EARLY', Date.parse('2026-12-31T13:15:00Z')]]); assert.deepEqual(of('mine'), { id: 'mine', name: 'My own', windows: [['09:45', '10:00']], timezone: 'America/New_York', finds: [['NVDA', Date.parse('2026-12-31T14:45:10Z')]] });
  assert.equal(of('gone'), undefined); assert.equal(h.screeners.length, 6); assert.equal(of('volume-surges').name, 'Volume Surges'); assert.deepEqual(of('growth-pullback').windows, []);
});

test('home: only real, closed trades are added up, as in the Journal; examples never are', async () => {
  const list = [trade('TD-1', '2026-12-31', 118.5), trade('TD-2', '2026-12-31', -42.25), trade('TD-3', '2026-12-28', 0), trade('TD-4', '2026-12-27', 50.1), trade('TD-5', '2026-12-01', -10), trade('TD-6', '2026-11-30', 999), trade('TD-7', '2026-12-31', null, { status: 'Open' }), trade('TD-8', '2026-12-31', 5000, { batch: 'seed' }), trade('TD-9', '2026-10-01', null, { status: 'Open', batch: 'seed' })];
  const { journal: j } = await home(fakeDb({ trade: list }), { now: NOW }), real = (from) => { const s = stats(list.filter((t) => t.batch !== 'seed' && t.date >= from)); return { n: s.c.length, net: Math.round(s.sum * 100) / 100, wins: s.wins.length }; };
  assert.deepEqual(j.today, { n: 2, net: 76.25, wins: 1 }); assert.deepEqual(j.week, { n: 3, net: 76.25, wins: 1 }, 'from Monday on'); assert.deepEqual(j.month, { n: 5, net: 116.35, wins: 2 });
  assert.deepEqual([j.today, j.week, j.month], ['2026-12-31', '2026-12-28', '2026-12-01'].map(real), 'the Journal’s own sums'); assert.deepEqual(j.open.map((t) => t.id), ['TD-7']); assert.deepEqual(j.last.map((t) => t.id), ['TD-2', 'TD-1', 'TD-3']); assert.equal(j.examples, true);
  const none = (await home(fakeDb({ trade: list.filter((t) => t.batch === 'seed') }), { now: NOW })).journal; assert.deepEqual([none.today.n, none.month.n, none.open, none.last, none.examples], [0, 0, [], [], true]); assert.equal((await home(fakeDb({}), { now: NOW })).journal.examples, false);
  // a week that began in the month before
  const jan = (await home(fakeDb({ trade: list }), { now: new Date('2027-01-01T15:00:00Z') })).journal; assert.equal(jan.week.n, 3); assert.equal(jan.month.n, 0);
});

test('home: tests and Playbooks: a big test in parts is one, a retired Playbook is none', async () => {
  const t = (id, name, at, batch) => ({ id, name, created_at: at, batch }), h = await home(fakeDb({ lab_backtest: [t('a', 'Old', '2026-12-01'), t('b1', 'Big · part 1 of 2', '2026-12-30', 'b'), t('b2', 'Big · part 2 of 2', '2026-12-29', 'b')], lab_playbook: [{ id: 'p', name: 'Plan', status: 'active', updated_at: '2026-12-01' }, { id: 'q', name: 'Gone', status: 'retired', updated_at: '2026-12-02' }] }), { now: NOW });
  assert.deepEqual(h.tests, { n: 2, last: { id: 'all:b', name: 'Big' } }); assert.deepEqual(h.playbooks, [{ id: 'p', name: 'Plan' }]); assert.deepEqual((await home(fakeDb({}), { now: NOW })).tests, { n: 0, last: null });
  // futures tests are told apart
  const f = await home(fakeDb({ lab_backtest: [{ id: 'ft-1', name: 'Break', created_at: '2026-12-31' }, { id: 'bt-1', name: 'Stocks', created_at: '2026-12-30' }] }), { now: NOW }); assert.deepEqual([f.tests, f.futuresTests], [{ n: 1, last: { id: 'bt-1', name: 'Stocks' } }, { n: 1, last: { id: 'ft-1', name: 'Break' } }]);
  const env = { EVALUATION_URL: 'https://x', EVALUATION_OWNER: 'me' }, has = async (o) => (await home(fakeDb({}), { now: NOW, ...o })).evaluation; assert.deepEqual([await has({ uid: 'me', env }), await has({ uid: 'you', env }), await has({ env }), await has({ uid: 'me', env: {} }), await has({ uid: 'me', env: { EVALUATION_OWNER: 'me' } }), await has({ env: { EVALUATION_URL: 'x' } })], [true, false, false, false, false, false], 'the Evaluation: only its owner, only once it is there');
});

test('home clock: open or shut, and until when, in the time of the phone', () => {
  const say = (now) => { const m = market(now); return `${m.open ? 'open until' : 'shut until'} ${when(m.at, now, R)} ${clock(m.at, R)}`; };
  assert.equal(say(NOW), 'open until tomorrow 00:00'); assert.equal(within(market(NOW).at - NOW), '4 h 12 min'); assert.equal(say(utc('12-31T14:29:00')), 'shut until today 17:30'); assert.equal(say(utc('12-31T14:30:00')), 'open until tomorrow 00:00');
  assert.equal(say(utc('12-31T21:00:00')), 'shut until Monday 17:30', 'New Year, then a weekend'); assert.equal(say(utc('12-24T17:59:00')), 'open until today 21:00', 'a half day'); assert.equal(say(utc('12-24T18:00:00')), 'shut until Monday 17:30');
  assert.equal(say(utc('07-01T12:00:00')), 'shut until today 16:30', 'summer time in New York'); assert.equal(within(59000), '1 min'); assert.equal(within(3600e3), '1 h'); assert.equal(within(20 * 6e4), '20 min');
  assert.equal(moment('2026-03-08', 570).toISOString(), '2026-03-08T13:30:00.000Z'); assert.equal(moment('2026-11-01', 570).toISOString(), '2026-11-01T14:30:00.000Z'); assert.equal(moment('2026-12-31', 540, 'Europe/London').toISOString(), '2026-12-31T09:00:00.000Z');
});

test('home clock: what a screener is doing, and the finds along the day', () => {
  const s = (...windows) => ({ windows, timezone: 'America/New_York', finds: [] }), at = (x, now) => { const l = looks(x, '2026-12-31', now); return [l.state, ...l.times.map(([a, b]) => `${clock(a, R)}–${clock(b, R)}`)].join(' '); };
  assert.equal(at(s(['08:15', '08:20']), utc('12-31T13:00:00')), 'later 16:15–16:20'); assert.equal(at(s(['08:15', '08:20']), utc('12-31T13:20:30')), 'now 16:15–16:20'); assert.equal(at(s(['08:15', '08:20']), NOW), 'done 16:15–16:20'); assert.equal(at(s(), NOW), 'never');
  assert.equal(at(s(['15:00', '16:00'], ['09:00', '09:30']), NOW), 'later 17:00–17:30 23:00–00:00', 'between two times'); assert.equal(looks(s(['09:00', '16:00']), '2026-12-30', NOW).state, 'done', 'a day that is over');
  const f = (...t) => t.map((x) => ['X', Date.parse(`2026-12-31T${x}Z`)]), d = along([{ ...s(['08:15', '08:20']), finds: f('13:15:09') }, { ...s(['09:00', '16:00']), finds: f('14:45:08', '14:59:59', '15:00:00', '21:00:20') }], '2026-12-31');
  assert.equal(d.bars.length, 32); assert.equal(clock(d.from, R), '16:00'); assert.equal(clock(d.open, R), '17:30'); assert.equal(clock(d.to, R), '00:00'); assert.deepEqual(d.bars.flatMap((n, i) => (n ? [[i, n]] : [])), [[1, 1], [7, 2], [8, 1], [31, 1]]); assert.equal(along([], '2026-12-24').bars.length, 16, 'a half day, from nine o’clock');
});

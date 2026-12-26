import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { api, ApiError } from '../src/api/client';
import type { BusLocation, DriverStop } from '../src/api/types';
import { cleanPhone } from '../src/auth/phone';
import { computeBusEta, newEtaMemory } from '../src/lib/busEta';
import { isoDate, parseServerTime } from '../src/lib/format';
import * as geo from '../src/lib/geo';
import { advance, newProgress } from '../src/lib/stopProgress';
import { fill, TEMPLATES } from '../src/ops/admin/announcements';
import { groupErrors, isReport } from '../src/ops/admin/importReport';
import { scanBody } from '../src/ops/scan';

const old = createRequire(import.meta.url)('../../kambus-rider/app/src/main/assets/eta-engine.js');
const line: geo.LatLng[] = [[18.0, 79.5], [18.01, 79.5], [18.01, 79.52], [18.03, 79.52]];
const stops = [[18.005, 79.5], [18.01, 79.51], [18.02, 79.52], [18.03, 79.52]].map(([latitude, longitude], i) => ({ stop_id: i + 1, name: `S${i + 1}`, stop_order: i + 1, latitude, longitude, student_count: 1 })) as DriverStop[];

test('ETA maths gives the same answers as the web app', () => {
  for (const from of [[18.0, 79.5], [18.0101, 79.507], [18.05, 79.6], [18.02, 79.52]]) {
    for (const s of stops) {
      const a = { latitude: from[0], longitude: from[1] };
      const mine = geo.routeDistance(line, a, s);
      const theirs = old.routeDistance(line, a, s);
      assert.ok(Math.abs(mine.metres - theirs.metres) < 1e-6);
      assert.equal(mine.onRoute, theirs.onRoute);
      const between = geo.stopsBetween(line, a, s, stops);
      assert.equal(between, old.stopsBetween(line, a, s, stops));
      for (const speed of [null, 0, 5, 30, 90]) assert.equal(geo.etaMinutes(mine.metres, speed, between), old.etaMinutes(theirs.metres, speed, between));
    }
  }
  assert.equal(geo.smoothSpeed(20, 40), old.smoothSpeed(20, 40));
});

const now = Date.parse('2026-12-22T10:00:00Z');
const at = (o: Partial<BusLocation> = {}): BusLocation => ({ bus_id: 1, trip_id: 9, latitude: 18.0, longitude: 79.5, speed: 25, timestamp: '2026-12-22T09:59:55Z', is_active: true, active_trip: true, ...o });
const mine = { ...stops[3], id: 4 };
const eta = (l: BusLocation, mem = newEtaMemory(), passed = false, t = now) => computeBusEta(l, mine, { line, stops }, passed, mem, t);

test('bus states a student can see', () => {
  assert.equal(eta(at()).state, 'live');
  assert.equal(eta(at({ is_active: false })).state, 'ended');
  assert.equal(eta(at({ timestamp: '2026-12-22T09:55:00Z' })).state, 'offline');
  assert.equal(eta(at({ timestamp: '2026-12-22T09:00:00Z' })).state, 'ended');
  assert.equal(eta(at({ latitude: null, longitude: null })).state, 'locating');
  assert.equal(eta(at({ latitude: 18.0299, longitude: 79.52 })).state, 'arriving');
  assert.equal(eta(at(), newEtaMemory(), true).state, 'passed');
  assert.equal(eta(at({ is_waiting: true, wait_stop_id: 4, wait_remaining_seconds: 90 })).state, 'waiting');
});
test('a wait at another stop adds to the ETA instead of saying "at your stop"', () => {
  const mem = newEtaMemory();
  const before = eta(at(), mem).minutes!;
  const waiting = eta(at({ is_waiting: true, wait_stop_id: 2, wait_stop_name: 'S2', wait_remaining_seconds: 120 }), mem);
  assert.equal(waiting.state, 'live');
  assert.equal(waiting.minutes, before + 2);
});
test('"passed" does not leak into the next trip', () => {
  const mem = newEtaMemory();
  eta(at({ latitude: 18.03, longitude: 79.52 }), mem);
  assert.equal(eta(at({ latitude: 18.034, longitude: 79.52 }), mem).state, 'passed');
  assert.equal(eta(at({ trip_id: 10 }), mem).state, 'live');
});

test('stop progress: arriving, skipping ahead, and driving by', () => {
  assert.deepEqual([...advance(stops, newProgress(), stops[0]).passed], [1]);
  assert.deepEqual([...advance(stops, newProgress(), stops[2]).passed].sort(), [1, 2, 3]);
  let p = advance(stops, newProgress(), { latitude: 18.005, longitude: 79.50115 }); // about 120 m off
  assert.equal(p.passed.size, 0);
  p = advance(stops, p, { latitude: 18.0055, longitude: 79.5045 });
  assert.ok(p.passed.has(1));
  assert.equal(advance(stops, newProgress([1, 2, 3, 4]), stops[0]).passed.size, 4);
});

test('scanned codes: signed token or roll number', () => {
  assert.equal((scanBody('a.b.c', false, null) as { token?: string }).token, 'a.b.c');
  assert.equal((scanBody('B24CS073', false, null) as { roll_number?: string }).roll_number, 'B24CS073');
  assert.equal((scanBody('a.b.c', true, null) as { token?: string }).token, undefined);
});
test('small helpers', () => {
  assert.equal(cleanPhone('+91 98765 43210'), '9876543210');
  assert.equal(cleanPhone('kitsw-parent-001'), 'kitsw-parent-001');
  assert.equal(isoDate(new Date(2026, 0, 5, 1)), '2026-01-05');
  assert.equal(parseServerTime('2026-12-22T10:00:00')?.toISOString(), '2026-12-22T10:00:00.000Z');
  assert.equal(parseServerTime('nonsense'), null);
  assert.equal(fill(TEMPLATES[1].text, { bus: '4' }).includes('{time}'), true);
});

test('import errors are grouped by spreadsheet row, top row first', () => {
  const e = (row: number, field: string) => ({ row, field, reason: 'x' });
  assert.deepEqual(groupErrors([e(9, 'phone'), e(3, 'roll_number'), e(9, 'email')]).map((r) => [r.row, r.problems.map((p) => p.label)]), [[3, ['Roll number']], [9, ['Phone', 'Email']]]);
  assert.equal(isReport({ detail: 'No', errors: [], ready_count: 0 }), true);
  for (const other of [null, {}, { detail: 'No' }]) assert.equal(isReport(other), false);
});

test('a file goes up as a form, comes down as bytes, and a refusal keeps its details', async (t) => {
  const sent: RequestInit[] = [];
  const answers = [Response.json({ ready_count: 1 }), new Response(new Uint8Array([80, 75])), Response.json({ detail: 'Nothing was saved', errors: [] }, { status: 422 })];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => (sent.push({ ...init, referrer: url }), answers.shift()!));
  const form = new FormData();
  form.append('file', new Blob(['a']), 's.csv');
  await api.upload('/admin/students/import', form, { dry_run: true });
  assert.equal(sent[0].body, form);
  assert.equal('Content-Type' in (sent[0].headers as object), false);
  assert.match(sent[0].referrer!, /import\?dry_run=true$/);
  assert.equal((await api.download('/admin/students/import-template')).byteLength, 2);
  await assert.rejects(api.upload('/admin/students/import', form, { dry_run: false }), (e: ApiError) => e.status === 422 && isReport({ ready_count: 0, ...(e.data as object) }));
});

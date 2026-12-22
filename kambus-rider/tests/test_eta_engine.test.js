const { test } = require('node:test');
const assert = require('node:assert/strict');
const eta = require('../app/src/main/assets/eta-engine.js');

// An L-shaped route in Warangal: 2 km north, then 2 km east.
const A = [17.9800, 79.5300];
const B = [17.9980, 79.5300];           // ~2 km north of A
const C = [17.9980, 79.5489];           // ~2 km east of B
const route = [A, B, C];

test('route distance follows the road, not the straight line', () => {
    const r = eta.routeDistance(route, { latitude: A[0], longitude: A[1] }, { latitude: C[0], longitude: C[1] });
    assert.ok(r.onRoute);
    const straight = eta.haversine(A[0], A[1], C[0], C[1]);
    assert.ok(r.metres > straight * 1.3, `road ${r.metres} should be well over straight ${straight}`);
    assert.ok(Math.abs(r.metres - 4000) < 100);
});

test('falls back to straight line x road factor when the bus is off the route', () => {
    const off = { latitude: 17.9700, longitude: 79.5600 };
    const r = eta.routeDistance(route, off, { latitude: C[0], longitude: C[1] });
    assert.equal(r.onRoute, false);
});

test('falls back when the stop is behind the bus', () => {
    const r = eta.routeDistance(route, { latitude: C[0], longitude: C[1] }, { latitude: A[0], longitude: A[1] });
    assert.equal(r.onRoute, false);
});

test('counts stops between bus and target stop', () => {
    const stops = [{ latitude: B[0], longitude: B[1] }, { latitude: C[0], longitude: C[1] }];
    const n = eta.stopsBetween(route, { latitude: A[0], longitude: A[1] }, { latitude: C[0], longitude: C[1] }, stops);
    assert.equal(n, 1);
});

test('eta clamps unrealistic speeds and adds stop dwell', () => {
    assert.equal(eta.etaMinutes(4000, 2, 0), Math.ceil(4000 / (eta.MIN_SPEED_KMH * 1000 / 60)));
    assert.equal(eta.etaMinutes(4000, 200, 0), Math.ceil(4000 / (eta.MAX_SPEED_KMH * 1000 / 60)));
    assert.ok(eta.etaMinutes(4000, 24, 4) > eta.etaMinutes(4000, 24, 0));
    assert.equal(eta.etaMinutes(10, 30, 0), 1);
});

test('smoothSpeed damps a sudden drop and ignores zero', () => {
    const s = eta.smoothSpeed(30, 5);
    assert.ok(s > 20 && s < 30);
    assert.equal(eta.smoothSpeed(30, 0), 30);
    assert.equal(eta.smoothSpeed(null, 18), 18);
});

test('last seen labels', () => {
    const now = Date.parse('2026-12-19T08:00:00Z');
    assert.equal(eta.lastSeenLabel(now - 20 * 1000, now), 'Last seen just now');
    assert.equal(eta.lastSeenLabel(now - 60 * 1000, now), 'Last seen 1 min ago');
    assert.equal(eta.lastSeenLabel(now - 4 * 60 * 1000, now), 'Last seen 4 min ago');
    assert.equal(eta.lastSeenLabel(NaN, now), 'Last seen: unknown');
});

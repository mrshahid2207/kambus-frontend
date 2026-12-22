const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'app/src/main/assets/parent.js'), 'utf8');
const MAIN_ACTIVITY = fs.readFileSync(path.join(__dirname, '..', 'app/src/main/java/com/example/kambus/MainActivity.kt'), 'utf8');

function extractFunc(src, name) {
    const start = src.search(new RegExp(`(async )?function ${name}\\(`));
    assert.ok(start !== -1, `${name} must exist in parent.js`);
    let depth = 0, inFunc = false;
    for (let i = start; i < src.length; i++) {
        if (src[i] === '{') { depth++; inFunc = true; }
        else if (src[i] === '}') { depth--; if (inFunc && depth === 0) return src.slice(start, i + 1); }
    }
    throw new Error(`unterminated ${name}`);
}

function sandbox(funcs, extra = {}) {
    const ctx = { console, API_BASE: 'http://api', ...extra };
    vm.createContext(ctx);
    const prelude = `
        var linkedChildren = []; var busLocations = {}; var tripHistoryData = null;
        var historyFilterChildId = "all"; var map = null;
        var busMarkers = {}; var stopMarkers = {}; var routePolylines = {};
        var hasFittedInitialView = false; var MAP_FIT_PADDING = {};
        function getChildColor(i) { return { primary: '#' + i, text: '#' + i }; }
        function escapeHtml(s) { return String(s == null ? '' : s); }
        function formatBusLabel(b) { return b ? 'Bus ' + b : 'Bus'; }
        function formatTime(t) { return 'UTC:' + t; }
        function formatDate(t) { return 'DATE:' + t; }
        function createBusMarkerIcon() { return {}; }
        function createStopMarkerIcon() { return {}; }
        function logout() {}
    `;
    vm.runInContext(prelude + funcs.map(f => extractFunc(SRC, f)).join('\n') + `
        this.__state = () => ({ linkedChildren, busLocations, tripHistoryData, busMarkers, stopMarkers, routePolylines });
        this.__set = (k, v) => { eval(k + ' = v'); };`, ctx);
    return ctx;
}

function fakeDom() {
    const els = {};
    const get = id => (els[id] ||= { innerHTML: '', options: [{}], appendChild(o) { this.options.push(o); } });
    return { els, document: { getElementById: get, createElement: () => ({}) } };
}

describe('Parent History tab', () => {
    const backendResponse = {
        days: 30,
        children: [{ student_id: 1, student_name: 'Kid One', roll_number: 'KID1', events_count: 2, events: [
            { id: 2, date: '2026-12-15', time: '04:10 PM', timestamp: '2026-12-15T10:40:00Z', direction: 'drop', bus_id: 7, bus_number: 'SB-50' },
            { id: 1, date: '2026-12-15', time: '08:00 AM', timestamp: '2026-12-15T02:30:00Z', direction: 'boarding', bus_id: 7, bus_number: 'SB-50' },
        ] }],
    };

    async function render(body) {
        const { els, document } = fakeDom();
        const ctx = sandbox(['loadTripHistory', 'renderTripHistory', 'formatHistoryDay'], {
            document,
            getToken: () => 'jwt',
            fetch: async () => ({ ok: true, status: 200, json: async () => body }),
        });
        await ctx.loadTripHistory();
        return els;
    }

    test('renders the response the backend actually sends', async () => {
        const els = await render(backendResponse);
        const html = els.historyContentContainer.innerHTML;
        assert.doesNotMatch(html, /Cannot read properties/);
        assert.match(html, /Kid One/);
        assert.match(html, /Roll KID1/);
        assert.match(html, /1 boarded<br>1 dropped off/);
        assert.equal(els.historyChildFilter.options.length, 2);
        assert.equal(els.historyChildFilter.options[1].textContent, 'Kid One');
    });

    test('shows the IST time and bus number from the backend', async () => {
        const html = (await render(backendResponse)).historyContentContainer.innerHTML;
        assert.match(html, /<time>08:00 AM<\/time>/);
        assert.match(html, /Bus SB-50/);
        assert.doesNotMatch(html, /UTC:/);
    });

    test('groups by the backend date without shifting it a day', () => {
        const ctx = sandbox(['formatHistoryDay']);
        const expected = new Date(2026, 11, 15).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
        assert.equal(ctx.formatHistoryDay({ date: '2026-12-15' }), expected);
    });

    test('an empty history shows the empty state', async () => {
        const html = (await render({ days: 30, children: [] })).historyContentContainer.innerHTML;
        assert.match(html, /No trip records yet/);
    });
});

describe('Parent map clean-up', () => {
    function setup() {
        const layers = new Set();
        const mk = p => ({ p, setLatLng(x) { this.p = x; }, setLatLngs(x) { this.p = x; }, setIcon() {},
            bindPopup() { return this; }, addTo() { layers.add(this); return this; } });
        const views = [];
        const ctx = sandbox(['hasValidCoords', 'updateMapVisuals', 'hasMapPoints', 'fitAllMarkers'],
            { L: { marker: mk, polyline: mk, latLngBounds: pts => pts } });
        ctx.__set('map', {
            removeLayer: l => layers.delete(l), invalidateSize() {},
            setView: (p, z) => views.push({ center: JSON.parse(JSON.stringify(p)), zoom: z }),
            fitBounds: (pts) => views.push({ bounds: JSON.parse(JSON.stringify(pts)) }),
        });
        return { ctx, layers, views };
    }
    const child = bus => ({ id: 1, name: 'Kid', bus_id: bus, bus_number: 'B-' + bus, stop_name: 'Home', stop_latitude: 17.51, stop_longitude: 78.52 });
    const live = { latitude: 17.5, longitude: 78.5, speed: 20 };

    test('the map is fitted to the bus and the stop when they are first known', () => {
        const { ctx, views } = setup();
        ctx.updateMapVisuals();                       // no children yet: default view kept
        assert.equal(views.length, 0);
        ctx.__set('linkedChildren', [child(1)]);
        ctx.__set('busLocations', { 1: live });
        ctx.updateMapVisuals();
        assert.equal(views.length, 1);
        assert.deepEqual(views[0].bounds, [[17.5, 78.5], [17.51, 78.52]]);
    });

    test('after the first fit the parent keeps control of the map', () => {
        const { ctx, views } = setup();
        ctx.__set('linkedChildren', [child(1)]);
        ctx.__set('busLocations', { 1: live });
        ctx.updateMapVisuals();
        ctx.__set('busLocations', { 1: { latitude: 17.55, longitude: 78.55 } });
        ctx.updateMapVisuals();
        ctx.updateMapVisuals();
        assert.equal(views.length, 1);
    });

    test('with only a stop known, the map centres on the stop', () => {
        const { ctx, views } = setup();
        ctx.__set('linkedChildren', [child(1)]);
        ctx.updateMapVisuals();
        assert.deepEqual(views, [{ center: [17.51, 78.52], zoom: 15 }]);
    });

    test('bus marker and dashed line go when the trip ends', () => {
        const { ctx, layers } = setup();
        ctx.__set('linkedChildren', [child(1)]);
        ctx.__set('busLocations', { 1: live });
        ctx.updateMapVisuals();
        assert.equal(layers.size, 3);   // bus, stop, line
        ctx.__set('busLocations', { 1: { latitude: null, longitude: null, is_active: false } });
        ctx.updateMapVisuals();
        assert.equal(layers.size, 1);   // only the stop
        const s = ctx.__state();
        assert.equal(Object.keys(s.busMarkers).length, 0);
        assert.equal(Object.keys(s.routePolylines).length, 0);
    });

    test('old bus disappears after the child moves to another bus', () => {
        const { ctx, layers } = setup();
        ctx.__set('linkedChildren', [child(1)]);
        ctx.__set('busLocations', { 1: live });
        ctx.updateMapVisuals();
        ctx.__set('linkedChildren', [child(2)]);
        ctx.__set('busLocations', { 2: { latitude: 17.6, longitude: 78.6 } });
        ctx.updateMapVisuals();
        assert.deepEqual([...Object.keys(ctx.__state().busMarkers)], ['2']);
        assert.equal(layers.size, 3);
    });

    test('stop marker goes when a child is unlinked', () => {
        const { ctx, layers } = setup();
        ctx.__set('linkedChildren', [child(1)]);
        ctx.__set('busLocations', { 1: live });
        ctx.updateMapVisuals();
        ctx.__set('linkedChildren', []);
        ctx.updateMapVisuals();
        assert.equal(layers.size, 0);
    });

    test('bus locations are forgotten for buses no child rides', async () => {
        const ctx = sandbox(['fetchAllBusLocations'], {
            getToken: () => 'jwt',
            fetch: async () => ({ ok: true, json: async () => live }),
        });
        ctx.__set('linkedChildren', [child(2)]);
        ctx.__set('busLocations', { 1: live });
        await ctx.fetchAllBusLocations();
        assert.deepEqual([...Object.keys(ctx.__state().busLocations)], ['2']);
    });
});

describe('Parent push token', () => {
    function run(win) {
        const calls = [];
        const store = { kambus_parent_device_token: 'parent-web-old' };
        const ctx = sandbox(['getNativePushToken', 'registerDeviceToken'], {
            window: win,
            getToken: () => 'jwt',
            localStorage: { removeItem: k => { delete store[k]; }, getItem: k => store[k] ?? null, setItem() {} },
            fetch: async (url, opts) => { calls.push({ url, body: JSON.parse(opts.body) }); return { ok: true }; },
        });
        return { ctx, calls, store };
    }

    test('no native token: nothing is sent and no fake token is made', async () => {
        const { ctx, calls, store } = run({});
        await ctx.registerDeviceToken();
        assert.equal(calls.length, 0);
        assert.equal(store.kambus_parent_device_token, undefined);
        assert.doesNotMatch(SRC, /"parent-web-"\s*\+|`parent-web-/);
    });

    test("the phone's FCM token is sent", async () => {
        const { ctx, calls } = run({ AndroidSession: { getFcmToken: () => 'real-fcm-123' } });
        await ctx.registerDeviceToken();
        assert.equal(calls.length, 1);
        assert.match(calls[0].url, /\/parent\/device-token$/);
        assert.equal(calls[0].body.device_token, 'real-fcm-123');
    });

    test('the Android bridge exposes the FCM token', () => {
        assert.match(MAIN_ACTIVITY, /fun getFcmToken\(\)/);
        assert.match(MAIN_ACTIVITY, /getString\("fcm_token"/);
    });
});

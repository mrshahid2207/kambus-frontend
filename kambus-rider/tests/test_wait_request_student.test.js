const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ASSETS = path.join(__dirname, '..', 'app/src/main/assets');
const STUDENT_JS = fs.readFileSync(path.join(ASSETS, 'student.js'), 'utf8');
const STUDENT_HTML = fs.readFileSync(path.join(ASSETS, 'student.html'), 'utf8');

function extractFunc(src, name) {
    const start = src.indexOf(`function ${name}(`);
    assert.ok(start !== -1, `${name} must exist`);
    let depth = 0;
    let inFunc = false;
    for (let i = start; i < src.length; i++) {
        if (src[i] === '{') { depth++; inFunc = true; }
        else if (src[i] === '}') {
            depth--;
            if (inFunc && depth === 0) return src.slice(start, i + 1);
        }
    }
    throw new Error(`unterminated ${name}`);
}

// Runs the real updateEtaBanner from student.js against a fake DOM.
function etaSandbox() {
    const els = {};
    const el = id => (els[id] ||= { textContent: '', className: '', dataset: {}, attrs: {}, setAttribute(k, v) { this.attrs[k] = String(v); }, querySelector: () => null });
    const sandbox = {
        document: { getElementById: el },
        // No window.KambusEta here: these cases use the straight-line fallback.
        window: {},
        ETA_PILL_LABELS: {},
        Date, Math, Number,
        assignedStop: { id: 1, name: 'Hanamkonda', latitude: 17.98, longitude: 79.53 },
        hasArrivedAtAssignedStop: false,
        lastKnownLocation: null, lastKnownSpeed: null,
        lastMovingEtaMinutes: null, lastEtaMinutes: null,
        stoppedSince: null, lastLocationReceivedAt: null,
        GPS_GRACE_PERIOD_MS: 30000, GPS_STALE_AFTER_MS: 120000,
        ARRIVAL_DISTANCE_METRES: 80, PASSED_DISTANCE_METRES: 140, FALLBACK_SPEED_KMH: 15,
    };
    vm.createContext(sandbox);
    vm.runInContext([
        extractFunc(STUDENT_JS, 'setEtaPillState'),
        extractFunc(STUDENT_JS, 'setEtaBanner'),
        extractFunc(STUDENT_JS, 'isFreshLocation'),
        extractFunc(STUDENT_JS, 'distanceInMetres'),
        extractFunc(STUDENT_JS, 'updateMyStopLive'),
        extractFunc(STUDENT_JS, 'updateEtaBanner'),
    ].join('\n\n'), sandbox);
    return { sandbox, el };
}

const bus = extra => ({
    latitude: 17.95, longitude: 79.53, speed: 30,      // ~3.3 km away at 30 km/h -> 7 min
    timestamp: new Date().toISOString(),
    is_waiting: false, wait_remaining_seconds: null, wait_stop_id: null, wait_stop_name: null,
    ...extra,
});

describe('Student ETA with wait requests', () => {
    test('normal moving ETA', () => {
        const { sandbox, el } = etaSandbox();
        sandbox.updateEtaBanner(bus());
        assert.equal(el('etaValue').textContent, '~7 mins');
    });

    test('bus waiting at THIS stop shows the wait countdown', () => {
        const { sandbox, el } = etaSandbox();
        sandbox.updateEtaBanner(bus({ is_waiting: true, wait_remaining_seconds: 150, wait_stop_id: 1 }));
        assert.equal(el('etaStatus').textContent, 'Bus waiting at Hanamkonda');
        assert.equal(el('etaValue').textContent, 'Resuming in ~3 min');
    });

    test('bus waiting at ANOTHER stop adds the wait to the ETA instead', () => {
        const { sandbox, el } = etaSandbox();
        sandbox.updateEtaBanner(bus());                      // learn the moving ETA (7)
        sandbox.updateEtaBanner(bus({ speed: 0, is_waiting: true, wait_remaining_seconds: 150,
                                      wait_stop_id: 9, wait_stop_name: 'Kazipet' }));
        assert.equal(el('etaValue').textContent, '~10 mins');  // 7 drive + 3 wait
        assert.match(el('etaStatus').textContent, /Bus waiting at Kazipet/);
        assert.doesNotMatch(el('etaStatus').textContent, /Bus waiting at Hanamkonda/);
    });

    test('stop_passed from /student/bus is honoured', () => {
        const { sandbox, el } = etaSandbox();
        sandbox.updateEtaBanner(bus({ stop_passed: true }));
        assert.equal(el('etaValue').textContent, 'Passed');
    });
});

describe('Student wait-request screen wiring', () => {
    test('modal asks the server for eligibility instead of parsing the ETA text', () => {
        const open = extractFunc(STUDENT_HTML, 'openWaitModal');
        assert.match(open, /fetchWaitEligibility\(\)/);
        assert.doesNotMatch(open, /etaValue/);
        assert.match(STUDENT_HTML, /\/student\/wait-request\/eligibility/);
    });

    test('rejection message follows close_reason', () => {
        const ctx = {};
        vm.createContext(ctx);
        const start = STUDENT_HTML.indexOf('const WAIT_CLOSE_MESSAGES');
        const end = STUDENT_HTML.indexOf('// Re-attach to a request', start);
        vm.runInContext(STUDENT_HTML.slice(start, end) + '\nthis.waitCloseMessage = waitCloseMessage;', ctx);
        assert.equal(ctx.waitCloseMessage({ close_reason: 'driver_skipped' }).title, 'Wait request skipped');
        assert.equal(ctx.waitCloseMessage({ close_reason: 'bus_passed' }).title, 'Bus already passed');
        assert.equal(ctx.waitCloseMessage({ close_reason: 'budget_exhausted' }).title, 'Wait unavailable');
        assert.equal(ctx.waitCloseMessage({}).title, 'Wait request ended');
    });

    test('an active request is restored after the app restarts', () => {
        assert.match(STUDENT_HTML, /window\.restoreActiveWaitRequest = restoreActiveWaitRequest/);
        assert.match(STUDENT_JS, /window\.restoreActiveWaitRequest\(/);
        const restore = extractFunc(STUDENT_HTML, 'restoreActiveWaitRequest');
        assert.match(restore, /\["pending", "accepted", "waiting"\]\.includes\(data\.status\)/);
        assert.match(restore, /startWaitRequestStatusPolling\(\)/);
    });
});

// Missed-bus / replacement-bus / temporary-stop overlap: rider app side.
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const StopSelector = require('../app/src/main/assets/stop-selector.js');
const STUDENT_JS = fs.readFileSync(path.join(__dirname, '..', 'app/src/main/assets/student.js'), 'utf8');
const STUDENT_HTML = fs.readFileSync(path.join(__dirname, '..', 'app/src/main/assets/student.html'), 'utf8');

const reply = (status, body) => ({ ok: status < 400, status, json: async () => body });
const settle = () => new Promise(resolve => setImmediate(resolve));

async function newTempSelector() {
    const instance = StopSelector.createStopSelector({ apiBase: 'https://api.example.test', getToken: () => 'jwt' });
    instance.setMode('temporary');
    instance.state.temp.morningEnabled = true;
    instance.state.temp.eveningEnabled = false;
    instance.state.temp.startDate = '2026-12-19';
    instance.state.temp.endDate = '2026-12-21';
    instance.setTempLocation('morning', { stopId: 20, stopName: 'A4 Nehru Park' });
    for (let i = 0; i < 5 && instance.state.temp.routeCheck.loading; i++) await settle();
    assert.equal(instance.state.temp.routeCheck.loading, false);
    return instance;
}

async function withFetch(handler, fn) {
    const orig = global.fetch;
    const calls = [];
    global.fetch = async (url, opts) => {
        if (String(url).includes('/check-route')) return reply(200, { on_route: true, current_route: { bus_id: 1, bus_number: '12' }, candidate_buses: [] });
        calls.push({ url: String(url), body: opts && opts.body ? JSON.parse(opts.body) : null }); return handler(String(url)); };
    try { await fn(calls); } finally { global.fetch = orig; }
}


describe('B7: booking screen uses the same rules as submit', () => {
    test('a refusal from the dry run blocks the button with the server reason', async () => {
        await withFetch(() => reply(400, { detail: 'Your replacement bus 30 is already assigned for this morning. Your pickup is confirmed at A2. No change is needed.' }), async (calls) => {
            const s = await newTempSelector();
            const first = s.tempPreviewOutcome(s.isTempValid());
            assert.equal(first.check.valid, false);
            assert.match(first.check.reason, /Checking your booking/);
            await settle();
            assert.equal(calls[0].url, 'https://api.example.test/student/temporary-stop-change/preview');
            assert.deepEqual(calls[0].body.morning_location, { stop_id: 20 });
            const after = s.tempPreviewOutcome(s.isTempValid());
            assert.equal(after.check.valid, false);
            assert.match(after.check.reason, /already assigned for this morning/);
            assert.equal(calls.length, 1, 'the same booking is not checked twice');
        });
    });

    test('an accepted booking shows the warning or notice and stays submittable', async () => {
        await withFetch(() => reply(200, { ok: true, warning: null, notice: 'Your replacement bus 30 still picks you up at A2 Ashok Nagar this morning. Your new stop applies from the next eligible trip.' }), async () => {
            const s = await newTempSelector();
            s.tempPreviewOutcome(s.isTempValid());
            await settle();
            const out = s.tempPreviewOutcome(s.isTempValid());
            assert.equal(out.check.valid, true);
            assert.match(out.info, /still picks you up/);
        });
    });

    test('changing the dates checks again', async () => {
        await withFetch(() => reply(200, { ok: true }), async (calls) => {
            const s = await newTempSelector();
            s.tempPreviewOutcome(s.isTempValid());
            await settle();
            s.state.temp.endDate = '2026-12-19';
            const out = s.tempPreviewOutcome(s.isTempValid());
            assert.match(out.check.reason, /Checking/);
            await settle();
            assert.equal(calls.length, 2);
            assert.equal(calls[1].body.end_date, '2026-12-19');
        });
    });

    test('a server without the check does not block booking', async () => {
        await withFetch(() => reply(404, { detail: 'Not Found' }), async () => {
            const s = await newTempSelector();
            s.tempPreviewOutcome(s.isTempValid());
            await settle();
            assert.equal(s.tempPreviewOutcome(s.isTempValid()).check.valid, true);
        });
    });

    test('a real 404 reason from the rules still blocks', async () => {
        await withFetch(() => reply(404, { detail: 'Selected stop not found' }), async () => {
            const s = await newTempSelector();
            s.tempPreviewOutcome(s.isTempValid());
            await settle();
            assert.equal(s.tempPreviewOutcome(s.isTempValid()).check.valid, false);
        });
    });
});

describe('A4: bus already passed the stop today', () => {
    test('submit keeps the booking and offers I missed my bus', async () => {
        const origWindow = global.window;
        let opened = false;
        global.window = { openMissedBusModal: () => { opened = true; } };
        const warning = 'Your bus has already passed this stop for today\'s trip. To get to college today, use I missed my bus. Your new stop will apply from the next eligible trip.';
        try {
            await withFetch(() => reply(200, { success: true, status: 'active', warning, warning_code: 'bus_passed_stop', skips_today_trip: 'morning', start_date: '2026-12-19', end_date: '2026-12-21' }),
            async () => {
                const s = await newTempSelector();
                await s.submit();
                assert.equal(s.state.temp.activeChange.status, 'active');
                s.openMissedBus();
                assert.equal(opened, true, 'I missed my bus opens the missed bus screen');
            });
        } finally {
            global.window = origWindow;
        }
        const src = fs.readFileSync(path.join(__dirname, '..', 'app/src/main/assets/stop-selector.js'), 'utf8');
        assert.match(src, /I missed my bus\s*<\/button>/);
        assert.match(src, /data\.warning_code !== "bus_passed_stop"/, 'the screen stays open so the student can act');
    });
});

describe('B5/B6: change pickup or bus on the replacement', () => {
    function extract(name) {
        const start = STUDENT_JS.indexOf(`function ${name}(`);
        assert.ok(start !== -1, name);
        let depth = 0, i = STUDENT_JS.indexOf('{', start);
        for (; i < STUDENT_JS.length; i++) {
            if (STUDENT_JS[i] === '{') depth++;
            else if (STUDENT_JS[i] === '}' && --depth === 0) break;
        }
        return (STUDENT_JS.slice(start - (STUDENT_JS.slice(start - 6, start) === 'async ' ? 6 : 0), i + 1));
    }

    function el(tag = 'div') {
        return { tag, children: [], style: {}, textContent: '', disabled: false, listeners: {},
            classList: { add() {}, remove() {} },
            appendChild(c) { this.children.push(c); return c; },
            addEventListener(t, f) { this.listeners[t] = f; } };
    }

    function sandbox(fetchReply) {
        const box = el();
        const calls = [];
        const notes = [];
        let reloaded = 0;
        const ctx = {
            API_BASE: 'https://api.example.test', calls, notes, box,
            studentFeatureSubmitting: false,
            activeAlternativeAllotment: { active: true, alternative_bus_number: '30', stop_name: 'A2 Ashok Nagar', stop_id: 2 },
            getToken: () => 'jwt',
            document: { createElement: (t) => el(t), getElementById: () => null },
            fetch: async (url, opts) => { calls.push({ url, body: JSON.parse(opts.body) }); return fetchReply(url); },
            featureNotify: (type, title, message) => notes.push({ type, title, message }),
            updateMissedBusButtonUI() {}, closeAltBusChangeModal() {}, clearStudentAssignmentTracking() {},
            loadStudentBus: async () => { reloaded++; },
            get reloaded() { return reloaded; },
            window: {},
        };
        vm.createContext(ctx);
        vm.runInContext([extract('altBusChangeError'), extract('renderAltBusChangeOptions'), extract('confirmAltBusChange')].join('\n')
            + '\nthis.render = renderAltBusChangeOptions; this.confirm = confirmAltBusChange; this.state = () => activeAlternativeAllotment;', ctx);
        return ctx;
    }

    const checkData = { stop_id: 7, stop_name: 'B3 Market', current_bus_number: '30', any_eligible: true, options: [
        { bus_id: 30, bus_number: '30', is_current: true, eligible: false, reason: 'Bus 30 does not pass B3 Market.' },
        { bus_id: 21, bus_number: '21', is_current: false, eligible: true, reason: null },
    ] };

    test('options list the swap and explain why the current bus cannot go there', () => {
        const ctx = sandbox(() => reply(200, {}));
        ctx.render(ctx.box, checkData);
        const rows = ctx.box.children;
        assert.match(rows[0].children[0].textContent, /does not pass B3 Market/);
        assert.equal(rows[0].children.length, 1, 'an ineligible bus has no action');
        assert.equal(rows[1].children[1].textContent, 'Switch to Bus 21');
    });

    test('a confirmed swap updates the dashboard at once', async () => {
        const ctx = sandbox(() => reply(200, { success: true, active: true, message: 'Switched to Bus 21 at B3 Market', alternative_bus_id: 21, alternative_bus_number: '21', stop_id: 7, stop_name: 'B3 Market' }));
        ctx.render(ctx.box, checkData);
        await ctx.box.children[1].children[1].listeners.click();
        assert.equal(ctx.calls[0].url, 'https://api.example.test/student/missed-bus/allotment/change');
        assert.deepEqual(ctx.calls[0].body, { stop_id: 7, bus_id: 21 });
        assert.equal(ctx.state().alternative_bus_number, '21');
        assert.equal(ctx.state().stop_name, 'B3 Market');
        assert.equal(ctx.reloaded, 1);
        assert.equal(ctx.notes[0].type, 'success');
    });

    test('moving the pickup on the same bus sends no bus id', async () => {
        const ctx = sandbox(() => reply(200, { success: true, active: true, alternative_bus_number: '30', stop_name: 'A3 Gandhi Chowk' }));
        await ctx.confirm(5, null, null);
        assert.deepEqual(ctx.calls[0].body, { stop_id: 5 });
    });

    test('a refused change keeps the existing replacement', async () => {
        const ctx = sandbox(() => reply(400, { detail: 'Bus 21 has already passed B3 Market. Your replacement bus 30 at A2 Ashok Nagar is unchanged.' }));
        await ctx.confirm(7, 21, null);
        assert.equal(ctx.state().alternative_bus_number, '30');
        assert.equal(ctx.state().stop_name, 'A2 Ashok Nagar');
        assert.equal(ctx.reloaded, 0);
        assert.equal(ctx.notes[0].type, 'error');
        assert.match(ctx.notes[0].message, /unchanged/);
    });

    test('the change screen exists and the action hides once the replacement journey started (D1)', () => {
        assert.match(STUDENT_HTML, /<div id="altBusChangeModal"/);
        assert.match(STUDENT_JS, /!activeAlternativeAllotment\.stop_passed && !activeAlternativeAllotment\.on_replacement_journey/);
    });
});

describe('Bus list on the booking screen', () => {
    const SRC = fs.readFileSync(path.join(__dirname, '..', 'app/src/main/assets/stop-selector.js'), 'utf8');
    test('a bus with no ETA never shows "null"', () => {
        assert.match(SRC, /c\.eta_minutes != null && Number\.isFinite\(Number\(c\.eta_minutes\)\)/);
    });
    test('an evening bus that left college is labelled for later dates only (EV6)', () => {
        assert.match(SRC, /c\.left_college\s*\n?\s*\? "Left college tonight: for later dates only"/);
    });
    test('the booking just saved is not checked again', async () => {
        await withFetch(() => reply(200, { success: true, status: 'active', warning: null }), async (calls) => {
            const s = await newTempSelector();
            await s.submit();
            const n = calls.length;
            const out = s.tempPreviewOutcome(s.isTempValid());
            assert.equal(out.check.valid, false);
            assert.match(out.check.reason, /^Booked\./);
            assert.equal(calls.length, n, 'no preview call for the saved booking');
        });
    });
});

describe('Evening wording on the dashboard', () => {
    function labelFor(data) {
        const start = STUDENT_JS.indexOf('function updateStopCardLabel(');
        let depth = 0, i = STUDENT_JS.indexOf('{', start);
        for (; i < STUDENT_JS.length; i++) {
            if (STUDENT_JS[i] === '{') depth++;
            else if (STUDENT_JS[i] === '}' && --depth === 0) break;
        }
        const label = { textContent: 'Pickup Stop' };
        const ctx = { document: { getElementById: (id) => (id === 'myStopLabel' ? label : null) }, data };
        vm.createContext(ctx);
        vm.runInContext(STUDENT_JS.slice(start, i + 1) + '\nupdateStopCardLabel(data);', ctx);
        return label.textContent;
    }
    test('the stop card says Drop-off Stop on an evening trip', () => {
        assert.equal(labelFor({ active_trip: true, trip_type: 'evening' }), 'Drop-off Stop');
        assert.equal(labelFor({ active_trip: true, trip_type: 'morning' }), 'Pickup Stop');
        assert.equal(labelFor({ active_trip: false, trip_type: 'evening' }), 'Pickup Stop');
    });
    test('the label element exists and is updated on every bus load', () => {
        assert.match(STUDENT_HTML, /<span id="myStopLabel">Pickup Stop<\/span>/);
        assert.match(STUDENT_JS, /busTripActive = data\.active_trip === true;\s*\n\s*updateStopCardLabel\(data\);/);
    });
    test('an evening replacement says to board at college', () => {
        assert.match(STUDENT_JS, /data\.trip_type === "evening"\s*\n?\s*\? `Board Bus \$\{data\.alternative_bus_number \|\| "—"\} at college before it leaves\.`/);
    });
});

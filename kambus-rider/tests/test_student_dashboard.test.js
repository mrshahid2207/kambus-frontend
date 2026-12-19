// Student dashboard: live tracking, polling load, travel status buttons and
// missed-bus allotment.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ASSETS = path.join(__dirname, '..', 'app/src/main/assets');
const STUDENT_JS = fs.readFileSync(path.join(ASSETS, 'student.js'), 'utf8');
const STUDENT_HTML = fs.readFileSync(path.join(ASSETS, 'student.html'), 'utf8');

function extractFunc(src, name) {
    let start = src.indexOf(`async function ${name}(`);
    if (start === -1) start = src.indexOf(`function ${name}(`);
    assert.ok(start !== -1, `${name} must exist`);
    let paren = 0, i = src.indexOf('(', start);
    for (; i < src.length; i++) {
        if (src[i] === '(') paren++;
        else if (src[i] === ')' && --paren === 0) break;
    }
    let depth = 0;
    for (let j = src.indexOf('{', i); j < src.length; j++) {
        if (src[j] === '{') depth++;
        else if (src[j] === '}' && --depth === 0) return src.slice(start, j + 1);
    }
    throw new Error(`unterminated ${name}`);
}

test('the resize handler does not touch temporary-stop.js internals', () => {
    const resize = STUDENT_JS.slice(STUDENT_JS.indexOf('window.addEventListener("resize"'));
    const body = resize.slice(0, resize.indexOf('});'));
    assert.doesNotMatch(body.replace(/\/\/.*$/gm, ''), /tempStopPickerMap/);
    assert.match(body, /map\.invalidateSize\(\)/);
});

test('live location fetch does not call temporary-stop.js internals', () => {
    // updateTemporaryMapHeading lives inside temporary-stop.js's IIFE; calling it
    // from student.js threw on every poll and reset the ETA banner.
    const body = extractFunc(STUDENT_JS, 'fetchBusLocation');
    assert.doesNotMatch(body, /updateTemporaryMapHeading\s*\(/);
    const tempStop = fs.readFileSync(path.join(ASSETS, 'temporary-stop.js'), 'utf8');
    assert.doesNotMatch(tempStop, /window\.updateTemporaryMapHeading\s*=/,
        'if it is ever exported, call it with a typeof guard instead');
});

function busLoader() {
    const calls = { myBus: 0, myStop: 0, routeStops: 0, allotment: 0, setView: 0, location: 0 };
    let now = 1_000_000;
    let myBus = { bus_id: 12, bus_number: '12', active_trip: true, assignment_type: 'normal' };
    const sandbox = {
        window: {},
        console: { error() {}, warn() {}, log() {} },
        Date: { now: () => now },
        API_BASE: 'https://mock.local',
        fetch: async (url) => {
            assert.match(url, /\/student\/my-bus$/);
            calls.myBus++;
            return { ok: true, json: async () => ({ ...myBus }) };
        },
    };
    const code = [
        'let studentAssignmentRequest = 0, studentAssignmentVersion = 0, assignedBusId = null;',
        'let studentAssignment = null, regularStudentAssignment = null, assignedStop = null;',
        'let busTripActive = false, busData = null, stopMarker = null;',
        'const map = { setView() { calls.setView++; } };',
        'const ASSIGNMENT_DETAILS_MAX_AGE_MS = 60000;',
        'let assignmentDetailsKey = null, assignmentDetailsLoadedAt = 0, lastStudentBusLoadAt = 0;',
        'let idleMapCenteredStopId = null;',
        'function getToken() { return "jwt"; }',
        'function setEtaBanner() {}',
        'function getInitialLoginDashboard() { return null; }',
        'function syncCachedStudentDashboard() {}',
        'function clearStudentAssignmentTracking() { assignedStop = null; lastStudentBusLoadAt = 0; assignmentDetailsKey = null; idleMapCenteredStopId = null; }',
        'function updateStudentDashboard() {}',
        'async function loadMyStop() { calls.myStop++; assignedStop = { id: 1, latitude: 18, longitude: 79.5 }; }',
        'async function loadRouteStops() { calls.routeStops++; }',
        'async function loadActiveAlternativeAllotment() { calls.allotment++; }',
        'function removeBusMarker() {}',
        'function isFreshLocation() { return true; }',
        'function updateBusOnMap() {}',
        'function updateEtaBanner() {}',
        'async function fetchBusLocation() { calls.location++; }',
        extractFunc(STUDENT_JS, 'getAssignmentDetailsKey'),
        'function updateStopCardLabel() {}',
        extractFunc(STUDENT_JS, 'loadStudentBus'),
        'this.loadStudentBus = loadStudentBus;',
    ].join('\n');
    sandbox.calls = calls;
    vm.createContext(sandbox);
    vm.runInContext(code, sandbox);
    return {
        calls,
        load: (...a) => sandbox.loadStudentBus(...a),
        advance: (ms) => { now += ms; },
        setBus: (patch) => { myBus = { ...myBus, ...patch }; },
    };
}

test('a poll refreshes the bus but reuses stop, route and allotment details', async () => {
    const t = busLoader();
    await t.load();
    assert.deepEqual([t.calls.myBus, t.calls.myStop, t.calls.routeStops, t.calls.allotment], [1, 1, 1, 1]);

    t.advance(5000);
    await t.load();
    assert.equal(t.calls.myBus, 2);
    assert.deepEqual([t.calls.myStop, t.calls.routeStops, t.calls.allotment], [1, 1, 1],
        'an unchanged assignment must not refetch its details every poll');

    t.advance(61000);
    await t.load();
    assert.equal(t.calls.myStop, 2, 'details refresh once they are older than a minute');
});

test('a changed assignment or a forced refresh reloads the details at once', async () => {
    const t = busLoader();
    await t.load();
    t.advance(5000);
    t.setBus({ temporary_change_id: 7 });
    await t.load();
    assert.equal(t.calls.myStop, 2);

    t.advance(5000);
    await t.load(true);
    assert.equal(t.calls.myStop, 3);
});

test('resume and focus firing together load the bus once', async () => {
    const t = busLoader();
    await t.load();
    t.advance(200);
    await t.load();
    assert.equal(t.calls.myBus, 1);
    await t.load(false, { forceDetails: true });
    assert.equal(t.calls.myBus, 2, 'an explicit forceDetails call is never skipped');
});

test('with no trip running the map centres on the stop once, not every poll', async () => {
    const t = busLoader();
    t.setBus({ active_trip: false });
    await t.load();
    t.advance(5000); await t.load();
    t.advance(5000); await t.load();
    assert.equal(t.calls.setView, 1);

    t.setBus({ active_trip: true });
    t.advance(5000); await t.load();
    t.setBus({ active_trip: false });
    t.advance(5000); await t.load();
    assert.equal(t.calls.setView, 2, 'a new idle period centres again');
});

test('the 5 s poll skips work while the app is in the background', () => {
    const start = extractFunc(STUDENT_JS, 'startLiveTracking');
    assert.match(start, /document\.hidden/);
    assert.doesNotMatch(start.replace(/\/\/.*$/gm, ''), /fetchBusLocation\s*\(/,
        'loadStudentBus already fetches the location; a second call doubles the requests');
    assert.doesNotMatch(start.replace(/\/\/.*$/gm, ''), /checkActiveDriverAlerts\s*\(/,
        'driver alerts already poll on their own 10 s timer');
    assert.match(STUDENT_JS, /driverAlertsInterval = setInterval\(\(\) => \{\s*if \(!document\.hidden\) checkActiveDriverAlerts\(\);/);
});

function fakeEl() {
    const classes = new Set();
    return {
        innerText: '', innerHTML: '', title: '', disabled: false,
        set className(v) { classes.clear(); String(v).split(/\s+/).filter(Boolean).forEach(c => classes.add(c)); },
        get className() { return [...classes].join(' '); },
        classList: {
            add: (...c) => c.forEach(x => classes.add(x)),
            remove: (...c) => c.forEach(x => classes.delete(x)),
            contains: (c) => classes.has(c),
            toggle: (c, on) => (on === undefined ? !classes.has(c) : on) ? classes.add(c) : classes.delete(c),
        },
    };
}

function travelUi() {
    const els = {};
    ['btnNotTravelling', 'btnIcon', 'btnText', 'driverComplaintButton', 'btnWaitRequest', 'waitIcon', 'waitBtnText', 'waitModal']
        .forEach(id => { els[id] = fakeEl(); });
    const sandbox = { document: { getElementById: id => els[id] || null }, window: {} };
    vm.createContext(sandbox);
    vm.runInContext([
        'var studentTravellingToday = true, travelStatusKnown = true, pendingDriverComplaintPolls = [];',
        'function closeDriverComplaintAlert() {}',
        'function updateDriverPollsBadge() {}',
        extractFunc(STUDENT_JS, 'updateWaitRequestButton'),
        extractFunc(STUDENT_JS, 'updateTravelStatusUI'),
        'this.updateTravelStatusUI = updateTravelStatusUI;',
    ].join('\n'), sandbox);
    return { els, ui: sandbox.updateTravelStatusUI };
}

test('travel status buttons keep the shared action-button style in every state', () => {
    const { els, ui } = travelUi();
    ui({ status: 'not_travelling', start_date: '2026-12-15', end_date: '2026-12-17' });
    assert.ok(els.btnNotTravelling.classList.contains('action-btn'));
    assert.ok(els.btnNotTravelling.classList.contains('is-skipped'));
    assert.equal(els.btnText.innerText, 'Skipped til 12/17');
    assert.ok(els.btnWaitRequest.classList.contains('action-btn'));
    assert.equal(els.btnWaitRequest.disabled, true);
    assert.equal(els.waitBtnText.innerText, 'Wait Unavailable');
    assert.match(els.waitIcon.innerHTML, /^<svg[\s\S]*<use href="icons\.svg#icon-lock"\/><\/svg>$/,
        'a bare <use> inside the wait icon span renders nothing');

    ui('travelling');
    assert.equal(els.btnNotTravelling.className, 'action-btn');
    assert.equal(els.btnText.innerText, 'Not Travelling');
    assert.equal(els.btnWaitRequest.disabled, false);
    assert.equal(els.waitBtnText.innerText, 'Request Wait');
    assert.match(els.waitIcon.innerHTML, /icon-clock/);
});

test('the disabled wait button keeps the label hooks used to re-enable it', () => {
    const restore = extractFunc(STUDENT_HTML, 'restoreWaitRequestButton');
    const branch = restore.slice(restore.indexOf('if (!available'));
    const unavailable = branch.slice(0, branch.indexOf('return;'));
    assert.match(unavailable, /id="waitBtnText"/);
    assert.match(unavailable, /id="waitIcon"/);
    assert.match(STUDENT_HTML, /#btnNotTravelling\.is-skipped\s*\{/);
});

test('the alt-bus note sits in the action grid instead of covering the header', () => {
    const grid = STUDENT_HTML.slice(STUDENT_HTML.indexOf('id="actionGrid"'));
    const gridEnd = grid.indexOf('id="btnTemporaryStop"');
    assert.ok(grid.indexOf('id="missedBusStatus"') > 0 && grid.indexOf('id="missedBusStatus"') < gridEnd);
    assert.equal((STUDENT_HTML.match(/id="missedBusStatus"/g) || []).length, 1);
    assert.doesNotMatch(STUDENT_HTML, /id="missedBusStatus"[^>]*position:\s*fixed/);
    // .action-btn uses display:inline-flex !important, so .hidden needs help.
    assert.match(STUDENT_HTML, /#actionGrid > \.hidden\s*\{\s*display:\s*none !important;/);
});

test('a successful missed-bus allotment is confirmed and the button label restored', async () => {
    const notes = [];
    const submit = { disabled: false, innerHTML: '<svg></svg><span>Find My Alt Bus</span>' };
    const order = [];
    const sandbox = {
        window: {},
        console: { error() {} },
        API_BASE: 'https://mock.local',
        Number, Math,
        document: { getElementById: id => (id === 'confirmMissedBusBtn' ? submit : null) },
        fetch: async () => ({
            ok: true,
            json: async () => ({ success: true, alternative_bus_number: '21', stop_name: 'Ashok Nagar', eta_minutes: 6.4 }),
        }),
    };
    vm.createContext(sandbox);
    sandbox.notes = notes; sandbox.order = order;
    vm.runInContext([
        'let studentFeatureSubmitting = false, activeAlternativeAllotment = null;',
        'function getToken() { return "jwt"; }',
        'function featureNotify(type, title, message) { notes.push({ type, title, message }); }',
        'async function getOptionalStudentCoordinates() { return {}; }',
        'function closeMissedBusModal() { order.push("close"); }',
        'function updateMissedBusButtonUI() { order.push("ui"); }',
        'function clearStudentAssignmentTracking() { order.push("clear"); }',
        'async function loadStudentBus() { order.push("load"); }',
        extractFunc(STUDENT_JS, 'requestAlternativeBus'),
        'this.requestAlternativeBus = requestAlternativeBus;',
    ].join('\n'), sandbox);

    await sandbox.requestAlternativeBus();
    assert.deepEqual([...order], ['close', 'ui', 'clear', 'load']);
    assert.equal(notes.length, 1);
    assert.equal(notes[0].type, 'success');
    assert.equal(notes[0].message, 'Board Bus 21 today. It should reach Ashok Nagar in about 6 min.');
    assert.equal(submit.innerHTML, '<svg></svg><span>Find My Alt Bus</span>');
    assert.equal(submit.disabled, false);
});

test('admin chat reads naive server times as UTC and escapes the admin name', () => {
    const ctx = vm.createContext({});
    vm.runInContext(`${extractFunc(STUDENT_JS, 'parseServerTime')}; this.parse = parseServerTime;`, ctx);
    assert.equal(ctx.parse('2026-12-15T09:38:24.948511').toISOString(), '2026-12-15T09:38:24.948Z');
    assert.equal(ctx.parse('2026-12-15T09:38:24Z').toISOString(), '2026-12-15T09:38:24.000Z');
    assert.equal(ctx.parse('2026-12-15T15:08:24+05:30').toISOString(), '2026-12-15T09:38:24.000Z');
    assert.equal(ctx.parse(null), null);
    assert.equal(ctx.parse('not a date'), null);

    const history = extractFunc(STUDENT_JS, 'loadAdminMessageHistory');
    assert.doesNotMatch(history, /new Date\(m\./);
    assert.match(history, /escapeHtml\(m\.admin_name/);
    assert.doesNotMatch(history, /\$\{e\.message\}/);
});

function complaintSandbox(confirmAnswer) {
    const posts = [];
    const sandbox = {
        console: { error() {} },
        API_BASE: 'https://mock.local',
        document: { querySelectorAll: () => [] },
        KambusNotify: {
            notify() {},
            confirm: async (opts) => { sandbox.asked = opts; return confirmAnswer; },
        },
        fetch: async (url, opts) => { posts.push(JSON.parse(opts.body)); return { ok: true, json: async () => ({}) }; },
    };
    vm.createContext(sandbox);
    vm.runInContext([
        'let driverComplaintSubmitting = false, travelStatusKnown = true, studentTravellingToday = true;',
        'function getToken() { return "jwt"; }',
        'function closeDriverComplaintModal() {}',
        extractFunc(STUDENT_JS, 'formatComplaintReason'),
        extractFunc(STUDENT_JS, 'submitDriverComplaint'),
        'this.submit = submitDriverComplaint;',
        'this.isBusy = () => driverComplaintSubmitting;',
    ].join('\n'), sandbox);
    return { sandbox, posts };
}

test('a driver report is only sent after the student confirms it', async () => {
    const no = complaintSandbox(false);
    await no.sandbox.submit('over_speeding_rash_driving');
    assert.equal(no.posts.length, 0);
    assert.match(no.sandbox.asked.message, /Rash \/ Over Speeding/);
    assert.equal(no.sandbox.isBusy(), false, 'cancelling must not leave the form locked');

    const yes = complaintSandbox(true);
    await yes.sandbox.submit('driver_not_on_time');
    assert.deepEqual(yes.posts, [{ reason: 'driver_not_on_time', description: null }]);
});

test('a poll card does not repeat the reason code as its description', () => {
    const body = extractFunc(STUDENT_JS, 'renderDriverPollsList');
    assert.match(body, /descriptionRepeatsReason/);
});

test('Android back closes the open student layer instead of the app', () => {
    const kt = fs.readFileSync(path.join(__dirname, '..', 'app/src/main/java/com/example/kambus/MainActivity.kt'), 'utf8');
    assert.match(kt, /window\.kambusHandleBack\(\) \? 'closed' : 'root'/);
    const start = STUDENT_HTML.indexOf('window.kambusHandleBack = function');
    assert.ok(start > 0);
    const body = STUDENT_HTML.slice(start, STUDENT_HTML.indexOf('\n    };\n', start));
    for (const id of ['kambusSheetBackdrop', 'kambusNotificationPanel', 'stopSelectorModal', 'driverPollsModal',
        'driverComplaintModal', 'messageAdminModal', 'studentProfileModal', 'missedBusModal', 'waitModal',
        'notTravellingModal', 'passModal', 'logoutConfirmModal', 'studentMenuDrawer']) {
        assert.ok(body.includes(id), `${id} must close on back`);
    }
    // Every modal on the page must be reachable from the back handler.
    const modalIds = [...STUDENT_HTML.matchAll(/<div id="([A-Za-z]+Modal)"/g)].map(m => m[1]);
    for (const id of modalIds) assert.ok(body.includes(id), `${id} is not handled by back`);
});

test('a student with no bus sees a clear empty state, not endless placeholders', () => {
    const els = {};
    const el = () => ({ textContent: '', attrs: { href: '#' }, cls: new Set(),
        removeAttribute(k) { delete this.attrs[k]; }, setAttribute(k, v) { this.attrs[k] = v; },
        classList: null });
    ['studentBusRoute', 'myStopName', 'myStopEta', 'myStopDistance', 'driverName', 'driverDetails', 'driverPhoneLink']
        .forEach(id => { els[id] = el(); els[id].classList = { add: (...c) => c.forEach(x => els[id].cls.add(x)) }; });
    const ctx = vm.createContext({ document: { getElementById: id => els[id] || null } });
    vm.runInContext(`${extractFunc(STUDENT_JS, 'showUnassignedState')}; showUnassignedState();`, ctx);
    assert.equal(els.studentBusRoute.textContent, 'No bus assigned yet');
    assert.equal(els.myStopName.textContent, 'Not assigned');
    assert.equal(els.driverName.textContent, 'No driver yet');
    assert.equal(els.driverPhoneLink.attrs.href, undefined, 'Call must not dial anything');
    assert.ok(els.driverPhoneLink.cls.has('pointer-events-none'));
    assert.match(extractFunc(STUDENT_JS, 'loadStudentBus'), /No bus assigned to this student"\) \{[\s\S]{0,120}showUnassignedState\(\)/);
});

test('the line under the ETA adds the arrival time instead of repeating the minutes', () => {
    const ctx = vm.createContext({ Date });
    vm.runInContext(`${extractFunc(STUDENT_JS, 'describeMyStopLive')}; this.d = describeMyStopLive;`, ctx);
    const now = new Date(2026, 11, 15, 8, 30, 0);
    const arrives = ctx.d('~12 mins', now);
    assert.match(arrives, /^Arrives ≈ /);
    assert.equal(arrives, `Arrives ≈ ${new Date(2026, 11, 15, 8, 42).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`);
    assert.equal(ctx.d('Passed', now), 'Bus has left your stop');
    assert.equal(ctx.d('Arriving', now), 'Be at your stop now');
    assert.equal(ctx.d('Waiting • ~3 min', now), 'Bus is waiting at your stop');
    assert.equal(ctx.d('Updating location…', now), 'Updating location…');
    assert.doesNotMatch(STUDENT_JS, /mins • Updating location…/, 'the large ETA line must stay short');
});

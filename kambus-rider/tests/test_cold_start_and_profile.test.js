const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const STUDENT_JS_PATH = path.join(__dirname, '..', 'app/src/main/assets/student.js');
const RIDER_SPLASH_PATH = path.join(__dirname, '..', 'app/src/main/assets/splash.html');
const OPS_SPLASH_PATH = path.join(__dirname, '..', '../kambus-ops/app/src/main/assets/splash.html');

function extractFunc(src, name) {
    let start = src.indexOf(`async function ${name}(`);
    if (start === -1) start = src.indexOf(`function ${name}(`);
    assert.ok(start !== -1, `${name} must exist`);
    // Find parameter list closing paren so default params like `opts = {}` do not trip brace matching
    let pDepth = 0;
    let bodySearchStart = start;
    for (let j = src.indexOf('(', start); j < src.length; j++) {
        if (src[j] === '(') pDepth++;
        else if (src[j] === ')') {
            pDepth--;
            if (pDepth === 0) {
                bodySearchStart = j + 1;
                break;
            }
        }
    }
    let depth = 0;
    let inFunc = false;
    let end = bodySearchStart;
    for (let i = bodySearchStart; i < src.length; i++) {
        if (src[i] === '{') {
            depth++;
            inFunc = true;
        } else if (src[i] === '}') {
            depth--;
            if (inFunc && depth === 0) {
                end = i + 1;
                break;
            }
        }
    }
    return src.slice(start, end);
}

describe('Cold-start cache reconciliation, single render path & breakdown SOS persistence', () => {
    test('splash.html never overwrites newer localStorage dashboard with stale AndroidSession snapshot', () => {
        // The ops splash is checked too when the ops app sits next to this one
        // (monorepo or sibling checkout); a standalone checkout has only the rider.
        for (const splashPath of [RIDER_SPLASH_PATH, OPS_SPLASH_PATH].filter(p => fs.existsSync(p))) {
            const html = fs.readFileSync(splashPath, 'utf8');
            const fnCode = extractFunc(html, 'mergeSessionDashboardCache');
            const store = {};
            const newerCache = {
                user_id: 101,
                student_id: 201,
                driver_id: 4,
                bus_id: 22,
                bus_number: '22',
                assignment_type: 'breakdown',
                _cache_version: 2,
                _cached_at: 2000000,
            };
            store.kambus_student_dashboard = JSON.stringify(newerCache);
            store.kambus_driver_dashboard = JSON.stringify(newerCache);

            const sandbox = {
                localStorage: {
                    getItem(k) { return store[k] ?? null; },
                    setItem(k, v) { store[k] = String(v); },
                },
                Date,
            };
            vm.createContext(sandbox);
            vm.runInContext(fnCode, sandbox);

            const staleSnapshot = { user_id: 101, student_id: 201, driver_id: 4, bus_id: 4, bus_number: '4', assignment_type: 'normal', _cache_version: 1, _cached_at: 1000 };
            const key = splashPath === RIDER_SPLASH_PATH ? 'kambus_student_dashboard' : 'kambus_driver_dashboard';
            sandbox.mergeSessionDashboardCache(key, staleSnapshot);
            assert.equal(JSON.parse(store[key]).bus_number, '22', `${path.basename(splashPath)} kept fresher cache`);

            // Fresh user login overwrites old user cache safely
            sandbox.mergeSessionDashboardCache(key, { user_id: 999, student_id: 999, driver_id: 99, bus_number: '7', _cache_version: 2, _cached_at: 500 });
            assert.equal(JSON.parse(store[key]).bus_number, '7');
        }
    });

    test('loadStudentBus + loadMyStop always reconcile stale Bus 4 (active_trip: false) cache to Bus 22 & update AndroidSession', async () => {
        const src = fs.readFileSync(STUDENT_JS_PATH, 'utf8');
        const elements = {};
        const makeEl = (id) => (elements[id] = elements[id] || { textContent: "", href: "", classList: { toggle() {}, add() {}, remove() {} }, replaceChildren() {}, setAttribute() {}, removeAttribute() {} });
        const code = [
            'const API_BASE = "https://mock.local";',
            'let studentAssignmentRequest = 0;',
            'let studentAssignmentVersion = 0;',
            'let assignedBusId = null;',
            'let studentAssignment = null;',
            'let regularStudentAssignment = null;',
            'let assignedStop = null;',
            'let busTripActive = false;',
            'const ASSIGNMENT_DETAILS_MAX_AGE_MS = 60000;',
            'let assignmentDetailsKey = null;',
            'let assignmentDetailsLoadedAt = 0;',
            'let lastStudentBusLoadAt = 0;',
            'let idleMapCenteredStopId = null;',
            extractFunc(src, 'getAssignmentDetailsKey'),
            extractFunc(src, '_formatAssignmentShortDate'),
            extractFunc(src, 'formatStudentAssignmentBusLabel'),
            extractFunc(src, 'formatProfileBusDisplay'),
            extractFunc(src, 'getInitialLoginDashboard'),
            extractFunc(src, 'syncCachedStudentDashboard'),
            extractFunc(src, 'applyStopDataFromPayload'),
            extractFunc(src, 'setMyStopState'),
            extractFunc(src, 'updateStudentDashboard'),
            extractFunc(src, 'updateStopCardLabel'),
            extractFunc(src, 'loadStudentBus'),
            extractFunc(src, 'loadMyStop'),
        ].join('\n\n');

        const store = {
            kambus_token: 'jwt-123',
            kambus_role: 'student',
            kambus_user_id: '101',
            kambus_student_dashboard: JSON.stringify({
                user_id: 101,
                bus_id: 4,
                bus_number: '4',
                driver_name: 'Zaid',
                registration_number: 'TG24BA052',
                route_id: 1,
                route_name: 'Deshaipet',
                stop_id: 1,
                stop_name: 'Deshaipet Stop',
                active_trip: false,
                assignment_type: 'normal',
                _cache_version: 1,
                _cached_at: 1000,
            }),
        };
        const savedNative = [];
        const fetchedUrls = [];
        const sandbox = {
            window: {
                AndroidSession: {
                    saveSession(t, r, u, m) { savedNative.push({ t, r, u, meta: JSON.parse(m) }); },
                },
                updateDrawerHeader() {},
            },
            document: {
                getElementById(id) { return makeEl(id); },
                querySelector() { return makeEl('myStopTag'); },
                createElement() { return { className: '', textContent: '' }; },
            },
            makeEl,
            localStorage: {
                getItem(k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
                setItem(k, v) { store[k] = String(v); },
            },
            getToken: () => store.kambus_token,
            setEtaBanner() {},
            clearStudentAssignmentTracking() {},
            loadRouteStops: async () => {},
            loadActiveAlternativeAllotment: async () => {},
            removeBusMarker() {},
            updateStopMarker() {},
            map: null,
            stopMarker: null,
            fetch: async (url) => {
                fetchedUrls.push(url);
                if (url.endsWith('/student/my-bus')) {
                    return {
                        ok: true,
                        json: async () => ({
                            bus_id: 22,
                            bus_number: '22',
                            home_bus_id: 4,
                            home_bus_number: '4',
                            original_bus_id: 4,
                            original_bus_number: '4',
                            driver_name: 'Ramesh',
                            driver_phone: '9000000022',
                            registration_number: 'TG24BA022',
                            route_id: 1,
                            route_name: 'Deshaipet',
                            assignment_type: 'breakdown',
                            alternative_bus: true,
                            active_trip: false,
                        }),
                    };
                }
                return {
                    ok: true,
                    json: async () => ({
                        bus_id: 22,
                        bus_number: '22',
                        route_id: 1,
                        route_name: 'Deshaipet',
                        driver_name: 'Ramesh',
                        needs_stop_selection: true,
                        stop_id: null,
                        home_stop_name: 'Deshaipet Stop',
                        assignment_type: 'breakdown',
                        original_bus_number: '4',
                    }),
                };
            },
            console,
            Date,
        };
        vm.createContext(sandbox);
        vm.runInContext(code, sandbox);

        const ok = await sandbox.loadStudentBus(false);
        assert.equal(ok, true);
        assert.ok(fetchedUrls.includes('https://mock.local/student/my-bus'));
        assert.ok(fetchedUrls.includes('https://mock.local/student/my-stop'));
        assert.equal(elements.studentBusRoute.textContent, 'Alt Bus 22 \u00b7 Original: 4 (Bus 4 breakdown) \u2022 Deshaipet');
        assert.equal(elements.driverName.textContent, 'Ramesh');
        assert.equal(elements.driverDetails.textContent, 'TG24BA022');
        assert.equal(elements.myStopBus.textContent, 'Alt Bus 22 \u00b7 Original: 4 (Bus 4 breakdown)');
        assert.equal(elements.myStopDriver.textContent, 'Driver: Ramesh');
        assert.match(elements.myStopName.textContent, /Select stop \(home: Deshaipet Stop\)/);

        const cached = JSON.parse(store.kambus_student_dashboard);
        assert.equal(cached.bus_number, '22');
        assert.equal(cached.is_alt_bus, true);
        assert.equal(cached._cache_version, 2);
        assert.ok(cached._cached_at > 1000);
        assert.equal(savedNative.at(-1).meta.student.bus_number, '22');

        // Profile formatter shows both Home and Current bus (Alt) when is_alt_bus, Home only when normal
        assert.equal(
            sandbox.formatProfileBusDisplay({ home_bus_number: '4', current_bus_number: '22', assignment_type: 'breakdown', is_alt_bus: true }),
            'Home bus: 4 / Current bus: 22 (Alt)'
        );
        assert.equal(
            sandbox.formatProfileBusDisplay({ home_bus_number: '4', current_bus_number: '22', assignment_type: 'permanent', is_alt_bus: false, original_bus_number: '4' }),
            'Bus 22 \u00b7 Changed from 4'
        );
        assert.equal(
            sandbox.formatProfileBusDisplay({ home_bus_number: '4', current_bus_number: '4', assignment_type: 'normal', is_alt_bus: false }),
            'Home bus: 4'
        );
    });

    test('breakdown SOS banner remains visible when trip is inactive or aged >30m and clears when resolved', () => {
        const src = fs.readFileSync(STUDENT_JS_PATH, 'utf8');
        const elMap = {};
        const makeBanner = (id) => ({ id, dataset: {}, _hidden: true, classList: { contains: () => elMap[id]._hidden, add: () => { elMap[id]._hidden = true; }, remove: () => { elMap[id]._hidden = false; } }, textContent: "" });
        elMap.studentSosAlertBanner = makeBanner("studentSosAlertBanner");
        elMap.studentSosAlertText = { textContent: "" };
        elMap.studentDetourAlertBanner = makeBanner("studentDetourAlertBanner");
        elMap.studentDetourAlertText = { textContent: "" };
        const code = [
            'const ALERT_BANNERS = { sos: { bannerId: "studentSosAlertBanner", textId: "studentSosAlertText" }, detour: { bannerId: "studentDetourAlertBanner", textId: "studentDetourAlertText" } };',
            'const ALERT_MAX_AGE_MS = 30 * 60 * 1000;',
            'const ALERT_SYNC_GRACE_MS = 15000;',
            'const ALERT_MESSAGE_SUPPRESS_MS = 2 * 60 * 1000;',
            'const ALERTS_ONLY_DURING_TRIP = true;',
            'const DISMISSED_ALERTS_KEY = "kambus_dismissed_alerts";',
            'let busTripActive = false;',
            'let studentAssignment = { assignment_type: "breakdown" };',
            extractFunc(src, 'loadDismissedAlerts'),
            extractFunc(src, 'rememberDismissedAlert'),
            extractFunc(src, 'isAlertDismissed'),
            extractFunc(src, 'isAlertFresh'),
            extractFunc(src, 'alertFromNotification'),
            extractFunc(src, 'isBreakdownSosNotification'),
            extractFunc(src, 'showAlertBanner'),
            extractFunc(src, 'hideAlertBanner'),
            extractFunc(src, 'hideAlertBannerIfStale'),
            extractFunc(src, 'dismissAlertBanner'),
            extractFunc(src, 'dismissAllAlertBanners'),
            extractFunc(src, 'syncAlertBanners'),
        ].join('\n\n');

        const store = {};
        const sandbox = {
            document: { getElementById: (id) => elMap[id] || null },
            localStorage: {
                getItem: (k) => store[k] ?? null,
                setItem: (k, v) => { store[k] = String(v); },
            },
            window: {},
            Date,
        };
        vm.createContext(sandbox);
        vm.runInContext(code, sandbox);

        const oldBreakdownSos = {
            id: 55,
            type: 'emergency_sos',
            is_read: false,
            message: 'Bus 4 reported: Vehicle Breakdown.',
            payload: { incident_id: 9, is_breakdown: true },
            created_at: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
        };
        // Even with ALERTS_ONLY_DURING_TRIP=true and busTripActive=false and 2h old, banner stays visible!
        sandbox.syncAlertBanners([oldBreakdownSos]);
        assert.equal(elMap.studentSosAlertBanner._hidden, false);
        assert.equal(elMap.studentSosAlertBanner.dataset.isBreakdown, 'true');

        // Trip ended event must keep breakdown SOS banner visible
        sandbox.dismissAllAlertBanners({ keepBreakdown: true });
        assert.equal(elMap.studentSosAlertBanner._hidden, false);

        // Once resolved on backend (no unread SOS returned & past grace window), hideAlertBanner clears it
        sandbox.hideAlertBanner('sos');
        assert.equal(elMap.studentSosAlertBanner._hidden, true);
    });
});

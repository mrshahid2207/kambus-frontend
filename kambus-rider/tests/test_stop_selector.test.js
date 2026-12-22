const { test, describe, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

// Import the StopSelector component
const StopSelector = require('../app/src/main/assets/stop-selector.js');

describe('Unified StopSelector Component', () => {

    beforeEach(() => {
        StopSelector.reset();
    });

    describe('Permanent Stop Flow', () => {

        test('Permanent evening auto-fill: picking morning auto-fills evening to the same stop', () => {
            StopSelector.setMode('permanent');
            StopSelector.state.perm.differentDrop = false;
            StopSelector.state.perm.effectiveDate = '2026-11-29';

            const stopA = {
                stopId: 101,
                stopName: 'Central Square',
                latitude: 18.001,
                longitude: 79.501,
                address: 'Central Square'
            };

            // Select morning stop
            StopSelector.onPermMorningSelected(stopA);

            // Assert evening stop is automatically populated with the same stop
            assert.notEqual(StopSelector.state.perm.evening, null, 'Evening stop should not be null');
            assert.equal(StopSelector.state.perm.evening.stopId, 101);
            assert.equal(StopSelector.state.perm.evening.stopName, 'Central Square');

            // Assert validity
            const check = StopSelector.isPermValid();
            assert.equal(check.valid, true, 'Permanent selection should be valid');

            // Assert payload output
            const payload = StopSelector.buildPermanentPayload();
            assert.deepEqual(payload.morning_location, { stop_id: 101 });
            assert.deepEqual(payload.evening_location, { stop_id: 101 });
            assert.equal(payload.effective_date, '2026-11-29');
        });

        test('Permanent blank-block: evening stop cannot be submitted blank', () => {
            StopSelector.setMode('permanent');
            StopSelector.state.perm.differentDrop = true;
            StopSelector.state.perm.effectiveDate = '2026-11-29';

            // Morning is selected, but evening is left empty/blank
            StopSelector.state.perm.morning = { stopId: 101, stopName: 'Central Square' };
            StopSelector.state.perm.evening = null;

            // Assert validation fails
            const check = StopSelector.isPermValid();
            assert.equal(check.valid, false);
            assert.match(check.reason, /evening.*mandatory|select an evening stop/i);

            // Assert payload builder blocks submission by throwing error
            assert.throws(() => {
                StopSelector.buildPermanentPayload();
            }, /evening/i);
        });

        test('Permanent blank-block: morning stop cannot be blank either', () => {
            StopSelector.setMode('permanent');
            StopSelector.state.perm.effectiveDate = '2026-11-29';
            StopSelector.state.perm.morning = null;
            StopSelector.state.perm.evening = { stopId: 202, stopName: 'North Gate' };

            const check = StopSelector.isPermValid();
            assert.equal(check.valid, false);
            assert.match(check.reason, /morning.*mandatory/i);

            assert.throws(() => {
                StopSelector.buildPermanentPayload();
            }, /morning/i);
        });

        test('Permanent Different Drop toggle unlocks evening picker and preserves separate stops', () => {
            StopSelector.setMode('permanent');
            StopSelector.state.perm.effectiveDate = '2026-11-29';

            // 1. Pick morning
            StopSelector.onPermMorningSelected({ stopId: 101, stopName: 'Central Square' });
            assert.equal(StopSelector.state.perm.evening.stopId, 101);

            // 2. Toggle Different Drop ON
            StopSelector.onPermDiffDropChanged(true);
            assert.equal(StopSelector.state.perm.differentDrop, true);

            // 3. Pick different evening stop
            StopSelector.onPermEveningSelected({ stopId: 202, stopName: 'Suburban Depot' });

            // 4. Assert both are distinct
            assert.equal(StopSelector.state.perm.morning.stopId, 101);
            assert.equal(StopSelector.state.perm.evening.stopId, 202);

            const payload = StopSelector.buildPermanentPayload();
            assert.deepEqual(payload.morning_location, { stop_id: 101 });
            assert.deepEqual(payload.evening_location, { stop_id: 202 });

            // 5. Toggle Different Drop back OFF -> should re-sync evening to morning
            StopSelector.onPermDiffDropChanged(false);
            assert.equal(StopSelector.state.perm.differentDrop, false);
            assert.equal(StopSelector.state.perm.evening.stopId, 101);
        });
    });

    describe('Temporary Stop Flow', () => {

        test('Temp morning-only: morning toggle ON, evening toggle OFF', () => {
            StopSelector.setMode('temporary');
            StopSelector.state.temp.morningEnabled = true;
            StopSelector.state.temp.eveningEnabled = false;
            StopSelector.state.temp.startDate = '2026-11-29';
            StopSelector.state.temp.endDate = '2026-12-01';

            StopSelector.setTempLocation('morning', { stopId: 105, stopName: 'Expressway Junction' });
            StopSelector.setTempLocation('evening', null);

            const check = StopSelector.isTempValid();
            assert.equal(check.valid, true);

            const payload = StopSelector.buildTemporaryPayload();
            assert.deepEqual(payload.morning_location, { stop_id: 105 });
            assert.equal(payload.evening_location, undefined, 'Evening location should NOT be present in payload');
            assert.equal(payload.start_date, '2026-11-29');
            assert.equal(payload.end_date, '2026-12-01');
        });

        test('Temp evening-only: morning toggle OFF, evening toggle ON', () => {
            StopSelector.setMode('temporary');
            StopSelector.state.temp.morningEnabled = false;
            StopSelector.state.temp.eveningEnabled = true;
            StopSelector.state.temp.startDate = '2026-11-29';
            StopSelector.state.temp.endDate = '2026-12-01';

            StopSelector.setTempLocation('morning', null);
            StopSelector.setTempLocation('evening', { stopId: 208, stopName: 'Hospital Crossing' });

            const check = StopSelector.isTempValid();
            assert.equal(check.valid, true);

            const payload = StopSelector.buildTemporaryPayload();
            assert.equal(payload.morning_location, undefined, 'Morning location should NOT be present in payload');
            assert.deepEqual(payload.evening_location, { stop_id: 208 });
            assert.equal(payload.start_date, '2026-11-29');
            assert.equal(payload.end_date, '2026-12-01');
        });

        test('Temp both: both toggles ON with independent selections and NO auto-fill', () => {
            StopSelector.setMode('temporary');
            StopSelector.state.temp.morningEnabled = true;
            StopSelector.state.temp.eveningEnabled = true;
            StopSelector.state.temp.startDate = '2026-11-29';
            StopSelector.state.temp.endDate = '2026-12-01';

            // Select morning stop 105
            StopSelector.setTempLocation('morning', { stopId: 105, stopName: 'Morning Point' });

            // Assert NO auto-fill occurred: evening is still null!
            assert.equal(StopSelector.state.temp.evening, null, 'Temp flow must NOT auto-fill evening from morning');

            // Select evening stop 208
            StopSelector.setTempLocation('evening', { stopId: 208, stopName: 'Evening Point' });

            const check = StopSelector.isTempValid();
            assert.equal(check.valid, true);

            const payload = StopSelector.buildTemporaryPayload();
            assert.deepEqual(payload.morning_location, { stop_id: 105 });
            assert.deepEqual(payload.evening_location, { stop_id: 208 });

            // Changing morning stop does not alter evening stop!
            StopSelector.setTempLocation('morning', { stopId: 999, stopName: 'New Morning Point' });
            assert.equal(StopSelector.state.temp.evening.stopId, 208, 'Changing morning must never alter evening');
        });

        test('Temp neither: both toggles OFF blocks submission', () => {
            StopSelector.setMode('temporary');
            StopSelector.state.temp.morningEnabled = false;
            StopSelector.state.temp.eveningEnabled = false;
            StopSelector.state.temp.startDate = '2026-11-29';
            StopSelector.state.temp.endDate = '2026-12-01';

            const check = StopSelector.isTempValid();
            assert.equal(check.valid, false);
            assert.match(check.reason, /at least one direction/i);

            assert.throws(() => {
                StopSelector.buildTemporaryPayload();
            }, /at least one direction/i);
        });

        test('Temp custom map pin coordinates payload formatting', () => {
            StopSelector.setMode('temporary');
            StopSelector.state.temp.morningEnabled = true;
            StopSelector.state.temp.eveningEnabled = false;
            StopSelector.state.temp.startDate = '2026-11-29';
            StopSelector.state.temp.endDate = '2026-11-30';

            StopSelector.setTempLocation('morning', {
                stopId: null,
                latitude: 18.0055,
                longitude: 79.5088,
                address: 'Main Highway Gate'
            });

            const payload = StopSelector.buildTemporaryPayload();
            assert.equal(payload.morning_location.latitude, 18.0055);
            assert.equal(payload.morning_location.longitude, 79.5088);
            assert.equal(payload.morning_location.address, 'Main Highway Gate');
            assert.equal(payload.morning_location.stop_id, undefined);
        });
    });

    describe('QA Fixes: Campus-Wide Stops, Pin Visibility & Persistence', () => {

        test('getAllCampusStops merges stops from all campus buses even when myStops is non-empty', () => {
            StopSelector.state.myBusId = 1;
            StopSelector.state.myStops = [
                { id: 10, name: 'My Route Stop', latitude: 18.01, longitude: 79.51 }
            ];
            StopSelector.state.allRoutes = [
                {
                    bus_id: 1,
                    bus_number: '101',
                    route_name: 'Route A',
                    stops: [{ stop_id: 10, name: 'My Route Stop', latitude: 18.01, longitude: 79.51 }]
                },
                {
                    bus_id: 2,
                    bus_number: '202',
                    route_name: 'Route B',
                    stops: [
                        { stop_id: 20, name: 'Corridor North', latitude: 18.02, longitude: 79.52 },
                        { stop_id: 21, name: 'Corridor South', latitude: 18.03, longitude: 79.53 }
                    ]
                }
            ];

            const stops = StopSelector.getAllCampusStops();
            assert.equal(stops.length, 3, 'Should include stops from all campus buses, not just myStops');
            const myStop = stops.find(s => s.stopId === 10);
            const otherStop = stops.find(s => s.stopId === 20);
            assert.equal(myStop.isMyRoute, true);
            assert.equal(otherStop.isMyRoute, false);
            assert.equal(otherStop.busNumber, '202');
        });

        test('Temp submit persists via POST /student/temporary-stop-change and refreshes host callbacks', async () => {
            const origFetch = global.fetch;
            const origWindow = global.window;
            let postedUrl = null;
            let postedBody = null;
            let refreshedMyStop = false;
            let refreshedTempChange = false;
            let refreshedBus = false;

            global.window = {
                getToken: () => 'test-jwt-token',
                loadMyStop: async () => { refreshedMyStop = true; },
                loadTemporaryStopChange: async () => { refreshedTempChange = true; },
                loadStudentBus: async () => { refreshedBus = true; }
            };
            global.fetch = async (url, opts) => {
                if (String(url).includes('/check-route')) {
                    return {
                        ok: true,
                        json: async () => ({
                            on_route: true,
                            current_route: { bus_id: 1, bus_number: '1' },
                            candidate_buses: []
                        })
                    };
                }
                postedUrl = url;
                postedBody = JSON.parse(opts.body);
                return {
                    ok: true,
                    json: async () => ({
                        success: true,
                        status: 'active',
                        temporary_stop_name: 'Corridor North',
                        start_date: '2026-11-29',
                        end_date: '2026-12-01'
                    })
                };
            };

            try {
                const instance = StopSelector.createStopSelector({
                    apiBase: 'https://api.example.test',
                    getToken: () => 'test-jwt-token'
                });
                instance.setMode('temporary');
                instance.state.temp.morningEnabled = true;
                instance.state.temp.eveningEnabled = false;
                instance.state.temp.startDate = '2026-11-29';
                instance.state.temp.endDate = '2026-12-01';
                instance.setTempLocation('morning', { stopId: 20, stopName: 'Corridor North' });

                await instance.submit();

                assert.equal(postedUrl, 'https://api.example.test/student/temporary-stop-change');
                assert.deepEqual(postedBody.morning_location, { stop_id: 20 });
                assert.equal(refreshedMyStop, true, 'Should refresh loadMyStop');
                assert.equal(refreshedTempChange, true, 'Should refresh loadTemporaryStopChange');
                assert.equal(refreshedBus, true, 'Should refresh loadStudentBus');
                assert.equal(instance.state.temp.activeChange.status, 'active');
            } finally {
                global.fetch = origFetch;
                global.window = origWindow;
            }
        });

        test("Temp off-route stop displays regular-bus notice and selects candidate bus passing through it", async () => {
            const origFetch = global.fetch;
            global.fetch = async (url) => {
                if (String(url).includes("/check-route")) {
                    return {
                        ok: true,
                        json: async () => ({
                            on_route: false,
                            message: "Your regular bus does not pass through this stop. You can select any other bus from the list below.",
                            candidate_buses: [
                                { bus_id: 22, bus_number: "22", route_name: "Route B", driver_name: "Raju", driver_phone: "9999999999", is_recommended: true, occupancy: 12, capacity: 40 },
                                { bus_id: 23, bus_number: "23", route_name: "Route C", driver_name: "Kiran", driver_phone: "8888888888", is_recommended: false, occupancy: 20, capacity: 40 }
                            ]
                        })
                    };
                }
                throw new Error("Unexpected URL: " + url);
            };

            try {
                const instance = StopSelector.createStopSelector({
                    apiBase: "https://api.example.test",
                    getToken: () => "test-jwt-token"
                });
                instance.setMode("temporary");
                instance.state.temp.morningEnabled = true;
                instance.state.temp.eveningEnabled = false;
                instance.state.temp.startDate = "2026-11-29";
                instance.state.temp.endDate = "2026-12-01";
                instance.state.temp.morning = { stopId: 55, stopName: "Other Route Stop" };

                await instance.checkRouteCoverage("temp");

                assert.equal(instance.state.temp.routeCheck.onRoute, false);
                assert.match(instance.state.temp.routeCheck.message, /regular bus does not pass through/i);
                assert.equal(instance.state.temp.routeCheck.candidates.length, 2);
                assert.equal(instance.state.temp.candidateBusId, 22);
                assert.equal(instance.isTempValid().valid, true);
                assert.equal(instance.buildTemporaryPayload().target_bus_id, 22);
            } finally {
                global.fetch = origFetch;
            }
        });

        test("Temp off-route stop with zero candidate buses blocks submission", async () => {
            const origFetch = global.fetch;
            global.fetch = async () => ({
                ok: true,
                json: async () => ({
                    on_route: false,
                    message: "No bus is currently travelling through this route.",
                    candidate_buses: []
                })
            });

            try {
                const instance = StopSelector.createStopSelector({
                    apiBase: "https://api.example.test",
                    getToken: () => "test-jwt-token"
                });
                instance.setMode("temporary");
                instance.state.temp.morningEnabled = true;
                instance.state.temp.eveningEnabled = false;
                instance.state.temp.startDate = "2026-11-29";
                instance.state.temp.endDate = "2026-12-01";
                instance.state.temp.morning = { stopId: 99, stopName: "Unserved Stop" };

                await instance.checkRouteCoverage("temp");

                assert.equal(instance.state.temp.routeCheck.blocked, true);
                assert.equal(instance.state.temp.candidateBusId, null);
                assert.equal(instance.isTempValid().valid, false);
            } finally {
                global.fetch = origFetch;
            }
        });

        test('getGroupedCampusStops formats shared stop across multiple buses as Stop - Bus 19, 22, 3', () => {
            StopSelector.state.myBusId = 19;
            StopSelector.state.allRoutes = [
                {
                    bus_id: 19,
                    bus_number: '19',
                    gender_restriction: null,
                    stops: [{ stop_id: 101, name: 'Alankar', latitude: 18.01, longitude: 79.51 }]
                },
                {
                    bus_id: 22,
                    bus_number: '22',
                    gender_restriction: 'girls_only',
                    stops: [{ stop_id: 205, name: 'Alankar', latitude: 18.0101, longitude: 79.5101 }]
                },
                {
                    bus_id: 3,
                    bus_number: '3',
                    gender_restriction: 'boys_only',
                    stops: [{ stop_id: 309, name: 'Alankar', latitude: 18.0102, longitude: 79.5102 }]
                }
            ];

            const grouped = StopSelector.getGroupedCampusStops();
            assert.equal(grouped.length, 1);
            assert.equal(grouped[0].displayLabel, 'Alankar - Bus 19, 22, 3');
            assert.equal(grouped[0].buses.length, 3);
        });

        test('Gender check filters buses and allows selecting from eligible buses, or shows no-bus error', async () => {
            const instance = StopSelector.createStopSelector();
            instance.setMode('temporary');
            instance.state.studentGender = 'female';
            instance.state.temp.morningEnabled = true;
            instance.state.temp.startDate = '2026-11-29';
            instance.state.temp.endDate = '2026-11-30';

            const locMixed = {
                stopId: 101,
                latitude: 18.01,
                longitude: 79.51,
                stopName: 'Alankar - Bus 19, 22, 3',
                groupedBuses: [
                    { busId: 19, busNumber: '19', stopId: 101, genderRestriction: null, isMyRoute: false },
                    { busId: 22, busNumber: '22', stopId: 205, genderRestriction: 'girls_only', isMyRoute: false },
                    { busId: 3, busNumber: '3', stopId: 309, genderRestriction: 'boys_only', isMyRoute: false }
                ]
            };
            instance.setTempLocation('morning', locMixed);
            await instance.checkLocationBuses('temp', 'morning', instance.state.temp.morning);

            assert.equal(instance.state.temp.morning.noBus, false);
            assert.deepEqual(instance.state.temp.morning.eligibleBuses.map(b => b.busNumber), ['19', '22']);

            instance.selectBusForDirection('temp', 'morning', 22);
            const payload = instance.buildTemporaryPayload();
            assert.equal(payload.target_bus_id, 22);
            assert.equal(payload.morning_location.stop_id, 205);

            const locBoysOnly = {
                stopId: 309,
                latitude: 18.02,
                longitude: 79.52,
                stopName: 'Boys Stop - Bus 3',
                groupedBuses: [
                    { busId: 3, busNumber: '3', stopId: 309, genderRestriction: 'boys_only', isMyRoute: false }
                ]
            };
            instance.setTempLocation('morning', locBoysOnly);
            await instance.checkLocationBuses('temp', 'morning', instance.state.temp.morning);

            assert.equal(instance.state.temp.morning.noBus, true);
            assert.match(instance.state.temp.morning.routeError, /No bus travels through this location/i);
            const check = instance.isTempValid();
            assert.equal(check.valid, false);
            assert.match(check.reason, /No bus travels through this location/i);
        });

        test('Student on Bus A picking stop on Bus B route resolves target_bus_id to Bus B and blocks while loading', async () => {
            const origFetch = global.fetch;
            global.fetch = async (url) => {
                if (String(url).includes('/check-route')) {
                    return {
                        ok: true,
                        json: async () => ({
                            on_route: false,
                            message: 'Your regular bus does not pass through this stop.',
                            current_route: { bus_id: 1, bus_number: '1' },
                            candidate_buses: [{ bus_id: 2, bus_number: '2', route_name: 'Route B', is_own_bus: false }]
                        })
                    };
                }
                return { ok: true, json: async () => ({}) };
            };

            try {
                const instance = StopSelector.createStopSelector({ getToken: () => 'tok' });
                instance.state.myBusId = 1;
                instance.state.temp.morningEnabled = true;
                instance.state.temp.startDate = '2026-11-29';
                instance.state.temp.endDate = '2026-11-30';

                instance.setTempLocation('morning', {
                    stopId: 201,
                    latitude: 18.05,
                    longitude: 79.55,
                    stopName: 'Stop B1 - Bus 2',
                    groupedBuses: [{ busId: 2, busNumber: '2', stopId: 201, isMyRoute: false }]
                });

                // While routeCheck is still in flight, submission must be blocked
                assert.equal(instance.state.temp.routeCheck.loading, true);
                const loadingCheck = instance.isTempValid();
                assert.equal(loadingCheck.valid, false);
                assert.match(loadingCheck.reason, /Checking bus routes/i);

                await instance.checkRouteCoverage('temp');

                assert.equal(instance.state.temp.routeCheck.onRoute, false);
                assert.equal(instance.state.temp.candidateBusId, 2);
                const payload = instance.buildTemporaryPayload();
                assert.equal(payload.target_bus_id, 2);
                assert.equal(payload.morning_location.stop_id, 201);
            } finally {
                global.fetch = origFetch;
            }
        });
    });

    describe('Stop Change UI Text & Action Button Labels', () => {
        test('student.html and parent.js display Stop Change entry point while preserving Temporary/Permanent tabs', () => {
            const studentHtml = fs.readFileSync(path.join(__dirname, '..', 'app/src/main/assets/student.html'), 'utf8');
            const parentJs = fs.readFileSync(path.join(__dirname, '..', 'app/src/main/assets/parent.js'), 'utf8');

            const btnMatch = studentHtml.match(/<button id="btnTemporaryStop"[\s\S]*?<span class="truncate">([^<]+)<\/span>/);
            assert.ok(btnMatch, 'Expected #btnTemporaryStop span in student.html');
            assert.equal(btnMatch[1].trim(), 'Stop Change');

            const modalTitleMatch = studentHtml.match(/<h3 id="stopSelectorTitle"[^>]*>([^<]+)<\/h3>/);
            assert.ok(modalTitleMatch, 'Expected #stopSelectorTitle in student.html');
            assert.equal(modalTitleMatch[1].trim(), 'Stop Change');

            assert.match(studentHtml, /<button id="stopSelectorTabTemp"[\s\S]*?Temporary[\s\S]*?<\/button>/);
            assert.match(studentHtml, /<button id="stopSelectorTabPerm"[\s\S]*?Permanent[\s\S]*?<\/button>/);
            assert.match(parentJs, /onclick="window\.parentApp\?\.openTemporaryStop\?\.\(\$\{index\}\)">Stop Change<\/button>/);
        });

        test('StopSelector.render() sets #stopSelectorTitle to Stop Change in both temporary and permanent modes', () => {
            const origDoc = global.document;
            const makeEl = () => ({ textContent: '', innerHTML: '', value: '', checked: false, disabled: false, className: '', classList: { add() {}, remove() {}, toggle() {} } });
            const elMap = {
                stopSelectorTitle: makeEl(),
                stopSelectorSubtitle: makeEl(),
                stopSelectorTabTemp: makeEl(),
                stopSelectorTabPerm: makeEl(),
                stopSelectorTempSection: makeEl(),
                stopSelectorPermSection: makeEl(),
                stopSelectorSubmitBtn: makeEl(),
                stopSelectorValidationMsg: makeEl(),
            };
            global.document = { getElementById: (id) => elMap[id] || null };

            try {
                const instance = StopSelector.createStopSelector({});
                instance.setMode('temporary');
                assert.equal(elMap.stopSelectorTitle.textContent, 'Stop Change');

                instance.setMode('permanent');
                assert.equal(elMap.stopSelectorTitle.textContent, 'Stop Change');
            } finally {
                global.document = origDoc;
            }
        });

        test('temporary-stop.js loadTemporaryStopChange updates #btnTemporaryStop label to Stop Change states without altering status notices', async () => {
            const src = fs.readFileSync(path.join(__dirname, '..', 'app/src/main/assets/temporary-stop.js'), 'utf8');
            const makeEl = () => ({ textContent: '', innerHTML: '', className: '', classList: { add() {}, remove() {}, toggle() {} } });
            const btnSpan = makeEl();
            const statusBox = makeEl();
            const cancelBtn = makeEl();

            let nextResponse = {};
            const win = {
                KAMBUS_API_BASE: 'https://api.example.test',
                getToken: () => 'tok',
                hasEntitlement: () => true,
            };
            win.window = win;

            const sandbox = {
                window: win,
                document: {
                    getElementById: (id) => ({
                        temporaryStopStatus: statusBox,
                        cancelTemporaryStopBtn: cancelBtn,
                    }[id] || null),
                    querySelector: (sel) => (sel === '#btnTemporaryStop span' ? btnSpan : null),
                    body: { appendChild() {} },
                },
                fetch: async () => ({ ok: true, json: async () => nextResponse }),
                console,
            };
            vm.createContext(sandbox);
            vm.runInContext(src, sandbox);

            nextResponse = { active: false, scheduled: false, pending_approval: false };
            await win.loadTemporaryStopChange();
            assert.equal(btnSpan.textContent, 'Stop Change');

            nextResponse = { active: true, start_date: '2026-12-03', end_date: '2026-12-05', temporary_stop_name: 'Hanamkonda' };
            await win.loadTemporaryStopChange();
            assert.equal(btnSpan.textContent, 'Stop Change (Active)');
            assert.match(statusBox.innerHTML, /Temporary Stop Active/);

            nextResponse = { scheduled: true, start_date: '2026-12-06', end_date: '2026-12-08', temporary_stop_name: 'Kazipet' };
            await win.loadTemporaryStopChange();
            assert.equal(btnSpan.textContent, 'Stop Change (Scheduled)');
            assert.match(statusBox.innerHTML, /Temporary Stop Scheduled/);

            nextResponse = { pending_approval: true, temporary_stop_name: 'Subedari' };
            await win.loadTemporaryStopChange();
            assert.equal(btnSpan.textContent, 'Stop Change (Pending)');
        });
    });
});

describe('Stop list respects bus gender rules', () => {
    const routes = [
        { bus_id: 1, bus_number: '12', gender_restriction: null, route_name: 'A',
          stops: [{ stop_id: 1, name: 'Ashok Nagar', latitude: 18, longitude: 79.5 }] },
        { bus_id: 2, bus_number: '7', gender_restriction: 'girls_only', route_name: 'B',
          stops: [{ stop_id: 7, name: 'Warangal Fort', latitude: 17.9, longitude: 79.6 },
                  { stop_id: 8, name: 'Ashok Nagar', latitude: 18, longitude: 79.5 }] },
    ];
    const setup = (gender) => {
        StopSelector.reset();
        StopSelector.state.allRoutes = routes;
        StopSelector.state.myBusId = 1;
        StopSelector.state.studentGender = gender;
        return StopSelector.getGroupedCampusStops().map(g => g.displayLabel);
    };

    test('a boy is not offered stops only a girls-only bus serves', () => {
        assert.deepEqual(setup('male'), ['Ashok Nagar - Bus 12']);
    });

    test('a girl sees both buses', () => {
        assert.deepEqual(setup('female'), ['Ashok Nagar - Bus 12, 7', 'Warangal Fort - Bus 7']);
    });

    test('with no gender known nothing is hidden', () => {
        assert.equal(setup(null).length, 2);
    });
});

describe('Unfilled fields are hints, not errors', () => {
    test('opening the temporary form reports a hint', () => {
        StopSelector.reset();
        StopSelector.setMode('temporary');
        const check = StopSelector.isTempValid();
        assert.equal(check.valid, false);
        assert.equal(check.hint, true);
    });

    test('dates in the wrong order are an error', () => {
        StopSelector.reset();
        StopSelector.setMode('temporary');
        const t = StopSelector.state.temp;
        t.morningEnabled = true;
        t.morning = { stopId: 3, latitude: 18, longitude: 79.5 };
        t.startDate = '2026-12-20';
        t.endDate = '2026-12-18';
        const check = StopSelector.isTempValid();
        assert.equal(check.valid, false);
        assert.ok(!check.hint);
    });
});

describe('Stop change requests in progress', () => {
    test('A pending or approved-not-started permanent request blocks a second request', () => {
        const instance = StopSelector.createStopSelector({ apiBase: 'https://api.example.test', getToken: () => 't' });
        instance.setMode('permanent');
        instance.state.perm.effectiveDate = '2026-12-30';
        instance.state.perm.differentDrop = false;
        instance.onPermMorningSelected({ stopId: 101, stopName: 'Central Square', latitude: 18.001, longitude: 79.501, address: 'Central Square' });

        instance.state.perm.pendingRequest = { status: 'pending_admin_approval', can_cancel: true };
        const pending = instance.isPermValid();
        assert.equal(pending.valid, false);
        assert.match(pending.reason, /waiting for approval/);

        instance.state.perm.pendingRequest = { status: 'approved_scheduled', can_cancel: true };
        assert.match(instance.isPermValid().reason, /hasn't started yet/);

        instance.state.perm.pendingRequest = { status: 'rejected', can_cancel: false };
        assert.doesNotMatch(String(instance.isPermValid().reason || ''), /Cancel it above/);
    });

    test('Cancel permanent request calls the permanent endpoint, not the temporary one', async () => {
        const origFetch = global.fetch;
        const calls = [];
        global.fetch = async (url, opts) => {
            calls.push([String(url), opts && opts.method]);
            return { ok: true, json: async () => ({ success: true }) };
        };
        try {
            const instance = StopSelector.createStopSelector({ apiBase: 'https://api.example.test', getToken: () => 't' });
            instance.state.perm.pendingRequest = { status: 'pending_admin_approval', can_cancel: true };
            await instance.cancelPermanentRequest();
            assert.deepEqual(calls[0], ['https://api.example.test/student/permanent-stop-change', 'DELETE']);
            assert.equal(instance.state.perm.pendingRequest, null);
        } finally {
            global.fetch = origFetch;
        }
    });

    test('Cancel temporary stop cancels the exact change shown in the banner', async () => {
        const origFetch = global.fetch;
        const calls = [];
        global.fetch = async (url, opts) => {
            calls.push([String(url), opts && opts.method]);
            return { ok: true, json: async () => ({ success: true }) };
        };
        try {
            const instance = StopSelector.createStopSelector({ apiBase: 'https://api.example.test', getToken: () => 't' });
            instance.state.temp.activeChange = { request_id: 42, status: 'active', active: true };
            await instance.cancelActiveTempChange();
            assert.deepEqual(calls[0], ['https://api.example.test/student/temporary-stop-change?request_id=42', 'DELETE']);
        } finally {
            global.fetch = origFetch;
        }
    });
});

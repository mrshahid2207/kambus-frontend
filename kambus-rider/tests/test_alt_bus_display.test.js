const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('path');
const vm = require('node:vm');

const STUDENT_JS_PATH = path.join(__dirname, '..', 'app/src/main/assets/student.js');

function extractFunc(src, name) {
    const start = src.indexOf(`function ${name}(`);
    assert.ok(start !== -1, `${name} must exist in student.js`);
    let depth = 0;
    let inFunc = false;
    let end = start;
    for (let i = start; i < src.length; i++) {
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

function loadDashboardSandbox() {
    const src = fs.readFileSync(STUDENT_JS_PATH, 'utf8');
    const code = [
        extractFunc(src, '_formatAssignmentShortDate'),
        extractFunc(src, 'formatStudentAssignmentBusLabel'),
        extractFunc(src, 'updateStudentDashboard'),
        extractFunc(src, 'getInitialLoginDashboard'),
        extractFunc(src, 'syncCachedStudentDashboard'),
    ].join('\n\n');

    const busRouteEl = { textContent: '' };
    const store = {};
    const sandbox = {
        document: {
            getElementById(id) {
                if (id === 'studentBusRoute') return busRouteEl;
                return null;
            }
        },
        localStorage: {
            getItem(k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
            setItem(k, v) { store[k] = String(v); },
        },
        window: {},
        console
    };
    vm.createContext(sandbox);
    vm.runInContext(code, sandbox);
    return {
        formatLabel: sandbox.formatStudentAssignmentBusLabel,
        updateStudentDashboard: sandbox.updateStudentDashboard,
        syncCachedStudentDashboard: sandbox.syncCachedStudentDashboard,
        getInitialLoginDashboard: sandbox.getInitialLoginDashboard,
        busRouteEl,
    };
}

describe('Student Assignment Label & Banner Display (assignment_type)', () => {
    test('normal: Bus 4', () => {
        const { formatLabel, updateStudentDashboard, busRouteEl } = loadDashboardSandbox();
        const data = { assignment_type: 'normal', bus_number: '4', route_name: 'Deshaipet' };
        assert.equal(formatLabel(data), 'Bus 4');
        updateStudentDashboard(data);
        assert.equal(busRouteEl.textContent, 'Bus 4 \u2022 Deshaipet');
    });

    test('temporary: Alt Bus 22 · Original: 4 · till 5 Dec', () => {
        const { formatLabel, updateStudentDashboard, busRouteEl } = loadDashboardSandbox();
        const data = {
            assignment_type: 'temporary',
            bus_number: '22',
            original_bus_number: '4',
            start_date: '2026-12-02',
            end_date: '2026-12-05',
            route_name: 'Deshaipet',
        };
        assert.equal(formatLabel(data), 'Alt Bus 22 \u00b7 Original: 4 \u00b7 till 5 Dec');
        updateStudentDashboard(data);
        assert.equal(busRouteEl.textContent, 'Alt Bus 22 \u00b7 Original: 4 \u00b7 till 5 Dec \u2022 Deshaipet');
    });

    test('missed_bus: Alt Bus 22 · Today only · Original: 4', () => {
        const { formatLabel, updateStudentDashboard, busRouteEl } = loadDashboardSandbox();
        const data = {
            assignment_type: 'missed_bus',
            bus_number: '22',
            original_bus_number: '4',
            route_name: 'Deshaipet',
        };
        assert.equal(formatLabel(data), 'Alt Bus 22 \u00b7 Today only \u00b7 Original: 4');
        updateStudentDashboard(data);
        assert.equal(busRouteEl.textContent, 'Alt Bus 22 \u00b7 Today only \u00b7 Original: 4 \u2022 Deshaipet');
    });

    test('admin_change: Alt Bus 22 · Original: 4 (with and without end_date)', () => {
        const { formatLabel, updateStudentDashboard, busRouteEl } = loadDashboardSandbox();
        const data = {
            assignment_type: 'admin_change',
            is_alt_bus: true,
            alternative_bus: true,
            bus_number: '22',
            original_bus_number: '4',
            route_name: 'Deshaipet',
        };
        assert.equal(formatLabel(data), 'Alt Bus 22 \u00b7 Original: 4');
        updateStudentDashboard(data);
        assert.equal(busRouteEl.textContent, 'Alt Bus 22 \u00b7 Original: 4 \u2022 Deshaipet');

        const withEnd = {
            ...data,
            end_date: '2026-12-04',
        };
        assert.equal(formatLabel(withEnd), 'Alt Bus 22 \u00b7 Original: 4 \u00b7 till 4 Dec');
    });

    test('temporary on own home bus (is_alt_bus false): Bus 4 · till 5 Dec', () => {
        const { formatLabel, updateStudentDashboard, busRouteEl } = loadDashboardSandbox();
        const data = {
            assignment_type: 'temporary',
            is_alt_bus: false,
            alternative_bus: false,
            bus_number: '4',
            original_bus_number: '4',
            end_date: '2026-12-05',
            route_name: 'Deshaipet',
        };
        assert.equal(formatLabel(data), 'Bus 4 \u00b7 till 5 Dec');
        updateStudentDashboard(data);
        assert.equal(busRouteEl.textContent, 'Bus 4 \u00b7 till 5 Dec \u2022 Deshaipet');
    });

    test('permanent: Bus 22 · Changed from 4', () => {
        const { formatLabel, updateStudentDashboard, busRouteEl } = loadDashboardSandbox();
        const data = {
            assignment_type: 'permanent',
            bus_number: '22',
            original_bus_number: '4',
            route_name: 'Deshaipet',
        };
        assert.equal(formatLabel(data), 'Bus 22 \u00b7 Changed from 4');
        updateStudentDashboard(data);
        assert.equal(busRouteEl.textContent, 'Bus 22 \u00b7 Changed from 4 \u2022 Deshaipet');
    });

    test('breakdown: Alt Bus 22 · Original: 4 (Bus 4 breakdown)', () => {
        const { formatLabel, updateStudentDashboard, busRouteEl } = loadDashboardSandbox();
        const data = {
            assignment_type: 'breakdown',
            bus_number: '22',
            original_bus_number: '4',
            route_name: 'Deshaipet',
        };
        assert.equal(formatLabel(data), 'Alt Bus 22 \u00b7 Original: 4 (Bus 4 breakdown)');
        updateStudentDashboard(data);
        assert.equal(busRouteEl.textContent, 'Alt Bus 22 \u00b7 Original: 4 (Bus 4 breakdown) \u2022 Deshaipet');
    });

    test('cache stores assignment_type & dates and clears stale override data on breakdown revert', () => {
        const { syncCachedStudentDashboard, getInitialLoginDashboard, formatLabel } = loadDashboardSandbox();
        syncCachedStudentDashboard({
            bus_id: 22,
            bus_number: '22',
            assignment_type: 'breakdown',
            alternative_bus: true,
            original_bus_id: 4,
            original_bus_number: '4',
            start_date: '2026-12-02',
            end_date: '2026-12-02',
        }, null);
        let cached = getInitialLoginDashboard();
        assert.equal(cached.assignment_type, 'breakdown');
        assert.equal(cached.start_date, '2026-12-02');
        assert.equal(formatLabel(cached), 'Alt Bus 22 \u00b7 Original: 4 (Bus 4 breakdown)');

        // Breakdown ends -> revert to Bus 4
        syncCachedStudentDashboard({
            bus_id: 4,
            bus_number: '4',
            assignment_type: 'normal',
            alternative_bus: false,
            original_bus_id: null,
            original_bus_number: null,
            start_date: null,
            end_date: null,
        }, null);
        cached = getInitialLoginDashboard();
        assert.equal(cached.assignment_type, 'normal');
        assert.equal(cached.original_bus_number, null);
        assert.equal(cached.start_date, null);
        assert.equal(formatLabel(cached), 'Bus 4');
    });
});

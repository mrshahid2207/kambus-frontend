const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function extractUpdateStudentDashboard() {
    const src = fs.readFileSync(
        path.join(__dirname, 'app/src/main/assets/student.js'),
        'utf8'
    );
    const start = src.indexOf('function updateStudentDashboard(data)');
    assert.ok(start !== -1, 'updateStudentDashboard must exist in student.js');
    // Extract just the busRoute block or full function up to matching brace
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
    const fnCode = src.slice(start, end);
    const busRouteEl = { textContent: '' };
    const sandbox = {
        document: {
            getElementById(id) {
                if (id === 'studentBusRoute') return busRouteEl;
                return null;
            }
        },
        window: {},
        console
    };
    vm.createContext(sandbox);
    vm.runInContext(fnCode, sandbox);
    return { updateStudentDashboard: sandbox.updateStudentDashboard, busRouteEl };
}

describe('Alt Bus Dashboard Header Display', () => {
    test('renders Alt Bus without duplicating the bus number', () => {
        const { updateStudentDashboard, busRouteEl } = extractUpdateStudentDashboard();
        updateStudentDashboard({
            alternative_bus: true,
            admin_change_id: null,
            bus_number: '4',
            route_name: 'Deshaipet'
        });
        assert.equal(busRouteEl.textContent, 'Alt Bus 4 - Deshaipet');
    });

    test('renders normal Bus format when alternative_bus is false', () => {
        const { updateStudentDashboard, busRouteEl } = extractUpdateStudentDashboard();
        updateStudentDashboard({
            alternative_bus: false,
            admin_change_id: null,
            bus_number: '4',
            route_name: 'Deshaipet'
        });
        assert.equal(busRouteEl.textContent, 'Bus 4 \u2022 Deshaipet');
    });

    test('renders normal Bus format when admin_change_id is set', () => {
        const { updateStudentDashboard, busRouteEl } = extractUpdateStudentDashboard();
        updateStudentDashboard({
            alternative_bus: true,
            admin_change_id: 99,
            bus_number: '4',
            route_name: 'Deshaipet'
        });
        assert.equal(busRouteEl.textContent, 'Bus 4 \u2022 Deshaipet');
    });
});

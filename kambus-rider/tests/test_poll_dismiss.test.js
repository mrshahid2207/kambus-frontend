const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

class ClassList {
    constructor() { this.classes = new Set(); }
    add(c) { this.classes.add(c); }
    remove(c) { this.classes.delete(c); }
    contains(c) { return this.classes.has(c); }
}

function createDOM() {
    return {
        driverComplaintAlert: { id: "driverComplaintAlert", classList: new ClassList() },
        drawerDriverPollsBadge: { id: "drawerDriverPollsBadge", textContent: "0", classList: new ClassList() },
        complaintMorePollsIndicator: { id: "complaintMorePollsIndicator", classList: new ClassList() },
        complaintMorePollsText: { id: "complaintMorePollsText", textContent: "" },
        complaintIncidentTime: { id: "complaintIncidentTime", textContent: "" },
        complaintIncidentTimeRow: { id: "complaintIncidentTimeRow", classList: new ClassList() },
        complaintReason: { id: "complaintReason", textContent: "" },
        complaintDriverName: { id: "complaintDriverName", textContent: "" },
        complaintBusNumber: { id: "complaintBusNumber", textContent: "" },
        complaintDetails: { id: "complaintDetails", textContent: "", classList: new ClassList() },
        complaintYesBtn: { id: "complaintYesBtn", disabled: false },
        complaintNoBtn: { id: "complaintNoBtn", disabled: false },
        driverPollsBody: { id: "driverPollsBody", innerHTML: "" },
        driverPollsModal: { id: "driverPollsModal", classList: new ClassList() }
    };
}

function createStudentEnvironment(customStorage = new Map()) {
    const elements = createDOM();

    const fakeL = {
        divIcon: () => ({}),
        icon: () => ({}),
        marker: () => ({ addTo: () => ({ on: () => {} }) }),
        polyline: () => ({ addTo: () => ({}) }),
        geoJSON: () => ({ addTo: () => ({}) })
    };

    const fakeLocalStorage = {
        getItem: (k) => customStorage.has(k) ? customStorage.get(k) : null,
        setItem: (k, v) => customStorage.set(k, String(v)),
        removeItem: (k) => customStorage.delete(k),
        clear: () => customStorage.clear()
    };

    const fakeWindow = {
        fetch: () => Promise.resolve({ ok: true, json: () => Promise.resolve({}) }),
        location: { origin: "http://localhost", pathname: "/", href: "http://localhost" },
        localStorage: fakeLocalStorage,
        addEventListener: () => {},
        removeEventListener: () => {}
    };

    const fakeDocument = {
        getElementById: (id) => elements[id] || null,
        querySelector: () => null,
        querySelectorAll: () => [],
        addEventListener: () => {},
        removeEventListener: () => {},
        createElement: () => ({ setAttribute: () => {}, style: {}, classList: new ClassList() })
    };

    fakeWindow.L = fakeL;
    fakeWindow.document = fakeDocument;
    fakeWindow.window = fakeWindow;

    const studentJsPath = path.join(__dirname, '..', 'app/src/main/assets/student.js');
    const code = fs.readFileSync(studentJsPath, 'utf8');

    const context = {
        document: fakeDocument,
        window: fakeWindow,
        L: fakeL,
        fetch: fakeWindow.fetch,
        localStorage: fakeLocalStorage,
        location: fakeWindow.location,
        console: console,
        Set: Set,
        Map: Map,
        Array: Array,
        Number: Number,
        String: String,
        JSON: JSON,
        Date: Date,
        Math: Math,
        setTimeout: setTimeout,
        clearTimeout: clearTimeout,
        setInterval: () => {},
        clearInterval: () => {}
    };

    vm.createContext(context);
    vm.runInContext(code, context);

    return { win: fakeWindow, elements, storage: customStorage };
}

describe('Driver Poll Dismissal & LocalStorage 24h Cooldown Tracking', () => {
    const poll1 = {
        id: 101,
        type: "driver_complaint_poll",
        payload: { complaint_id: 501, driver_name: "John", bus_number: "Bus 1" }
    };
    const poll2 = {
        id: 102,
        type: "driver_complaint_poll",
        payload: { complaint_id: 502, driver_name: "Jane", bus_number: "Bus 2" }
    };

    test('1. Syncing pending complaint polls populates drawer badge and pending list', () => {
        const { win, elements } = createStudentEnvironment();

        assert.strictEqual(win.pendingDriverComplaintPolls.length, 0, "Initial pending polls should be 0");

        win.syncPendingComplaintPolls([poll1, poll2]);

        assert.strictEqual(win.pendingDriverComplaintPolls.length, 2, "Should have 2 pending polls");
        assert.strictEqual(elements.drawerDriverPollsBadge.textContent, "2", "Badge should display 2");
        assert.ok(!elements.drawerDriverPollsBadge.classList.contains("hidden"), "Badge should not be hidden");
    });

    test('2. Dismissing alert persists entry to localStorage and retains poll in drawer badge', () => {
        const sharedStorage = new Map();
        const { win, elements } = createStudentEnvironment(sharedStorage);

        win.syncPendingComplaintPolls([poll1, poll2]);

        // Pop up poll 1
        win.showDriverComplaintAlert(poll1, 1);
        assert.ok(win.activeDriverComplaintPoll !== null, "Active poll should be set");
        assert.strictEqual(win.activeDriverComplaintPoll.complaintId, 501);
        assert.ok(elements.driverComplaintAlert.classList.contains("show"), "Alert modal should be shown");

        // Dismiss poll 1
        win.closeDriverComplaintAlert();
        assert.strictEqual(win.activeDriverComplaintPoll, null, "Active poll should be reset to null");
        assert.ok(!elements.driverComplaintAlert.classList.contains("show"), "Alert modal should be hidden");

        // Verify localStorage entry written under "kambus_dismissed_polls"
        assert.ok(sharedStorage.has("kambus_dismissed_polls"), "localStorage must contain kambus_dismissed_polls");
        const dismissedData = JSON.parse(sharedStorage.get("kambus_dismissed_polls"));
        assert.ok(dismissedData["101"], "Record for notification 101 should exist");
        assert.ok(dismissedData["501"], "Record for complaint 501 should exist");
        assert.ok(typeof dismissedData["101"].timestamp === "number", "Timestamp should be recorded");

        // Verify poll remains in drawer and badge counter is NOT decremented
        assert.strictEqual(win.pendingDriverComplaintPolls.length, 2, "Pending polls must retain both polls");
        assert.strictEqual(elements.drawerDriverPollsBadge.textContent, "2", "Badge must remain 2 after dismissal");
    });

    test('3. Within 24-hour cooldown, poll modal does not re-pop on show or periodic candidate check', () => {
        const sharedStorage = new Map();
        const { win, elements } = createStudentEnvironment(sharedStorage);

        win.syncPendingComplaintPolls([poll1, poll2]);
        win.showDriverComplaintAlert(poll1, 1);
        win.closeDriverComplaintAlert();

        // Check dismissal status within 24h cooldown
        assert.strictEqual(win.isPollDismissedThisSession(poll1), true, "Poll 1 must be treated as dismissed");

        // Attempting to show dismissed poll again must be blocked
        win.showDriverComplaintAlert(poll1);
        assert.strictEqual(win.activeDriverComplaintPoll, null, "showDriverComplaintAlert must not pop up dismissed poll 1");
        assert.ok(!elements.driverComplaintAlert.classList.contains("show"), "Alert must remain closed");

        // Candidate check selects poll 2 instead
        const candidate = win.pendingDriverComplaintPolls.find(p => !win.isPollDismissedThisSession(p));
        assert.ok(candidate, "A non-dismissed candidate should be found");
        assert.strictEqual(candidate.id, 102, "Candidate should be poll 2");
    });

    test('4. Dismissal persists across simulated app reload / relaunch within 24 hours', () => {
        const sharedStorage = new Map();

        // Session 1: dismiss poll 1
        {
            const { win } = createStudentEnvironment(sharedStorage);
            win.syncPendingComplaintPolls([poll1]);
            win.showDriverComplaintAlert(poll1);
            win.closeDriverComplaintAlert();
        }

        // Session 2: simulate app killed and relaunched 2 hours later
        {
            const { win, elements } = createStudentEnvironment(sharedStorage);
            // Simulate receiving unread notification from backend on relaunch
            win.syncPendingComplaintPolls([poll1]);

            assert.strictEqual(win.isPollDismissedThisSession(poll1), true, "Must persist dismissal across app relaunch");
            assert.strictEqual(win.pendingDriverComplaintPolls.length, 1, "Must still be available in drawer");
            assert.strictEqual(elements.drawerDriverPollsBadge.textContent, "1", "Badge displays pending poll");

            // Modal should NOT pop up automatically
            const candidate = win.pendingDriverComplaintPolls.find(p => !win.isPollDismissedThisSession(p));
            assert.strictEqual(candidate, undefined, "No candidate should pop up modal");
        }
    });

    test('5. Expired dismissal (> 24 hours) resurfaces poll popup for student reminder', () => {
        const sharedStorage = new Map();
        const pastTimestamp = Date.now() - (25 * 60 * 60 * 1000); // 25 hours ago

        sharedStorage.set("kambus_dismissed_polls", JSON.stringify({
            "101": { id: 101, timestamp: pastTimestamp },
            "501": { id: 501, timestamp: pastTimestamp },
            "c_501": { id: "c_501", timestamp: pastTimestamp }
        }));

        const { win, elements } = createStudentEnvironment(sharedStorage);
        win.syncPendingComplaintPolls([poll1]);

        // After 24h, isPollDismissedThisSession treats it as NOT dismissed (eligible to re-trigger)
        assert.strictEqual(win.isPollDismissedThisSession(poll1), false, "Poll 1 should no longer be suppressed after 24h");

        // Popup is allowed to show again
        win.showDriverComplaintAlert(poll1);
        assert.ok(win.activeDriverComplaintPoll !== null, "Active poll should be re-established");
        assert.strictEqual(win.activeDriverComplaintPoll.complaintId, 501);
        assert.ok(elements.driverComplaintAlert.classList.contains("show"), "Alert modal should re-appear");

        // Dismissing again starts a fresh 24h cooldown
        win.closeDriverComplaintAlert();
        const updatedData = JSON.parse(sharedStorage.get("kambus_dismissed_polls"));
        assert.ok(Date.now() - updatedData["101"].timestamp < 5000, "Timestamp should be refreshed to now");
        assert.strictEqual(win.isPollDismissedThisSession(poll1), true, "Should be suppressed again under fresh cooldown");
    });

    test('6. Answering poll removes it from pending list, updates drawer badge, and prunes storage', () => {
        const sharedStorage = new Map();
        const { win, elements } = createStudentEnvironment(sharedStorage);

        win.syncPendingComplaintPolls([poll1, poll2]);
        win.showDriverComplaintAlert(poll1, 1);
        win.closeDriverComplaintAlert();

        assert.strictEqual(win.pendingDriverComplaintPolls.length, 2);
        assert.strictEqual(elements.drawerDriverPollsBadge.textContent, "2");

        // Simulate answering poll 1 (complaint 501)
        win.dismissedPollIds.delete(101);
        win.dismissedPollIds.delete(501);
        win.dismissedPollIds.delete("c_501");
        win.pendingDriverComplaintPolls = win.pendingDriverComplaintPolls.filter(p => p.id !== 101);
        win.updateDriverPollsBadge(win.pendingDriverComplaintPolls.length);

        assert.strictEqual(win.pendingDriverComplaintPolls.length, 1, "Pending polls should decrease to 1");
        assert.strictEqual(elements.drawerDriverPollsBadge.textContent, "1", "Badge should decrease to 1");

        const mapData = JSON.parse(sharedStorage.get("kambus_dismissed_polls") || "{}");
        assert.strictEqual(mapData["101"], undefined, "Answered notification 101 should be pruned from storage");
        assert.strictEqual(mapData["501"], undefined, "Answered complaint 501 should be pruned from storage");

        // Answer second poll
        win.pendingDriverComplaintPolls = [];
        win.updateDriverPollsBadge(0);
        assert.strictEqual(elements.drawerDriverPollsBadge.textContent, "0");
        assert.ok(elements.drawerDriverPollsBadge.classList.contains("hidden"), "Badge hidden at 0");
    });
});

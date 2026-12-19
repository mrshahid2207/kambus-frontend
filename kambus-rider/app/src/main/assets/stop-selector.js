/**
 * KAMBUS Unified Stop Selector Component
 * Shared component for both Temporary and Permanent Stop Change flows.
 *
 * Requirements satisfied:
 * 1. Single entry point: opens unified bottom sheet/modal. All confirm/cancel inside sheet.
 * 2. Full-screen map on tap replacing cramped inline map box.
 * 3. Permanent flow: both AM/PM mandatory; picking morning auto-fills evening (editable);
 *    "Different Drop?" toggle unlocks evening picker; evening cannot be submitted blank.
 * 4. Temp flow: morning and evening are independent optional selections with toggles;
 *    morning-only, evening-only, or both; NO auto-fill between them.
 * 5. Wires cleanly to backend endpoints.
 */

(function (root, factory) {
    if (typeof module === "object" && module.exports) {
        module.exports = factory();
    } else {
        root.StopSelector = factory();
    }
}(typeof self !== "undefined" ? self : this, function () {

    function createStopSelector(options = {}) {
        const state = {
            mode: "temporary", // "temporary" | "permanent"
            apiBase: options.apiBase || (typeof API_BASE !== "undefined" ? API_BASE : "/api"),
            allRoutes: [],
            myStops: [],
            myBusId: null,
            studentGender: null,

            // Temp flow state
            temp: {
                morningEnabled: true,
                eveningEnabled: false,
                morning: null, // { stopId, latitude, longitude, address, stopName }
                evening: null,
                startDate: "",
                endDate: "",
                candidateBusId: null,
                activeChange: null,
                savedKey: null, // the booking just saved, not re-checked
                preview: null, // B7: server dry-run of the booking { key, loading, ok, detail, warning, warningCode, notice }
                routeCheck: { loading: false, checked: false, onRoute: true, message: "", candidates: [], blocked: false, version: 0 }
            },

            // Permanent flow state
            perm: {
                differentDrop: false,
                morning: null,
                evening: null,
                effectiveDate: "",
                reason: "",
                candidateBusId: null,
                pendingRequest: null,
                routeCheck: { loading: false, checked: false, onRoute: true, message: "", candidates: [], blocked: false, version: 0 }
            },

            context: null,

            // Fullscreen Map State
            fullscreenMap: {
                flow: "temp",
                direction: "morning",
                map: null,
                selected: null, // { stopId, latitude, longitude, address, stopName }
                selectedMarker: null,
                markers: [],
                routePolyline: null
            }
        };

        // Helpers
        function getApiBase() {
            if (typeof state.apiBase === "function") return state.apiBase();
            return state.apiBase || (typeof API_BASE !== "undefined" ? API_BASE : "");
        }

        function getToken() {
            if (options.getToken) return options.getToken();
            if (typeof window !== "undefined" && typeof window.getToken === "function") return window.getToken();
            try {
                return (typeof localStorage !== "undefined" ? localStorage.getItem("token") || localStorage.getItem("kambus_token") : null);
            } catch (e) {
                return null;
            }
        }

        function formatLocalDate(dateObj) {
            const d = dateObj instanceof Date ? dateObj : new Date();
            const y = d.getFullYear();
            const m = String(d.getMonth() + 1).padStart(2, "0");
            const day = String(d.getDate()).padStart(2, "0");
            return `${y}-${m}-${day}`;
        }

        function hasValidCoordinates(lat, lng) {
            return lat != null && lng != null &&
                String(lat).trim() !== "" && String(lng).trim() !== "" &&
                Number.isFinite(Number(lat)) && Number.isFinite(Number(lng)) &&
                Math.abs(Number(lat)) <= 90 && Math.abs(Number(lng)) <= 180;
        }

        function isLocationValid(loc) {
            if (!loc) return false;
            if (loc.stopId != null && Number(loc.stopId) > 0) return true;
            return hasValidCoordinates(loc.latitude, loc.longitude);
        }

        function formatStopDisplay(loc) {
            if (!loc) return "No stop selected";
            if (loc.stopName) return loc.stopName;
            if (loc.address) return loc.address;
            if (loc.stopId) return `Stop #${loc.stopId}`;
            if (hasValidCoordinates(loc.latitude, loc.longitude)) {
                return `Lat: ${Number(loc.latitude).toFixed(4)}, Lng: ${Number(loc.longitude).toFixed(4)}`;
            }
            return "No stop selected";
        }

        function getDirectionPayload(loc) {
            if (!loc) return null;
            if (loc.stopId != null && Number(loc.stopId) > 0) {
                return { stop_id: Number(loc.stopId) };
            }
            if (hasValidCoordinates(loc.latitude, loc.longitude)) {
                return {
                    latitude: Number(loc.latitude),
                    longitude: Number(loc.longitude),
                    address: loc.address || undefined
                };
            }
            return null;
        }

        // ==========================================
        // VALIDATION & PAYLOAD BUILDERS
        // ==========================================

        function isTempValid() {
            const t = state.temp;
            const hasDirection = t.morningEnabled || t.eveningEnabled;
            if (!hasDirection) return { valid: false, hint: true, reason: "Turn on at least one direction (morning, evening, or both)." };

            if (t.morningEnabled && !isLocationValid(t.morning)) {
                return { valid: false, hint: true, reason: "Please select a morning pickup stop." };
            }
            if (t.morningEnabled && t.morning && t.morning.noBus) {
                return { valid: false, reason: t.morning.routeError || "No bus travels through this location." };
            }
            if (t.eveningEnabled && !isLocationValid(t.evening)) {
                return { valid: false, hint: true, reason: "Please select an evening drop-off stop." };
            }
            if (t.eveningEnabled && t.evening && t.evening.noBus) {
                return { valid: false, reason: t.evening.routeError || "No bus travels through this location." };
            }
            if (!t.startDate || !t.endDate) {
                return { valid: false, hint: true, reason: "Please choose start and end dates." };
            }
            if (t.startDate > t.endDate) {
                return { valid: false, reason: "End date must be on or after start date." };
            }
            if (t.routeCheck && t.routeCheck.loading) {
                return { valid: false, hint: true, reason: "Checking bus routes..." };
            }
            if (t.routeCheck && t.routeCheck.blocked) {
                return { valid: false, reason: t.routeCheck.message || "No bus passes through the selected stop." };
            }
            if (t.routeCheck && !t.routeCheck.onRoute && Array.isArray(t.routeCheck.candidates) && t.routeCheck.candidates.length > 0 && !t.candidateBusId) {
                return { valid: false, hint: true, reason: "Please select a bus from the list above." };
            }
            return { valid: true };
        }

        function buildTemporaryPayload() {
            const check = isTempValid();
            if (!check.valid) throw new Error(check.reason);

            const t = state.temp;
            const payload = {
                request_type: "temporary",
                start_date: t.startDate,
                end_date: t.endDate
            };

            if (t.morningEnabled && t.morning) {
                const m = getDirectionPayload(t.morning);
                if (m) payload.morning_location = m;
            }
            if (t.eveningEnabled && t.evening) {
                const e = getDirectionPayload(t.evening);
                if (e) payload.evening_location = e;
            }
            let resolvedBusId = t.candidateBusId;
            if (!resolvedBusId) {
                const dirs = [];
                if (t.morningEnabled && isLocationValid(t.morning)) dirs.push({ dir: "morning", loc: t.morning });
                if (t.eveningEnabled && isLocationValid(t.evening)) dirs.push({ dir: "evening", loc: t.evening });
                const offline = buildOfflineCandidatesForDirs(dirs);
                if (offline && offline.length > 0) {
                    const pref = offline.find(c => c.is_own_bus) || offline[0];
                    resolvedBusId = Number(pref.bus_id);
                }
            }
            if (resolvedBusId) {
                payload.target_bus_id = Number(resolvedBusId);
            }
            if (state.context && state.context.studentId) {
                payload.student_id = Number(state.context.studentId);
            }
            return payload;
        }

        function isPermValid() {
            const p = state.perm;
            const existing = p.pendingRequest;
            if (existing && existing.can_cancel) {
                return { valid: false, reason: existing.status === "approved_scheduled"
                    ? "Your approved change hasn't started yet. Cancel it above to request a different stop."
                    : "You already have a request waiting for approval. Cancel it above to send a new one." };
            }
            // Both morning and evening are mandatory in permanent flow!
            if (!isLocationValid(p.morning)) {
                return { valid: false, hint: true, reason: "Morning pickup stop is mandatory." };
            }
            if (p.morning && p.morning.noBus) {
                return { valid: false, reason: p.morning.routeError || "No bus travels through this location." };
            }
            if (!isLocationValid(p.evening)) {
                return { valid: false, hint: true, reason: "Evening drop stop is mandatory. Please select an evening stop." };
            }
            if (p.evening && p.evening.noBus) {
                return { valid: false, reason: p.evening.routeError || "No bus travels through this location." };
            }
            if (!p.effectiveDate) {
                return { valid: false, hint: true, reason: "Effective date is mandatory." };
            }
            if (p.routeCheck && p.routeCheck.loading) {
                return { valid: false, hint: true, reason: "Checking bus routes..." };
            }
            if (p.routeCheck && p.routeCheck.blocked) {
                return { valid: false, reason: p.routeCheck.message || "No bus passes through the selected stop." };
            }
            if (p.routeCheck && !p.routeCheck.onRoute && Array.isArray(p.routeCheck.candidates) && p.routeCheck.candidates.length > 0 && !p.candidateBusId) {
                return { valid: false, hint: true, reason: "Please select a bus from the list above." };
            }
            return { valid: true };
        }

        function buildPermanentPayload() {
            const check = isPermValid();
            if (!check.valid) throw new Error(check.reason);

            const p = state.perm;
            const payload = {
                morning_location: getDirectionPayload(p.morning),
                evening_location: getDirectionPayload(p.evening),
                effective_date: p.effectiveDate
            };
            if (p.reason && p.reason.trim()) {
                payload.reason = p.reason.trim();
            }
            if (p.candidateBusId) {
                payload.target_bus_id = p.candidateBusId;
            }
            if (state.context && state.context.studentId) {
                payload.student_id = Number(state.context.studentId);
            }
            return payload;
        }

        // ==========================================
        // STATE MUTATIONS
        // ==========================================

        function setMode(mode) {
            if (mode === "permanent" && typeof window !== "undefined" && typeof window.hasEntitlement === "function" && !window.hasEntitlement("temporary_stop_change")) {
                if (typeof window.showPlanUpgradePrompt === "function") {
                    window.showPlanUpgradePrompt("Permanent Stop Change", "Top", "Allow students to permanently change their assigned bus and stop.");
                }
                return;
            }
            state.mode = mode === "permanent" ? "permanent" : "temporary";
            render();
        }

        function escapeHtml(value) {
            return String(value ?? "").replace(/[&<>"']/g, (c) => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"})[c]);
        }

        function resetRouteCheck(flow) {
            const f = state[flow];
            if (!f) return;
            f.candidateBusId = null;
            f.routeCheck = {
                loading: false,
                checked: false,
                onRoute: true,
                message: "",
                candidates: [],
                blocked: false,
                version: (f.routeCheck ? f.routeCheck.version : 0) + 1
            };
            renderRouteCheckUI(flow);
        }

        function syncStopIdsForSelectedBus(flow, busId) {
            const f = state[flow];
            if (!f || !busId) return;
            const bid = Number(busId);
            const dirs = flow === "temp" ? [f.morning, f.evening] : [f.morning, f.evening];
            dirs.forEach((loc) => {
                if (!loc || !Array.isArray(loc.groupedBuses)) return;
                const match = loc.groupedBuses.find(b => Number(b.busId) === bid);
                if (match && match.stopId) {
                    loc.stopId = Number(match.stopId);
                }
            });
        }

        function renderRouteCheckUI(flow) {
            if (typeof document === "undefined") return;
            const prefix = flow === "perm" ? "stopSelectorPerm" : "stopSelectorTemp";
            const box = document.getElementById(`${prefix}RouteCheckBox`);
            const statusEl = document.getElementById(`${prefix}RouteStatus`);
            const candEl = document.getElementById(`${prefix}CandidateBuses`);
            if (!box || !statusEl || !candEl) return;

            const f = state[flow];
            const rc = f && f.routeCheck;
            if (!rc || (!rc.loading && !rc.checked)) {
                box.classList.add("hidden");
                statusEl.innerHTML = "";
                candEl.innerHTML = "";
                return;
            }

            box.classList.remove("hidden");
            if (rc.loading) {
                statusEl.style.cssText = "padding:10px 12px;border-radius:10px;font-size:12px;font-weight:600;line-height:1.4;background:#f1f5f9;color:#475569;border:1px solid #cbd5e1;";
                statusEl.textContent = "Checking buses & gender eligibility...";
                candEl.innerHTML = "";
                return;
            }

            if (rc.blocked || !rc.candidates || rc.candidates.length === 0) {
                statusEl.style.cssText = "padding:10px 12px;border-radius:10px;font-size:12px;font-weight:700;line-height:1.4;background:#fff1f2;color:#be123c;border:1px solid #fecdd3;";
                statusEl.textContent = rc.message || "No bus travels through this location";
                candEl.innerHTML = "";
                return;
            }

            if (rc.onRoute && rc.candidates.length <= 1) {
                statusEl.style.cssText = "padding:10px 12px;border-radius:10px;font-size:12px;font-weight:600;line-height:1.4;background:#ecfdf5;color:#065f46;border:1px solid #a7f3d0;";
                statusEl.textContent = rc.message || "Selected stop is on your regular bus route.";
            } else {
                statusEl.style.cssText = "padding:10px 12px;border-radius:10px;font-size:12px;font-weight:700;line-height:1.4;background:#fffbeb;color:#92400e;border:1px solid #fde68a;";
                statusEl.textContent = rc.message || "Select a bus from the list below:";
            }

            const checkName = `${prefix}CandidateBus`;
            candEl.innerHTML = rc.candidates.map((c) => {
                const bid = Number(c.bus_id);
                const checked = Number(f.candidateBusId) === bid ? "checked" : "";
                const eta = c.left_college
                    ? "Left college tonight: for later dates only"
                    : (c.eta_minutes != null && Number.isFinite(Number(c.eta_minutes)) ? `ETA ~${c.eta_minutes} min` : "Route verified");
                const occ = c.capacity == null ? "" : ` · Occupancy: ${c.occupancy ?? 0}/${c.capacity}`;
                const ownTag = c.is_own_bus ? ` <span style="font-size:10px;font-weight:800;padding:2px 6px;border-radius:6px;background:#dcfce7;color:#166534;">My Bus</span>` : "";
                const recTag = (!c.is_own_bus && c.is_recommended) ? ` <span style="font-size:10px;font-weight:800;padding:2px 6px;border-radius:6px;background:#e0f2fe;color:#0369a1;">Recommended</span>` : "";
                const subline = c.route_name
                    ? `${escapeHtml(c.route_name)}${c.driver_name ? ` · ${escapeHtml(c.driver_name)}` : ""}`
                    : (c.driver_name ? escapeHtml(c.driver_name) : "Gender verified");
                return `
                    <label style="display:flex;align-items:flex-start;gap:10px;padding:10px 12px;border-radius:10px;border:1.5px solid ${checked ? "#0284c7" : "#cbd5e1"};background:${checked ? "#f0f9ff" : "#ffffff"};cursor:pointer;font-size:12px;">
                        <input type="checkbox" name="${checkName}" value="${bid}" ${checked} style="margin-top:2px;width:16px;height:16px;accent-color:#0284c7;cursor:pointer;">
                        <div style="min-width:0;flex:1;">
                            <div style="font-weight:800;color:#0f172a;">Bus ${escapeHtml(c.bus_number)}${ownTag}${recTag}</div>
                            <div style="color:#475569;margin-top:2px;">${subline}</div>
                            <div style="color:#64748b;font-size:11px;margin-top:2px;">${escapeHtml(eta)}${escapeHtml(occ)}</div>
                        </div>
                    </label>
                `;
            }).join("");

            candEl.querySelectorAll(`input[name="${checkName}"]`).forEach((input) => {
                input.addEventListener("change", (e) => {
                    const chosenId = Number(e.target.value);
                    f.candidateBusId = chosenId;
                    syncStopIdsForSelectedBus(flow, chosenId);
                    renderRouteCheckUI(flow);
                    updateSubmitState();
                });
            });
        }

        function buildOfflineCandidatesForDirs(dirs) {
            const studentGender = state.studentGender || (typeof window !== "undefined" && window.studentAssignment && window.studentAssignment.gender) || null;
            let common = null;
            for (const { loc } of dirs) {
                const gb = Array.isArray(loc.groupedBuses) ? loc.groupedBuses : [];
                if (!gb.length) continue;
                const allowed = gb.filter(b => isBusGenderAllowed(b.genderRestriction, studentGender));
                const list = allowed.map(b => ({
                    bus_id: Number(b.busId),
                    bus_number: b.busNumber || String(b.busId),
                    route_name: b.routeName || "",
                    is_own_bus: Boolean(b.isMyRoute)
                }));
                if (common === null) {
                    common = list;
                } else {
                    const ids = new Set(list.map(x => x.bus_id));
                    common = common.filter(x => ids.has(x.bus_id));
                }
            }
            return common;
        }

        function checkRouteCoverage(flow) {
            const f = state[flow];
            if (!f) return Promise.resolve();
            const p = _runRouteCoverageCheck(flow);
            f._routeCheckPromise = p;
            return p;
        }

        async function _runRouteCoverageCheck(flow) {
            const f = state[flow];
            if (!f) return;

            const dirs = [];
            if (flow === "temp") {
                if (f.morningEnabled && isLocationValid(f.morning)) dirs.push({ dir: "morning", loc: f.morning });
                if (f.eveningEnabled && isLocationValid(f.evening)) dirs.push({ dir: "evening", loc: f.evening });
            } else {
                if (isLocationValid(f.morning)) dirs.push({ dir: "morning", loc: f.morning });
                if (f.differentDrop && isLocationValid(f.evening)) dirs.push({ dir: "evening", loc: f.evening });
            }

            if (dirs.length === 0) {
                resetRouteCheck(flow);
                updateSubmitState();
                return;
            }

            const token = getToken();
            if (typeof fetch !== "function" || !token) {
                const offlineCandidates = buildOfflineCandidatesForDirs(dirs);
                if (offlineCandidates !== null) {
                    if (offlineCandidates.length === 0) {
                        f.candidateBusId = null;
                        f.routeCheck = { loading: false, checked: true, onRoute: false, message: "No bus travels through this location", candidates: [], blocked: true, version: (f.routeCheck?.version || 0) + 1 };
                    } else {
                        const existingValid = offlineCandidates.some(c => Number(c.bus_id) === Number(f.candidateBusId));
                        if (!existingValid) {
                            const pref = offlineCandidates.find(c => c.is_own_bus) || offlineCandidates[0];
                            f.candidateBusId = Number(pref.bus_id);
                        }
                        syncStopIdsForSelectedBus(flow, f.candidateBusId);
                        f.routeCheck = { loading: false, checked: true, onRoute: offlineCandidates.some(c => c.is_own_bus), message: "Select a bus from the list below:", candidates: offlineCandidates, blocked: false, version: (f.routeCheck?.version || 0) + 1 };
                    }
                    renderRouteCheckUI(flow);
                    updateSubmitState();
                }
                return;
            }

            const version = (f.routeCheck ? f.routeCheck.version : 0) + 1;
            f.routeCheck = { loading: true, checked: false, onRoute: true, message: "", candidates: [], blocked: false, version };
            renderRouteCheckUI(flow);
            updateSubmitState();

            try {
                const studentId = state.context && state.context.studentId ? Number(state.context.studentId) : undefined;
                const studentGender = state.studentGender || (typeof window !== "undefined" && window.studentAssignment && window.studentAssignment.gender) || null;

                const results = await Promise.all(dirs.map(async ({ dir, loc }) => {
                    const body = {
                        ...getDirectionPayload(loc),
                        trip_type: dir,
                        ...(studentId ? { student_id: studentId } : {})
                    };
                    const res = await fetch(`${getApiBase()}/student/temporary-stop-change/check-route`, {
                        method: "POST",
                        headers: { "Content-Type": "application/json", "Authorization": `Bearer ${token}` },
                        body: JSON.stringify(body)
                    });
                    const data = await res.json().catch(() => ({}));
                    if (!res.ok) throw new Error(data.detail || "Unable to check bus route.");

                    // Build per-direction eligible buses (current_route + candidate_buses + gender-filtered groupedBuses)
                    const byBus = new Map();
                    if (data.on_route && data.current_route && data.current_route.bus_id) {
                        const cr = data.current_route;
                        byBus.set(Number(cr.bus_id), {
                            bus_id: Number(cr.bus_id),
                            bus_number: cr.bus_number,
                            route_name: cr.route_name || "",
                            is_own_bus: true,
                            is_recommended: true
                        });
                    }
                    (data.candidate_buses || []).forEach(c => {
                        const bid = Number(c.bus_id);
                        byBus.set(bid, { ...(byBus.get(bid) || {}), ...c, bus_id: bid });
                    });
                    (loc.groupedBuses || []).filter(b => isBusGenderAllowed(b.genderRestriction, studentGender)).forEach(b => {
                        if (b.busId != null) {
                            const bid = Number(b.busId);
                            const ex = byBus.get(bid) || {};
                            byBus.set(bid, {
                                ...ex,
                                bus_id: bid,
                                bus_number: ex.bus_number || b.busNumber,
                                route_name: ex.route_name || b.routeName || "",
                                is_own_bus: ex.is_own_bus || Boolean(b.isMyRoute)
                            });
                        }
                    });
                    return { data, buses: Array.from(byBus.values()) };
                }));

                if (!f.routeCheck || f.routeCheck.version !== version) return;

                let candidates = results[0].buses;
                for (let i = 1; i < results.length; i++) {
                    const ids = new Set(results[i].buses.map(b => Number(b.bus_id)));
                    candidates = candidates.filter(b => ids.has(Number(b.bus_id)));
                }

                const anyOnRoute = results.every(r => r.data && r.data.on_route);

                if (candidates.length > 0) {
                    const existingValid = candidates.some(c => Number(c.bus_id) === Number(f.candidateBusId));
                    if (!existingValid) {
                        const pref = candidates.find(c => c.is_own_bus) || candidates.find(c => c.is_recommended) || candidates[0];
                        f.candidateBusId = Number(pref.bus_id);
                    }
                    syncStopIdsForSelectedBus(flow, f.candidateBusId);
                    f.routeCheck = {
                        loading: false,
                        checked: true,
                        onRoute: anyOnRoute,
                        message: anyOnRoute && candidates.length <= 1
                            ? (results[0].data?.message || "Selected stop is on your regular bus route.")
                            : (anyOnRoute ? "Select a bus from the list below:" : (results[0].data?.message || "Your regular bus does not pass through this stop. Select a bus from the list below:")),
                        candidates,
                        blocked: false,
                        version
                    };
                } else {
                    f.candidateBusId = null;
                    f.routeCheck = {
                        loading: false,
                        checked: true,
                        onRoute: false,
                        message: "No bus travels through this location",
                        candidates: [],
                        blocked: true,
                        version
                    };
                }
            } catch (err) {
                if (!f.routeCheck || f.routeCheck.version !== version) return;
                f.candidateBusId = null;
                f.routeCheck = {
                    loading: false,
                    checked: true,
                    onRoute: false,
                    message: err.message || "No bus travels through this location",
                    candidates: [],
                    blocked: true,
                    version
                };
            }

            renderRouteCheckUI(flow);
            updateSubmitState();
        }

        function onTempToggleChanged(direction) {
            if (direction === "morning") {
                state.temp.morningEnabled = !state.temp.morningEnabled;
            } else if (direction === "evening") {
                state.temp.eveningEnabled = !state.temp.eveningEnabled;
            }
            // Strict requirement: Temp flow has NO auto-fill between morning and evening!
            render();
            checkRouteCoverage("temp");
        }

        function onPermMorningSelected(stopData) {
            state.perm.morning = stopData ? { ...stopData } : null;

            // Strict requirement: When morning is picked, evening auto-fills to the same stop
            // unless "Different Drop?" is toggled ON!
            if (!state.perm.differentDrop) {
                state.perm.evening = stopData ? { ...stopData } : null;
            }
            render();
            checkRouteCoverage("perm");
        }

        function onPermEveningSelected(stopData) {
            state.perm.evening = stopData ? { ...stopData } : null;
            render();
            checkRouteCoverage("perm");
        }

        function onPermDiffDropChanged(enabled) {
            state.perm.differentDrop = Boolean(enabled);
            if (!state.perm.differentDrop) {
                // When toggled back off, re-lock and re-sync evening to match morning stop
                state.perm.evening = state.perm.morning ? { ...state.perm.morning } : null;
            }
            render();
            checkRouteCoverage("perm");
        }

        function setTempLocation(direction, locData) {
            if (direction === "morning") {
                state.temp.morning = locData ? { ...locData } : null;
            } else if (direction === "evening") {
                state.temp.evening = locData ? { ...locData } : null;
            }
            state.temp.candidateBusId = null;
            render();
            checkRouteCoverage("temp");
        }

        // ==========================================
        // UI RENDERING
        // ==========================================

        function render() {
            if (typeof document === "undefined") return;

            const tabTemp = document.getElementById("stopSelectorTabTemp");
            const tabPerm = document.getElementById("stopSelectorTabPerm");
            const tempSec = document.getElementById("stopSelectorTempSection");
            const permSec = document.getElementById("stopSelectorPermSection");
            const titleEl = document.getElementById("stopSelectorTitle");
            const subtitleEl = document.getElementById("stopSelectorSubtitle");

            const isTemp = state.mode === "temporary";

            if (tabTemp && tabPerm) {
                if (isTemp) {
                    tabTemp.className = "py-2 rounded-lg text-slate-800 bg-white shadow-xs font-bold transition-all";
                    tabPerm.className = "py-2 rounded-lg text-slate-500 hover:text-slate-800 font-medium transition-all";
                } else {
                    tabPerm.className = "py-2 rounded-lg text-slate-800 bg-white shadow-xs font-bold transition-all";
                    tabTemp.className = "py-2 rounded-lg text-slate-500 hover:text-slate-800 font-medium transition-all";
                }
            }

            if (tempSec) tempSec.classList.toggle("hidden", !isTemp);
            if (permSec) permSec.classList.toggle("hidden", isTemp);

            if (titleEl) {
                titleEl.textContent = "Stop Change";
            }
            if (subtitleEl) {
                subtitleEl.textContent = isTemp
                    ? "Select an alternate stop for a few days"
                    : "Request official bus and stop change (Admin approved)";
            }

            if (isTemp) {
                renderTempUI();
            } else {
                renderPermUI();
            }

            updateSubmitState();
        }

        function renderTempActiveBanner() {
            if (typeof document === "undefined") return;
            const banner = document.getElementById("stopSelectorTempActiveBanner");
            if (!banner) return;
            const ac = state.temp.activeChange;
            if (!ac || (!ac.active && !ac.scheduled && ac.status !== "active" && ac.status !== "scheduled")) {
                banner.classList.add("hidden");
                banner.innerHTML = "";
                return;
            }
            const stopLabel = escapeHtml(ac.temporary_stop_name || ac.selected_address || "Temporary stop");
            const dateLabel = (ac.start_date && ac.end_date) ? escapeHtml(`${ac.start_date} to ${ac.end_date}`) : "";
            const statusText = ac.status === "active" ? "Active" : "Scheduled";
            const moreCount = Number(ac.other_upcoming_changes) || 0;
            const moreLabel = moreCount > 0 ? `<div style="font-size:11px;color:#0369a1;margin-top:2px;">+${moreCount} more scheduled after this</div>` : "";
            banner.className = "p-3 rounded-xl bg-sky-50 border border-sky-200 text-xs text-sky-900 flex items-center justify-between gap-2";
            banner.innerHTML = `
                <div style="min-width:0;flex:1;">
                    <div style="font-weight:800;color:#0369a1;">Current Temp Stop (${statusText})</div>
                    <div style="font-weight:600;color:#0f172a;margin-top:2px;">${stopLabel}${dateLabel ? ` • ${dateLabel}` : ""}</div>
                    ${moreLabel}
                </div>
                <button type="button" onclick="window.StopSelector && window.StopSelector.cancelActiveTempChange()" style="flex-shrink:0;padding:6px 10px;border-radius:8px;border:1px solid #fecdd3;background:#fff1f2;color:#be123c;font-weight:700;font-size:11px;cursor:pointer;">
                    Cancel
                </button>
            `;
        }

        function renderPermStatusBanner() {
            if (typeof document === "undefined") return;
            const banner = document.getElementById("stopSelectorPermStatusBanner");
            if (!banner) return;
            const req = state.perm.pendingRequest;
            const status = req && req.status;
            const showNotes = status === "rejected" || (status === "cancelled" && req.admin_notes);
            if (!req || !(status === "pending_admin_approval" || status === "approved_scheduled" || showNotes)) {
                banner.classList.add("hidden");
                banner.innerHTML = "";
                return;
            }
            const stops = [];
            if (req.morning_stop_name) stops.push(`Morning: ${escapeHtml(req.morning_stop_name)}`);
            if (req.evening_stop_name && req.evening_stop_name !== req.morning_stop_name) stops.push(`Evening: ${escapeHtml(req.evening_stop_name)}`);
            const stopLabel = stops.length ? stops.join(" • ") : escapeHtml(req.desired_stop_name || "Requested stop");
            const busLabel = req.target_bus_number ? ` on Bus ${escapeHtml(req.target_bus_number)}` : "";
            const date = escapeHtml(req.effective_date || "");
            let title, note, tone;
            if (status === "pending_admin_approval") {
                tone = ["#fffbeb", "#fde68a", "#92400e"];
                title = "Permanent change waiting for admin approval";
                note = `Starts ${date} if approved. Your current stop stays until then.`;
            } else if (status === "approved_scheduled") {
                tone = ["#f0f9ff", "#bae6fd", "#0369a1"];
                title = "Permanent change approved";
                note = `Starts on ${date}. Your current stop stays until then.`;
            } else {
                tone = ["#fff1f2", "#fecdd3", "#be123c"];
                title = status === "rejected" ? "Last permanent request was rejected" : "Last permanent change was not applied";
                note = req.admin_notes ? `Reason: ${escapeHtml(req.admin_notes)}` : "You can submit a new request below.";
            }
            const cancelBtn = req.can_cancel
                ? `<button type="button" onclick="window.StopSelector && window.StopSelector.cancelPermanentRequest()" style="flex-shrink:0;padding:6px 10px;border-radius:8px;border:1px solid #fecdd3;background:#fff1f2;color:#be123c;font-weight:700;font-size:11px;cursor:pointer;">Cancel request</button>`
                : "";
            banner.className = "";
            banner.style.cssText = `padding:12px;border-radius:12px;background:${tone[0]};border:1px solid ${tone[1]};font-size:12px;display:flex;align-items:center;justify-content:space-between;gap:8px;`;
            banner.innerHTML = `
                <div style="min-width:0;flex:1;">
                    <div style="font-weight:800;color:${tone[2]};">${title}</div>
                    <div style="font-weight:600;color:#0f172a;margin-top:2px;">${stopLabel}${busLabel}</div>
                    <div style="font-size:11px;color:${tone[2]};margin-top:2px;">${note}</div>
                </div>
                ${cancelBtn}
            `;
        }

        async function cancelPermanentRequest() {
            const token = getToken();
            const base = getApiBase();
            if (!token) {
                showInlineAlert("error", "Session expired. Please login again.");
                return;
            }
            if (typeof window !== "undefined" && typeof window.confirm === "function"
                && !window.confirm("Cancel your permanent stop change request?")) {
                return;
            }
            const studentQuery = (state.context && state.context.studentId)
                ? `?student_id=${encodeURIComponent(state.context.studentId)}`
                : "";
            try {
                const res = await fetch(`${base}/student/permanent-stop-change${studentQuery}`, {
                    method: "DELETE",
                    headers: { "Authorization": `Bearer ${token}` }
                });
                const data = await res.json().catch(() => ({}));
                if (!res.ok) throw new Error(data.detail || "Unable to cancel the request.");
                state.perm.pendingRequest = null;
                renderPermStatusBanner();
                updateSubmitState();
                showInlineAlert("success", "Permanent stop change request cancelled.");
                if (typeof window !== "undefined" && typeof window.loadPermanentStopStatus === "function") {
                    await window.loadPermanentStopStatus();
                }
            } catch (err) {
                showInlineAlert("error", err.message || "Failed to cancel the request.");
            }
        }

        function renderTempUI() {
            renderTempActiveBanner();
            const toggleMorning = document.getElementById("stopSelectorTempToggleMorning");
            const toggleEvening = document.getElementById("stopSelectorTempToggleEvening");
            const morningCard = document.getElementById("stopSelectorTempMorningCard");
            const eveningCard = document.getElementById("stopSelectorTempEveningCard");
            const morningPreview = document.getElementById("stopSelectorTempMorningPreview");
            const eveningPreview = document.getElementById("stopSelectorTempEveningPreview");

            if (toggleMorning) toggleMorning.checked = state.temp.morningEnabled;
            if (toggleEvening) toggleEvening.checked = state.temp.eveningEnabled;

            if (morningCard) morningCard.classList.toggle("hidden", !state.temp.morningEnabled);
            if (eveningCard) eveningCard.classList.toggle("hidden", !state.temp.eveningEnabled);

            if (morningPreview) {
                morningPreview.innerHTML = `<span>${formatStopDisplay(state.temp.morning)}</span>`;
            }
            if (eveningPreview) {
                eveningPreview.innerHTML = `<span>${formatStopDisplay(state.temp.evening)}</span>`;
            }
        }

        function renderPermUI() {
            renderPermStatusBanner();
            const diffDropToggle = document.getElementById("stopSelectorPermDiffDropToggle");
            const morningPreview = document.getElementById("stopSelectorPermMorningPreview");
            const eveningPreview = document.getElementById("stopSelectorPermEveningPreview");
            const eveningCard = document.getElementById("stopSelectorPermEveningCard");
            const eveningMapBtn = document.getElementById("stopSelectorPermEveningMapBtn");
            const eveningSelect = document.getElementById("stopSelectorPermEveningSelect");

            if (diffDropToggle) diffDropToggle.checked = state.perm.differentDrop;

            if (morningPreview) {
                morningPreview.innerHTML = `<span>${formatStopDisplay(state.perm.morning)}</span>`;
            }

            if (eveningPreview) {
                if (!state.perm.differentDrop && state.perm.morning) {
                    eveningPreview.innerHTML = `
                        <div class="flex items-center justify-between w-full">
                            <span>${formatStopDisplay(state.perm.evening)}</span>
                            <span class="text-[10px] font-bold text-brand bg-brand/10 px-2 py-0.5 rounded">Auto-filled</span>
                        </div>
                    `;
                } else {
                    eveningPreview.innerHTML = `<span>${formatStopDisplay(state.perm.evening)}</span>`;
                }
            }

            const canEditEvening = state.perm.differentDrop;
            if (eveningCard) {
                eveningCard.classList.toggle("opacity-75", !canEditEvening);
            }
            if (eveningMapBtn) {
                eveningMapBtn.disabled = !canEditEvening;
                eveningMapBtn.classList.toggle("opacity-50", !canEditEvening);
                eveningMapBtn.classList.toggle("cursor-not-allowed", !canEditEvening);
            }
            if (eveningSelect) {
                eveningSelect.disabled = !canEditEvening;
                eveningSelect.classList.toggle("opacity-50", !canEditEvening);
                eveningSelect.classList.toggle("cursor-not-allowed", !canEditEvening);
            }
        }

        // B7: the screen shows exactly what submitting would answer, by asking
        // the server to run every booking rule without saving.
        async function runTempPreview(payload, key) {
            const marker = { key, loading: true };
            state.temp.preview = marker;
            const token = getToken();
            try {
                const res = await fetch(`${getApiBase()}/student/temporary-stop-change/preview`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json", "Authorization": `Bearer ${token}` },
                    body: JSON.stringify(payload)
                });
                const data = await res.json().catch(() => ({}));
                if (state.temp.preview !== marker) return;
                const detail = typeof data.detail === "string" ? data.detail : "";
                if (res.ok) {
                    state.temp.preview = { key, loading: false, ok: true, warning: data.warning || null,
                        warningCode: data.warning_code || null, notice: data.notice || null };
                } else if (res.status >= 500 || (res.status === 404 && (!detail || detail === "Not Found"))) {
                    // Check unavailable: don't block; submitting still applies every rule.
                    state.temp.preview = { key, loading: false, ok: true, unavailable: true };
                } else {
                    state.temp.preview = { key, loading: false, ok: false, detail: detail || "This booking can't be made." };
                }
            } catch (err) {
                if (state.temp.preview === marker) state.temp.preview = { key, loading: false, ok: true, unavailable: true };
            }
            updateSubmitState();
        }

        function tempPreviewOutcome(check) {
            if (!check.valid || !getToken()) return { check, info: null };
            let payload = null;
            try { payload = buildTemporaryPayload(); } catch (err) { payload = null; }
            if (!payload) return { check, info: null };
            const key = JSON.stringify(payload);
            // The booking just saved is not checked again (it would overlap itself).
            if (state.temp.savedKey === key) {
                return { check: { valid: false, hint: true, reason: "Booked. Change the stop or dates to make another booking." }, info: null };
            }
            const pv = state.temp.preview;
            if (!pv || pv.key !== key) {
                runTempPreview(payload, key);
                return { check: { valid: false, hint: true, reason: "Checking your booking..." }, info: null };
            }
            if (pv.loading) return { check: { valid: false, hint: true, reason: "Checking your booking..." }, info: null };
            if (!pv.ok) return { check: { valid: false, reason: pv.detail }, info: null };
            return { check, info: pv.warning || pv.notice || null };
        }

        function updateSubmitState() {
            if (typeof document === "undefined") return;

            const submitBtn = typeof document !== "undefined" ? document.getElementById("stopSelectorSubmitBtn") : null;
            const validationMsg = document.getElementById("stopSelectorValidationMsg");
            if (!submitBtn) return;

            const isTemp = state.mode === "temporary";
            let check = isTemp ? isTempValid() : isPermValid();
            let info = null;
            if (isTemp) ({ check, info } = tempPreviewOutcome(check));

            if (check.valid) {
                submitBtn.disabled = false;
                submitBtn.classList.remove("opacity-50", "cursor-not-allowed");
                submitBtn.textContent = isTemp ? "Confirm Temporary Stop" : "Submit Permanent Request";
                if (validationMsg && info) {
                    validationMsg.textContent = info;
                    if (validationMsg.style) validationMsg.style.color = "#b45309";
                    validationMsg.classList.remove("hidden");
                } else if (validationMsg) {
                    validationMsg.classList.add("hidden");
                }
            } else {
                submitBtn.disabled = true;
                submitBtn.classList.add("opacity-50", "cursor-not-allowed");
                submitBtn.textContent = isTemp ? "Confirm Temporary Stop" : "Submit Permanent Request";
                if (validationMsg) {
                    validationMsg.textContent = check.reason || "Complete required fields";
                    // A field not filled in yet is a hint, not an error.
                    if (validationMsg.style) validationMsg.style.color = check.hint ? "#64748b" : "#dc2626";
                    validationMsg.classList.remove("hidden");
                }
            }
        }

        // ==========================================
        // GENDER FILTERING & GROUPED CAMPUS STOPS
        // ==========================================

        function isBusGenderAllowed(busGenderRestriction, studentGender) {
            if (!busGenderRestriction) return true;
            const r = String(busGenderRestriction).trim().toLowerCase();
            if (!r || r === "mixed" || r === "unrestricted" || r === "none") return true;
            const g = String(studentGender || (typeof window !== "undefined" && window.studentAssignment && window.studentAssignment.gender) || "").trim().toLowerCase();
            if (!g) return false;
            if (r === "girls_only") return g === "female";
            if (r === "boys_only") return g === "male";
            return true;
        }

        function getEffectiveRoutes() {
            if (state.allRoutes && state.allRoutes.length) return state.allRoutes;
            if (typeof window !== "undefined" && Array.isArray(window.allBusRoutes) && window.allBusRoutes.length) {
                return window.allBusRoutes;
            }
            return [];
        }

        function getEffectiveMyStops() {
            if (state.myStops && state.myStops.length) return state.myStops;
            if (typeof window !== "undefined" && Array.isArray(window.routeStops) && window.routeStops.length) {
                return window.routeStops;
            }
            return [];
        }

        function getAllCampusStops() {
            const byId = new Map();
            const myBusNum = state.myBusId != null ? Number(state.myBusId) : null;

            getEffectiveRoutes().forEach(route => {
                const busId = route.bus_id != null ? Number(route.bus_id) : null;
                const busNumber = route.bus_number || (busId ? `${busId}` : "");
                const routeName = route.route_name || "";
                const genderRestriction = route.gender_restriction || null;
                const isMyRoute = myBusNum !== null && busId === myBusNum;

                (route.stops || []).forEach(s => {
                    const sid = Number(s.id || s.stop_id);
                    const lat = s.latitude != null ? s.latitude : s.lat;
                    const lng = s.longitude != null ? s.longitude : s.lng;
                    if (!sid || !hasValidCoordinates(lat, lng)) return;

                    const existing = byId.get(sid);
                    if (!existing || isMyRoute) {
                        byId.set(sid, {
                            stopId: sid,
                            id: sid,
                            stop_id: sid,
                            name: s.name || `Stop #${sid}`,
                            latitude: Number(lat),
                            longitude: Number(lng),
                            busId,
                            busNumber,
                            genderRestriction,
                            routeName,
                            isMyRoute
                        });
                    }
                });
            });

            getEffectiveMyStops().forEach(s => {
                const sid = Number(s.id || s.stop_id);
                const lat = s.latitude != null ? s.latitude : s.lat;
                const lng = s.longitude != null ? s.longitude : s.lng;
                if (!sid || !hasValidCoordinates(lat, lng)) return;

                const existing = byId.get(sid);
                byId.set(sid, {
                    ...(existing || {}),
                    stopId: sid,
                    id: sid,
                    stop_id: sid,
                    name: s.name || (existing && existing.name) || `Stop #${sid}`,
                    latitude: Number(lat),
                    longitude: Number(lng),
                    busId: myBusNum || (existing && existing.busId) || null,
                    busNumber: (existing && existing.busNumber) || "",
                    genderRestriction: (existing && existing.genderRestriction) || null,
                    routeName: (existing && existing.routeName) || "",
                    isMyRoute: true
                });
            });

            return Array.from(byId.values()).sort((a, b) => {
                if (a.isMyRoute !== b.isMyRoute) return a.isMyRoute ? -1 : 1;
                return (a.name || "").localeCompare(b.name || "");
            });
        }

        function getGroupedCampusStops() {
            const rawStops = getAllCampusStops();
            const groups = new Map();

            rawStops.forEach(s => {
                const normName = String(s.name || "").trim().toLowerCase() || `stop_${s.stopId}`;
                if (!groups.has(normName)) {
                    groups.set(normName, {
                        key: normName,
                        primaryStopId: s.stopId,
                        name: s.name,
                        latitude: s.latitude,
                        longitude: s.longitude,
                        isMyRoute: Boolean(s.isMyRoute),
                        buses: [],
                        stopIds: new Set()
                    });
                }
                const g = groups.get(normName);
                g.stopIds.add(s.stopId);
                if (s.isMyRoute) {
                    g.isMyRoute = true;
                    g.primaryStopId = s.stopId;
                }
                if (s.busId != null || s.busNumber) {
                    const alreadyHasBus = g.buses.some(b =>
                        (b.busId != null && s.busId != null && Number(b.busId) === Number(s.busId)) ||
                        (b.busNumber && s.busNumber && String(b.busNumber) === String(s.busNumber))
                    );
                    if (!alreadyHasBus) {
                        g.buses.push({
                            busId: s.busId,
                            busNumber: s.busNumber,
                            stopId: s.stopId,
                            genderRestriction: s.genderRestriction || null,
                            routeName: s.routeName || "",
                            isMyRoute: Boolean(s.isMyRoute)
                        });
                    }
                }
            });

            // Hide buses the student may not board (girls-/boys-only), and stops
            // served only by such buses. Unknown gender: leave it to the server.
            const studentGender = state.studentGender || (typeof window !== "undefined" && window.studentAssignment && window.studentAssignment.gender) || null;
            const visibleGroups = Array.from(groups.values()).filter(g => {
                if (!studentGender || !g.buses.length) return true;
                g.buses = g.buses.filter(b => b.isMyRoute || isBusGenderAllowed(b.genderRestriction, studentGender));
                return g.buses.length > 0 || g.isMyRoute;
            });

            return visibleGroups.map(g => {
                const busNums = g.buses
                    .map(b => String(b.busNumber || b.busId || "").trim())
                    .filter(Boolean);
                const busLabel = busNums.length ? ` - Bus ${busNums.join(", ")}` : "";
                return {
                    ...g,
                    stopIds: Array.from(g.stopIds),
                    busNumbers: busNums,
                    displayLabel: `${g.name}${busLabel}`
                };
            }).sort((a, b) => {
                if (a.isMyRoute !== b.isMyRoute) return a.isMyRoute ? -1 : 1;
                return (a.name || "").localeCompare(b.name || "");
            });
        }

        function selectBusForDirection(flow, direction, busId) {
            const f = state[flow];
            if (!f) return;
            f.candidateBusId = Number(busId);
            syncStopIdsForSelectedBus(flow, f.candidateBusId);
            renderRouteCheckUI(flow);
            updateSubmitState();
        }

        async function checkLocationBuses(flow, direction, locData) {
            await checkRouteCoverage(flow);
            const f = state[flow];
            if (locData && f && f.routeCheck) {
                locData.noBus = Boolean(f.routeCheck.blocked);
                locData.routeError = f.routeCheck.blocked ? f.routeCheck.message : null;
                locData.eligibleBuses = (f.routeCheck.candidates || []).map(c => ({
                    busId: Number(c.bus_id),
                    busNumber: c.bus_number,
                    isMyRoute: Boolean(c.is_own_bus)
                }));
                locData.selectedBusId = f.candidateBusId;
            }
        }

        // ==========================================
        // FULLSCREEN MAP WORKFLOW
        // ==========================================

        function openFullscreenMap(flow, direction) {
            state.fullscreenMap.flow = flow;
            state.fullscreenMap.direction = direction;

            const existingLoc = flow === "temp"
                ? (direction === "morning" ? state.temp.morning : state.temp.evening)
                : (direction === "morning" ? state.perm.morning : state.perm.evening);

            state.fullscreenMap.selected = (existingLoc && hasValidCoordinates(existingLoc.latitude, existingLoc.longitude))
                ? { ...existingLoc }
                : null;

            const mapModal = document.getElementById("stopSelectorFullscreenMap");
            const mapTitle = document.getElementById("stopSelectorMapTitle");
            const mapSubtitle = document.getElementById("stopSelectorMapSubtitle");

            if (mapModal) mapModal.classList.remove("hidden");

            const dirLabel = direction === "morning" ? "Morning Pickup" : "Evening Drop-off";
            if (mapTitle) mapTitle.textContent = `Select ${dirLabel} Stop`;
            if (mapSubtitle) mapSubtitle.textContent = "Tap any campus stop pin or tap the map to drop a custom pin";

            updateMapConfirmationCard();
            initOrRefreshFullscreenMap();

            if (!getEffectiveRoutes().length && !getEffectiveMyStops().length) {
                loadReferenceData();
            }
        }

        function closeFullscreenMap() {
            if (typeof document === "undefined") return;
            const mapModal = document.getElementById("stopSelectorFullscreenMap");
            if (mapModal) mapModal.classList.add("hidden");
        }

        function confirmFullscreenMapSelection() {
            const sel = state.fullscreenMap.selected;
            if (!sel) return;

            const flow = state.fullscreenMap.flow;
            const dir = state.fullscreenMap.direction;
            const locCopy = { ...sel };

            if (flow === "temp") {
                setTempLocation(dir, locCopy);
            } else {
                if (dir === "morning") {
                    onPermMorningSelected(locCopy);
                } else {
                    onPermEveningSelected(locCopy);
                }
            }

            closeFullscreenMap();
        }

        function initOrRefreshFullscreenMap() {
            if (typeof L === "undefined") return;
            const container = document.getElementById("stopSelectorMapCanvas");
            if (!container) return;

            if (!state.fullscreenMap.map) {
                const map = L.map(container, {
                    zoomControl: true,
                    attributionControl: false
                }).setView([18.001, 79.501], 14);

                L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
                    maxZoom: 19
                }).addTo(map);

                state.fullscreenMap.markerGroup = L.layerGroup().addTo(map);
                state.fullscreenMap.map = map;

                map.on("click", (e) => {
                    handleMapPinDrop(e.latlng.lat, e.latlng.lng);
                });
            }

            const refreshMap = () => {
                if (!state.fullscreenMap.map) return;
                state.fullscreenMap.map.invalidateSize(true);
                renderMapStopsAndRoutes();
                if (state.fullscreenMap.selected && hasValidCoordinates(state.fullscreenMap.selected.latitude, state.fullscreenMap.selected.longitude)) {
                    renderSelectedPinOnMap(state.fullscreenMap.selected.latitude, state.fullscreenMap.selected.longitude);
                } else if (state.fullscreenMap.selectedMarker) {
                    state.fullscreenMap.map.removeLayer(state.fullscreenMap.selectedMarker);
                    state.fullscreenMap.selectedMarker = null;
                }
            };

            setTimeout(refreshMap, 60);
            setTimeout(refreshMap, 260);
        }

        function renderSelectedPinOnMap(lat, lng) {
            const map = state.fullscreenMap.map;
            if (!map || typeof L === "undefined" || !hasValidCoordinates(lat, lng)) return;

            const numLat = Number(lat);
            const numLng = Number(lng);
            const isMorning = state.fullscreenMap.direction === "morning";
            const pinColor = isMorning ? "#059669" : "#e11d48";

            const pinSvg = `
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 34 44" width="34" height="44" style="display:block;filter:drop-shadow(0 3px 6px rgba(15,23,42,0.45));">
                    <path d="M17 1C8.7 1 2 7.7 2 16c0 10.5 15 26 15 26s15-15.5 15-26C32 7.7 25.3 1 17 1z" fill="${pinColor}" stroke="#ffffff" stroke-width="2.5"/>
                    <circle cx="17" cy="16" r="6" fill="#ffffff"/>
                </svg>
            `;

            const icon = L.divIcon({
                className: "stop-selector-pin-icon",
                html: pinSvg,
                iconSize: [34, 44],
                iconAnchor: [17, 42]
            });

            if (state.fullscreenMap.selectedMarker) {
                state.fullscreenMap.selectedMarker.setLatLng([numLat, numLng]);
                state.fullscreenMap.selectedMarker.setIcon(icon);
            } else {
                state.fullscreenMap.selectedMarker = L.marker([numLat, numLng], {
                    icon,
                    zIndexOffset: 1000,
                    interactive: false
                }).addTo(map);
            }
        }

        function renderMapStopsAndRoutes() {
            const map = state.fullscreenMap.map;
            const group = state.fullscreenMap.markerGroup;
            if (!map || !group) return;

            group.clearLayers();

            const stops = getGroupedCampusStops();
            const bounds = [];
            const isMorning = state.fullscreenMap.direction === "morning";

            stops.forEach(s => {
                if (!hasValidCoordinates(s.latitude, s.longitude)) return;

                bounds.push([s.latitude, s.longitude]);
                const fillColor = s.isMyRoute
                    ? (isMorning ? "#10b981" : "#f43f5e")
                    : "#3b82f6";

                const circle = L.circleMarker([s.latitude, s.longitude], {
                    radius: s.isMyRoute ? 8.5 : 7,
                    fillColor,
                    color: "#ffffff",
                    weight: 2,
                    opacity: 1,
                    fillOpacity: 0.94
                }).addTo(group);

                circle.bindTooltip(s.displayLabel, { direction: "top" });
                circle.on("click", (e) => {
                    L.DomEvent.stopPropagation(e);
                    handleMapStopSelect(s);
                });
            });

            if (state.fullscreenMap.selected && hasValidCoordinates(state.fullscreenMap.selected.latitude, state.fullscreenMap.selected.longitude)) {
                map.setView([state.fullscreenMap.selected.latitude, state.fullscreenMap.selected.longitude], Math.max(map.getZoom() || 15, 15), { animate: false });
            } else if (bounds.length) {
                map.fitBounds(bounds, { padding: [45, 45], maxZoom: 16, animate: false });
            }
        }

        function handleMapStopSelect(stop) {
            const lat = Number(stop.latitude != null ? stop.latitude : stop.lat);
            const lng = Number(stop.longitude != null ? stop.longitude : stop.lng);
            const stopId = Number(stop.primaryStopId || stop.id || stop.stop_id);
            const name = stop.displayLabel || stop.name || `Stop #${stopId}`;

            state.fullscreenMap.selected = {
                stopId,
                latitude: lat,
                longitude: lng,
                stopName: name,
                address: stop.name || name,
                groupedBuses: stop.buses || []
            };
            renderSelectedPinOnMap(lat, lng);
            updateMapConfirmationCard();
        }

        function handleMapPinDrop(lat, lng) {
            const numLat = Number(lat);
            const numLng = Number(lng);
            state.fullscreenMap.selected = {
                stopId: null,
                latitude: numLat,
                longitude: numLng,
                stopName: `Custom Pin (${numLat.toFixed(4)}, ${numLng.toFixed(4)})`,
                address: `Map Pin near (${numLat.toFixed(4)}, ${numLng.toFixed(4)})`,
                groupedBuses: []
            };
            renderSelectedPinOnMap(numLat, numLng);
            updateMapConfirmationCard();
        }

        function updateMapConfirmationCard() {
            const nameEl = document.getElementById("stopSelectorMapSelectedName");
            const coordsEl = document.getElementById("stopSelectorMapSelectedCoords");
            const confirmBtn = document.getElementById("stopSelectorMapConfirmBtn");
            const sel = state.fullscreenMap.selected;

            if (sel) {
                if (nameEl) nameEl.textContent = sel.stopName || sel.address;
                if (coordsEl) coordsEl.textContent = `Lat: ${Number(sel.latitude).toFixed(4)}, Lng: ${Number(sel.longitude).toFixed(4)}`;
                if (confirmBtn) confirmBtn.disabled = false;
            } else {
                if (nameEl) nameEl.textContent = "No location selected";
                if (coordsEl) coordsEl.textContent = "Tap a stop pin or drop a marker";
                if (confirmBtn) confirmBtn.disabled = true;
            }
        }

        // ==========================================
        // API LOAD & SUBMIT DISPATCH
        // ==========================================

        async function loadReferenceData() {
            const token = getToken();
            const base = getApiBase();
            if (!token) return;

            const studentQuery = (state.context && state.context.studentId)
                ? `?student_id=${encodeURIComponent(state.context.studentId)}`
                : "";

            try {
                const [myRes, allRes, activeTempRes, permRes] = await Promise.all([
                    fetch(`${base}/student/my-route-stops${studentQuery}`, { headers: { "Authorization": `Bearer ${token}` } }),
                    fetch(`${base}/student/all-bus-routes${studentQuery}`, { headers: { "Authorization": `Bearer ${token}` } }),
                    fetch(`${base}/student/temporary-stop-change${studentQuery}`, { headers: { "Authorization": `Bearer ${token}` } }).catch(() => null),
                    fetch(`${base}/student/permanent-stop-change${studentQuery}`, { headers: { "Authorization": `Bearer ${token}` } }).catch(() => null)
                ]);

                if (myRes && myRes.ok) {
                    const myData = await myRes.json();
                    state.myStops = myData.stops || [];
                    state.myBusId = myData.bus_id || null;
                }
                if (allRes && allRes.ok) {
                    const allData = await allRes.json();
                    state.allRoutes = allData.buses || allData.routes || [];
                    if (allData.student_gender) {
                        state.studentGender = allData.student_gender;
                    }
                }
                if (activeTempRes && activeTempRes.ok) {
                    const activeData = await activeTempRes.json();
                    state.temp.activeChange = activeData && (activeData.active || activeData.scheduled) ? activeData : null;
                }
                if (permRes && permRes.ok) {
                    const permData = await permRes.json().catch(() => null);
                    state.perm.pendingRequest = permData && permData.has_request ? permData : null;
                }
                populateDropdowns();
                renderTempActiveBanner();
                renderPermStatusBanner();

                if (typeof document !== "undefined") {
                    const mapModal = document.getElementById("stopSelectorFullscreenMap");
                    if (mapModal && !mapModal.classList.contains("hidden")) {
                        renderMapStopsAndRoutes();
                    }
                }
            } catch (err) {
                console.warn("[StopSelector] Failed to load route stops reference:", err);
            }
        }

        function populateDropdowns() {
            if (typeof document === "undefined") return;
            const dropdownIds = [
                "stopSelectorTempMorningSelect",
                "stopSelectorTempEveningSelect",
                "stopSelectorPermMorningSelect",
                "stopSelectorPermEveningSelect"
            ];
            const groupedStops = getGroupedCampusStops();

            dropdownIds.forEach(id => {
                const el = document.getElementById(id);
                if (!el) return;
                const currentVal = el.value;
                const opts = ['<option value="">-- Choose Registered Stop --</option>']
                    .concat(groupedStops.map(g => `<option value="${g.primaryStopId}">${g.displayLabel}</option>`));
                el.innerHTML = opts.join("");
                if (currentVal) el.value = currentVal;
            });
        }

        function onSelectStop(flow, direction, stopId) {
            if (!stopId) return;
            const numId = Number(stopId);
            const groupedStops = getGroupedCampusStops();
            const group = groupedStops.find(g => g.primaryStopId === numId || (g.stopIds && g.stopIds.includes(numId)));
            if (!group) return;

            const locData = {
                stopId: group.primaryStopId,
                latitude: group.latitude,
                longitude: group.longitude,
                stopName: group.displayLabel,
                address: group.name,
                groupedBuses: group.buses || []
            };

            if (flow === "temp") {
                setTempLocation(direction, locData);
            } else {
                if (direction === "morning") {
                    onPermMorningSelected(locData);
                } else {
                    onPermEveningSelected(locData);
                }
            }


        }

        function syncDatesFromDom() {
            if (typeof document === "undefined") return;
            const tStart = document.getElementById("stopSelectorTempStartDate");
            const tEnd = document.getElementById("stopSelectorTempEndDate");
            const pDate = document.getElementById("stopSelectorPermEffectiveDate");
            const pReason = document.getElementById("stopSelectorPermReason");
            if (tStart && tStart.value) state.temp.startDate = tStart.value;
            if (tEnd && tEnd.value) state.temp.endDate = tEnd.value;
            if (pDate && pDate.value) state.perm.effectiveDate = pDate.value;
            if (pReason) state.perm.reason = pReason.value || "";
        }

        async function refreshHostAfterStopChange(data) {
            if (typeof window === "undefined") return;
            if (data) {
                window.temporaryStopChange = {
                    ...data,
                    active: data.status === "active",
                    scheduled: data.status === "scheduled",
                    pending_approval: data.status === "pending_admin_approval"
                };
                if (typeof window.renderTemporaryStopStatus === "function") {
                    window.renderTemporaryStopStatus();
                }
            }
            if (state.context && typeof state.context.onSuccess === "function") {
                await state.context.onSuccess();
                return;
            }
            try { localStorage.removeItem("kambus_student_dashboard"); } catch (_) {}
            if (typeof window.loadStudentBus === "function") await window.loadStudentBus();
            if (typeof window.loadMyStop === "function") await window.loadMyStop(true);
            if (typeof window.loadTemporaryStopChange === "function") await window.loadTemporaryStopChange();
        }

        async function cancelActiveTempChange() {
            const token = getToken();
            const base = getApiBase();
            if (!token) {
                showInlineAlert("error", "Session expired. Please login again.");
                return;
            }
            const params = new URLSearchParams();
            if (state.context && state.context.studentId) params.set("student_id", state.context.studentId);
            if (state.temp.activeChange && state.temp.activeChange.request_id) params.set("request_id", state.temp.activeChange.request_id);
            const query = params.toString() ? `?${params.toString()}` : "";
            try {
                const res = await fetch(`${base}/student/temporary-stop-change${query}`, {
                    method: "DELETE",
                    headers: { "Authorization": `Bearer ${token}` }
                });
                const data = await res.json().catch(() => ({}));
                if (!res.ok) throw new Error(data.detail || "Unable to cancel active temporary stop.");
                state.temp.activeChange = null;
                window.temporaryStopChange = null;
                renderTempActiveBanner();
                showInlineAlert("success", "Temporary stop cancelled.");
                await refreshHostAfterStopChange(null);
                await loadReferenceData();
            } catch (err) {
                showInlineAlert("error", err.message || "Failed to cancel temporary stop.");
            }
        }

        async function submit() {
            syncDatesFromDom();
            const token = getToken();
            const base = getApiBase();
            const submitBtn = typeof document !== "undefined" ? document.getElementById("stopSelectorSubmitBtn") : null;

            if (!token) {
                showInlineAlert("error", "Session expired. Please login again.");
                return;
            }

            if (state.mode === "temporary") {
                if (state.temp.routeCheck && state.temp.routeCheck.loading && state.temp._routeCheckPromise) {
                    await state.temp._routeCheckPromise;
                }
                const check = isTempValid();
                if (!check.valid) {
                    showInlineAlert("error", check.reason);
                    return;
                }
                const payload = buildTemporaryPayload();
                if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = "Scheduling..."; }

                try {
                    const res = await fetch(`${base}/student/temporary-stop-change`, {
                        method: "POST",
                        headers: { "Content-Type": "application/json", "Authorization": `Bearer ${token}` },
                        body: JSON.stringify(payload)
                    });
                    const data = await res.json().catch(() => ({}));
                    if (!res.ok) throw new Error(data.detail || "Unable to schedule temporary stop.");

                    state.temp.activeChange = {
                        ...data,
                        active: data.status === "active",
                        scheduled: data.status === "scheduled",
                        pending_approval: data.status === "pending_admin_approval"
                    };
                    renderTempActiveBanner();
                    state.temp.preview = null;
                    try { state.temp.savedKey = JSON.stringify(buildTemporaryPayload()); } catch (err) { state.temp.savedKey = null; }
                    if (data.warning_code === "bus_passed_stop") {
                        // A4: the stop is saved for later trips; today the student still needs a bus.
                        showMissedBusAction(data.warning);
                        if (typeof featureNotify === "function") featureNotify("warning", "Temporary Stop Set", data.warning);
                    } else if (data.warning || data.notice) {
                        const text = data.warning || data.notice;
                        showInlineAlert("success", `Temporary stop scheduled. ${text}`);
                        if (typeof featureNotify === "function") featureNotify(data.warning ? "warning" : "ok", "Temporary Stop Set", text);
                    } else {
                        showInlineAlert("success", "Temporary stop scheduled successfully!");
                        if (typeof featureNotify === "function") {
                            featureNotify("ok", "Temporary Stop Set", "Your temporary stop change request has been registered.");
                        }
                    }
                    await refreshHostAfterStopChange(data);
                    // Keep the screen open when the student has an action to take.
                    if (typeof document !== "undefined" && data.warning_code !== "bus_passed_stop") {
                        setTimeout(close, (data.warning || data.notice) ? 3500 : 1000);
                    }
                } catch (err) {
                    showInlineAlert("error", err.message || "Failed to schedule temporary stop.");
                } finally {
                    updateSubmitState();
                }
            } else {
                if (state.perm.routeCheck && state.perm.routeCheck.loading && state.perm._routeCheckPromise) {
                    await state.perm._routeCheckPromise;
                }
                const check = isPermValid();
                if (!check.valid) {
                    showInlineAlert("error", check.reason);
                    return;
                }
                const payload = buildPermanentPayload();
                if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = "Submitting Request..."; }

                try {
                    const res = await fetch(`${base}/student/permanent-stop-change`, {
                        method: "POST",
                        headers: { "Content-Type": "application/json", "Authorization": `Bearer ${token}` },
                        body: JSON.stringify(payload)
                    });
                    const data = await res.json().catch(() => ({}));
                    if (!res.ok) throw new Error(data.detail || "Unable to submit permanent stop change request.");

                    state.perm.pendingRequest = { ...data, has_request: true, can_cancel: true,
                        morning_stop_name: data.desired_stop_name, effective_date: data.effective_date };
                    renderPermStatusBanner();
                    showInlineAlert("success", "Permanent stop change request submitted for admin approval!");
                    if (typeof featureNotify === "function") {
                        featureNotify("ok", "Request Submitted", "Permanent stop change request submitted for admin approval.");
                    }
                    if (typeof window !== "undefined" && typeof window.loadPermanentStopStatus === "function") {
                        await window.loadPermanentStopStatus();
                    }
                    if (typeof document !== "undefined") setTimeout(close, 1200);
                } catch (err) {
                    showInlineAlert("error", err.message || "Failed to submit permanent stop change request.");
                } finally {
                    updateSubmitState();
                }
            }
        }

        async function onCancelOrRemove() {
            close();
        }

        function showMissedBusAction(message) {
            if (typeof document === "undefined") return;
            const el = document.getElementById("stopSelectorAlert");
            if (!el) return;
            el.className = "p-3 rounded-xl text-xs font-semibold bg-amber-50 text-amber-900 border border-amber-300";
            el.innerHTML = `
                <div>${escapeHtml(message)}</div>
                <button type="button" onclick="window.StopSelector && window.StopSelector.openMissedBus()"
                    style="margin-top:8px;padding:7px 12px;border-radius:8px;border:none;background:#be123c;color:#fff;font-weight:800;font-size:12px;cursor:pointer;">
                    I missed my bus
                </button>`;
            el.classList.remove("hidden");
            if (typeof el.scrollIntoView === "function") el.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }

        function openMissedBus() {
            close();
            if (typeof window !== "undefined" && typeof window.openMissedBusModal === "function") {
                window.openMissedBusModal();
            }
        }

        function showInlineAlert(type, message) {
            if (typeof document === "undefined") return;
            const el = document.getElementById("stopSelectorAlert");
            if (el) {
                el.className = `p-3 rounded-xl text-xs font-semibold ${type === "error" ? "bg-rose-50 text-rose-700 border border-rose-200" : "bg-emerald-50 text-emerald-800 border border-emerald-200"}`;
                el.textContent = message;
                el.classList.remove("hidden");
                if (typeof el.scrollIntoView === "function") {
                    el.scrollIntoView({ behavior: "smooth", block: "nearest" });
                }
            }
            if (type === "error" && typeof featureNotify === "function") {
                featureNotify("error", "Stop Change", message);
            }
        }

        function attachInputListeners() {
            if (typeof document === "undefined") return;
            const tStart = document.getElementById("stopSelectorTempStartDate");
            if (tStart && !tStart._bound) {
                tStart._bound = true;
                const onStart = (e) => { state.temp.startDate = e.target.value; updateSubmitState(); };
                tStart.addEventListener("change", onStart);
                tStart.addEventListener("input", onStart);
            }
            const tEnd = document.getElementById("stopSelectorTempEndDate");
            if (tEnd && !tEnd._bound) {
                tEnd._bound = true;
                const onEnd = (e) => { state.temp.endDate = e.target.value; updateSubmitState(); };
                tEnd.addEventListener("change", onEnd);
                tEnd.addEventListener("input", onEnd);
            }
            const pDate = document.getElementById("stopSelectorPermEffectiveDate");
            if (pDate && !pDate._bound) {
                pDate._bound = true;
                const onPermDate = (e) => { state.perm.effectiveDate = e.target.value; updateSubmitState(); };
                pDate.addEventListener("change", onPermDate);
                pDate.addEventListener("input", onPermDate);
            }
            const pReason = document.getElementById("stopSelectorPermReason");
            if (pReason && !pReason._bound) {
                pReason._bound = true;
                pReason.addEventListener("input", (e) => {
                    state.perm.reason = e.target.value;
                });
            }
        }

        function initGlobalListeners() {
            if (typeof window === "undefined" || window._stopSelectorListenersAttached) return;
            window._stopSelectorListenersAttached = true;

            window.addEventListener("click", (e) => {
                const modal = document.getElementById("stopSelectorModal");
                if (modal && e.target === modal) {
                    close();
                }
            });

            window.addEventListener("keydown", (e) => {
                if (e.key === "Escape") {
                    const mapModal = document.getElementById("stopSelectorFullscreenMap");
                    if (mapModal && !mapModal.classList.contains("hidden")) {
                        closeFullscreenMap();
                        return;
                    }
                    const modal = document.getElementById("stopSelectorModal");
                    if (modal && !modal.classList.contains("hidden")) {
                        close();
                    }
                }
            });
        }

        function open(openOptions = {}) {
            if (openOptions && openOptions.mode) {
                state.mode = openOptions.mode;
            }
            state.context = (openOptions && openOptions.context) ? openOptions.context : null;

            if (state.mode === "permanent" && typeof window !== "undefined" && typeof window.hasEntitlement === "function" && !window.hasEntitlement("temporary_stop_change")) {
                if (typeof window.showPlanUpgradePrompt === "function") {
                    window.showPlanUpgradePrompt("Permanent Stop Change", "Top", "Allow students to permanently change their assigned bus and stop.");
                }
                return;
            }
            const modal = document.getElementById("stopSelectorModal");
            if (modal) modal.classList.remove("hidden");
            const alertEl = document.getElementById("stopSelectorAlert");
            if (alertEl) alertEl.classList.add("hidden");

            // Initialize default dates if blank (using local date, not UTC)
            const today = formatLocalDate(new Date());
            const nextDay = formatLocalDate(new Date(Date.now() + 86400000));
            const dayAfter = formatLocalDate(new Date(Date.now() + 86400000 * 3));

            if (!state.temp.startDate) {
                state.temp.startDate = today;
                const el = document.getElementById("stopSelectorTempStartDate");
                if (el) el.value = today;
            }
            if (!state.temp.endDate) {
                state.temp.endDate = dayAfter;
                const el = document.getElementById("stopSelectorTempEndDate");
                if (el) el.value = dayAfter;
            }
            if (!state.perm.effectiveDate) {
                state.perm.effectiveDate = nextDay;
                const el = document.getElementById("stopSelectorPermEffectiveDate");
                if (el) el.value = nextDay;
            }

            initGlobalListeners();
            attachInputListeners();
            render();
            loadReferenceData();
        }

        function close() {
            if (typeof document === "undefined") return;
            const modal = document.getElementById("stopSelectorModal");
            if (modal) modal.classList.add("hidden");
            closeFullscreenMap();
        }

        function reset() {
            state.mode = "temporary";
            state.allRoutes = [];
            state.myStops = [];
            state.myBusId = null;
            state.studentGender = null;
            state.context = null;
            state.temp.morningEnabled = true;
            state.temp.eveningEnabled = false;
            state.temp.morning = null;
            state.temp.evening = null;
            state.temp.startDate = "";
            state.temp.endDate = "";
            state.temp.candidateBusId = null;
            state.temp.activeChange = null;
            state.temp.savedKey = null;
            state.temp.preview = null;
            state.temp.routeCheck = { loading: false, checked: false, onRoute: true, message: "", candidates: [], blocked: false, version: 0 };

            state.perm.differentDrop = false;
            state.perm.morning = null;
            state.perm.evening = null;
            state.perm.effectiveDate = "";
            state.perm.reason = "";
            state.perm.candidateBusId = null;
            state.perm.pendingRequest = null;
            state.perm.routeCheck = { loading: false, checked: false, onRoute: true, message: "", candidates: [], blocked: false, version: 0 };
        }

        return {
            state,
            reset,
            open,
            close,
            setMode,
            onTempToggleChanged,
            onPermMorningSelected,
            onPermEveningSelected,
            onPermDiffDropChanged,
            setTempLocation,
            onSelectStop,
            openFullscreenMap,
            closeFullscreenMap,
            confirmFullscreenMapSelection,
            isTempValid,
            isPermValid,
            buildTemporaryPayload,
            buildPermanentPayload,
            getAllCampusStops,
            getGroupedCampusStops,
            isBusGenderAllowed,
            selectBusForDirection,
            checkLocationBuses,
            cancelActiveTempChange,
            cancelPermanentRequest,
            openMissedBus,
            runTempPreview,
            tempPreviewOutcome,
            renderPermStatusBanner,
            submit,
            onCancelOrRemove,
            checkRouteCoverage,
            render,
            updateSubmitState
        };
    }

    const defaultInstance = createStopSelector();
    defaultInstance.createStopSelector = createStopSelector;

    // Attach to global window
    if (typeof window !== "undefined") {
        window.StopSelector = defaultInstance;
        // Forwarding aliases for backwards-compatibility
        window.openTemporaryStopModal = (ctx) => defaultInstance.open((ctx && typeof ctx === "object" && ctx.mode) ? ctx : { mode: "temporary", context: ctx });
        window.closeTemporaryStopModal = () => defaultInstance.close();
        window.openPermanentStopModal = (ctx) => defaultInstance.open((ctx && typeof ctx === "object" && ctx.mode) ? ctx : { mode: "permanent", context: ctx });
        window.closePermanentStopModal = () => defaultInstance.close();
    }

    return defaultInstance;
}));

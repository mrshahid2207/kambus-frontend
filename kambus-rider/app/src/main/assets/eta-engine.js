/*
 * KambusEta: road-based ETA helpers.
 *
 * The old ETA divided the straight-line distance by the bus's instantaneous
 * speed, which is wrong on winding roads and jumps around when the bus slows
 * down. These helpers measure distance ALONG the route polyline the app already
 * draws, smooth the speed, and add a short dwell for each stop still ahead.
 *
 * Pure functions, no DOM: loaded by student.html before student.js and
 * required directly by the Node tests.
 */
(function (root) {
    "use strict";

    const EARTH_RADIUS_M = 6371000;
    // A point farther than this from the route line is treated as off-route,
    // and we fall back to straight-line distance times ROAD_FACTOR.
    const MAX_OFF_ROUTE_M = 250;
    // Typical ratio of road distance to straight-line distance in Indian towns.
    const ROAD_FACTOR = 1.35;
    // Speed limits for the smoothed speed used in ETA, in km/h.
    const MIN_SPEED_KMH = 12;
    const MAX_SPEED_KMH = 45;
    const DEFAULT_SPEED_KMH = 22;
    // Seconds a bus usually spends at each intermediate stop.
    const STOP_DWELL_SECONDS = 30;
    // Weight of the newest speed sample in the moving average.
    const SPEED_SMOOTHING = 0.3;

    const toRad = d => (d * Math.PI) / 180;

    function haversine(lat1, lon1, lat2, lon2) {
        const dLat = toRad(lat2 - lat1);
        const dLon = toRad(lon2 - lon1);
        const a = Math.sin(dLat / 2) ** 2 +
            Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
        return 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    }

    function toPoint(p) {
        if (Array.isArray(p)) return { lat: Number(p[0]), lng: Number(p[1]) };
        if (p && typeof p === "object") {
            return {
                lat: Number(p.lat ?? p.latitude),
                lng: Number(p.lng ?? p.lon ?? p.longitude)
            };
        }
        return { lat: NaN, lng: NaN };
    }

    function validPoint(p) {
        return Number.isFinite(p.lat) && Number.isFinite(p.lng);
    }

    /**
     * Project a point onto a polyline. Returns the distance along the line to
     * the projected point (metres) and how far the point is from the line.
     * Uses a local equirectangular approximation per segment, which is accurate
     * to well under a metre at city scale.
     */
    function projectOntoPolyline(latlngs, point) {
        const p = toPoint(point);
        if (!Array.isArray(latlngs) || latlngs.length < 2 || !validPoint(p)) return null;

        let best = null;
        let along = 0;
        for (let i = 0; i < latlngs.length - 1; i++) {
            const a = toPoint(latlngs[i]);
            const b = toPoint(latlngs[i + 1]);
            if (!validPoint(a) || !validPoint(b)) continue;
            const segLen = haversine(a.lat, a.lng, b.lat, b.lng);

            const cosLat = Math.cos(toRad((a.lat + b.lat) / 2));
            const ax = 0, ay = 0;
            const bx = toRad(b.lng - a.lng) * cosLat * EARTH_RADIUS_M;
            const by = toRad(b.lat - a.lat) * EARTH_RADIUS_M;
            const px = toRad(p.lng - a.lng) * cosLat * EARTH_RADIUS_M;
            const py = toRad(p.lat - a.lat) * EARTH_RADIUS_M;
            const len2 = bx * bx + by * by;
            let t = len2 > 0 ? ((px - ax) * bx + (py - ay) * by) / len2 : 0;
            t = Math.max(0, Math.min(1, t));
            const dx = px - t * bx;
            const dy = py - t * by;
            const offset = Math.sqrt(dx * dx + dy * dy);

            if (!best || offset < best.offset) {
                best = { along: along + t * segLen, offset, segment: i };
            }
            along += segLen;
        }
        if (best) best.total = along;
        return best;
    }

    /**
     * Distance in metres from `from` to `to` following the route polyline.
     * Returns { metres, onRoute } where onRoute says whether the polyline was
     * used. Falls back to straight line * ROAD_FACTOR when either point is off
     * the route, or the stop is behind the bus along the line.
     */
    function routeDistance(latlngs, from, to) {
        const f = toPoint(from);
        const t = toPoint(to);
        if (!validPoint(f) || !validPoint(t)) return null;
        const straight = haversine(f.lat, f.lng, t.lat, t.lng);

        const pf = projectOntoPolyline(latlngs, f);
        const pt = projectOntoPolyline(latlngs, t);
        if (pf && pt && pf.offset <= MAX_OFF_ROUTE_M && pt.offset <= MAX_OFF_ROUTE_M && pt.along >= pf.along) {
            const metres = (pt.along - pf.along) + pf.offset + pt.offset;
            // Never report less than the straight line.
            return { metres: Math.max(metres, straight), onRoute: true };
        }
        return { metres: straight * ROAD_FACTOR, onRoute: false };
    }

    /**
     * Count route stops that lie strictly between the bus and the target stop
     * along the polyline.
     */
    function stopsBetween(latlngs, from, to, stops) {
        if (!Array.isArray(stops) || stops.length === 0) return 0;
        const pf = projectOntoPolyline(latlngs, from);
        const pt = projectOntoPolyline(latlngs, to);
        if (!pf || !pt || pt.along <= pf.along) return 0;
        let count = 0;
        for (const s of stops) {
            const ps = projectOntoPolyline(latlngs, s);
            if (!ps || ps.offset > MAX_OFF_ROUTE_M) continue;
            // 40 m margins so the bus's own position and the target stop are not counted.
            if (ps.along > pf.along + 40 && ps.along < pt.along - 40) count++;
        }
        return count;
    }

    /** Exponential moving average of speed, ignoring stops (speed 0). */
    function smoothSpeed(previousKmh, sampleKmh) {
        const s = Number(sampleKmh);
        if (!Number.isFinite(s) || s <= 0) return Number.isFinite(previousKmh) ? previousKmh : null;
        if (!Number.isFinite(previousKmh)) return s;
        return previousKmh + SPEED_SMOOTHING * (s - previousKmh);
    }

    function clampSpeed(kmh) {
        if (!Number.isFinite(kmh) || kmh <= 0) return DEFAULT_SPEED_KMH;
        return Math.max(MIN_SPEED_KMH, Math.min(MAX_SPEED_KMH, kmh));
    }

    /**
     * ETA in whole minutes (at least 1) for `metres` of road at `speedKmh`,
     * plus a dwell for each intermediate stop.
     */
    function etaMinutes(metres, speedKmh, intermediateStops = 0) {
        if (!Number.isFinite(metres) || metres < 0) return null;
        const speed = clampSpeed(speedKmh);
        const driveSeconds = metres / (speed * 1000 / 3600);
        const dwell = Math.max(0, intermediateStops | 0) * STOP_DWELL_SECONDS;
        return Math.max(1, Math.ceil((driveSeconds + dwell) / 60));
    }

    /** "Last seen" helpers for the offline state. */
    function minutesSince(timestampMs, nowMs = Date.now()) {
        if (!Number.isFinite(timestampMs)) return null;
        return Math.max(0, Math.floor((nowMs - timestampMs) / 60000));
    }

    function lastSeenLabel(timestampMs, nowMs = Date.now()) {
        const m = minutesSince(timestampMs, nowMs);
        if (m === null) return "Last seen: unknown";
        if (m < 1) return "Last seen just now";
        if (m === 1) return "Last seen 1 min ago";
        if (m < 60) return `Last seen ${m} min ago`;
        const h = Math.floor(m / 60);
        return `Last seen ${h} hr ago`;
    }

    /**
     * Should the "leave now" alert fire? Fires once per trip when the ETA
     * first drops to or below the student's chosen lead time.
     */
    function shouldFireLeaveAlert({ etaMinutes: eta, leadMinutes, alreadyFired }) {
        if (alreadyFired) return false;
        if (!Number.isFinite(leadMinutes) || leadMinutes <= 0) return false;
        if (!Number.isFinite(eta)) return false;
        return eta <= leadMinutes;
    }

    const api = {
        MAX_OFF_ROUTE_M, ROAD_FACTOR, MIN_SPEED_KMH, MAX_SPEED_KMH, DEFAULT_SPEED_KMH, STOP_DWELL_SECONDS,
        haversine, projectOntoPolyline, routeDistance, stopsBetween,
        smoothSpeed, clampSpeed, etaMinutes, minutesSince, lastSeenLabel, shouldFireLeaveAlert
    };

    if (typeof module !== "undefined" && module.exports) module.exports = api;
    root.KambusEta = api;
})(typeof window !== "undefined" ? window : globalThis);

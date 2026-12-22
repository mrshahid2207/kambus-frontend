# KAMBUS mobile (React Native)

One Expo + TypeScript project that builds two apps:

| App | Who | Android ID |
|---|---|---|
| KAMBUS Rider | students, parents | `com.kambus.rider` |
| KAMBUS Ops | drivers, admins, super admins | `com.kambus.ops` |

It uses the existing FastAPI backend unchanged. The WebView apps in `../kambus-rider` and `../kambus-ops` are untouched.

## Run it

You need Node 22, Android Studio and a phone or emulator. Expo Go will not work, because the map and GPS need native code.

```bash
cd mobile
npm install
npm run android:rider    # or android:ops: builds, installs and starts
npm run start:rider      # or start:ops: later runs, when the app is already installed
```

When you switch between rider and ops, delete the generated `android/` folder first. It belongs to one app at a time.

To use another backend, set `EXPO_PUBLIC_API_BASE` (and `EXPO_PUBLIC_OSRM_BASE`) before starting. Android blocks plain `http` addresses in release builds.

## Check it

```bash
npm run typecheck && npm run lint && npm test
python3 tests/check_endpoints.py ../../KAMBUS_BACKEND/main.py   # every API call has a backend route
```

## Where things are

- `src/rider`, `src/ops`: the screens. Admin is in `src/ops/admin`.
- `src/ops/tracker.ts`: the background GPS task. Read its comments before changing intervals.
- `src/lib`: ETA and stop progress, ported from the web apps. The tests compare ETA with `eta-engine.js`.
- `src/session`, `src/realtime`, `src/api`: login, live updates, requests.
- `src/map`: MapLibre with OpenStreetMap tiles, so no Google Maps key. The `.web` file is only for previewing screens.

## Before release

- Test GPS on real phones with the screen locked, on the brands your drivers use (Xiaomi, Vivo, Oppo and Realme stop background apps hardest).
- Sign with the same key as the published apps, or phones will refuse the update.
- OpenStreetMap's public tiles are not meant for heavy use. Move to a tile provider before the user count grows.
- iPhone push needs an APNs key in Firebase and a backend change. The app does not register iPhones until then.

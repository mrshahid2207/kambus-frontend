# Screenshot tool

Captures every rider and ops screen with demo data in a headless browser, so a
UI change can be checked screen by screen (before and after) without a phone.

The app pages come from this repo's `kambus-rider/` and `kambus-ops/` folders.
Their API calls go to a local demo backend. The live socket, map tiles and road
routing are faked, so the only network use is the local backend.

## Needs

- Node 18+ and Playwright with Chromium (`npm i -g playwright && npx playwright install chromium`)
- A checkout of `KAMBUS_BACKEND` with its Python dependencies (`pip install -r requirements.txt`).
  By default it is looked for next to this repo, at `../KAMBUS_BACKEND`.

## Use

```bash
# terminal 1: demo backend on 127.0.0.1:8765, fresh database each start
KAMBUS_BACKEND_DIR=../../../KAMBUS_BACKEND ./start-backend.sh

# terminal 2: all screens, or name groups: rider parent driver admin
node shoot.js
node shoot.js rider driver
```

Images go to `out/shots/<group>/NN_<screen>.png` (git-ignored):

| Group | Screens |
|---|---|
| `rider` | splash, login, student home (plus full page), menu, profile, bus pass, wait request, not travelling, missed bus, stop change, driver complaint, message admin, polls, logout, notifications |
| `rider-unassigned` | student with no bus yet (runs with `rider`) |
| `parent` | live view (plus full page), history |
| `driver` | driver and admin login, trip screen (plus full page), pass scanner, SOS, detour |
| `admin-phone`, `admin-desktop` | all 19 admin sections at 390 px and 1440 px, plus the phone sidebar (run with `admin`) |

Options (env): `OUT` (output folder), `SCALE` (pixel ratio, default 2), `WIDTH`/`HEIGHT`
(phone size, default 390x844), `PYTHON` (Python with the backend's requirements),
`RIDER_ASSETS`/`OPS_ASSETS` (shoot another copy of the pages, e.g. the standalone repos).

For a before/after comparison, run once with `OUT=out/before`, change the code, then run with `OUT=out/after`.

## Demo accounts (password `pass123`)

| Who | Login |
|---|---|
| Student on a live trip (bus 12) | `B24CS071` |
| Student with no bus | `B24CS200` |
| Driver of bus 12 (active trip) | `9000000011` |
| Admin (KITS Warangal) | `kitsw-admin-1` |
| Parent of two (school campus `dps`) | `p-kulkarni` |

`seed.py` creates them; `freshen.py` adds fresh GPS points before each capture so trips look live.

Each group prints any page errors or failed requests. Two are expected:
- `404 /student/my-bus` from the student with no bus
- `403 /admin/admins`, which only a super-admin may list

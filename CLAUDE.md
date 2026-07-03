# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

A zero-dependency, no-build PWA combining a GPS speed checker, walking pedometer, and community leaderboard. Run via a local server — Chrome requires HTTPS or localhost for GPS and DeviceMotion APIs.

```
python3 -m http.server 8080
# open http://localhost:8080
```

## Files

| File | Purpose |
|---|---|
| `index.html` | Full app shell — 4 tab views (Track, Community, History, Stats) + modals |
| `style.css` | Dark sporty theme (Orbitron font, orange→yellow gradient) |
| `sync.js` | Backend abstraction: `SyncProvider` base class + `MockSyncProvider` |
| `app.js` | All app logic: GPS, accelerometer, storage, rendering, navigation, sync calls |
| `manifest.json` | PWA install manifest |
| `sw.js` | Service worker — caches assets for offline use |

## Architecture

### Tabs
Four tabs in the bottom nav: **Track → Community → History → Stats**

### Track tab — two modes toggled by `mode` (`'speed'` | `'walk'`):
- **Speed mode**: SVG arc gauge, 3 stat cards (max/avg/distance), 60s rolling canvas chart
- **Walk mode**: Step ring (fills toward `DAILY_GOAL = 10000`), 4 metric cards (distance/time/avg speed/calories), same chart

### GPS pipeline (`app.js`)
1. `navigator.geolocation.watchPosition()` → `onPosition()` — runs in both modes
2. Each reading stored as `{ ts, kmh }` in `readings[]` (always km/h internally)
3. Distance via `haversine()` between consecutive `lastCoords`; walk mode overrides with `stepCount × STEP_STRIDE_M`
4. All display values converted at render time via `toDisplay(kmh)` / `kmToDisplay(km)`

### Accelerometer / step counting (`app.js`)
- `devicemotion` event → `onMotion()`
- Smoothed 3-sample rolling average of `accelerationIncludingGravity` magnitude
- Peak > `STEP_THRESHOLD (11.5 m/s²)` with `STEP_MIN_MS (250ms)` gap = 1 step
- iOS 13+ requires `DeviceMotionEvent.requestPermission()` — triggered on START tap

### Storage (`app.js`)
`localStorage` key `sessions` — JSON array:
```js
{ date, mode, durationSec, steps, distKm, maxKmh, avgKmh, cal }
```
Sessions saved on STOP (not reset) if `readings.length > 2 || stepCount > 5`.

After a walk session stops, today's aggregated step total is pushed to `Sync.pushActivity()`.

### Sync abstraction (`sync.js`)

`SyncProvider` defines the interface. `MockSyncProvider` implements it entirely in `localStorage` with seeded pseudo-random fake leaderboard data (stable per day/month).

**To connect a real backend:** create a class extending `SyncProvider`, implement all methods, and swap the last line:
```js
const Sync = new YourRealProvider(); // replaces MockSyncProvider
```

Methods:
| Method | Purpose |
|---|---|
| `init(userId, displayName)` | Called on boot and after onboarding |
| `pushActivity(date, steps, distKm)` | Push daily totals (called on walk session stop) |
| `getLeaderboard(period, groupCode)` | `period = 'day'|'month'`, `groupCode = null` for global |
| `createGroup(name)` | Returns `{ code, name }` |
| `joinGroup(code)` | Returns `{ code, name }` or throws |
| `getMyGroups()` | Returns `[{ code, name }]` |

Leaderboard row shape: `{ rank, userId, displayName, steps, distKm, isMe }`

### Community tab (`app.js`)
- Global leaderboard: calls `Sync.getLeaderboard(lbPeriod, null)`
- Group leaderboard: calls `Sync.getLeaderboard(lbPeriod, code)` — hides global, shows back button
- Create group → share code modal; Join group → code entry modal
- Period toggle (TODAY / MONTH) re-fetches both views

### User identity
- UUID stored in `localStorage('userId')` — generated once on first load
- Display name stored in `localStorage('displayName')` — prompted via onboarding modal on first launch
- No authentication; identity is device-local until a real backend is connected

## Key constants (`app.js`)

| Constant | Value | Notes |
|---|---|---|
| `ARC_LENGTH` | `π × 125 ≈ 393` | Gauge SVG `stroke-dasharray` |
| `STEP_RING_CIRC` | `2π × 82 ≈ 515` | Walk ring `stroke-dasharray` |
| `DAILY_GOAL` | `10000` | Steps for a full ring |
| `STEP_THRESHOLD` | `11.5 m/s²` | Accelerometer peak to count a step |
| `STEP_MIN_MS` | `250` | Min gap between steps |
| `STEP_STRIDE_M` | `0.762` | Avg stride length (metres) |

## Gotchas
- `coords.speed` is `null` on some Android browsers → treated as `0 km/h`
- `roundRect` used in history chart — polyfill with `rect()` for Safari < 15.4
- PWA icons (`icon-192.png`, `icon-512.png`) referenced in `manifest.json` but not included — add them to enable home screen installation
- Mock leaderboard uses a seeded PRNG keyed on date — same fake scores all day, different next day

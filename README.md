# ⚡ PacePulse

A zero-dependency, no-build GPS speed tracker and walking pedometer that runs directly in the browser. Works offline, installs as a native-like PWA, and includes a community leaderboard with group rankings.

---

## Features

### 🏃 Track
| Mode | What it does |
|---|---|
| **Speed** | Live GPS speedometer with animated arc gauge, 60-second rolling chart, max/avg/distance stats |
| **Walk** | Accelerometer-based step counter, progress ring toward your daily goal, distance, time, calories, avg speed |

- Units toggle between **km/h** and **mph** — remembered across sessions
- Live 60-second canvas chart in both modes
- Screen stays on during walk sessions (Wake Lock API)

### 🌍 Community
- **Global leaderboard** — ranked by steps for Today or the current Month
- **Groups** — create a group, share a 6-character invite code, friends join and compete on a private board
- Period toggle (Today / Month) applies to both global and group views

### 📊 History
- Sessions auto-saved on STOP (not on reset)
- View by **Daily**, **Weekly**, or **Monthly** period
- Bar chart of activity + scrollable session cards with steps, distance, top speed

### 👤 Profile
- **Avatar** — upload a photo from your device (stored locally, never uploaded)
- **Personal info** — name, age, weight, height; weight improves calorie accuracy
- **Today's stats** — steps with goal progress bar, distance, calories, active minutes
- **All-time stats** — total steps, distance, top speed, calories, sessions, best day, active streak
- **10 achievements** — unlocked automatically from your session history
- **Settings** — unit preference, daily step goal, body weight

### 📖 In-app Guide
Tap the **?** button (visible on all screens) to open the full user guide as a slide-up sheet.

### 📲 PWA
- Installable via **Add to Home Screen** — no App Store needed
- Offline-capable after first load (service worker caches all assets)
- PWA icons auto-generated at runtime from the SVG favicon

---

## Preview

```
┌─────────────────────────────────────┐
│  ⚡ SPEED  🚶 WALK        km/h│mph  │
│                                     │
│         ╔═══════════╗               │
│       ╔═╝    128    ╚═╗             │
│      ║      km/h       ║            │
│       ╚═══════════════╝             │
│            GPS ACTIVE               │
│                                     │
│  ┌───────┐ ┌───────┐ ┌───────────┐  │
│  │ MAX   │ │  AVG  │ │ DISTANCE  │  │
│  │  142  │ │  110  │ │   3.2     │  │
│  │ km/h  │ │ km/h  │ │    km     │  │
│  └───────┘ └───────┘ └───────────┘  │
│  ┌─────────────────────────────┐    │
│  │ ▁▂▄▆███▇▅▃▂▁▂▄▅▆▇███▅▃▁▂▄ │    │
│  └─────────────────────────────┘    │
│  ┌──────────────────┐ ┌────────┐    │
│  │    ⏹ STOP        │ │ ↺ RESET│   │
│  └──────────────────┘ └────────┘    │
├──────┬────────────┬──────┬──────────┤
│  ⚡  │     🌍     │  📊  │    👤    │
│TRACK │  COMMUNITY │HISTORY│ PROFILE │
└──────┴────────────┴──────┴──────────┘
```

---

## Getting Started

No install, no build step. Just serve and open.

```bash
# Any static server works
python3 -m http.server 8080

# Or with Node
npx serve .
```

Then open **http://localhost:8080** in your browser.

> **Note:** Chrome requires HTTPS or `localhost` for the Geolocation and DeviceMotion APIs. Firefox allows `file://` for GPS but not DeviceMotion (steps). For real device testing, use a local network HTTPS setup or a tunnel like [ngrok](https://ngrok.com).

---

## File Structure

```
speed-check/
├── index.html      — App shell: 4 tab views + all modals + help overlay
├── style.css       — Dark sporty theme (Orbitron font, orange→yellow gradient)
├── app.js          — All logic: GPS, accelerometer, storage, rendering, navigation
├── sync.js         — Backend abstraction (MockSyncProvider + SyncProvider interface)
├── manifest.json   — PWA manifest
├── sw.js           — Service worker (offline caching)
└── favicon.svg     — Lightning bolt icon (also used as PWA icon source)
```

---

## How It Works

### GPS Speed
`navigator.geolocation.watchPosition()` streams position updates. `coords.speed` (m/s) is converted to km/h or mph. Each reading is stored as `{ ts, kmh }` in memory and persisted to `localStorage` as a completed session on STOP.

### Step Counting
`devicemotion` events provide raw accelerometer data. A 3-sample rolling average of the magnitude `√(x²+y²+z²)` is compared against a threshold (11.5 m/s²). A peak above threshold with at least 250 ms since the last step increments the counter.

### Sessions
Saved to `localStorage` on STOP if meaningful (`readings > 2` or `steps > 5`):
```js
{ date, mode, durationSec, steps, distKm, maxKmh, avgKmh, cal }
```

### Sync / Leaderboard
`sync.js` defines a `SyncProvider` interface. The default `MockSyncProvider` runs entirely in localStorage with seeded pseudo-random fake users — no backend required to see a working leaderboard.

---

## Connecting a Real Backend

Replace the last line of `sync.js`:

```js
const Sync = new MockSyncProvider(); // ← swap this
```

Implement the interface in a new class:

```js
class FirebaseSyncProvider extends SyncProvider {
  async init(userId, displayName) {
    // upsert user doc in Firestore
  }
  async pushActivity(date, steps, distKm) {
    // write to users/{userId}/activity/{date}
  }
  async getLeaderboard(period, groupCode = null) {
    // query collection, order by steps desc
    // return [{ rank, userId, displayName, steps, distKm, isMe }]
  }
  async createGroup(name) { /* ... */ }
  async joinGroup(code)    { /* ... */ }
  async getMyGroups()      { /* ... */ }
}

const Sync = new FirebaseSyncProvider();
```

Recommended backends: **Firebase Firestore** (real-time, generous free tier), **Supabase** (Postgres, open-source), or any REST API you build yourself.

---

## Achievements

| Badge | Name | Unlock condition |
|---|---|---|
| 🚶 | First Steps | Complete 1 walk session |
| 🔥 | On Fire | 3-day active streak |
| ⚡ | Blazing | 7-day active streak |
| 👣 | 10K Club | 10,000 steps in one day |
| 🏃 | Runner | 50 km total distance |
| 🌍 | Century Walker | 100 km total distance |
| 💨 | Speed Demon | Reach 100 km/h in speed mode |
| 🏆 | Step Master | 100,000 total steps |
| 📅 | Dedicated | Complete 20 sessions |
| ☀️ | Iron Will | 30-day active streak |

---

## Privacy

All data is stored **on-device only** in `localStorage`. Nothing is sent to any server. The community leaderboard runs in demo mode with simulated data until a real backend is connected. The only identifier used is the display name you chose yourself.

---

## Browser Support

| Feature | Chrome | Firefox | Safari |
|---|---|---|---|
| GPS speed | ✅ | ✅ | ✅ |
| Step counting | ✅ | ✅ | ✅ (requires permission tap) |
| Wake Lock | ✅ | ❌ | ❌ |
| PWA install | ✅ | ❌ | ✅ (iOS 16.4+) |
| SVG favicon | ✅ | ✅ | ✅ |

> Safari < 15.4: `roundRect` in the history chart falls back gracefully to `rect`.

---

## Roadmap

- [ ] Real backend integration (Firebase / Supabase)
- [ ] Speed limit alert with vibration
- [ ] Altitude & elevation gain (from `coords.altitude`)
- [ ] Compass / heading display
- [ ] GPX / CSV session export
- [ ] Lap / split timer
- [ ] Push notifications for streak reminders

---

## License

MIT — do whatever you want with it.

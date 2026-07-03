'use strict';

// ─────────────────────────────────────────────────────────────────────────────
// SyncProvider interface
// To connect a real backend (Firebase, Supabase, etc.) create a class that
// extends SyncProvider, implement all methods, and swap it in at the bottom.
// ─────────────────────────────────────────────────────────────────────────────

class SyncProvider {
  /** Called once on app load. */
  async init(userId, displayName) {}

  /**
   * Push the user's aggregated activity for a given date.
   * Call this whenever a session ends or on app resume.
   */
  async pushActivity(date, steps, distKm) {}

  /**
   * Fetch ranked leaderboard.
   * @param {'day'|'month'} period
   * @param {string|null} groupCode  null = global
   * @returns {Promise<Array<{rank,userId,displayName,steps,distKm,isMe}>>}
   */
  async getLeaderboard(period, groupCode = null) { return []; }

  /** Create a group. Returns { code, name }. */
  async createGroup(name) { return { code: '', name }; }

  /** Join a group by code. Returns { code, name } or throws on invalid code. */
  async joinGroup(code) { return { code, name: '' }; }

  /** Returns [{ code, name }] for all groups the user has joined. */
  async getMyGroups() { return []; }
}

// ─────────────────────────────────────────────────────────────────────────────
// MockSyncProvider  — runs entirely in localStorage + generated fake data.
// Swap this for a real provider when you connect a backend.
// ─────────────────────────────────────────────────────────────────────────────

const MOCK_USERS = [
  { id: 'mu01', name: 'Alex Chen'   },
  { id: 'mu02', name: 'Sarah K.'    },
  { id: 'mu03', name: 'Raj Patel'   },
  { id: 'mu04', name: 'Mia Torres'  },
  { id: 'mu05', name: 'Tom Wright'  },
  { id: 'mu06', name: 'Liu Wei'     },
  { id: 'mu07', name: 'Emma D.'     },
  { id: 'mu08', name: 'Carlos M.'   },
  { id: 'mu09', name: 'Yuki N.'     },
  { id: 'mu10', name: 'Priya S.'    },
  { id: 'mu11', name: 'Jake O.'     },
  { id: 'mu12', name: 'Anna B.'     },
];

// Seeded PRNG so fake data is stable within a day/month
function makePrng(seed) {
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return () => {
    h ^= h << 13; h ^= h >> 17; h ^= h << 5;
    return (h >>> 0) / 0xFFFFFFFF;
  };
}

class MockSyncProvider extends SyncProvider {
  constructor() {
    super();
    this._userId      = null;
    this._displayName = null;
  }

  async init(userId, displayName) {
    this._userId      = userId;
    this._displayName = displayName;
  }

  async pushActivity(date, steps, distKm) {
    const key  = `sync_activity_${this._userId}`;
    const data = JSON.parse(localStorage.getItem(key) || '{}');
    data[date] = { steps, distKm };
    localStorage.setItem(key, JSON.stringify(data));
  }

  async getLeaderboard(period, groupCode = null) {
    const today     = new Date().toISOString().slice(0, 10);
    const thisMonth = today.slice(0, 7);
    const seedKey   = period === 'day' ? today : thisMonth;

    // Determine which mock users to include
    const pool = groupCode ? this._groupPool(groupCode) : MOCK_USERS;

    // Generate stable fake scores for this period
    const rand = makePrng(seedKey);
    const fakeEntries = pool.map(u => {
      const r     = makePrng(seedKey + u.id);
      const steps = period === 'day'
        ? Math.round(3000 + r() * 15000)
        : Math.round(50000 + r() * 250000);
      const distKm = +(steps * 0.000762).toFixed(2);
      return { userId: u.id, displayName: u.name, steps, distKm, isMe: false };
    });

    // Real user's data
    const mySteps  = this._getMySteps(period);
    const myDistKm = +(mySteps * 0.000762).toFixed(2);
    const myEntry  = {
      userId: this._userId,
      displayName: this._displayName,
      steps: mySteps,
      distKm: myDistKm,
      isMe: true,
    };

    // Merge, sort, rank
    const all = [...fakeEntries, myEntry]
      .sort((a, b) => b.steps - a.steps)
      .map((e, i) => ({ ...e, rank: i + 1 }));

    return all;
  }

  async createGroup(name) {
    const code   = Math.random().toString(36).slice(2, 8).toUpperCase();
    const groups = this._loadGroups();
    groups[code] = { code, name, createdBy: this._userId };
    this._saveGroups(groups);
    return { code, name };
  }

  async joinGroup(code) {
    const norm   = code.trim().toUpperCase();
    const groups = this._loadGroups();
    // In mock mode, any 4–8 char code is accepted and assigned a generated name
    const name   = groups[norm]?.name || `Group ${norm}`;
    groups[norm] = { code: norm, name };
    this._saveGroups(groups);
    return { code: norm, name };
  }

  async getMyGroups() {
    return Object.values(this._loadGroups());
  }

  // ── Private helpers ──────────────────────────────────────

  _loadGroups() {
    try { return JSON.parse(localStorage.getItem('sync_groups') || '{}'); }
    catch { return {}; }
  }

  _saveGroups(g) {
    localStorage.setItem('sync_groups', JSON.stringify(g));
  }

  // Stable subset of mock users for a group leaderboard
  _groupPool(code) {
    const rand = makePrng(code);
    const count = 4 + Math.floor(rand() * 6); // 4–9 members
    const shuffled = [...MOCK_USERS].sort(() => rand() - 0.5);
    return shuffled.slice(0, count);
  }

  _getMySteps(period) {
    const key  = `sync_activity_${this._userId}`;
    const data = JSON.parse(localStorage.getItem(key) || '{}');
    const today = new Date().toISOString().slice(0, 10);
    const month = today.slice(0, 7);

    if (period === 'day') {
      return data[today]?.steps || 0;
    }
    return Object.entries(data)
      .filter(([d]) => d.startsWith(month))
      .reduce((s, [, v]) => s + (v.steps || 0), 0);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Active provider — swap MockSyncProvider for your real implementation here
// ─────────────────────────────────────────────────────────────────────────────
const Sync = new MockSyncProvider();

'use strict';

// ── Constants ──────────────────────────────────────────────
const ARC_LENGTH        = Math.PI * 125;
const STEP_RING_CIRC    = 2 * Math.PI * 82;
const DEFAULT_DAILY_GOAL= 10000;
const MAX_KMH           = 200;
const MAX_MPH         = 125;
const CHART_WINDOW_MS = 60_000;
const FAST_KMH        = 50;
const FAST_MPH        = 31;
const STEP_STRIDE_M   = 0.762;
const CALORIES_PER_STEP = 0.04;
const STEP_THRESHOLD  = 11.5;
const STEP_MIN_MS     = 250;

// ── User identity ──────────────────────────────────────────
function getOrCreateUserId() {
  let id = localStorage.getItem('userId');
  if (!id) { id = 'u_' + Math.random().toString(36).slice(2, 10); localStorage.setItem('userId', id); }
  return id;
}

const userId      = getOrCreateUserId();
let   displayName = localStorage.getItem('displayName') || '';

// ── State ──────────────────────────────────────────────────
let mode        = localStorage.getItem('mode') || 'speed';
let unit        = localStorage.getItem('unit') || 'kmh';
let isRunning   = false;
let watchId     = null;
let readings    = [];
let totalMeters = 0;
let lastCoords  = null;
let stepCount   = 0;
let lastStepTs  = 0;
let sessionStart= 0;
let timerInterval = null;
let accelBuffer = [];
let lbPeriod    = 'day';

// ── DOM ────────────────────────────────────────────────────
const $ = id => document.getElementById(id);

const speedValueEl   = $('speedValue');
const speedUnitLblEl = $('speedUnitLabel');
const statusMsgEl    = $('statusMsg');
const walkStatusEl   = $('walkStatus');
const gaugeArc       = $('gaugeArc');
const gaugeSection   = $('gaugeSection');
const walkSection    = $('walkSection');
const speedStatsEl   = $('speedStats');
const maxSpeedEl     = $('maxSpeed');
const avgSpeedEl     = $('avgSpeed');
const distValueEl    = $('distValue');
const maxUnitEl      = $('maxUnit');
const avgUnitEl      = $('avgUnit');
const distUnitEl     = $('distUnit');
const stepCountEl    = $('stepCount');
const stepRingArc    = $('stepRingArc');
const walkDistEl     = $('walkDist');
const walkDistUnitEl = $('walkDistUnit');
const walkTimeEl     = $('walkTime');
const walkAvgEl      = $('walkAvg');
const walkAvgUnitEl  = $('walkAvgUnit');
const walkCalEl      = $('walkCal');
const btnStart       = $('btnStart');
const btnReset       = $('btnReset');
const btnKmh         = $('btnKmh');
const btnMph         = $('btnMph');
const modeSpeedBtn   = $('modeSpeed');
const modeWalkBtn    = $('modeWalk');
const canvas         = $('speedChart');
const ctx            = canvas.getContext('2d');
const histCanvas     = $('histCanvas');
const hctx           = histCanvas.getContext('2d');
const histList       = $('histList');
const btnClearData   = $('btnClearData');
const totalStepsEl   = $('totalSteps');
const totalDistEl    = $('totalDist');
const totalDistUnitEl= $('totalDistUnit');
const totalTopSpeedEl= $('totalTopSpeed');
const totalTopUnitEl = $('totalTopUnit');
const totalCalEl     = $('totalCal');
const totalSessionsEl= $('totalSessions');
const bestDayStepsEl = $('bestDaySteps');
const streakDaysEl   = $('streakDays');
const onboardModal   = $('onboardModal');
const nameInput      = $('nameInput');
const nameSaveBtn    = $('nameSaveBtn');
const joinModal      = $('joinModal');
const joinCodeInput  = $('joinCodeInput');
const joinCancelBtn  = $('joinCancelBtn');
const joinConfirmBtn = $('joinConfirmBtn');
const createModal    = $('createModal');
const createNameInput= $('createNameInput');
const createCancelBtn= $('createCancelBtn');
const createConfirmBtn=$('createConfirmBtn');
const shareModal     = $('shareModal');
const shareCodeDisp  = $('shareCodeDisplay');
const shareGroupName = $('shareGroupName');
const shareCloseBtn  = $('shareCloseBtn');
const globalLbEl     = $('globalLb');
const groupLbEl      = $('groupLb');
const groupLbSection = $('groupLbSection');
const globalSection  = $('globalSection');
const groupsSection  = $('groupsSection');
const groupLbTitle   = $('groupLbTitle');
const btnBackGlobal  = $('btnBackGlobal');
const myGroupsList   = $('myGroupsList');
const btnJoinGroup   = $('btnJoinGroup');
const btnCreateGroup = $('btnCreateGroup');
const lbUserChip     = $('lbUserChip');

// ── Storage ────────────────────────────────────────────────
function getSessions() {
  try { return JSON.parse(localStorage.getItem('sessions') || '[]'); } catch { return []; }
}
function saveSession(s) {
  const sessions = getSessions(); sessions.push(s);
  localStorage.setItem('sessions', JSON.stringify(sessions));
}
function clearAllData() {
  ['sessions','sync_groups'].forEach(k => localStorage.removeItem(k));
  Object.keys(localStorage).filter(k => k.startsWith('sync_activity_')).forEach(k => localStorage.removeItem(k));
}
function todayStr() { return new Date().toISOString().slice(0, 10); }

function getTodaySteps() {
  const today = todayStr();
  return getSessions().filter(s => s.date === today && s.mode === 'walk').reduce((a,s)=>a+s.steps,0);
}

// ── Profile storage ────────────────────────────────────────
function getProfile() {
  try { return JSON.parse(localStorage.getItem('profile') || '{}'); } catch { return {}; }
}
function saveProfile(p) { localStorage.setItem('profile', JSON.stringify(p)); }
function getDailyGoal() { return getProfile().dailyGoal || DEFAULT_DAILY_GOAL; }
function getUserWeight() { return getProfile().weight || 70; } // kg, default 70

// Calorie calc scaled by user weight
function stepsToCalories(steps) {
  return Math.round(steps * CALORIES_PER_STEP * (getUserWeight() / 70));
}

// ── Achievements ────────────────────────────────────────────
const ACHIEVEMENTS = [
  { id: 'first_walk',  icon: '🚶', name: 'FIRST STEPS',      desc: 'Complete your first walk',      check: (s,st) => s.filter(x=>x.mode==='walk').length >= 1 },
  { id: 'streak_3',    icon: '🔥', name: 'ON FIRE',           desc: '3-day active streak',            check: (s,st) => st.streak >= 3 },
  { id: 'streak_7',    icon: '⚡', name: 'BLAZING',           desc: '7-day active streak',            check: (s,st) => st.streak >= 7 },
  { id: 'steps_10k',   icon: '👣', name: '10K CLUB',          desc: '10,000 steps in one day',        check: (s,st) => st.bestDaySteps >= 10000 },
  { id: 'dist_50',     icon: '🏃', name: 'RUNNER',            desc: '50 km total distance walked',    check: (s,st) => st.totalDistKm >= 50 },
  { id: 'dist_100',    icon: '🌍', name: 'CENTURY WALKER',    desc: '100 km total distance',          check: (s,st) => st.totalDistKm >= 100 },
  { id: 'speed_100',   icon: '💨', name: 'SPEED DEMON',       desc: 'Reach 100 km/h',                 check: (s,st) => st.topKmh >= 100 },
  { id: 'steps_100k',  icon: '🏆', name: 'STEP MASTER',       desc: '100,000 total steps',            check: (s,st) => st.totalSteps >= 100000 },
  { id: 'sessions_20', icon: '📅', name: 'DEDICATED',         desc: 'Complete 20 sessions',           check: (s,st) => s.length >= 20 },
  { id: 'streak_30',   icon: '☀️', name: 'IRON WILL',         desc: '30-day active streak',           check: (s,st) => st.streak >= 30 },
];

// ── Unit helpers ───────────────────────────────────────────
const toDisplay   = kmh => unit === 'kmh' ? kmh : kmh * 0.621371;
const unitLabel   = ()  => unit === 'kmh' ? 'km/h' : 'mph';
const distLabel   = ()  => unit === 'kmh' ? 'km' : 'mi';
const maxSpeedV   = ()  => unit === 'kmh' ? MAX_KMH : MAX_MPH;
const fastThresh  = ()  => unit === 'kmh' ? FAST_KMH : FAST_MPH;
const kmToDisplay = km  => unit === 'kmh' ? km : km * 0.621371;

function applyUnit() {
  [btnKmh, $('pfBtnKmh')].forEach(b => b && b.classList.toggle('active', unit === 'kmh'));
  [btnMph, $('pfBtnMph')].forEach(b => b && b.classList.toggle('active', unit === 'mph'));
  speedUnitLblEl.textContent  = unitLabel();
  maxUnitEl.textContent       = unitLabel();
  avgUnitEl.textContent       = unitLabel();
  walkAvgUnitEl.textContent   = unitLabel();
  distUnitEl.textContent      = distLabel();
  walkDistUnitEl.textContent  = distLabel();
  totalDistUnitEl.textContent = distLabel();
  totalTopUnitEl.textContent  = unitLabel() + ' TOP';
  const wuEl = $('weightUnit');
  if (wuEl) wuEl.textContent = unit === 'kmh' ? 'kg' : 'lbs';
  const epWL = $('epWeightLabel');
  if (epWL) epWL.textContent = `Weight (${unit === 'kmh' ? 'kg' : 'lbs'})`;
  refreshSpeedStats();
  drawLiveChart();
}

// ── Mode ───────────────────────────────────────────────────
function applyMode() {
  const isWalk = mode === 'walk';
  modeSpeedBtn.classList.toggle('active', !isWalk);
  modeWalkBtn.classList.toggle('active', isWalk);
  gaugeSection.classList.toggle('hidden', isWalk);
  speedStatsEl.classList.toggle('hidden', isWalk);
  walkSection.classList.toggle('hidden', !isWalk);
  localStorage.setItem('mode', mode);
}

// ── GPS ────────────────────────────────────────────────────
function haversine(lat1, lon1, lat2, lon2) {
  const R = 6_371_000, r = Math.PI / 180;
  const dLat = (lat2 - lat1) * r, dLon = (lon2 - lon1) * r;
  const a = Math.sin(dLat/2)**2 + Math.cos(lat1*r)*Math.cos(lat2*r)*Math.sin(dLon/2)**2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
}

function onPosition(pos) {
  const { latitude: lat, longitude: lon, speed: raw, accuracy } = pos.coords;
  setStatus(accuracy > 30 ? `GPS ±${Math.round(accuracy)}m` : 'GPS ACTIVE',
            accuracy > 30 ? 'warning' : 'active');

  if (lastCoords) totalMeters += haversine(lastCoords.lat, lastCoords.lon, lat, lon);
  lastCoords = { lat, lon };

  const kmh = (raw != null && raw >= 0) ? raw * 3.6 : 0;
  readings.push({ ts: Date.now(), kmh });

  if (mode === 'speed') { renderSpeedMode(kmh); refreshSpeedStats(); }
  else                  { refreshWalkMetrics(); }
  drawLiveChart();
}

function onGpsError(err) {
  const msg = err.code === err.PERMISSION_DENIED ? 'GPS DENIED'
            : err.code === err.TIMEOUT           ? 'GPS TIMEOUT' : 'GPS ERROR';
  setStatus(msg, 'warning');
}

// ── Accelerometer (steps) ──────────────────────────────────
function onMotion(e) {
  if (!isRunning || mode !== 'walk') return;
  const a = e.accelerationIncludingGravity;
  if (!a) return;
  const mag = Math.sqrt(a.x**2 + a.y**2 + a.z**2);
  accelBuffer.push(mag);
  if (accelBuffer.length > 3) accelBuffer.shift();
  const smooth = accelBuffer.reduce((s, v) => s + v, 0) / accelBuffer.length;
  const now = Date.now();
  if (smooth > STEP_THRESHOLD && now - lastStepTs > STEP_MIN_MS) {
    lastStepTs = now;
    stepCount++;
    totalMeters = stepCount * STEP_STRIDE_M;
    refreshWalkMetrics();
    updateStepRing();
  }
}

function updateStepRing() {
  stepCountEl.textContent = stepCount.toLocaleString();
  stepRingArc.style.strokeDashoffset = STEP_RING_CIRC * (1 - Math.min(stepCount / getDailyGoal(), 1));
}

// ── Render ──────────────────────────────────────────────────
function renderSpeedMode(kmh) {
  const disp = Math.round(toDisplay(kmh));
  speedValueEl.textContent = disp;
  speedValueEl.classList.toggle('fast', disp >= fastThresh());
  setGauge(toDisplay(kmh));
}

function setGauge(speed) {
  gaugeArc.style.strokeDashoffset = ARC_LENGTH * (1 - Math.min(speed / maxSpeedV(), 1));
}

function refreshSpeedStats() {
  if (!readings.length) return;
  const vals = readings.map(r => toDisplay(r.kmh));
  maxSpeedEl.textContent  = Math.round(Math.max(...vals));
  avgSpeedEl.textContent  = Math.round(vals.reduce((a,b)=>a+b,0)/vals.length);
  distValueEl.textContent = kmToDisplay(totalMeters/1000).toFixed(2);
}

function refreshWalkMetrics() {
  walkDistEl.textContent = kmToDisplay(totalMeters/1000).toFixed(2);
  walkCalEl.textContent  = stepsToCalories(stepCount);
  if (readings.length > 1) {
    const avg = readings.map(r=>r.kmh).reduce((a,b)=>a+b,0)/readings.length;
    walkAvgEl.textContent = toDisplay(avg).toFixed(1);
  }
}

function updateWalkTimer() {
  if (!isRunning || mode !== 'walk') return;
  const e = Math.floor((Date.now() - sessionStart) / 1000);
  walkTimeEl.textContent = `${String(Math.floor(e/60)).padStart(2,'0')}:${String(e%60).padStart(2,'0')}`;
}

function setStatus(text, cls='') {
  statusMsgEl.textContent  = text;
  statusMsgEl.className    = 'status-msg' + (cls ? ' '+cls : '');
  walkStatusEl.textContent = text;
  walkStatusEl.className   = 'status-msg' + (cls ? ' '+cls : '');
}

// ── Live chart ─────────────────────────────────────────────
function drawLiveChart() {
  const dpr  = devicePixelRatio;
  const W    = canvas.offsetWidth;
  const H    = canvas.offsetHeight;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  const now = Date.now(), cutoff = now - CHART_WINDOW_MS;
  const vis = readings.filter(r => r.ts >= cutoff);
  if (vis.length < 2) { drawEmptyLine(ctx, W, H); return; }

  const pts = vis.map(r => ({
    x: ((r.ts - cutoff) / CHART_WINDOW_MS) * W,
    y: H - (toDisplay(r.kmh) / maxSpeedV()) * H * 0.88 - H * 0.06,
  }));

  const fill = ctx.createLinearGradient(0, 0, 0, H);
  fill.addColorStop(0, 'rgba(255,215,0,0.22)');
  fill.addColorStop(1, 'rgba(255,107,0,0)');
  ctx.beginPath();
  ctx.moveTo(pts[0].x, H);
  pts.forEach(p => ctx.lineTo(p.x, p.y));
  ctx.lineTo(pts[pts.length-1].x, H);
  ctx.closePath();
  ctx.fillStyle = fill; ctx.fill();

  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i=1;i<pts.length;i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.strokeStyle='#ffd700'; ctx.lineWidth=2;
  ctx.lineJoin='round'; ctx.lineCap='round'; ctx.stroke();

  const last = pts[pts.length-1];
  ctx.beginPath(); ctx.arc(last.x, last.y, 3, 0, Math.PI*2);
  ctx.fillStyle='#ffd700'; ctx.fill();
}

function drawEmptyLine(c, W, H) {
  c.beginPath(); c.moveTo(0, H*0.88); c.lineTo(W, H*0.88);
  c.strokeStyle='#272727'; c.lineWidth=1; c.stroke();
}

// ── Session control ────────────────────────────────────────
function startTracking() {
  if (!navigator.geolocation) { setStatus('NO GPS', 'warning'); return; }
  isRunning = true; sessionStart = Date.now();
  btnStart.textContent = '⏹ STOP';
  btnStart.classList.add('running');
  setStatus('ACQUIRING...', '');

  watchId = navigator.geolocation.watchPosition(onPosition, onGpsError,
    { enableHighAccuracy: true, maximumAge: 0, timeout: 12_000 });

  if (mode === 'walk') {
    if (typeof DeviceMotionEvent !== 'undefined' &&
        typeof DeviceMotionEvent.requestPermission === 'function') {
      DeviceMotionEvent.requestPermission()
        .then(r => { if (r === 'granted') window.addEventListener('devicemotion', onMotion); })
        .catch(() => {});
    } else {
      window.addEventListener('devicemotion', onMotion);
    }
    timerInterval = setInterval(updateWalkTimer, 1000);
    if ('wakeLock' in navigator) navigator.wakeLock.request('screen').catch(()=>{});
  }
}

function stopTracking() {
  isRunning = false;
  btnStart.textContent = '▶ START';
  btnStart.classList.remove('running');
  setStatus('PAUSED', '');
  if (watchId !== null) { navigator.geolocation.clearWatch(watchId); watchId = null; }
  window.removeEventListener('devicemotion', onMotion);
  clearInterval(timerInterval);

  if (readings.length > 2 || stepCount > 5) {
    const vals   = readings.map(r => r.kmh);
    const maxKmh = vals.length ? Math.max(...vals) : 0;
    const avgKmh = vals.length ? vals.reduce((a,b)=>a+b,0)/vals.length : 0;
    saveSession({
      date: todayStr(), mode,
      durationSec: Math.round((Date.now()-sessionStart)/1000),
      steps: stepCount, distKm: totalMeters/1000,
      maxKmh, avgKmh, cal: stepsToCalories(stepCount),
    });

    // push to sync (fire-and-forget)
    if (mode === 'walk') {
      const todaySteps = getTodaySteps();
      Sync.pushActivity(todayStr(), todaySteps, totalMeters/1000).catch(()=>{});
    }
  }
}

function resetSession() {
  stopTracking();
  readings=[]; totalMeters=0; lastCoords=null;
  stepCount=0; lastStepTs=0; accelBuffer=[];
  speedValueEl.textContent='0'; speedValueEl.classList.remove('fast');
  maxSpeedEl.textContent='0'; avgSpeedEl.textContent='0'; distValueEl.textContent='0.00';
  stepCountEl.textContent='0';
  walkDistEl.textContent='0.00'; walkTimeEl.textContent='00:00';
  walkAvgEl.textContent='0.0'; walkCalEl.textContent='0';
  setStatus('PRESS START','');
  setGauge(0); updateStepRing(); drawLiveChart();
}

// ── Community tab ──────────────────────────────────────────
async function renderCommunityTab() {
  lbUserChip.textContent = displayName || 'YOU';
  await renderGlobalLb();
  await renderMyGroups();
}

async function renderGlobalLb() {
  globalLbEl.innerHTML = '<div class="lb-empty">Loading…</div>';
  try {
    const rows = await Sync.getLeaderboard(lbPeriod, null);
    globalLbEl.innerHTML = rows.length ? rows.map(lbRowHtml).join('') : '<div class="lb-empty">NO DATA YET</div>';
  } catch { globalLbEl.innerHTML = '<div class="lb-empty">FAILED TO LOAD</div>'; }
}

async function renderGroupLb(code, name) {
  globalSection.classList.add('hidden');
  groupsSection.classList.add('hidden');
  groupLbSection.classList.remove('hidden');
  groupLbTitle.textContent = name.toUpperCase();
  groupLbEl.innerHTML = '<div class="lb-empty">Loading…</div>';
  try {
    const rows = await Sync.getLeaderboard(lbPeriod, code);
    groupLbEl.innerHTML = rows.length ? rows.map(lbRowHtml).join('') : '<div class="lb-empty">NO DATA YET</div>';
  } catch { groupLbEl.innerHTML = '<div class="lb-empty">FAILED TO LOAD</div>'; }
}

function showGlobalView() {
  groupLbSection.classList.add('hidden');
  globalSection.classList.remove('hidden');
  groupsSection.classList.remove('hidden');
}

async function renderMyGroups() {
  const groups = await Sync.getMyGroups();
  if (!groups.length) {
    myGroupsList.innerHTML = '<div class="no-groups-msg">No groups yet — join or create one.</div>';
    return;
  }
  myGroupsList.innerHTML = groups.map(g => `
    <div class="group-chip" data-code="${g.code}" data-name="${g.name}">
      <div>
        <div class="group-chip-name">${g.name}</div>
        <div class="group-chip-code">${g.code}</div>
      </div>
      <span class="group-chip-arrow">›</span>
    </div>`).join('');
  myGroupsList.querySelectorAll('.group-chip').forEach(el => {
    el.addEventListener('click', () => renderGroupLb(el.dataset.code, el.dataset.name));
  });
}

function rankMedal(rank) {
  if (rank === 1) return '<span class="lb-rank gold">🥇</span>';
  if (rank === 2) return '<span class="lb-rank silver">🥈</span>';
  if (rank === 3) return '<span class="lb-rank bronze">🥉</span>';
  return `<span class="lb-rank">#${rank}</span>`;
}

function lbRowHtml(e) {
  const distKm = kmToDisplay(e.distKm).toFixed(2);
  return `
    <div class="lb-row${e.isMe ? ' is-me' : ''}">
      ${rankMedal(e.rank)}
      <div class="lb-name">${e.displayName}${e.isMe ? '<span class="lb-me-tag">YOU</span>':''}
      </div>
      <div class="lb-right">
        <div class="lb-steps">${e.steps.toLocaleString()}</div>
        <div class="lb-dist">${distKm} ${distLabel()}</div>
      </div>
    </div>`;
}

// ── History tab ────────────────────────────────────────────
let histPeriod = 'daily';

function renderHistory() {
  const sessions = getSessions();
  renderHistChart(sessions);
  renderHistList(sessions);
}

function groupSessions(sessions, period) {
  const groups = {};
  sessions.forEach(s => {
    const d   = new Date(s.date);
    let key   = s.date;
    if (period === 'weekly') {
      const mon = new Date(d); mon.setDate(d.getDate() - ((d.getDay()+6)%7));
      key = mon.toISOString().slice(0,10);
    } else if (period === 'monthly') { key = s.date.slice(0,7); }
    (groups[key] = groups[key]||[]).push(s);
  });
  return groups;
}

function renderHistChart(sessions) {
  const groups = groupSessions(sessions, histPeriod);
  const keys   = Object.keys(groups).sort().slice(-10);
  const W = histCanvas.offsetWidth || 300;
  const H = 130;
  histCanvas.width  = W * devicePixelRatio;
  histCanvas.height = H * devicePixelRatio;
  hctx.scale(devicePixelRatio, devicePixelRatio);
  hctx.clearRect(0,0,W,H);

  if (!keys.length) {
    hctx.fillStyle='#555'; hctx.font='10px Orbitron,monospace';
    hctx.textAlign='center'; hctx.fillText('NO DATA YET', W/2, H/2); return;
  }

  const vals   = keys.map(k => groups[k].reduce((a,s)=>a+(s.mode==='walk'?s.steps:s.distKm*100),0));
  const maxVal = Math.max(...vals, 1);
  const barW   = (W-20)/keys.length;
  const padL=10, padB=22, chartH=H-padB-6;

  vals.forEach((v,i) => {
    const bH = (v/maxVal)*chartH;
    const x  = padL + i*barW + barW*0.12;
    const bWFit = barW*0.76;
    const y  = H-padB-bH;
    const g  = hctx.createLinearGradient(0,y,0,H-padB);
    g.addColorStop(0,'#ffd700'); g.addColorStop(1,'rgba(255,107,0,0.25)');
    hctx.fillStyle=g;
    hctx.beginPath();
    hctx.roundRect(x,y,bWFit,bH,3);
    hctx.fill();
    const lbl = histPeriod==='monthly' ? keys[i].slice(5)
              : histPeriod==='weekly'  ? 'W'+keys[i].slice(8)
              : keys[i].slice(5).replace('-','/');
    hctx.fillStyle='#555'; hctx.font='7px Orbitron,monospace';
    hctx.textAlign='center';
    hctx.fillText(lbl, x+bWFit/2, H-padB+12);
  });
}

function renderHistList(sessions) {
  const groups = groupSessions(sessions, histPeriod);
  const keys   = Object.keys(groups).sort().reverse().slice(0,30);
  if (!keys.length) { histList.innerHTML='<div class="hist-empty">NO SESSIONS YET</div>'; return; }

  histList.innerHTML = keys.map(key => {
    const group    = groups[key];
    const steps    = group.reduce((a,s)=>a+s.steps,0);
    const distKm   = group.reduce((a,s)=>a+s.distKm,0);
    const distDisp = kmToDisplay(distKm).toFixed(2);
    const maxKmh   = Math.max(...group.map(s=>s.maxKmh));
    const isWalk   = group.some(s=>s.mode==='walk');
    const label    = histPeriod==='monthly' ? key : histPeriod==='weekly' ? `Week of ${key}` : key;
    const primary  = steps > 0
      ? `${steps.toLocaleString()} <span>steps</span>`
      : `${distDisp} <span>${distLabel()}</span>`;
    const sub = [distDisp+' '+distLabel(), maxKmh>0?`top ${Math.round(toDisplay(maxKmh))} ${unitLabel()}`:null, group.length+' session'+(group.length>1?'s':'')].filter(Boolean).join(' · ');
    return `<div class="hist-card">
      <div class="hist-card-left">
        <div class="hist-date">${label}</div>
        <div class="hist-primary">${primary}</div>
        <div class="hist-sub">${sub}</div>
      </div>
      <div><span class="hist-badge ${isWalk?'walk':'speed'}">${isWalk?'WALK':'SPEED'}</span></div>
    </div>`;
  }).join('');
}

// ── Profile tab ────────────────────────────────────────────
function computeStats() {
  const sessions   = getSessions();
  const today      = todayStr();
  const totalSteps = sessions.reduce((a,s)=>a+s.steps,0);
  const totalDistKm= sessions.reduce((a,s)=>a+s.distKm,0);
  const totalCal   = sessions.reduce((a,s)=>a+(s.cal||0),0);
  const topKmh     = sessions.reduce((a,s)=>Math.max(a,s.maxKmh),0);
  const byDay      = {};
  sessions.forEach(s => { byDay[s.date]=(byDay[s.date]||0)+s.steps; });
  const bestDaySteps = Math.max(...Object.values(byDay),0);
  const activeDays   = new Set(sessions.map(s=>s.date));
  let streak = 0;
  const now = new Date();
  for (let i=0;i<365;i++) {
    const d=new Date(now); d.setDate(now.getDate()-i);
    if (activeDays.has(d.toISOString().slice(0,10))) streak++; else break;
  }
  const todaySessions = sessions.filter(s=>s.date===today);
  const todaySteps    = todaySessions.reduce((a,s)=>a+s.steps,0);
  const todayDistKm   = todaySessions.reduce((a,s)=>a+s.distKm,0);
  const todayCal      = todaySessions.reduce((a,s)=>a+(s.cal||0),0);
  const todayTimeSec  = todaySessions.reduce((a,s)=>a+(s.durationSec||0),0);
  return { sessions, totalSteps, totalDistKm, totalCal, topKmh, bestDaySteps, streak,
           todaySteps, todayDistKm, todayCal, todayTimeSec };
}

function renderProfileTab() {
  const profile = getProfile();
  const st      = computeStats();

  // Profile card
  renderAvatar(profile);
  $('profileName').textContent = displayName || 'Your Name';
  const meta = [
    profile.age    ? `${profile.age} yrs` : null,
    profile.height ? `${profile.height} cm` : null,
    profile.weight ? `${profile.weight} kg` : null,
  ].filter(Boolean).join('  ·  ');
  $('profileMeta').textContent = meta || 'Tap Edit to add info';

  // Today
  $('todaySteps').textContent = st.todaySteps.toLocaleString();
  $('todayDist').textContent  = kmToDisplay(st.todayDistKm).toFixed(2);
  $('todayDistUnit').textContent = distLabel();
  $('todayCal').textContent   = st.todayCal.toLocaleString();
  $('todayTime').textContent  = Math.round(st.todayTimeSec / 60);
  const goalRatio = Math.min(st.todaySteps / getDailyGoal(), 1) * 100;
  $('todayGoalFill').style.width = goalRatio + '%';

  // All-time
  totalStepsEl.textContent    = st.totalSteps.toLocaleString();
  totalDistEl.textContent     = kmToDisplay(st.totalDistKm).toFixed(1);
  totalTopSpeedEl.textContent = Math.round(toDisplay(st.topKmh));
  totalCalEl.textContent      = st.totalCal.toLocaleString();
  totalSessionsEl.textContent = st.sessions.length;
  bestDayStepsEl.textContent  = st.bestDaySteps.toLocaleString();
  streakDaysEl.textContent    = st.streak;

  // Achievements
  renderAchievements(st);

  // Settings
  const goalInput   = $('goalInput');
  const weightInput = $('weightInput');
  if (goalInput)   goalInput.value   = profile.dailyGoal || DEFAULT_DAILY_GOAL;
  if (weightInput) weightInput.value = profile.weight || '';
  applyUnit(); // sync unit buttons + weight label
}

function renderAvatar(profile) {
  const el = $('avatarDisplay');
  if (!el) return;
  if (profile.avatarDataUrl) {
    el.innerHTML = `<img src="${profile.avatarDataUrl}" alt="avatar">`;
  } else {
    const initials = (displayName || '?').slice(0,2).toUpperCase();
    el.textContent = initials;
  }
}

function renderAchievements(st) {
  const grid = $('achievementsGrid');
  if (!grid) return;
  grid.innerHTML = ACHIEVEMENTS.map(a => {
    const unlocked = a.check(st.sessions, st);
    return `<div class="achievement-card ${unlocked?'unlocked':'locked'}">
      <div class="ach-icon">${a.icon}</div>
      <div class="ach-text">
        <div class="ach-name">${a.name}</div>
        <div class="ach-desc">${a.desc}</div>
      </div>
    </div>`;
  }).join('');
}

function openEditProfileModal() {
  const profile = getProfile();
  $('epName').value   = displayName || '';
  $('epAge').value    = profile.age    || '';
  $('epWeight').value = profile.weight || '';
  $('epHeight').value = profile.height || '';
  $('epWeightLabel').textContent = `Weight (${unit==='kmh'?'kg':'lbs'})`;
  $('epHeightLabel').textContent = 'Height (cm)';
  $('editProfileModal').classList.remove('hidden');
  $('epName').focus();
}

function saveEditProfile() {
  const name = $('epName').value.trim();
  if (!name) return;
  displayName = name;
  localStorage.setItem('displayName', displayName);
  Sync.init(userId, displayName);

  const profile = getProfile();
  const age     = parseInt($('epAge').value)    || null;
  const weight  = parseFloat($('epWeight').value) || null;
  const height  = parseFloat($('epHeight').value) || null;
  saveProfile({ ...profile, age, weight, height, dailyGoal: profile.dailyGoal || DEFAULT_DAILY_GOAL });
  $('editProfileModal').classList.add('hidden');
  renderProfileTab();
}

// ── Tab navigation ──────────────────────────────────────────
function switchTab(tabId) {
  document.querySelectorAll('.tab-view').forEach(el=>el.classList.remove('active'));
  document.querySelectorAll('.nav-btn').forEach(el=>el.classList.remove('active'));
  $(tabId).classList.add('active');
  document.querySelector(`[data-tab="${tabId}"]`).classList.add('active');
  if (tabId==='tabCommunity') renderCommunityTab();
  if (tabId==='tabHistory')   renderHistory();
  if (tabId==='tabProfile')   renderProfileTab();
}

// ── Canvas sizing ───────────────────────────────────────────
function resizeCanvas() {
  const dpr = devicePixelRatio;
  canvas.width  = canvas.offsetWidth  * dpr;
  canvas.height = canvas.offsetHeight * dpr;
  ctx.scale(dpr, dpr);
  drawLiveChart();
}

// ── Onboarding ──────────────────────────────────────────────
function showOnboarding() {
  onboardModal.classList.remove('hidden');
  nameInput.focus();
}

function saveDisplayName(name) {
  if (!name.trim()) return;
  displayName = name.trim();
  localStorage.setItem('displayName', displayName);
  Sync.init(userId, displayName);
  onboardModal.classList.add('hidden');
}

// ── Events ──────────────────────────────────────────────────
btnStart.addEventListener('click', () => isRunning ? stopTracking() : startTracking());
btnReset.addEventListener('click', resetSession);

btnKmh.addEventListener('click', () => { unit='kmh'; localStorage.setItem('unit',unit); applyUnit(); });
btnMph.addEventListener('click', () => { unit='mph'; localStorage.setItem('unit',unit); applyUnit(); });

modeSpeedBtn.addEventListener('click', () => { if(isRunning) resetSession(); mode='speed'; applyMode(); });
modeWalkBtn.addEventListener('click',  () => { if(isRunning) resetSession(); mode='walk';  applyMode(); });

document.querySelectorAll('.nav-btn').forEach(btn => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

// History period
document.querySelectorAll('[data-period]').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('[data-period]').forEach(b=>b.classList.remove('active'));
    btn.classList.add('active');
    histPeriod = btn.dataset.period;
    renderHistory();
  });
});

// Community period
document.querySelectorAll('[data-lbperiod]').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('[data-lbperiod]').forEach(b=>b.classList.remove('active'));
    btn.classList.add('active');
    lbPeriod = btn.dataset.lbperiod;
    renderCommunityTab();
  });
});

btnBackGlobal.addEventListener('click', showGlobalView);
$('btnBackGlobal2').addEventListener('click', showGlobalView);

// Onboarding
nameSaveBtn.addEventListener('click', () => saveDisplayName(nameInput.value));
nameInput.addEventListener('keydown', e => { if(e.key==='Enter') saveDisplayName(nameInput.value); });

// Join group modal
btnJoinGroup.addEventListener('click', () => {
  joinCodeInput.value = '';
  joinModal.classList.remove('hidden');
  joinCodeInput.focus();
});
joinCancelBtn.addEventListener('click',  () => joinModal.classList.add('hidden'));
joinConfirmBtn.addEventListener('click', async () => {
  const code = joinCodeInput.value.trim();
  if (!code) return;
  try {
    await Sync.joinGroup(code);
    joinModal.classList.add('hidden');
    await renderMyGroups();
  } catch { alert('Invalid or unknown group code.'); }
});

// Create group modal
btnCreateGroup.addEventListener('click', () => {
  createNameInput.value = '';
  createModal.classList.remove('hidden');
  createNameInput.focus();
});
createCancelBtn.addEventListener('click',  () => createModal.classList.add('hidden'));
createConfirmBtn.addEventListener('click', async () => {
  const name = createNameInput.value.trim();
  if (!name) return;
  const g = await Sync.createGroup(name);
  createModal.classList.add('hidden');
  shareCodeDisp.textContent = g.code;
  shareGroupName.textContent = g.name;
  shareModal.classList.remove('hidden');
  await renderMyGroups();
});
shareCloseBtn.addEventListener('click', () => shareModal.classList.add('hidden'));

btnClearData.addEventListener('click', () => {
  if (confirm('Clear all session history and sync data?')) {
    clearAllData(); renderProfileTab(); renderHistory();
  }
});

// Profile events
$('btnEditProfile').addEventListener('click', openEditProfileModal);
$('epCancelBtn').addEventListener('click', () => $('editProfileModal').classList.add('hidden'));
$('epSaveBtn').addEventListener('click', saveEditProfile);
$('epName').addEventListener('keydown', e => { if(e.key==='Enter') saveEditProfile(); });

// Avatar upload
$('avatarWrap').addEventListener('click', () => $('avatarInput').click());
$('avatarInput').addEventListener('change', e => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = ev => {
    const profile = getProfile();
    saveProfile({ ...profile, avatarDataUrl: ev.target.result });
    renderAvatar(getProfile());
  };
  reader.readAsDataURL(file);
});

// Settings inputs (auto-save on change)
$('goalInput').addEventListener('change', e => {
  const v = parseInt(e.target.value);
  if (v >= 100) { const p=getProfile(); saveProfile({...p, dailyGoal: v}); updateStepRing(); }
});
$('weightInput').addEventListener('change', e => {
  const v = parseFloat(e.target.value);
  if (v > 0) { const p=getProfile(); saveProfile({...p, weight: v}); }
});

// Profile unit buttons (mirror track tab)
$('pfBtnKmh').addEventListener('click', () => { unit='kmh'; localStorage.setItem('unit',unit); applyUnit(); });
$('pfBtnMph').addEventListener('click', () => { unit='mph'; localStorage.setItem('unit',unit); applyUnit(); });

// Help overlay
$('helpBtn').addEventListener('click',   () => $('helpOverlay').classList.remove('hidden'));
$('helpClose').addEventListener('click', () => $('helpOverlay').classList.add('hidden'));
$('helpOverlay').addEventListener('click', e => {
  if (e.target === $('helpOverlay')) $('helpOverlay').classList.add('hidden');
});

const ro = new ResizeObserver(resizeCanvas);
ro.observe(canvas);

// ── Boot ────────────────────────────────────────────────────
gaugeArc.style.strokeDasharray = ARC_LENGTH;
applyUnit();
applyMode();

Sync.init(userId, displayName);

if (!displayName) {
  showOnboarding();
}

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(()=>{});
}

// Generate PWA PNG icons from the SVG at runtime so manifest.json references resolve.
// Runs once; subsequent loads are served from the service worker cache.
(function generateIcons() {
  const sizes = [192, 512];
  const svgSrc = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
    <defs>
      <linearGradient id="b" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#ff6b00"/>
        <stop offset="100%" stop-color="#ffd700"/>
      </linearGradient>
    </defs>
    <rect width="32" height="32" rx="7" fill="#0d0d0d"/>
    <rect width="32" height="32" rx="7" fill="none" stroke="#2a2a2a" stroke-width="1"/>
    <path d="M18 2L8 18h7L11 30L23 14h-7z" fill="url(#b)"/>
  </svg>`;

  const blob = new Blob([svgSrc], { type: 'image/svg+xml' });
  const url  = URL.createObjectURL(blob);
  const img  = new Image();

  img.onload = () => {
    sizes.forEach(size => {
      const c  = document.createElement('canvas');
      c.width  = size; c.height = size;
      const cx = c.getContext('2d');
      cx.drawImage(img, 0, 0, size, size);
      c.toBlob(b => {
        if (!b) return;
        // Register the generated PNG in the service worker cache
        if ('caches' in window) {
          caches.open('speedcheck-v2').then(cache => {
            cache.put(`icon-${size}.png`, new Response(b, { headers: { 'Content-Type': 'image/png' } }));
          });
        }
      }, 'image/png');
    });
    URL.revokeObjectURL(url);
  };
  img.src = url;
}());

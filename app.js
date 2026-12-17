/* Rowing training app: everything runs in the browser and is saved on the phone. */
(function () {
  'use strict';

  // ---------- Storage ----------
  const KEY = 'rowing-app-data-v1';
  // Test modes: 'real' is her data. 'empty' and 'sample' are throwaway copies kept under their own keys,
  // so trying them never touches the real data. Each starts fresh when switched on.
  const MODE_KEY = KEY + '-mode';
  let mode = 'real';
  try { mode = localStorage.getItem(MODE_KEY) || 'real'; } catch (e) { /* no storage */ }
  if (!['real', 'empty', 'sample'].includes(mode)) mode = 'real';
  const storeKey = () => (mode === 'real' ? KEY : KEY + '-' + mode);
  // Starting prep checklist for a new seat race.
  const DEFAULT_CHECKS = ['Race-pace pieces in the boat class', 'Agree the start and race plan with partner', 'Check rigging: height, spread, pitch', 'Watch video of the last outing', 'Easy session the day before', 'Kit, water and food packed', 'Early night'];
  const SESSION_TYPES = ['Water', 'Erg', 'Weights', 'Cross-training', 'Rest', 'Other'];
  // Test pieces: distance tests have a fixed distance, time tests a fixed time.
  const TESTS = [
    { id: '2k', label: '2k', distance: 2000 },
    { id: '500m', label: '500m', distance: 500 },
    { id: '1k', label: '1k', distance: 1000 },
    { id: '5k', label: '5k', distance: 5000 },
    { id: '6k', label: '6k', distance: 6000 },
    { id: '30min', label: '30 min', time: 1800 },
    { id: '60min', label: '60 min', time: 3600 }
  ];
  const testById = (id) => TESTS.find((t) => t.id === id);

  // Boat classes. Seats are numbered from bow (1) to stroke; a cox sits behind stroke.
  const BOATS = [
    { id: '1x', label: 'Single', seats: 1, scull: true, cox: false },
    { id: '2x', label: 'Double', seats: 2, scull: true, cox: false },
    { id: '2-', label: 'Pair', seats: 2, scull: false, cox: false },
    { id: '2+', label: 'Coxed pair', seats: 2, scull: false, cox: true },
    { id: '4x', label: 'Quad', seats: 4, scull: true, cox: false },
    { id: '4x+', label: 'Coxed quad', seats: 4, scull: true, cox: true },
    { id: '4-', label: 'Coxless four', seats: 4, scull: false, cox: false },
    { id: '4+', label: 'Coxed four', seats: 4, scull: false, cox: true },
    { id: '8+', label: 'Eight', seats: 8, scull: false, cox: true }
  ];
  const boatById = (id) => BOATS.find((b) => b.id === id) || BOATS[BOATS.length - 1];
  // Seat keys in order from bow to stern: '1', '2', … 'cox'
  const seatKeys = (b) => [...Array(b.seats)].map((_, i) => String(i + 1)).concat(b.cox ? ['cox'] : []);
  function seatName(b, k) {
    if (k === 'cox') return 'Cox';
    if (b.seats === 1) return 'Sculler';
    if (k === '1') return 'Bow';
    if (Number(k) === b.seats) return 'Stroke';
    return 'Seat ' + k;
  }
  // Standard rig: even seats (and stroke) have their oar on stroke side, odd seats on bow side.
  const sideOf = (b, k) => (b.scull || k === 'cox' ? '' : (Number(k) % 2 === 0 ? 'Stroke side' : 'Bow side'));

  let data; // loaded once the helpers below exist

  function emptyData() {
    return { version: 1, name: '', sessions: [], ergs: [], races: [], seatRaces: [], lastBackup: null, hasSample: false, racesSeeded: true, levelsSeeded: true, curveSeeded: true, seatSeeded: true };
  }

  function load() {
    try {
      const raw = localStorage.getItem(storeKey());
      if (raw) {
        const d = Object.assign(emptyData(), { racesSeeded: false, levelsSeeded: false, curveSeeded: false, seatSeeded: false }, JSON.parse(raw));
        // Phones that already had the app before races existed get sample races too, if they still show sample data.
        if (!d.racesSeeded) { if (d.hasSample) d.races = d.races.concat(sampleRaces()); d.racesSeeded = true; }
        // Sample weeks saved before levels existed get the sample week's levels too.
        if (!d.levelsSeeded) {
          const lv = { '16 km steady (UT2)': ['L4', '18–20'], '4 × 2 km': ['L2', '26–28'], '3 × 10′ r20 / 22 / 24': ['L3', '20–24'], '18 km steady (UT2)': ['L4', '18'], '8 × 500m / 1′ rest': ['L1', '32–36'], '6 × 4′ pieces': ['L2', '28–30'], '2 × 6k UT1': ['L3', '24–28'] };
          d.sessions.forEach((x) => { if (x.sample && !x.level && lv[x.title]) { x.level = lv[x.title][0]; x.rate = lv[x.title][1]; } });
          d.levelsSeeded = true;
        }
        if (!d.curveSeeded) {
          if (d.hasSample && d.ergs.some((x) => x.sample)) {
            const ago = (n) => iso(addDays(today(), -n));
            d.ergs = d.ergs.concat(sampleCurveTests(ago, (daysAgo, name, test, distance, time, rate) => ({ id: uid(), date: ago(daysAgo), name, test, distance, time, rate, notes: '', sample: true, created: daysAgo })));
          }
          d.curveSeeded = true;
        }
        if (!Array.isArray(d.seatRaces)) d.seatRaces = [];
        if (!d.seatSeeded) { if (d.hasSample) d.seatRaces = d.seatRaces.concat(sampleSeatRaces()); d.seatSeeded = true; }
        return d;
      }
    } catch (e) { /* fall through to a fresh start */ }
    const fresh = emptyData();
    if (mode !== 'empty') addSampleData(fresh);
    return fresh;
  }

  function save() {
    try {
      localStorage.setItem(storeKey(), JSON.stringify(data));
    } catch (e) {
      toast('Could not save. Is the phone out of storage?');
    }
  }

  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

  // ---------- Dates ----------
  const pad = (n) => String(n).padStart(2, '0');
  const iso = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const parseISO = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const today = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
  const mondayOf = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); const wd = (x.getDay() + 6) % 7; return addDays(x, -wd); };
  const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const dayName = (d) => DOW[(d.getDay() + 6) % 7];
  const shortDate = (d) => d.getDate() + ' ' + MON[d.getMonth()];
  const longDate = (d) => ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][d.getDay()] + ' ' + d.getDate() + ' ' + ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][d.getMonth()];

  // ---------- Rowing maths ----------
  // Time strings: "7:21.8", "1:02:03", "45.5" -> seconds
  function parseTime(str) {
    if (str == null) return NaN;
    const s = String(str).trim().replace(/[;,]/g, (c) => (c === ',' ? '.' : ':'));
    if (!s) return NaN;
    const parts = s.split(':');
    if (parts.length > 3 || parts.some((p) => p === '' || isNaN(Number(p)))) return NaN;
    return parts.reduce((acc, p) => acc * 60 + Number(p), 0);
  }
  function fmtTime(sec) {
    if (!isFinite(sec)) return '–';
    const tenths = Math.round(sec * 10);
    const h = Math.floor(tenths / 36000);
    const m = Math.floor((tenths % 36000) / 600);
    const s = (tenths % 600) / 10;
    const ss = s.toFixed(1).padStart(4, '0');
    return h ? h + ':' + pad(m) + ':' + ss.split('.')[0] : m + ':' + ss;
  }
  const splitOf = (time, dist) => (time / dist) * 500; // seconds per 500m
  const wattsOf = (time, dist) => 2.8 / Math.pow(time / dist, 3); // watts = 2.80 / (sec per metre)^3
  const fmtDist = (m) => Math.round(m).toLocaleString('en-GB') + ' m';

  // ---------- Helpers ----------
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const $ = (sel, root) => (root || document).querySelector(sel);
  const app = $('#app');
  const sheet = $('#sheet');
  const CHECK_SVG = '<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const WAVE_SVG = '<svg class="wave" viewBox="0 0 390 40" preserveAspectRatio="none" aria-hidden="true"><path d="M0 22 C32 8,65 8,97 22 S162 36,195 22 S260 8,292 22 S357 36,390 22" fill="none" stroke="#3FD0C9" stroke-width="2" opacity="0.55"/><path d="M0 28 C32 18,65 18,97 28 S162 38,195 28 S260 18,292 28 S357 38,390 28" fill="none" stroke="#3FD0C9" stroke-width="1.5" opacity="0.22"/></svg>';

  let toastTimer;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, 2600);
  }

  const sessionsOn = (dateStr) => data.sessions.filter((s) => s.date === dateStr).sort((a, b) => (a.time || '99').localeCompare(b.time || '99'));
  const ergsSorted = () => data.ergs.slice().sort((a, b) => b.date.localeCompare(a.date) || (b.created || 0) - (a.created || 0));

  // Best result for a test: fastest time for distance tests, furthest for time tests.
  function bestFor(testId, list) {
    const t = testById(testId);
    const entries = (list || data.ergs).filter((e) => e.test === testId);
    if (!entries.length) return null;
    return entries.reduce((best, e) => {
      if (!best) return e;
      if (t.time) return e.distance > best.distance ? e : best;
      return e.time < best.time ? e : best;
    }, null);
  }
  const isPB = (e) => e.test && bestFor(e.test) === e;

  // ---------- Training levels ----------
  // From the Michigan "Wolverine Plan": each level is a share of 2k race speed, so split targets move with her 2k PB.
  const LEVELS = [
    { id: 'L1', name: 'Race pace', lo: 0.95, hi: 1.05, rate: '32–36' },
    { id: 'L2', name: 'Threshold', lo: 0.90, hi: 0.95, rate: '26–30' },
    { id: 'L3', name: 'Hard steady', lo: 0.85, hi: 0.90, rate: '24–28' },
    { id: 'L4', name: 'Steady', rate: '16–22' }
  ];
  const levelById = (id) => LEVELS.find((l) => l.id === id);
  const pbSplit = () => { const pb = bestFor('2k'); return pb ? splitOf(pb.time, pb.distance) : null; };
  // Split band [fast, slow] in seconds per 500m, or null when the level has no split target or there's no 2k PB yet.
  function levelBand(id) {
    const l = levelById(id), sp = pbSplit();
    return l && l.lo && sp ? [sp / l.hi, sp / l.lo] : null;
  }
  const fmtSplit = (sec) => { const t = Math.round(sec); return Math.floor(t / 60) + ':' + pad(t % 60); };
  const wattsAt = (split) => Math.round(2.8 / Math.pow(split / 500, 3));
  const bandText = (b) => fmtSplit(b[0]) + '–' + fmtSplit(b[1]);
  const wattText = (b) => wattsAt(b[1]) + '–' + wattsAt(b[0]) + ' W';
  const levelBadge = (id) => (levelById(id) ? '<span class="lv lv-' + id + '">' + id + '</span>' : '');
  // Worked-out target for a session: its rate, plus split and watts for erg sessions at L1–L3.
  function autoTarget(s) {
    if (!levelById(s.level)) return s.rate ? 'r' + s.rate : '';
    const b = s.type === 'Erg' ? levelBand(s.level) : null;
    return [s.rate ? 'r' + s.rate : '', b ? bandText(b) + ' /500m' : '', b ? wattText(b) : ''].filter(Boolean).join(' · ');
  }

  // ---------- Sample data ----------
  function addSampleData(d) {
    const mon = mondayOf(today());
    const day = (n) => iso(addDays(mon, n));
    const s = (n, time, type, title, target, level, rate) => ({ id: uid(), date: day(n), time, type, title, target, level: level || '', rate: rate || '', notes: '', done: false, sample: true });
    const todayIdx = (today().getDay() + 6) % 7;
    const plan = [
      s(0, '07:00', 'Water', '16 km steady', 'Long and loose', 'L4', '18–20'),
      s(0, '18:00', 'Weights', 'Lower body + core', '3 × 8 at 75%'),
      s(1, '07:00', 'Water', '4 × 2 km', 'Crew 2k pace +4s', 'L2', '26–28'),
      s(1, '17:30', 'Erg', '2 × 6k / 5′ rest', '', 'L3', '24–28'),
      s(2, '07:00', 'Water', '18 km steady', 'HR under 150', 'L4', '18'),
      s(3, '17:30', 'Erg', '8 × 500m / 2′ rest', '', 'L1', '32–36'),
      s(4, '', 'Rest', 'Rest day', 'Stretch, sleep, eat well'),
      s(5, '08:00', 'Water', '6 × 4′ pieces', '2′ easy between', 'L2', '28–30'),
      s(6, '09:00', 'Erg', '60′ steady', 'Conversational', 'L4', '18–20')
    ];
    // Sessions before today count as done, so the sample week looks lived-in.
    plan.forEach((p) => { p.done = parseISO(p.date) < addDays(mon, todayIdx); });
    d.sessions = plan;
    const ago = (n) => iso(addDays(today(), -n));
    const e = (daysAgo, name, test, distance, time, rate) => ({ id: uid(), date: ago(daysAgo), name, test, distance, time, rate, notes: '', sample: true, created: daysAgo });
    d.ergs = [
      e(180, '2k test', '2k', 2000, 458.6, 31),
      e(120, '2k test', '2k', 2000, 454.0, 31),
      e(90, '2k test', '2k', 2000, 452.4, 32),
      e(60, '2k test', '2k', 2000, 447.1, 32),
      e(24, '2k test', '2k', 2000, 441.8, 32),
      e(70, '5k test', '5k', 5000, 1182.0, 26),
      e(12, '5k test', '5k', 5000, 1142.0, 24),
      e(40, '30 min test', '30min', 7700, 1800, 22),
      ...sampleCurveTests(ago, e),
      e(8, '30′ steady', '', 7525, 1800, 18),
      e(5, '8 × 500m / 1′ rest', '', 4000, 854.4, 30),
      e(2, '2 × 6k UT1', '', 12000, 2793, 20)
    ];
    d.races = sampleRaces();
    d.seatRaces = sampleSeatRaces();
    d.hasSample = true;
  }

  // Extra sample tests at other lengths, this season and last, so the power curve has something to show.
  function sampleCurveTests(ago, e) {
    return [
      e(18, '500m test', '500m', 500, 98.0, 36), e(32, '1k test', '1k', 1000, 210.0, 33), e(1, '6k test', '6k', 6000, 1398.0, 26), e(39, '60 min test', '60min', 14200, 3600, 20),
      e(200, '500m test', '500m', 500, 100.5, 36), e(190, '1k test', '1k', 1000, 216.0, 32), e(170, '5k test', '5k', 5000, 1180.0, 26), e(160, '6k test', '6k', 6000, 1434.0, 25), e(150, '30 min test', '30min', 7250, 1800, 22), e(140, '60 min test', '60min', 13900, 3600, 20)
    ];
  }

  // Made-up races and crew names, clearly sample data.
  function sampleRaces() {
    const on = (n) => iso(addDays(today(), n));
    const crew8 = { 1: 'Sample A', 2: 'Sample B', 3: 'Sample C', 4: 'Sample D', 5: 'Sample E', 6: 'Sample F', 7: 'Sample G', 8: 'Sample H', cox: 'Sample Cox' };
    const r = (n, name, event, venue, boat, seat, crew, extra) => Object.assign({ id: uid(), date: on(n), name, event, venue, boat, seat, crew: Object.assign({}, crew), distance: 2000, time: '', result: '', notes: '', sample: true }, extra || {});
    const races = [
      r(24, 'Winter Head (sample)', 'Women\'s 8+', 'Sample river', '8+', '6', crew8, { distance: 4500 }),
      r(66, 'Spring Regatta (sample)', 'Women\'s 4-', 'Sample lake', '4-', '3', { 1: 'Sample A', 2: 'Sample C', 4: 'Sample F' }),
      r(150, 'Summer Championships (sample)', 'Women\'s 8+', 'Sample national course', '8+', '6', crew8),
      r(-38, 'Autumn Head (sample)', 'Women\'s 4x', 'Sample river', '4x', '2', { 1: 'Sample B', 3: 'Sample D', 4: 'Sample E' }, { distance: 5000, time: 1212.4, result: '3rd of 14', notes: 'Strong last 1k. Steering round the bend cost a few seconds.' }),
      r(-80, 'Club Sprints (sample)', 'Women\'s 2x', 'Sample lake', '2x', '1', { 2: 'Sample G' }, { distance: 1000, time: 226.9, result: 'Won final', notes: 'Clean start, held the rate at 34.' }),
      r(-130, 'Late Summer Regatta (sample)', 'Women\'s 8+', 'Sample river', '8+', '4', crew8, { time: 425.3, result: '2nd in A final', notes: 'Lost by 1.2s. Need a sharper first 250.' })
    ];
    races.forEach((x) => { delete x.crew[x.seat]; });
    return races;
  }

  function clearSample() {
    data.sessions = data.sessions.filter((s) => !s.sample);
    data.ergs = data.ergs.filter((e) => !e.sample);
    data.races = data.races.filter((x) => !x.sample);
    data.seatRaces = data.seatRaces.filter((x) => !x.sample);
    data.hasSample = false;
    save();
    render();
    toast('Sample data cleared');
  }

  data = load();

  // ---------- Router ----------
  let ergoTest = '2k';
  let weekOffset = 0;

  function route() {
    const h = location.hash || '#/';
    if (h.startsWith('#/week')) return 'week';
    if (h.startsWith('#/ergo')) return 'ergo';
    if (h.startsWith('#/races')) return 'races';
    if (h.startsWith('#/race/')) return 'race';
    if (h.startsWith('#/seat/')) return 'seat';
    if (h.startsWith('#/seat')) return 'seats';
    return 'home';
  }

  function render() {
    const r = route();
    if (r === 'week') app.innerHTML = renderWeek();
    else if (r === 'ergo') app.innerHTML = renderErgo();
    else if (r === 'races') app.innerHTML = renderRaces();
    else if (r === 'race') app.innerHTML = renderRace(decodeURIComponent(location.hash.slice(7)));
    else if (r === 'seats') app.innerHTML = renderSeatList();
    else if (r === 'seat') app.innerHTML = renderSeat(decodeURIComponent(location.hash.slice(7)));
    else app.innerHTML = renderHome();
    if (mode !== 'real') app.insertAdjacentHTML('afterbegin', modeBanner());
    const titles = { week: 'Week', ergo: 'Ergo', races: 'Races', race: 'Race', seats: 'Seat racing', seat: 'Seat race' };
    document.title = titles[r] ? titles[r] + ' · Rowing' : 'Rowing';
  }

  window.addEventListener('hashchange', () => { weekOffset = 0; render(); window.scrollTo(0, 0); });

  const sampleBanner = () => data.hasSample && (data.sessions.some((s) => s.sample) || data.ergs.some((e) => e.sample) || data.races.some((x) => x.sample) || data.seatRaces.some((x) => x.sample))
    ? '<div class="sample-banner"><span>You\'re looking at <b>sample data</b>.</span><button type="button" data-action="clear-sample">Clear it</button></div>'
    : '';
  const samplePill = () => data.hasSample ? '<span class="sample-pill">SAMPLE DATA</span>' : '';

  // ---------- Home ----------
  function renderHome() {
    const t = today();
    const hr = new Date().getHours();
    const greet = (hr < 12 ? 'Morning' : hr < 18 ? 'Afternoon' : 'Evening') + (data.name ? ', ' + esc(data.name) : '');
    const todays = sessionsOn(iso(t));
    const left = todays.filter((s) => !s.done && s.type !== 'Rest').length;
    const sub = todays.length ? (left ? left + ' of ' + todays.length + ' sessions left today' : 'All done today') : 'Nothing planned today';

    return '<header class="hero">' + WAVE_SVG +
      '<div class="topbar"><span class="caps muted">' + esc(longDate(t)) + '</span>' + samplePill() + '</div>' +
      '<h1>' + greet + '</h1><div class="sub">' + sub + '</div></header>' +
      sampleBanner() + nextUpCard() + weekCard() + ergoCard() + raceCard() + seatCard() + backupCard() +
      '<div class="footer-links"><button type="button" data-action="settings">Settings</button></div>';
  }

  function nextUp() {
    const tStr = iso(today());
    return data.sessions
      .filter((s) => !s.done && s.type !== 'Rest' && s.date >= tStr)
      .sort((a, b) => a.date.localeCompare(b.date) || (a.time || '99').localeCompare(b.time || '99'))[0];
  }

  function nextUpCard() {
    const s = nextUp();
    if (!s) {
      return '<section class="card"><div class="caps" style="color:var(--accent)">Next up</div>' +
        '<div class="next-title">Nothing planned</div><div class="muted">Add sessions from the coach\'s plan to see them here.</div>' +
        '<div class="row-btns"><button class="btn btn-primary" type="button" data-action="import-plan">Paste plan</button><button class="btn btn-ghost" type="button" data-action="add-session">Add one</button></div></section>';
    }
    const d = parseISO(s.date);
    const when = s.date === iso(today()) ? 'Today' : (s.date === iso(addDays(today(), 1)) ? 'Tomorrow' : dayName(d) + ' ' + shortDate(d));
    const logBtn = s.type === 'Erg' ? '<button class="btn btn-ghost" type="button" data-action="log-erg-for" data-id="' + s.id + '">Log splits</button>' : '';
    const l = levelById(s.level);
    const b = s.type === 'Erg' ? levelBand(s.level) : null;
    const tiles = b ? '<div class="tiles"><div><div class="stat-label">Rate</div><div class="stat-val">' + esc(s.rate || l.rate) + '</div></div>' +
      '<div><div class="stat-label">Split /500m</div><div class="stat-val">' + bandText(b) + '</div></div>' +
      '<div><div class="stat-label">Watts</div><div class="stat-val">' + wattsAt(b[1]) + '–' + wattsAt(b[0]) + '</div></div></div>' : '';
    const auto = !b && s.rate ? '<div class="muted">Rate ' + esc(s.rate) + '</div>' : '';
    return '<section class="card" aria-label="Next session"><div class="card-head"><div class="caps" style="color:var(--accent)">Next up · ' + esc(s.type) + ' · ' + when + (s.time ? ' ' + esc(s.time) : '') + '</div>' +
      (l ? '<span class="lv lv-' + l.id + ' lv-big">Level ' + l.id.slice(1) + '</span>' : '') + '</div>' +
      '<div class="next-title">' + esc(s.title) + '</div>' + tiles + auto +
      (s.target ? '<div class="muted">' + (l ? '' : 'Target: ') + esc(s.target) + '</div>' : '') +
      '<div class="row-btns"><button class="btn btn-primary" type="button" data-action="toggle-done" data-id="' + s.id + '">' + CHECK_SVG + 'Mark done</button>' + logBtn + '</div></section>';
  }

  function weekCard() {
    const mon = mondayOf(today());
    const days = [...Array(7)].map((_, i) => addDays(mon, i));
    const all = days.flatMap((d) => sessionsOn(iso(d))).filter((s) => s.type !== 'Rest');
    const done = all.filter((s) => s.done).length;
    const tStr = iso(today());
    const strip = days.map((d, i) => {
      const ss = sessionsOn(iso(d)).filter((s) => s.type !== 'Rest');
      const cls = !ss.length ? 'none' : ss.every((s) => s.done) ? 'done' : '';
      return '<div class="d' + (iso(d) === tStr ? ' today' : '') + '">' + DOW[i][0] + '<span class="dot ' + cls + '"></span></div>';
    }).join('');
    return '<a class="card" href="#/week"><div class="card-head"><h2>This week · ' + done + ' of ' + all.length + ' done</h2><span class="more">Full week ›</span></div>' +
      '<div class="strip" aria-hidden="true">' + strip + '</div></a>';
  }

  function ergoCard() {
    const pb = bestFor('2k');
    const last = ergsSorted()[0];
    const spark = sparkline(data.ergs.filter((e) => e.test === '2k'));
    const pbHtml = pb
      ? '<div class="stat-label" style="margin-top:10px">2k best · ' + shortDate(parseISO(pb.date)) + '</div>' +
        '<div style="display:flex;justify-content:space-between;align-items:flex-end;gap:10px"><div><div class="big">' + fmtTime(pb.time) + '</div>' +
        '<div class="muted" style="font-size:14px">' + fmtTime(splitOf(pb.time, pb.distance)) + ' /500m · ' + Math.round(wattsOf(pb.time, pb.distance)) + ' W</div></div>' + spark + '</div>'
      : '<div class="muted" style="margin-top:8px">No 2k test logged yet.</div>';
    const lastHtml = last ? '<div class="muted" style="font-size:14px;margin-top:10px;padding-top:10px;border-top:1px solid var(--line)">Last piece: ' + esc(last.name || 'Piece') + ' · ' + fmtTime(splitOf(last.time, last.distance)) + ' · ' + Math.round(wattsOf(last.time, last.distance)) + ' W</div>' : '';
    return '<a class="card" href="#/ergo"><div class="card-head"><h2>Ergo</h2><span class="more">Ergo log ›</span></div>' + pbHtml + lastHtml + '</a>';
  }

  function sparkline(entries) {
    const pts = entries.slice().sort((a, b) => a.date.localeCompare(b.date));
    if (pts.length < 2) return '';
    const splits = pts.map((e) => splitOf(e.time, e.distance));
    const min = Math.min(...splits), max = Math.max(...splits), span = (max - min) || 1;
    const t0 = parseISO(pts[0].date).getTime(), t1 = parseISO(pts[pts.length - 1].date).getTime(), tspan = (t1 - t0) || 1;
    const xy = pts.map((e, i) => [6 + ((parseISO(e.date).getTime() - t0) / tspan) * 118, 8 + ((splits[i] - min) / span) * 40]);
    const last = xy[xy.length - 1];
    return '<svg width="130" height="56" viewBox="0 0 130 56" role="img" aria-label="2k split trend"><polyline points="' + xy.map((p) => p.join(',')).join(' ') + '" fill="none" stroke="#3FD0C9" stroke-width="2" stroke-linejoin="round"/><circle cx="' + last[0] + '" cy="' + last[1] + '" r="5" fill="#FFC857"/></svg>';
  }

  function backupCard() {
    const lb = data.lastBackup ? new Date(data.lastBackup) : null;
    const days = lb ? Math.floor((Date.now() - lb.getTime()) / 86400000) : null;
    const hasReal = data.sessions.some((s) => !s.sample) || data.ergs.some((e) => !e.sample) || data.races.some((x) => !x.sample);
    const stale = hasReal && (days === null || days >= 14);
    const note = lb ? 'Last backup ' + (days === 0 ? 'today' : days === 1 ? 'yesterday' : days + ' days ago') + '.' : 'No backup yet.';
    return '<section class="card"><div class="card-head"><h2>Your data</h2></div>' +
      '<div class="backup-note">Everything is saved on this phone only. ' + '<span class="' + (stale ? 'warn' : '') + '">' + note + (stale ? ' Time for a fresh one.' : '') + '</span></div>' +
      '<div class="row-btns"><button class="btn btn-ghost btn-small" style="flex:1" type="button" data-action="backup">Back up</button><button class="btn btn-ghost btn-small" style="flex:1" type="button" data-action="restore">Restore</button></div></section>';
  }

  // ---------- Week ----------
  function renderWeek() {
    const mon = addDays(mondayOf(today()), weekOffset * 7);
    const sun = addDays(mon, 6);
    const tStr = iso(today());
    const days = [...Array(7)].map((_, i) => addDays(mon, i));
    const all = days.flatMap((d) => sessionsOn(iso(d))).filter((s) => s.type !== 'Rest');
    const done = all.filter((s) => s.done).length;
    const title = weekOffset === 0 ? 'This week' : weekOffset === 1 ? 'Next week' : weekOffset === -1 ? 'Last week' : 'Week of ' + shortDate(mon);

    const list = days.map((d) => {
      const ds = iso(d);
      const ss = sessionsOn(ds);
      const isToday = ds === tStr;
      const real = ss.filter((s) => s.type !== 'Rest');
      const buoy = isToday ? 'today' : (real.length && real.every((s) => s.done) ? 'done' : '');
      const items = ss.length ? ss.map((s) =>
        '<div class="session' + (s.done ? ' is-done' : '') + '">' +
          '<button class="info" type="button" data-action="edit-session" data-id="' + s.id + '"><div class="t"><span class="type">' + esc(s.type) + '</span>' + levelBadge(s.level) + esc(s.title) + '</div>' +
          '<div class="m">' + [s.time, autoTarget(s), s.target].filter(Boolean).map(esc).join(' · ') + '</div></button>' +
          (s.type === 'Rest' ? '' : '<button class="check' + (s.done ? ' on' : '') + '" type="button" data-action="toggle-done" data-id="' + s.id + '" aria-pressed="' + !!s.done + '" aria-label="Done: ' + esc(s.title) + '">' + CHECK_SVG + '</button>') +
        '</div>').join('') : '<div class="empty-day">Nothing planned</div>';
      return '<div class="day"><div class="rope" aria-hidden="true"><span class="b ' + buoy + '"></span><span class="l"></span></div>' +
        '<div class="day-body"><div class="day-label' + (isToday ? ' today' : '') + '">' + DOW[(d.getDay() + 6) % 7] + ' ' + d.getDate() + (isToday ? ' · Today' : '') + '</div>' + items +
        '<button class="add-link" type="button" data-action="add-session" data-date="' + ds + '">+ Add</button></div></div>';
    }).join('');

    return '<header class="hero">' + WAVE_SVG +
      '<div class="topbar"><a class="back" href="#/">‹ HOME</a>' + samplePill() + '</div>' +
      '<h1>' + title + '</h1><div class="sub">' + shortDate(mon) + ' – ' + shortDate(sun) + ' · ' + done + ' of ' + all.length + ' done</div>' +
      '<div class="week-nav"><button class="icon-btn" type="button" data-action="week-prev" aria-label="Previous week">‹</button>' +
      (weekOffset ? '<button class="add-link" type="button" data-action="week-now">Back to this week</button>' : '<span></span>') +
      '<button class="icon-btn" type="button" data-action="week-next" aria-label="Next week">›</button></div></header>' +
      '<div class="row-btns"><button class="btn btn-ghost btn-small" style="flex:1" type="button" data-action="import-plan">Paste coach\'s plan</button></div>' +
      levelsCard() + '<div style="margin-top:18px">' + list + '</div>' + mixCard(all);
  }

  // The four levels with today's targets from her 2k PB.
  function levelsCard() {
    const sp = pbSplit();
    const cells = LEVELS.map((l) => {
      const b = levelBand(l.id);
      return '<div class="lvl"><div>' + levelBadge(l.id) + '</div><div class="lvl-n">' + l.name + '</div>' +
        '<div class="lvl-s">' + (b ? bandText(b) : 'r' + l.rate) + '</div><div class="lvl-n">' + (b ? wattText(b) : (l.lo ? 'needs a 2k' : 'by feel')) + '</div></div>';
    }).join('');
    const note = sp ? 'Erg targets come from your 2k PB (' + fmtTime(sp) + ' /500m) and update when you set a new one.' : 'Log a 2k test to get split targets for each level.';
    return '<section class="card" aria-label="Training levels"><div class="levels">' + cells + '</div><div class="hint" style="margin-top:8px">' + note + '</div></section>';
  }

  // How the week splits across levels, by number of sessions.
  function mixCard(all) {
    const withLevel = all.filter((s) => levelById(s.level));
    if (!withLevel.length) return '';
    const counts = LEVELS.slice().reverse().map((l) => ({ l, n: withLevel.filter((s) => s.level === l.id).length })).filter((x) => x.n);
    const bar = counts.map((x) => '<span class="lv-' + x.l.id + '" style="width:' + (x.n / withLevel.length * 100).toFixed(1) + '%"></span>').join('');
    const key = counts.map((x) => x.l.id + ' × ' + x.n).join(' · ');
    return '<section class="card"><div class="card-head"><h2>This week\'s mix</h2><span class="muted" style="font-size:13px">by sessions</span></div>' +
      '<div class="mix" aria-hidden="true">' + bar + '</div><div class="hint" style="margin-top:6px">' + key + '</div></section>';
  }

  // ---------- Ergo ----------
  function renderErgo() {
    const testsWithData = TESTS.filter((t) => data.ergs.some((e) => e.test === t.id));
    if (!testsWithData.find((t) => t.id === ergoTest) && testsWithData.length) ergoTest = testsWithData[0].id;
    const chips = testsWithData.map((t) => '<button class="chip' + (t.id === ergoTest ? ' on' : '') + '" type="button" data-action="pick-test" data-test="' + t.id + '" aria-pressed="' + (t.id === ergoTest) + '">' + esc(t.label) + '</button>').join('');
    const t = testById(ergoTest);
    const pb = testsWithData.length ? bestFor(ergoTest) : null;

    let pbCard = '';
    if (pb) {
      const main = t.time ? fmtDist(pb.distance) : fmtTime(pb.time);
      pbCard = '<section class="card"><div class="caps" style="color:var(--accent)">' + esc(t.label) + ' best · ' + shortDate(parseISO(pb.date)) + '</div>' +
        '<div class="huge" style="margin-top:4px">' + main + '</div>' +
        '<div class="stats"><div><div class="stat-label">/500m</div><div class="stat-val">' + fmtTime(splitOf(pb.time, pb.distance)) + '</div></div>' +
        '<div><div class="stat-label">Watts</div><div class="stat-val">' + Math.round(wattsOf(pb.time, pb.distance)) + '</div></div>' +
        '<div><div class="stat-label">Rate</div><div class="stat-val">' + (pb.rate || '–') + '</div></div></div></section>' +
        lanesCard(t, pb) + chartCard(t);
    }

    const pieces = ergsSorted();
    const rows = pieces.length ? pieces.map((e) =>
      '<button class="piece" type="button" data-action="edit-erg" data-id="' + e.id + '"><div><div class="t">' + esc(e.name || (testById(e.test) || {}).label || 'Piece') + (isPB(e) ? '<span class="pb-badge">PB</span>' : '') + '</div>' +
      '<div class="m">' + dayName(parseISO(e.date)) + ' ' + shortDate(parseISO(e.date)) + ' · ' + fmtDist(e.distance) + ' · ' + fmtTime(e.time) + '</div></div>' +
      '<div class="n">' + fmtTime(splitOf(e.time, e.distance)) + '</div><div class="n">' + Math.round(wattsOf(e.time, e.distance)) + '</div><div class="n muted">' + (e.rate || '–') + '</div></button>').join('')
      : '<p class="muted">No pieces logged yet. Tap Log to add one.</p>';

    return '<header class="hero">' + WAVE_SVG +
      '<div class="topbar"><a class="back" href="#/">‹ HOME</a>' + samplePill() + '</div>' +
      '<h1>Ergo</h1><div class="sub">Splits per 500m, power in watts</div></header>' +
      (chips ? '<div class="chips" role="group" aria-label="Test piece">' + chips + '</div>' : '') +
      pbCard + powerCurveCard() +
      '<section class="card"><div class="card-head"><h2>All pieces</h2></div>' +
      '<div class="table-head"><span>Piece</span><span>/500m</span><span>W</span><span>SR</span></div>' + rows + '</section>';
  }

  // ---------- Power curve ----------
  // For each test length, her best average watts. One line per season (rowing season starts 1 September),
  // so the gap between the lines shows how much fitter she is. Built from the tests she already logs.
  function seasonStart(d) { const y = d.getMonth() >= 8 ? d.getFullYear() : d.getFullYear() - 1; return new Date(y, 8, 1); }
  function powerCurveCard() {
    const thisStart = seasonStart(today()), lastStart = new Date(thisStart.getFullYear() - 1, 8, 1);
    const inRange = (e, a, b) => { const d = parseISO(e.date); return d >= a && (!b || d < b); };
    const bestW = (list) => (list.length ? list.reduce((b, e) => (wattsOf(e.time, e.distance) > wattsOf(b.time, b.distance) ? e : b)) : null);
    const order = ['500m', '1k', '2k', '5k', '6k', '30min', '60min'];
    const rows = order.map(testById).map((t) => {
      const all = data.ergs.filter((e) => e.test === t.id);
      const now = bestW(all.filter((e) => inRange(e, thisStart)));
      const last = bestW(all.filter((e) => inRange(e, lastStart, thisStart)));
      const ever = bestW(all);
      return { t, now, last, ever };
    }).filter((r) => r.ever);
    if (rows.length < 2) {
      return '<section class="card"><div class="card-head"><h2>Power curve</h2></div><p class="muted" style="margin:8px 0 0">Log tests at two or more lengths (say a 2k and a 6k) and this shows her best watts for each, season by season.</p></section>';
    }
    const W = 340, H = 220, L = 34, R = 10, T = 14, B = 26;
    const vals = rows.flatMap((r) => [r.now, r.last, r.ever].filter(Boolean).map((e) => wattsOf(e.time, e.distance)));
    const lo = Math.floor((Math.min(...vals) - 15) / 50) * 50, hi = Math.ceil((Math.max(...vals) + 15) / 50) * 50;
    const x = (i) => L + 12 + (rows.length === 1 ? 0 : i * (W - L - R - 24) / (rows.length - 1));
    const y = (w) => T + (hi - w) / (hi - lo) * (H - T - B);
    const pts = (k) => rows.map((r, i) => (r[k] ? [x(i), y(wattsOf(r[k].time, r[k].distance))] : null));
    const path = (p) => { let d = '', pen = false; p.forEach((q) => { if (!q) { pen = false; return; } d += (pen ? 'L' : 'M') + q[0].toFixed(1) + ' ' + q[1].toFixed(1) + ' '; pen = true; }); return d.trim(); };
    const nowP = pts('now'), lastP = pts('last'), everP = pts('ever');
    let grid = '';
    for (let w = lo; w <= hi; w += 50) grid += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(w).toFixed(1) + '" y2="' + y(w).toFixed(1) + '" stroke="#1E3653"/><text x="' + (L - 6) + '" y="' + (y(w) + 4).toFixed(1) + '" text-anchor="end">' + w + '</text>';
    const labels = rows.map((r, i) => '<text x="' + x(i).toFixed(1) + '" y="' + (H - 6) + '" text-anchor="middle">' + esc(r.t.label.replace(' min', '′')) + '</text>').join('');
    const dots = everP.map((q, i) => (q ? '<circle cx="' + q[0].toFixed(1) + '" cy="' + q[1].toFixed(1) + '" r="5" fill="#FFC857" stroke="#12233A" stroke-width="2"><title>' + esc(rows[i].t.label) + ' PB: ' + Math.round(wattsOf(rows[i].ever.time, rows[i].ever.distance)) + ' W</title></circle>' : '')).join('');
    const hasLast = lastP.some(Boolean), hasNow = nowP.some(Boolean);
    const desc = rows.map((r) => r.t.label + ' ' + Math.round(wattsOf(r.ever.time, r.ever.distance)) + ' W').join(', ');
    const svg = '<svg class="chart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Power curve, best watts by test length: ' + esc(desc) + '">' + grid +
      (hasLast ? '<path d="' + path(lastP) + '" fill="none" stroke="#8FA6BF" stroke-width="2" stroke-dasharray="5 5"/>' : '') +
      (hasNow ? '<path d="' + path(nowP) + '" fill="none" stroke="#3FD0C9" stroke-width="3" stroke-linejoin="round"/>' : '') + dots + labels + '</svg>';
    const key = '<div class="pc-key">' + (hasNow ? '<span><i class="k-now"></i>This season</span>' : '') + (hasLast ? '<span><i class="k-last"></i>Last season</span>' : '') + '<span><i class="k-pb"></i>Personal best</span></div>';
    const table = '<div class="pc-head"><span>Piece</span><span>Best /500m</span><span>W</span><span>vs last</span></div>' + rows.map((r) => {
      const e = r.now || r.ever, w = wattsOf(e.time, e.distance);
      const diff = r.now && r.last ? Math.round(w - wattsOf(r.last.time, r.last.distance)) : null;
      return '<div class="pc-row"><span class="pc-l">' + esc(r.t.label) + '</span><span>' + fmtTime(splitOf(e.time, e.distance)) + ' <span class="muted" style="font-size:12px">' + shortDate(parseISO(e.date)) + (r.now ? '' : ' (older)') + '</span></span>' +
        '<span class="n">' + Math.round(w) + '</span><span class="n ' + (diff > 0 ? 'up' : diff < 0 ? 'down' : 'muted') + '">' + (diff === null ? '–' : (diff > 0 ? '+' : '') + diff + ' W') + '</span></div>';
    }).join('');
    return '<section class="card"><div class="card-head"><h2>Power curve</h2></div>' +
      '<div class="hint" style="margin-top:4px;font-size:13px">Her best average watts for each length of test. Short pieces sit high, long ones lower. When the line moves up, she\'s fitter.</div>' +
      svg + key + table + '</section>';
  }

  // Each attempt at a test drawn as a boat in a lane, positioned by how far behind the best it would finish.
  function lanesCard(t, pb) {
    const entries = data.ergs.filter((e) => e.test === t.id).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 6);
    if (entries.length < 2) return '';
    const gaps = entries.map((e) => t.time ? (pb.distance - e.distance) : (e.time - pb.time)); // metres or seconds behind
    const maxGap = Math.max(...gaps) || 1;
    const unit = t.time ? 'm' : 's';
    const lanes = entries.map((e, i) => {
      const g = gaps[i];
      const pos = 92 - (g / maxGap) * 50; // % from left where the boat's nose sits (finish line at 92%)
      const label = MON[parseISO(e.date).getMonth()].toUpperCase() + '  ' + (t.time ? fmtDist(e.distance) : fmtTime(e.time));
      const gapTxt = g === 0 ? 'BEST' : '−' + (unit === 's' ? g.toFixed(1) : Math.round(g)) + unit;
      const gapStyle = g === 0 ? 'color:var(--accent);right:calc(8% + 36px)' : (pos < 70 ? 'left:calc(' + pos + '% + 6px)' : 'right:calc(' + (100 - pos) + '% + 36px)');
      return '<div class="lane"><span class="lbl">' + label + '</span>' +
        '<span class="boat' + (g === 0 ? ' best' : '') + '" style="left:calc(' + pos + '% - 30px)"></span>' +
        '<span class="gap" style="' + gapStyle + '">' + gapTxt + '</span></div>';
    }).join('');
    return '<section class="card"><div class="card-head"><h2>Race your past self</h2><span class="muted" style="font-size:13px">latest ' + entries.length + ' ' + esc(t.label) + 's</span></div>' +
      '<div class="lanes"><span class="finish" style="left:92%" aria-hidden="true"></span>' + lanes + '</div></section>';
  }

  function chartCard(t) {
    const pts = data.ergs.filter((e) => e.test === t.id).sort((a, b) => a.date.localeCompare(b.date));
    if (pts.length < 2) return '';
    const W = 340, H = 160, L = 40, R = 12, T = 18, B = 24;
    const splits = pts.map((e) => splitOf(e.time, e.distance));
    let lo = Math.floor(Math.min(...splits)) - 1, hi = Math.ceil(Math.max(...splits)) + 1;
    const t0 = parseISO(pts[0].date).getTime(), t1 = parseISO(pts[pts.length - 1].date).getTime(), ts = (t1 - t0) || 1;
    const x = (e) => L + ((parseISO(e.date).getTime() - t0) / ts) * (W - L - R);
    const y = (s) => T + ((s - lo) / (hi - lo)) * (H - T - B); // faster split = higher up
    const best = Math.min(...splits);
    const grid = [lo, (lo + hi) / 2, hi].map((v) => '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v) + '" y2="' + y(v) + '" stroke="#1E3653"/><text x="0" y="' + (y(v) + 4) + '">' + fmtTime(v).replace(/\.0$/, '') + '</text>').join('');
    const firstLbl = shortDate(parseISO(pts[0].date)), lastLbl = shortDate(parseISO(pts[pts.length - 1].date));
    const line = pts.map((e, i) => x(e) + ',' + y(splits[i])).join(' ');
    const dots = pts.map((e, i) => '<circle cx="' + x(e) + '" cy="' + y(splits[i]) + '" r="' + (splits[i] === best ? 6 : 4) + '" fill="' + (splits[i] === best ? '#FFC857' : '#3FD0C9') + '" stroke="#12233A" stroke-width="2"><title>' + shortDate(parseISO(e.date)) + ': ' + fmtTime(splits[i]) + ' /500m</title></circle>').join('');
    const desc = pts.map((e, i) => shortDate(parseISO(e.date)) + ' ' + fmtTime(splits[i])).join(', ');
    return '<section class="card"><div class="card-head"><h2>' + esc(t.label) + ' split over time</h2></div>' +
      '<svg class="chart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(t.label) + ' average split per 500m: ' + esc(desc) + '">' + grid +
      '<polyline points="' + line + '" fill="none" stroke="#3FD0C9" stroke-width="2" stroke-linejoin="round"/>' + dots +
      '<text x="' + L + '" y="' + (H - 4) + '">' + firstLbl + '</text><text x="' + (W - R) + '" y="' + (H - 4) + '" text-anchor="end">' + lastLbl + '</text></svg>' +
      '<div class="hint">Average split per 500m. Higher on the chart is faster.</div></section>';
  }

  // ---------- Races ----------
  const daysUntil = (dateStr) => Math.round((parseISO(dateStr).getTime() - today().getTime()) / 86400000);
  const upcomingRaces = () => data.races.filter((x) => daysUntil(x.date) >= 0).sort((a, b) => a.date.localeCompare(b.date));
  const pastRaces = () => data.races.filter((x) => daysUntil(x.date) < 0).sort((a, b) => b.date.localeCompare(a.date));
  const raceDate = (x) => { const d = parseISO(x.date); return dayName(d) + ' ' + shortDate(d) + (d.getFullYear() !== today().getFullYear() ? ' ' + d.getFullYear() : ''); };
  const seatLine = (x) => { const b = boatById(x.boat); return b.id + ' · ' + seatName(b, x.seat); };
  const meName = () => (data.name ? data.name : 'You');

  // Big number + unit for a countdown: "24 days", "Tomorrow", "Race day".
  function countdown(x) {
    const n = daysUntil(x.date);
    if (n === 0) return { num: 'Today', unit: 'race day' };
    if (n === 1) return { num: '1', unit: 'day to go' };
    if (n < 70) return { num: String(n), unit: 'days to go' };
    return { num: String(Math.floor(n / 7)), unit: 'weeks to go' };
  }

  // Small side-on boat for lists: stern on the left, bow on the right, her seat lit up.
  function miniBoat(x) {
    const b = boatById(x.boat);
    const keys = seatKeys(b).slice().reverse(); // cox, stroke … bow
    const gap = 9, w = keys.length * gap + 18;
    const dots = keys.map((k, i) => '<circle cx="' + (10 + i * gap) + '" cy="7" r="' + (k === 'cox' ? 2.4 : 3) + '" fill="' + (k === x.seat ? '#3FD0C9' : (k === 'cox' ? '#8FA6BF' : '#4D6A8C')) + '"/>').join('');
    return '<svg class="mini-boat" width="' + w + '" height="14" viewBox="0 0 ' + w + ' 14" aria-hidden="true"><path d="M2 7 Q4 2 12 2 L' + (w - 12) + ' 2 Q' + (w - 3) + ' 4 ' + w + ' 7 Q' + (w - 3) + ' 10 ' + (w - 12) + ' 12 L12 12 Q4 12 2 7Z" fill="#0F1D31" stroke="#2A4566"/>' + dots + '</svg>';
  }

  // Top-down crew picture: bow at the top, stern (and cox) at the bottom, names beside each seat.
  function crewDiagram(x) {
    const b = boatById(x.boat);
    const keys = seatKeys(b);
    const rowH = 38, top = 34, cx = 92, W = 340;
    const H = top + keys.length * rowH + 30;
    const hullTop = top - 22, hullBot = top + keys.length * rowH + 4;
    const hull = '<path d="M' + cx + ' ' + hullTop + ' C' + (cx + 13) + ' ' + (hullTop + 40) + ' ' + (cx + 15) + ' ' + (hullBot - 40) + ' ' + (cx + 10) + ' ' + hullBot + ' L' + (cx - 10) + ' ' + hullBot + ' C' + (cx - 15) + ' ' + (hullBot - 40) + ' ' + (cx - 13) + ' ' + (hullTop + 40) + ' ' + cx + ' ' + hullTop + 'Z" fill="#0F1D31" stroke="#2A4566" stroke-width="1.5"/>';
    const rows = keys.map((k, i) => {
      const y = top + i * rowH + rowH / 2 - 6;
      const mine = k === x.seat;
      const fill = mine ? '#3FD0C9' : '#4D6A8C';
      let oars = '';
      if (k !== 'cox') {
        const oar = (dir) => '<line x1="' + cx + '" y1="' + y + '" x2="' + (cx + dir * 66) + '" y2="' + (y + 6) + '" stroke="' + (mine ? '#3FD0C9' : '#2A4566') + '" stroke-width="2"/>' +
          '<rect x="' + (dir > 0 ? cx + 58 : cx - 74) + '" y="' + (y + 2) + '" width="16" height="8" rx="3" fill="' + (mine ? '#3FD0C9' : '#4D6A8C') + '"/>';
        // Stroke side is the rower's right; she faces the stern (down the screen), so that's the left of the picture.
        oars = b.scull ? oar(-1) + oar(1) : oar(Number(k) % 2 === 0 ? -1 : 1);
      }
      const seat = k === 'cox'
        ? '<rect x="' + (cx - 7) + '" y="' + (y - 7) + '" width="14" height="14" rx="4" fill="' + (mine ? '#3FD0C9' : '#8FA6BF') + '"/>'
        : '<circle cx="' + cx + '" cy="' + y + '" r="10" fill="' + fill + '" stroke="#12233A" stroke-width="2"/><text x="' + cx + '" y="' + (y + 4) + '" text-anchor="middle" class="seat-no' + (mine ? ' mine' : '') + '">' + k + '</text>';
      const who = mine ? meName() : (x.crew && x.crew[k]) || '';
      const side = sideOf(b, k);
      const label = '<text x="186" y="' + (y - 1) + '" class="crew-name' + (mine ? ' mine' : '') + (who ? '' : ' empty') + '">' + esc(who || '—') + '</text>' +
        '<text x="186" y="' + (y + 13) + '" class="crew-seat">' + esc(seatName(b, k).toUpperCase() + (side ? ' · ' + side.toUpperCase() : '')) + '</text>';
      return oars + seat + label;
    }).join('');
    const desc = keys.map((k) => seatName(b, k) + ': ' + (k === x.seat ? meName() : (x.crew && x.crew[k]) || 'not set')).join(', ');
    return '<svg class="crew-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(b.label + ' crew. ' + desc) + '">' +
      '<text x="' + cx + '" y="10" text-anchor="middle" class="end-lbl">BOW</text>' + hull + rows +
      '<text x="' + cx + '" y="' + (H - 4) + '" text-anchor="middle" class="end-lbl">STERN</text></svg>';
  }

  function raceCard() {
    const x = upcomingRaces()[0];
    if (!x) {
      return '<a class="card" href="#/races"><div class="card-head"><h2>Races</h2><span class="more">All races ›</span></div>' +
        '<div class="muted" style="margin-top:8px">No races coming up. Tap Log to add one.</div></a>';
    }
    const c = countdown(x);
    return '<a class="card" href="#/race/' + encodeURIComponent(x.id) + '"><div class="card-head"><h2>Next race</h2><span class="more">' + raceDate(x) + ' ›</span></div>' +
      '<div class="race-next"><div class="cd"><div class="cd-num">' + c.num + '</div><div class="cd-unit">' + c.unit + '</div></div>' +
      '<div style="min-width:0"><div class="next-title" style="margin:0">' + esc(x.name) + '</div>' +
      '<div class="muted" style="font-size:14px">' + esc([x.event, x.venue].filter(Boolean).join(' · ')) + '</div>' +
      '<div class="boat-line">' + miniBoat(x) + '<span>' + esc(seatLine(x)) + '</span></div></div></div></a>';
  }

  function renderRaces() {
    const up = upcomingRaces(), past = pastRaces();
    const upHtml = up.length ? up.map((x) => {
      const c = countdown(x);
      return '<a class="race-row" href="#/race/' + encodeURIComponent(x.id) + '"><div class="cd small"><div class="cd-num">' + c.num + '</div><div class="cd-unit">' + c.unit.replace(' to go', '') + '</div></div>' +
        '<div style="min-width:0;flex:1"><div class="t">' + esc(x.name) + '</div><div class="m">' + raceDate(x) + (x.venue ? ' · ' + esc(x.venue) : '') + '</div>' +
        '<div class="boat-line">' + miniBoat(x) + '<span>' + esc(seatLine(x)) + '</span></div></div></a>';
    }).join('') : '<p class="muted">No races coming up. Tap Log to add one.</p>';
    const pastHtml = past.length ? past.map((x) =>
      '<a class="race-row" href="#/race/' + encodeURIComponent(x.id) + '"><div style="min-width:0;flex:1"><div class="t">' + esc(x.name) + '</div>' +
      '<div class="m">' + raceDate(x) + ' · ' + esc(seatLine(x)) + '</div>' +
      (x.result ? '<div class="result-tag">' + esc(x.result) + '</div>' : '<div class="m" style="color:var(--flag)">Add result</div>') + '</div>' +
      '<div class="race-time">' + (x.time ? fmtTime(x.time) : '–') + (x.time && x.distance ? '<div class="m">' + fmtTime(splitOf(x.time, x.distance)) + ' /500m</div>' : '') + '</div></a>').join('')
      : '<p class="muted">No results yet.</p>';
    return '<header class="hero">' + WAVE_SVG +
      '<div class="topbar"><a class="back" href="#/">‹ HOME</a>' + samplePill() + '</div>' +
      '<h1>Races</h1><div class="sub">' + up.length + ' coming up · ' + past.length + ' raced</div></header>' +
      '<section class="card"><div class="card-head"><h2>Coming up</h2><button class="add-link" type="button" data-action="add-race">+ Add race</button></div>' + upHtml + '</section>' +
      '<section class="card"><div class="card-head"><h2>Results</h2></div>' + pastHtml + '</section>';
  }

  function renderRace(id) {
    const x = data.races.find((r) => r.id === id);
    if (!x) return '<header class="hero"><div class="topbar"><a class="back" href="#/races">‹ RACES</a></div><h1>Not found</h1><div class="sub">This race may have been deleted.</div></header>';
    const b = boatById(x.boat);
    const n = daysUntil(x.date);
    let top;
    if (n >= 0 && !x.time) {
      const c = countdown(x);
      top = '<section class="card"><div class="race-next"><div class="cd"><div class="cd-num">' + c.num + '</div><div class="cd-unit">' + c.unit + '</div></div>' +
        '<div><div class="stat-label">Race day</div><div class="stat-val">' + esc(longDate(parseISO(x.date))) + '</div>' +
        (x.distance ? '<div class="muted" style="font-size:14px">' + fmtDist(x.distance) + '</div>' : '') + '</div></div></section>';
    } else {
      const has = x.time || x.result;
      top = '<section class="card"><div class="caps" style="color:var(--accent)">Result</div>' +
        (has ? (x.result ? '<div class="next-title">' + esc(x.result) + '</div>' : '') +
          (x.time ? '<div class="stats"><div><div class="stat-label">Time</div><div class="stat-val">' + fmtTime(x.time) + '</div></div>' +
            (x.distance ? '<div><div class="stat-label">/500m</div><div class="stat-val">' + fmtTime(splitOf(x.time, x.distance)) + '</div></div>' +
            '<div><div class="stat-label">Distance</div><div class="stat-val">' + fmtDist(x.distance) + '</div></div>' : '') + '</div>' : '')
          : '<div class="muted" style="margin-top:6px">No result yet.</div><div class="row-btns"><button class="btn btn-primary" type="button" data-action="edit-race" data-id="' + x.id + '">Add result</button></div>') +
        '</section>';
    }
    return '<header class="hero">' + WAVE_SVG +
      '<div class="topbar"><a class="back" href="#/races">‹ RACES</a>' + (x.sample ? samplePill() : '') + '</div>' +
      '<h1>' + esc(x.name) + '</h1><div class="sub">' + esc([raceDate(x), x.venue].filter(Boolean).join(' · ')) + '</div></header>' +
      top +
      '<section class="card"><div class="card-head"><h2>Crew · ' + esc(b.id + ' ' + b.label) + '</h2></div>' +
      (x.event ? '<div class="muted" style="font-size:14px;margin-top:4px">' + esc(x.event) + '</div>' : '') +
      crewDiagram(x) + '</section>' +
      (x.notes ? '<section class="card"><div class="card-head"><h2>Notes</h2></div><p style="margin:8px 0 0;white-space:pre-wrap">' + esc(x.notes) + '</p></section>' : '') +
      '<div class="row-btns"><button class="btn btn-ghost" type="button" data-action="edit-race" data-id="' + x.id + '">Edit race</button></div>';
  }

  // ---------- Seat racing ----------
  // A seat race: crews race a piece, two rowers swap boats, and they race again. Her "swing" over the rower she
  // swapped with is the margins added up: positive means she moved the boat more.
  const seatSorted = () => data.seatRaces.slice().sort((a, b) => a.date.localeCompare(b.date));
  const upcomingSeat = () => seatSorted().filter((x) => daysUntil(x.date) >= 0);
  const pastSeat = () => seatSorted().filter((x) => daysUntil(x.date) < 0).reverse();
  const pieceMargin = (p) => (p.myTime && p.oppTime ? p.oppTime - p.myTime : null);
  function netMargin(x) {
    const m = x.pieces.map(pieceMargin).filter((v) => v !== null);
    return m.length ? m.reduce((a, b) => a + b, 0) : null;
  }
  const fmtMargin = (m) => (m > 0 ? '+' : m < 0 ? '−' : '') + Math.abs(m).toFixed(1) + ' s';
  const seatTitle = (x) => [x.boat ? boatById(x.boat).id + ' seat race' : 'Seat race', x.format].filter(Boolean).join(' · ');

  function sampleSeatRaces() {
    const on = (n) => iso(addDays(today(), n));
    const ck = (texts, doneCount) => texts.map((t, i) => ({ id: uid(), text: t, done: i < doneCount }));
    return [
      { id: uid(), date: on(30), boat: '2-', format: '2 × 1500m', stakes: 'Two seats in the first 8+', goals: ['Hold 1:52 /500m on the water', 'Rate 32–34 to the line', 'Net margin +1.5 s'], checks: ck(DEFAULT_CHECKS, 3), pieces: [], notes: '', sample: true },
      { id: uid(), date: on(-26), boat: '2-', format: '2 × 1500m', stakes: 'Seat in the second 8+', goals: ['Strong first 250', 'Stay long at the finish'], checks: ck(DEFAULT_CHECKS, 7),
        pieces: [{ myCrew: 'Me + Sample B', oppCrew: 'Sample C + D', myTime: 341.2, oppTime: 343.0 }, { myCrew: 'Me + Sample D', oppCrew: 'Sample C + B', myTime: 342.4, oppTime: 343.0 }],
        notes: 'Swapped boats with Sample C after piece 1.', sample: true }
    ];
  }

  function seatCard() {
    const x = upcomingSeat()[0];
    if (!x) {
      const last = pastSeat()[0], m = last ? netMargin(last) : null;
      return '<a class="card" href="#/seat"><div class="card-head"><h2>Seat racing</h2><span class="more">Open ›</span></div>' +
        '<div class="muted" style="font-size:14px;margin-top:6px">' + (last ? 'Last: ' + esc(shortDate(parseISO(last.date))) + (m !== null ? ' · net ' + fmtMargin(m) : '') : 'Plan a seat race: prep checklist, goals and results.') + '</div></a>';
    }
    const c = countdown(x), done = x.checks.filter((k) => k.done).length;
    return '<a class="card" href="#/seat/' + encodeURIComponent(x.id) + '"><div class="card-head"><h2>Next seat race</h2><span class="more">Prep ›</span></div>' +
      '<div class="race-next"><div class="cd"><div class="cd-num">' + c.num + '</div><div class="cd-unit">' + c.unit + '</div></div>' +
      '<div style="min-width:0"><div class="next-title" style="margin:0">' + esc(dayName(parseISO(x.date)) + ' ' + shortDate(parseISO(x.date))) + '</div>' +
      '<div class="muted" style="font-size:14px">' + esc(seatTitle(x)) + '</div>' +
      (x.checks.length ? '<div class="boat-line">Prep ' + done + ' of ' + x.checks.length + ' done</div>' : '') + '</div></div></a>';
  }

  function renderSeatList() {
    const up = upcomingSeat(), past = pastSeat();
    const row = (x) => {
      const m = netMargin(x), n = daysUntil(x.date);
      return '<a class="race-row" href="#/seat/' + encodeURIComponent(x.id) + '"><div style="flex:1;min-width:0"><div class="t">' + esc(dayName(parseISO(x.date)) + ' ' + shortDate(parseISO(x.date))) + '</div>' +
        '<div class="m">' + esc([seatTitle(x), x.stakes].filter(Boolean).join(' · ')) + '</div></div>' +
        '<div class="race-time">' + (n >= 0 ? countdown(x).num + '<div class="m">' + countdown(x).unit.toLowerCase() + '</div>' : (m !== null ? fmtMargin(m) + '<div class="m">net</div>' : '–')) + '</div></a>';
    };
    return '<header class="hero">' + WAVE_SVG +
      '<div class="topbar"><a class="back" href="#/">‹ HOME</a>' + samplePill() + '</div>' +
      '<h1>Seat racing</h1><div class="sub">Prep, goals and results by pairing</div></header>' +
      '<section class="card"><div class="card-head"><h2>Coming up</h2></div>' + (up.length ? up.map(row).join('') : '<p class="muted" style="margin:8px 0 0">None planned.</p>') + '</section>' +
      (past.length ? '<section class="card"><div class="card-head"><h2>Results</h2></div>' + past.map(row).join('') + '</section>' : '') +
      '<div class="row-btns"><button class="btn btn-primary" type="button" data-action="add-seat">Add a seat race</button></div>';
  }

  function renderSeat(id) {
    const x = data.seatRaces.find((r) => r.id === id);
    if (!x) return '<header class="hero"><div class="topbar"><a class="back" href="#/seat">‹ SEAT RACING</a></div><h1>Not found</h1><div class="sub">This seat race may have been deleted.</div></header>';
    const n = daysUntil(x.date), c = countdown(x);
    const done = x.checks.filter((k) => k.done).length;
    const top = '<section class="card"><div class="race-next">' + (n >= 0 ? '<div class="cd"><div class="cd-num">' + c.num + '</div><div class="cd-unit">' + c.unit + '</div></div>' : '') +
      '<div style="min-width:0"><div class="stat-label">' + esc(seatTitle(x)) + '</div><div class="stat-val">' + esc(longDate(parseISO(x.date))) + '</div>' +
      (x.stakes ? '<div class="muted" style="font-size:14px">For: ' + esc(x.stakes) + '</div>' : '') + '</div></div></section>';
    const goals = x.goals.filter(Boolean).length ? '<section class="card"><div class="card-head"><h2>Goals</h2></div><ul class="goals">' + x.goals.filter(Boolean).map((g) => '<li>' + esc(g) + '</li>').join('') + '</ul></section>' : '';
    const checks = '<section class="card"><div class="card-head"><h2>Prep checklist</h2><span class="more">' + done + ' of ' + x.checks.length + '</span></div>' +
      x.checks.map((k) => '<button class="check-row' + (k.done ? ' on' : '') + '" type="button" data-action="seat-check" data-id="' + x.id + '" data-k="' + k.id + '" aria-pressed="' + !!k.done + '"><span class="box">' + CHECK_SVG + '</span><span>' + esc(k.text) + '</span></button>').join('') +
      '<form class="add-check" data-seat="' + x.id + '"><input name="text" placeholder="Add to the checklist" aria-label="Add to the checklist" maxlength="120"><button class="btn btn-ghost btn-small" type="submit">Add</button></form></section>';
    const scored = x.pieces.filter((p) => pieceMargin(p) !== null);
    const results = '<section class="card"><div class="card-head"><h2>Results</h2>' + (x.pieces.length ? '<span class="more">' + x.pieces.length + ' piece' + (x.pieces.length === 1 ? '' : 's') + '</span>' : '') + '</div>' +
      (x.pieces.length ? x.pieces.map((p, i) => {
        const m = pieceMargin(p);
        const bar = (t) => (t ? Math.max(20, 100 - (t - Math.min(p.myTime || t, p.oppTime || t)) * 8) : 0);
        return '<div class="sr-piece"><button class="sr-edit" type="button" data-action="edit-seat-piece" data-id="' + x.id + '" data-k="' + i + '">Piece ' + (i + 1) + ' · edit</button>' +
          '<div class="sr-line mine"><span class="who">' + esc(p.myCrew || 'Her boat') + '</span><span class="bar"><i style="width:' + bar(p.myTime) + '%"></i></span><span class="tm">' + (p.myTime ? fmtTime(p.myTime) : '–') + '</span></div>' +
          '<div class="sr-line"><span class="who">' + esc(p.oppCrew || 'Other boat') + '</span><span class="bar"><i style="width:' + bar(p.oppTime) + '%"></i></span><span class="tm">' + (p.oppTime ? fmtTime(p.oppTime) : '–') + '</span></div>' +
          (m !== null ? '<div class="sr-m ' + (m >= 0 ? 'up' : 'down') + '">' + (m > 0 ? 'Won by ' : m < 0 ? 'Lost by ' : 'Dead heat') + (m ? Math.abs(m).toFixed(1) + ' s' : '') + '</div>' : '') + '</div>';
      }).join('') + (scored.length ? '<div class="sr-net"><span>Net margin' + (scored.length > 1 ? ' (swing)' : '') + '</span><span class="big-m">' + fmtMargin(netMargin(x)) + '</span></div><div class="hint">Her margins added up across pieces. Positive means she moved the boat more.</div>' : '')
      : '<p class="muted" style="margin:8px 0 0">No pieces yet. Add each piece\'s crews and times after the seat race.</p>') +
      '<div class="row-btns"><button class="btn btn-ghost btn-small" style="flex:1" type="button" data-action="add-seat-piece" data-id="' + x.id + '">Add a piece result</button></div></section>';
    return '<header class="hero">' + WAVE_SVG +
      '<div class="topbar"><a class="back" href="#/seat">‹ SEAT RACING</a>' + (x.sample ? samplePill() : '') + '</div>' +
      '<h1>Seat race</h1><div class="sub">' + esc(raceDate(x)) + '</div></header>' + top + goals + (n >= 0 ? checks + results : results + checks) +
      (x.notes ? '<section class="card"><div class="card-head"><h2>Notes</h2></div><p style="margin:8px 0 0;white-space:pre-wrap">' + esc(x.notes) + '</p></section>' : '') +
      '<div class="row-btns"><button class="btn btn-ghost" type="button" data-action="edit-seat" data-id="' + x.id + '">Edit seat race</button></div>';
  }

  function seatForm(x) {
    const isNew = !x;
    x = x || { date: iso(addDays(today(), 14)), boat: '2-', format: '', stakes: '', goals: ['', '', ''], checks: DEFAULT_CHECKS.map((t) => ({ id: uid(), text: t, done: false })), pieces: [], notes: '' };
    const goals = [0, 1, 2].map((i) => x.goals[i] || '');
    openSheet('<form id="seat-form" novalidate><h2>' + (isNew ? 'Add seat race' : 'Edit seat race') + '</h2>' +
      '<div class="field-row"><div class="field"><label for="st-date">Date</label><input id="st-date" name="date" type="date" required value="' + esc(x.date) + '"></div>' +
      '<div class="field"><label for="st-boat">Boat</label><select id="st-boat" name="boat">' + BOATS.map((b) => '<option value="' + b.id + '"' + (b.id === x.boat ? ' selected' : '') + '>' + b.id + ' ' + b.label + '</option>').join('') + '</select></div></div>' +
      '<div class="field"><label for="st-format">Format</label><input id="st-format" name="format" placeholder="e.g. 2 × 1500m" value="' + esc(x.format) + '"></div>' +
      '<div class="field"><label for="st-stakes">What it\'s for</label><input id="st-stakes" name="stakes" placeholder="e.g. two seats in the first 8+" value="' + esc(x.stakes) + '"></div>' +
      '<div class="flabel" style="margin-bottom:4px">Goals</div>' + goals.map((g, i) => '<div class="field" style="margin-bottom:8px"><input name="goal' + i + '" aria-label="Goal ' + (i + 1) + '" placeholder="' + ['e.g. hold 1:52 /500m', 'e.g. rate 32–34 to the line', 'e.g. net margin +1.5 s'][i] + '" value="' + esc(g) + '"></div>').join('') +
      '<div class="field"><label for="st-notes">Notes</label><textarea id="st-notes" name="notes">' + esc(x.notes) + '</textarea></div>' +
      (isNew ? '<p class="hint" style="margin:-4px 0 12px">Starts with a standard prep checklist you can tick off and add to.</p>' : '') +
      '<p class="error" id="st-error" hidden></p>' +
      '<div class="row-btns"><button class="btn btn-ghost" type="button" data-action="close-sheet">Cancel</button><button class="btn btn-primary" type="submit">Save</button></div>' +
      (isNew ? '' : '<div class="row-btns"><button class="btn btn-danger" type="button" data-action="delete-seat" data-id="' + x.id + '">Delete seat race</button></div>') + '</form>', (root) => {
      const f = $('#seat-form', root);
      f.addEventListener('submit', (ev) => {
        ev.preventDefault();
        const fd = new FormData(f), date = String(fd.get('date') || '');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { const e = $('#st-error', root); e.textContent = 'Pick a date.'; e.hidden = false; return; }
        const rec = { date, boat: String(fd.get('boat')), format: String(fd.get('format') || '').trim(), stakes: String(fd.get('stakes') || '').trim(),
          goals: [0, 1, 2].map((i) => String(fd.get('goal' + i) || '').trim()), notes: String(fd.get('notes') || '').trim() };
        let id;
        if (isNew) { id = uid(); data.seatRaces.push(Object.assign({ id, checks: x.checks, pieces: [] }, rec)); }
        else { id = x.id; Object.assign(data.seatRaces.find((r) => r.id === x.id), rec, { sample: false }); }
        save(); closeSheet(); location.hash = '#/seat/' + encodeURIComponent(id); render(); toast('Seat race saved');
      });
    });
  }

  function seatPieceForm(x, idx) {
    const p = x.pieces[idx] || { myCrew: '', oppCrew: '', myTime: '', oppTime: '' };
    const isNew = idx === undefined;
    openSheet('<form id="sp-form" novalidate><h2>' + (isNew ? 'Piece ' + (x.pieces.length + 1) : 'Edit piece') + '</h2>' +
      '<div class="field"><label for="sp-my">Her boat</label><input id="sp-my" name="myCrew" placeholder="e.g. Me + Rower B" value="' + esc(p.myCrew) + '"></div>' +
      '<div class="field"><label for="sp-mt">Her boat\'s time</label><input id="sp-mt" name="myTime" inputmode="decimal" placeholder="m:ss.t, e.g. 5:41.2" value="' + (p.myTime ? fmtTime(p.myTime) : '') + '"></div>' +
      '<div class="field"><label for="sp-op">Other boat</label><input id="sp-op" name="oppCrew" placeholder="e.g. Rower C + Rower D" value="' + esc(p.oppCrew) + '"></div>' +
      '<div class="field"><label for="sp-ot">Other boat\'s time</label><input id="sp-ot" name="oppTime" inputmode="decimal" placeholder="m:ss.t" value="' + (p.oppTime ? fmtTime(p.oppTime) : '') + '"></div>' +
      '<p class="hint" id="sp-prev" style="margin:-4px 0 12px"></p><p class="error" id="sp-error" hidden></p>' +
      '<div class="row-btns"><button class="btn btn-ghost" type="button" data-action="close-sheet">Cancel</button><button class="btn btn-primary" type="submit">Save</button></div>' +
      (isNew ? '' : '<div class="row-btns"><button class="btn btn-danger" type="button" data-action="delete-seat-piece" data-id="' + x.id + '" data-k="' + idx + '">Delete piece</button></div>') + '</form>', (root) => {
      const f = $('#sp-form', root), prev = $('#sp-prev', root);
      const show = () => { const a = parseTime(f.myTime.value), b = parseTime(f.oppTime.value); prev.textContent = a && b ? (b - a > 0 ? 'Won by ' : b - a < 0 ? 'Lost by ' : 'Dead heat ') + (b !== a ? Math.abs(b - a).toFixed(1) + ' s' : '') : ''; };
      f.myTime.addEventListener('input', show); f.oppTime.addEventListener('input', show); show();
      f.addEventListener('submit', (ev) => {
        ev.preventDefault();
        const mt = f.myTime.value.trim() ? parseTime(f.myTime.value) : '', ot = f.oppTime.value.trim() ? parseTime(f.oppTime.value) : '';
        if (mt === null || ot === null || Number.isNaN(mt) || Number.isNaN(ot)) { const e = $('#sp-error', root); e.textContent = 'Times look like 5:41.2'; e.hidden = false; return; }
        const rec = { myCrew: f.myCrew.value.trim(), oppCrew: f.oppCrew.value.trim(), myTime: mt || '', oppTime: ot || '' };
        if (isNew) x.pieces.push(rec); else x.pieces[idx] = rec;
        x.sample = false; save(); closeSheet(); render(); toast('Piece saved');
      });
    });
  }

  // ---------- Sheets (forms) ----------
  function openSheet(html, onReady) {
    sheet.innerHTML = html;
    if (!sheet.open) sheet.showModal();
    if (onReady) onReady(sheet);
  }
  function closeSheet() { if (sheet.open) sheet.close(); }
  sheet.addEventListener('click', (e) => { if (e.target === sheet) closeSheet(); });

  function logMenu() {
    openSheet('<div class="sheet-body"><h2>Log</h2>' +
      '<button class="menu-btn" type="button" data-action="add-erg"><div><div class="t">Ergo piece</div><div class="m">Time, distance and rate. Split and watts are worked out for you.</div></div></button>' +
      '<button class="menu-btn" type="button" data-action="import-plan"><div><div class="t">Coach\'s plan</div><div class="m">Paste a week from a message or email and it fills in the sessions.</div></div></button>' +
      '<button class="menu-btn" type="button" data-action="add-session"><div><div class="t">Training session</div><div class="m">Add something from the coach\'s plan.</div></div></button>' +
      '<button class="menu-btn" type="button" data-action="add-race"><div><div class="t">Race</div><div class="m">An upcoming race, or a result with time and crew.</div></div></button>' +
      '<button class="menu-btn" type="button" data-action="add-seat"><div><div class="t">Seat race</div><div class="m">Plan one with goals and a prep checklist, or add results.</div></div></button>' +
      '<button class="btn btn-ghost" style="width:100%" type="button" data-action="close-sheet">Cancel</button></div>');
  }

  function sessionForm(s, presetDate) {
    const isNew = !s;
    s = s || { date: presetDate || iso(today()), time: '', type: 'Water', title: '', target: '', level: '', rate: '', notes: '', done: false };
    const opts = SESSION_TYPES.map((t) => '<option' + (t === s.type ? ' selected' : '') + '>' + t + '</option>').join('');
    openSheet('<form id="session-form" novalidate><h2>' + (isNew ? 'Add session' : 'Edit session') + '</h2>' +
      '<div class="field-row"><div class="field"><label for="sf-date">Date</label><input id="sf-date" name="date" type="date" required value="' + esc(s.date) + '"></div>' +
      '<div class="field"><label for="sf-time">Time (optional)</label><input id="sf-time" name="time" type="time" value="' + esc(s.time) + '"></div></div>' +
      '<div class="field"><label for="sf-type">Type</label><select id="sf-type" name="type">' + opts + '</select></div>' +
      '<div class="field"><label for="sf-title">What</label><input id="sf-title" name="title" required placeholder="e.g. 3 × 10′ r20/22/24" value="' + esc(s.title) + '"></div>' +
      '<div class="field-row"><div class="field"><label for="sf-level">Level</label><select id="sf-level" name="level"><option value="">None</option>' +
        LEVELS.map((l) => '<option value="' + l.id + '"' + (l.id === s.level ? ' selected' : '') + '>' + l.id + ' · ' + l.name + '</option>').join('') + '</select></div>' +
      '<div class="field"><label for="sf-rate">Rate</label><input id="sf-rate" name="rate" placeholder="e.g. 24–28" value="' + esc(s.rate || '') + '"></div></div>' +
      '<p class="hint" id="sf-auto" style="margin:-4px 0 12px"></p>' +
      '<div class="field"><label for="sf-target">Target notes (optional)</label><input id="sf-target" name="target" placeholder="e.g. crew 2k pace +4s" value="' + esc(s.target) + '"></div>' +
      '<div class="field"><label for="sf-notes">Notes</label><textarea id="sf-notes" name="notes">' + esc(s.notes) + '</textarea></div>' +
      '<label class="toggle"><input type="checkbox" name="done"' + (s.done ? ' checked' : '') + '> Done</label>' +
      '<p class="error" id="sf-error" hidden></p>' +
      '<div class="row-btns" style="margin-top:4px"><button class="btn btn-ghost" type="button" data-action="close-sheet">Cancel</button><button class="btn btn-primary" type="submit">Save</button></div>' +
      (isNew ? '' : '<div class="row-btns"><button class="btn btn-danger" type="button" data-action="delete-session" data-id="' + s.id + '">Delete session</button></div>') +
      '</form>', (root) => {
      const f = $('#session-form', root);
      const showAuto = () => {
        const l = levelById(f.level.value), auto = $('#sf-auto', root);
        f.rate.placeholder = l ? 'usually ' + l.rate : 'e.g. 24–28';
        const b = f.type.value === 'Erg' ? levelBand(f.level.value) : null;
        auto.textContent = b ? 'Target: ' + bandText(b) + ' /500m · ' + wattText(b) + ', from your 2k PB' : (l && l.lo && f.type.value === 'Erg' ? 'Log a 2k test to get a split target.' : '');
      };
      f.level.addEventListener('change', showAuto); f.type.addEventListener('change', showAuto); showAuto();
      f.addEventListener('submit', (ev) => {
        ev.preventDefault();
        const fd = new FormData(f);
        const title = String(fd.get('title') || '').trim();
        const date = String(fd.get('date') || '');
        if (!title || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
          const err = $('#sf-error', root); err.textContent = !title ? 'Add what the session is.' : 'Pick a date.'; err.hidden = false; return;
        }
        const rec = { date, time: String(fd.get('time') || ''), type: String(fd.get('type')), title, target: String(fd.get('target') || '').trim(), level: String(fd.get('level') || ''), rate: String(fd.get('rate') || '').trim().replace(/^r\s*/i, '').replace(/-/g, '–'), notes: String(fd.get('notes') || '').trim(), done: fd.get('done') === 'on' };
        if (isNew) data.sessions.push(Object.assign({ id: uid() }, rec));
        else Object.assign(data.sessions.find((x) => x.id === s.id), rec, { sample: false });
        save(); closeSheet(); render(); toast(isNew ? 'Session added' : 'Session saved');
      });
    });
  }

  function ergForm(e, preset) {
    const isNew = !e;
    e = e || Object.assign({ date: iso(today()), name: '', test: '', distance: '', time: '', rate: '', notes: '' }, preset || {});
    const testOpts = '<option value="">Training piece</option>' + TESTS.map((t) => '<option value="' + t.id + '"' + (t.id === e.test ? ' selected' : '') + '>' + t.label + ' test</option>').join('');
    openSheet('<form id="erg-form" novalidate><h2>' + (isNew ? 'Log ergo piece' : 'Edit piece') + '</h2>' +
      '<div class="field-row"><div class="field"><label for="ef-date">Date</label><input id="ef-date" name="date" type="date" value="' + esc(e.date) + '"></div>' +
      '<div class="field"><label for="ef-test">Kind</label><select id="ef-test" name="test">' + testOpts + '</select></div></div>' +
      '<div class="field"><label for="ef-name">Name</label><input id="ef-name" name="name" placeholder="e.g. 8 × 500m / 1′ rest" value="' + esc(e.name) + '"></div>' +
      '<div class="field-row3"><div class="field"><label for="ef-dist">Metres</label><input id="ef-dist" name="distance" inputmode="numeric" placeholder="2000" value="' + esc(e.distance) + '"></div>' +
      '<div class="field"><label for="ef-time">Time</label><input id="ef-time" name="time" inputmode="decimal" placeholder="7:21.8" value="' + (e.time === '' ? '' : esc(fmtTime(e.time))) + '"></div>' +
      '<div class="field"><label for="ef-rate">Rate</label><input id="ef-rate" name="rate" inputmode="numeric" placeholder="32" value="' + esc(e.rate) + '"></div></div>' +
      '<div class="hint" style="margin:-6px 0 10px">For intervals, put the total metres and total work time (not the rests).</div>' +
      '<div class="preview" aria-live="polite"><div><div class="stat-label">Split /500m</div><div class="stat-val" id="ef-split">–</div></div><div><div class="stat-label">Watts</div><div class="stat-val" id="ef-watts">–</div></div></div>' +
      '<div class="field"><label for="ef-notes">Notes</label><textarea id="ef-notes" name="notes" placeholder="How it felt, drag factor, splits…">' + esc(e.notes) + '</textarea></div>' +
      '<p class="error" id="ef-error" hidden></p>' +
      '<div class="row-btns" style="margin-top:4px"><button class="btn btn-ghost" type="button" data-action="close-sheet">Cancel</button><button class="btn btn-primary" type="submit">Save</button></div>' +
      (isNew ? '' : '<div class="row-btns"><button class="btn btn-danger" type="button" data-action="delete-erg" data-id="' + e.id + '">Delete piece</button></div>') +
      '</form>', (root) => {
      const f = $('#erg-form', root);
      const dist = $('#ef-dist', root), time = $('#ef-time', root), test = $('#ef-test', root), name = $('#ef-name', root);
      const update = () => {
        const d = Number(String(dist.value).replace(/[^\d.]/g, '')), tt = parseTime(time.value);
        const ok = d > 0 && tt > 0;
        $('#ef-split', root).textContent = ok ? fmtTime(splitOf(tt, d)) : '–';
        $('#ef-watts', root).textContent = ok ? Math.round(wattsOf(tt, d)) : '–';
      };
      test.addEventListener('change', () => {
        const t = testById(test.value);
        if (t && t.distance) dist.value = t.distance;
        if (t && t.time) time.value = fmtTime(t.time).replace(/\.0$/, '');
        if (t && !name.value) name.value = t.label + ' test';
        update();
      });
      dist.addEventListener('input', update); time.addEventListener('input', update);
      update();
      f.addEventListener('submit', (ev) => {
        ev.preventDefault();
        const fd = new FormData(f);
        const d = Number(String(fd.get('distance')).replace(/[^\d.]/g, ''));
        const tt = parseTime(fd.get('time'));
        const err = $('#ef-error', root);
        if (!(d > 0)) { err.textContent = 'Add the distance in metres.'; err.hidden = false; return; }
        if (!(tt > 0)) { err.textContent = 'Add the time, like 7:21.8 or 1:02:03.'; err.hidden = false; return; }
        const rate = Number(fd.get('rate')) || '';
        const rec = { date: String(fd.get('date') || iso(today())), name: String(fd.get('name') || '').trim(), test: String(fd.get('test') || ''), distance: d, time: tt, rate, notes: String(fd.get('notes') || '').trim() };
        let saved;
        if (isNew) { saved = Object.assign({ id: uid(), created: Date.now() }, rec); data.ergs.push(saved); }
        else { saved = Object.assign(data.ergs.find((x) => x.id === e.id), rec, { sample: false }); }
        if (preset && preset.sessionId) { const s = data.sessions.find((x) => x.id === preset.sessionId); if (s) s.done = true; }
        save(); closeSheet();
        if (saved.test) ergoTest = saved.test;
        render();
        toast(saved.test && isPB(saved) && data.ergs.filter((x) => x.test === saved.test).length > 1 ? 'New ' + testById(saved.test).label + ' PB!' : 'Piece saved');
      });
    });
  }

  function raceForm(x) {
    const isNew = !x;
    x = x || { date: iso(addDays(today(), 14)), name: '', event: '', venue: '', boat: '8+', seat: '', crew: {}, distance: 2000, time: '', result: '', notes: '' };
    const crew = Object.assign({}, x.crew || {});
    let boat = boatById(x.boat), seat = x.seat;
    const boatChips = BOATS.map((b) => '<button type="button" class="boat-chip' + (b.id === boat.id ? ' on' : '') + '" data-boat="' + esc(b.id) + '" aria-pressed="' + (b.id === boat.id) + '"><span class="code">' + esc(b.id) + '</span><span class="lbl">' + esc(b.label) + '</span></button>').join('');
    openSheet('<form id="race-form" novalidate><h2>' + (isNew ? 'Add race' : 'Edit race') + '</h2>' +
      '<div class="field"><label for="rf-name">Race</label><input id="rf-name" name="name" required placeholder="e.g. Head of the River" value="' + esc(x.name) + '"></div>' +
      '<div class="field-row"><div class="field"><label for="rf-date">Date</label><input id="rf-date" name="date" type="date" value="' + esc(x.date) + '"></div>' +
      '<div class="field"><label for="rf-dist">Distance (m)</label><input id="rf-dist" name="distance" inputmode="numeric" placeholder="2000" value="' + esc(x.distance) + '"></div></div>' +
      '<div class="field"><label for="rf-venue">Venue</label><input id="rf-venue" name="venue" placeholder="e.g. the river or lake" value="' + esc(x.venue) + '"></div>' +
      '<div class="field"><label for="rf-event">Event (optional)</label><input id="rf-event" name="event" placeholder="e.g. Women\'s club 8+, heat 2" value="' + esc(x.event) + '"></div>' +
      '<div class="field"><span class="flabel">Boat</span><div class="boat-chips" role="group" aria-label="Boat">' + boatChips + '</div></div>' +
      '<div class="field"><span class="flabel">Your seat</span><div class="seat-chips" id="rf-seats" role="group" aria-label="Your seat"></div></div>' +
      '<div class="field"><span class="flabel">Crew</span><div id="rf-crew"></div></div>' +
      '<div class="caps muted" style="margin:6px 0 8px">After the race</div>' +
      '<div class="field-row"><div class="field"><label for="rf-time">Time</label><input id="rf-time" name="time" inputmode="decimal" placeholder="7:05.3" value="' + (x.time === '' ? '' : esc(fmtTime(x.time))) + '"></div>' +
      '<div class="field"><label for="rf-result">Result</label><input id="rf-result" name="result" placeholder="e.g. 2nd in A final" value="' + esc(x.result) + '"></div></div>' +
      '<div class="preview" aria-live="polite"><div><div class="stat-label">Split /500m</div><div class="stat-val" id="rf-split">–</div></div><div><div class="stat-label">Watts</div><div class="stat-val" id="rf-watts">–</div></div></div>' +
      '<div class="field"><label for="rf-notes">Notes</label><textarea id="rf-notes" name="notes" placeholder="How it went, what to work on…">' + esc(x.notes) + '</textarea></div>' +
      '<p class="error" id="rf-error" hidden></p>' +
      '<div class="row-btns" style="margin-top:4px"><button class="btn btn-ghost" type="button" data-action="close-sheet">Cancel</button><button class="btn btn-primary" type="submit">Save</button></div>' +
      (isNew ? '' : '<div class="row-btns"><button class="btn btn-danger" type="button" data-action="delete-race" data-id="' + x.id + '">Delete race</button></div>') +
      '</form>', (root) => {
      const f = $('#race-form', root);
      const seatsEl = $('#rf-seats', root), crewEl = $('#rf-crew', root);
      const keepNames = () => crewEl.querySelectorAll('input[data-seat]').forEach((i) => { crew[i.dataset.seat] = i.value.trim(); });
      const drawSeats = () => {
        const keys = seatKeys(boat);
        if (!keys.includes(seat)) seat = keys.length === 1 ? '1' : '';
        seatsEl.innerHTML = keys.map((k) => '<button type="button" class="chip' + (k === seat ? ' on' : '') + '" data-seat="' + k + '" aria-pressed="' + (k === seat) + '">' + esc(seatName(boat, k)) + '</button>').join('');
        crewEl.innerHTML = keys.map((k) => '<div class="crew-row"><span class="crew-key">' + esc(k === 'cox' ? 'Cox' : k) + '</span>' +
          (k === seat ? '<div class="crew-me">' + esc(meName()) + '</div>'
            : '<input data-seat="' + k + '" aria-label="' + esc(seatName(boat, k)) + ' name" placeholder="' + esc(seatName(boat, k)) + (sideOf(boat, k) ? ' · ' + sideOf(boat, k).toLowerCase() : '') + '" value="' + esc(crew[k] || '') + '">') + '</div>').join('');
      };
      root.querySelectorAll('.boat-chip').forEach((btn) => btn.addEventListener('click', () => {
        keepNames();
        boat = boatById(btn.dataset.boat);
        root.querySelectorAll('.boat-chip').forEach((o) => { const on = o === btn; o.classList.toggle('on', on); o.setAttribute('aria-pressed', on); });
        drawSeats();
      }));
      seatsEl.addEventListener('click', (ev) => {
        const btn = ev.target.closest('[data-seat]');
        if (!btn) return;
        keepNames();
        seat = btn.dataset.seat;
        drawSeats();
      });
      drawSeats();
      const dist = $('#rf-dist', root), time = $('#rf-time', root);
      const update = () => {
        const d = Number(String(dist.value).replace(/[^\d.]/g, '')), tt = parseTime(time.value);
        const ok = d > 0 && tt > 0;
        $('#rf-split', root).textContent = ok ? fmtTime(splitOf(tt, d)) : '–';
        $('#rf-watts', root).textContent = ok ? Math.round(wattsOf(tt, d)) : '–';
      };
      dist.addEventListener('input', update); time.addEventListener('input', update);
      update();
      f.addEventListener('submit', (ev) => {
        ev.preventDefault();
        keepNames();
        const fd = new FormData(f);
        const err = $('#rf-error', root);
        const name = String(fd.get('name') || '').trim();
        const date = String(fd.get('date') || '');
        const tStr = String(fd.get('time') || '').trim();
        const tt = tStr ? parseTime(tStr) : '';
        if (!name) { err.textContent = 'Add the name of the race.'; err.hidden = false; return; }
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { err.textContent = 'Pick a date.'; err.hidden = false; return; }
        if (!seat) { err.textContent = 'Pick your seat.'; err.hidden = false; return; }
        if (tStr && !(tt > 0)) { err.textContent = 'Write the time like 7:05.3, or leave it empty.'; err.hidden = false; return; }
        const keys = seatKeys(boat);
        const cleanCrew = {};
        keys.forEach((k) => { if (k !== seat && crew[k]) cleanCrew[k] = crew[k]; });
        const rec = { date, name, event: String(fd.get('event') || '').trim(), venue: String(fd.get('venue') || '').trim(), boat: boat.id, seat, crew: cleanCrew,
          distance: Number(String(fd.get('distance') || '').replace(/[^\d.]/g, '')) || '', time: tt, result: String(fd.get('result') || '').trim(), notes: String(fd.get('notes') || '').trim() };
        let saved;
        if (isNew) { saved = Object.assign({ id: uid() }, rec); data.races.push(saved); }
        else saved = Object.assign(data.races.find((r) => r.id === x.id), rec, { sample: false });
        save(); closeSheet();
        location.hash = '#/race/' + encodeURIComponent(saved.id);
        render();
        toast(isNew ? 'Race added' : 'Race saved');
      });
    });
  }

  function setMode(m) {
    try {
      if (m !== 'real') localStorage.removeItem(KEY + '-' + m); // test modes start fresh each time
      localStorage.setItem(MODE_KEY, m);
    } catch (e) { /* no storage */ }
    mode = m; data = load(); save(); closeSheet(); location.hash = '#/'; render(); window.scrollTo(0, 0);
    toast(m === 'real' ? 'Back to real data' : m === 'empty' ? 'Test mode: empty app' : 'Test mode: sample data');
  }
  const modeBanner = () => (mode === 'real' ? '' : '<div class="mode-banner"><span><b>Test mode:</b> ' + (mode === 'empty' ? 'empty app' : 'sample data') + '. Real data is safe.</span><button type="button" data-action="mode-real">Exit</button></div>');

  function settingsSheet() {
    openSheet('<form id="settings-form"><h2>Settings</h2>' +
      '<div class="field"><label for="st-name">Name for the greeting</label><input id="st-name" name="name" autocomplete="given-name" value="' + esc(data.name) + '"></div>' +
      '<div class="row-btns"><button class="btn btn-ghost" type="button" data-action="close-sheet">Close</button><button class="btn btn-primary" type="submit">Save</button></div>' +
      (data.hasSample ? '<div class="row-btns"><button class="btn btn-ghost" type="button" data-action="clear-sample">Clear sample data</button></div>' : '<div class="row-btns"><button class="btn btn-ghost" type="button" data-action="load-sample">Show sample data again</button></div>') +
      '<div class="row-btns"><button class="btn btn-danger" type="button" data-action="erase-all">Erase everything</button></div>' +
      '<div class="flabel" style="margin-top:18px">Test modes, to see how the app looks. Her real data is kept separately and not touched.</div>' +
      '<div class="mode-btns">' + [['empty', 'Empty app'], ['sample', 'Sample data'], ['real', 'Real data']].map(([m, l]) => '<button class="chip' + (mode === m ? ' on' : '') + '" type="button" data-action="mode-' + m + '" aria-pressed="' + (mode === m) + '">' + l + '</button>').join('') + '</div>' +
      '<div class="flabel" style="margin-top:18px">Christmas welcome, the slides shown when the app opens. Once = until she taps through them.</div>' +
      '<div class="mode-btns">' + [['off', 'Off'], ['once', 'Once'], ['always', 'Every open']].map(([v, l]) => '<button class="chip' + (welcomeSetting() === v ? ' on' : '') + '" type="button" data-action="welcome-' + v + '" aria-pressed="' + (welcomeSetting() === v) + '">' + l + '</button>').join('') +
      '<button class="chip" type="button" data-action="welcome-show">Show it now</button></div>' +
      '<p class="hint" style="margin-top:14px">Data is kept in this phone\'s browser storage. Back up now and then, and keep the file somewhere safe like Files or email.</p>' +
      '</form>', (root) => {
      $('#settings-form', root).addEventListener('submit', (ev) => {
        ev.preventDefault();
        data.name = String(new FormData(ev.target).get('name') || '').trim();
        save(); closeSheet(); render(); toast('Saved');
      });
    });
  }

  // ---------- Christmas welcome carousel ----------
  // Full-screen slides shown when the app opens. The setting lives outside her data (not in backups,
  // not affected by test modes): 'off', 'once' (until she taps through, the default) or 'always' (every open, for testing).
  const WELCOME_KEY = KEY + '-welcome';
  const WELCOME_SEEN_KEY = KEY + '-welcome-seen';
  const welcomeSetting = () => { try { const v = localStorage.getItem(WELCOME_KEY); return ['off', 'once', 'always'].includes(v) ? v : 'once'; } catch (e) { return 'off'; } };
  function setWelcome(v) { try { localStorage.setItem(WELCOME_KEY, v); if (v === 'once') localStorage.removeItem(WELCOME_SEEN_KEY); } catch (e) { /* no storage */ } }
  function shouldShowWelcome() {
    const v = welcomeSetting();
    if (v === 'always') return true;
    if (v === 'off') return false;
    try { return !localStorage.getItem(WELCOME_SEEN_KEY); } catch (e) { return false; }
  }

  const LIGHTS = (() => {
    const cols = ['#FF7A59', '#FFC857', '#3FD0C9', '#F25C7A', '#8EC5FF'];
    let s = '<svg class="wl-lights" viewBox="0 0 390 44" preserveAspectRatio="none" aria-hidden="true"><path d="M-5 6 Q48 34 97 10 T195 10 T292 10 T395 6" fill="none" stroke="#2A4566" stroke-width="1.5"/>';
    for (let i = 0; i < 14; i++) {
      const x = 10 + i * 27.5, t = (x % 97.5) / 97.5, y = 8 + Math.sin(t * Math.PI) * (i < 4 ? 16 : 12);
      s += '<ellipse class="bulb b' + (i % 3) + '" cx="' + x.toFixed(1) + '" cy="' + (y + 7).toFixed(1) + '" rx="3.6" ry="5.4" fill="' + cols[i % cols.length] + '"/>';
    }
    return s + '</svg>';
  })();

  // Small scenes for each slide, in the app's colours.
  const WL_ART = {
    scull: '<svg viewBox="0 0 300 170" aria-hidden="true">' +
      '<circle cx="232" cy="44" r="20" fill="#EAF2FA" opacity="0.92"/><circle cx="242" cy="38" r="18" fill="#0A1422"/>' +
      '<g fill="#FFC857"><path d="M60 30l2 6 6 2-6 2-2 6-2-6-6-2 6-2z"/><circle cx="120" cy="22" r="1.6"/><circle cx="178" cy="54" r="1.3"/><circle cx="30" cy="70" r="1.3"/><circle cx="270" cy="92" r="1.4"/></g>' +
      '<path d="M0 120 C40 112,80 112,120 120 S200 128,240 120 S280 112,300 116" fill="none" stroke="#3FD0C9" stroke-width="2" opacity="0.6"/>' +
      '<path d="M0 134 C40 126,80 126,120 134 S200 142,240 134 S280 126,300 130" fill="none" stroke="#3FD0C9" stroke-width="1.5" opacity="0.25"/>' +
      '<path d="M70 114 L230 114 Q226 120 214 120 L86 120 Q74 120 70 114z" fill="#EAF2FA"/>' +
      '<line x1="150" y1="112" x2="94" y2="132" stroke="#8FA6BF" stroke-width="2.5" stroke-linecap="round"/><line x1="150" y1="112" x2="206" y2="132" stroke="#8FA6BF" stroke-width="2.5" stroke-linecap="round"/>' +
      '<path d="M88 130 l-10 4 4 5 10-5z M212 130 l10 4-4 5-10-5z" fill="#3FD0C9"/>' +
      '<path d="M150 112 L146 88 Q147 82 153 82 L160 84 Q164 86 162 92 L158 112z" fill="#FF7A59"/>' +
      '<circle cx="154" cy="74" r="8" fill="#F4C9A8"/>' +
      '<path d="M145 72 Q150 56 166 60 Q176 64 178 74 L170 70 Q160 66 145 72z" fill="#E0323E"/><circle cx="179" cy="76" r="3.4" fill="#fff"/><rect x="144" y="69" width="21" height="4.5" rx="2.2" fill="#fff"/>' +
      '<path d="M226 113 q4-8 10-6 q-2 6-10 6z" fill="#3FD0C9"/><circle cx="230" cy="111" r="2" fill="#E0323E"/></svg>',
    week: '<svg viewBox="0 0 300 170" aria-hidden="true">' +
      '<line x1="150" y1="0" x2="150" y2="26" stroke="#2A4566" stroke-width="1.5"/>' +
      '<path d="M150 26 L88 150 L212 150z" fill="#1E5E4E"/><path d="M150 26 L108 110 L192 110z" fill="#257360"/><path d="M150 26 L124 78 L176 78z" fill="#2D8A72"/>' +
      '<path d="M150 12l4 9 10 1-7.5 6.5 2.3 9.5-8.8-5-8.8 5 2.3-9.5-7.5-6.5 10-1z" fill="#FFC857"/>' +
      '<rect x="140" y="150" width="20" height="14" fill="#6B4A2E"/>' +
      '<g><circle cx="128" cy="72" r="6" fill="#FF7A59"/><circle cx="164" cy="96" r="6.5" fill="#3FD0C9"/><circle cx="118" cy="128" r="7" fill="#FFC857"/><circle cx="182" cy="134" r="7" fill="#FF7A59"/><circle cx="146" cy="120" r="6" fill="#8EC5FF"/></g></svg>',
    erg: '<svg viewBox="0 0 300 170" aria-hidden="true">' +
      '<rect x="58" y="22" width="184" height="124" rx="14" fill="#12233A" stroke="#1E3653"/>' +
      '<text x="150" y="54" text-anchor="middle" font-family="Barlow Condensed, sans-serif" font-weight="600" font-size="12" letter-spacing="2" fill="#8FA6BF">NEW 2K PB</text>' +
      '<text x="150" y="92" text-anchor="middle" font-family="Barlow Condensed, sans-serif" font-weight="700" font-size="38" fill="#EAF2FA">7:28.4</text>' +
      '<path d="M76 128 L104 122 L132 124 L160 116 L188 112 L222 104" fill="none" stroke="#3FD0C9" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<circle cx="222" cy="104" r="4.5" fill="#FFC857"/>' +
      '<path d="M206 8 h40 v30 h-40z" fill="#E0323E"/><path d="M226 8 v30 M206 22 h40" stroke="#FFC857" stroke-width="5"/>' +
      '<path d="M226 8 q-14-12-18-2 q4 6 18 2z M226 8 q14-12 18-2 q-4 6-18 2z" fill="#FFC857"/></svg>',
    race: '<svg viewBox="0 0 300 170" aria-hidden="true">' +
      '<path d="M0 116 C50 108,100 108,150 116 S250 124,300 116" fill="none" stroke="#3FD0C9" stroke-width="2" opacity="0.55"/>' +
      '<g stroke="#2A4566" stroke-width="1.5" stroke-dasharray="3 6"><line x1="0" y1="92" x2="300" y2="92"/><line x1="0" y1="140" x2="300" y2="140"/></g>' +
      '<path d="M40 110 L196 110 Q192 116 180 116 L52 116 Q44 116 40 110z" fill="#EAF2FA"/>' +
      [62, 92, 122, 152].map((x) => '<circle cx="' + x + '" cy="102" r="5" fill="#FF7A59"/><line x1="' + x + '" y1="108" x2="' + (x - 14) + '" y2="128" stroke="#8FA6BF" stroke-width="2" stroke-linecap="round"/>').join('') +
      '<line x1="246" y1="40" x2="246" y2="150" stroke="#EAF2FA" stroke-width="2"/>' +
      '<path d="M246 40 h34 v12 h-34z" fill="#EAF2FA"/><path d="M246 40 h8.5 v6 h-8.5z M263 40 h8.5 v6 h-8.5z M254.5 46 h8.5 v6 h-8.5z M271.5 46 h8.5 v6 h-8.5z" fill="#0A1422"/>' +
      '<path d="M236 30 l10 -16 l10 16z" fill="#2D8A72"/><circle cx="246" cy="12" r="2.6" fill="#FFC857"/></svg>',
    safe: '<svg viewBox="0 0 300 170" aria-hidden="true">' +
      '<rect x="108" y="18" width="84" height="146" rx="16" fill="#12233A" stroke="#2A4566" stroke-width="2"/>' +
      '<rect x="136" y="26" width="28" height="5" rx="2.5" fill="#2A4566"/>' +
      '<rect x="120" y="44" width="60" height="64" rx="6" fill="#E0323E"/><path d="M150 44 v64 M120 74 h60" stroke="#FFC857" stroke-width="6"/>' +
      '<path d="M150 44 q-18-16-22-4 q6 8 22 4z M150 44 q18-16 22-4 q-6 8-22 4z" fill="#FFC857"/>' +
      '<path d="M124 124 h52 M124 136 h36 M124 148 h44" stroke="#1E3653" stroke-width="5" stroke-linecap="round"/>' +
      '<path d="M206 70 l18 -8 l18 8 v16 q0 18-18 26 q-18-8-18-26z" fill="#3FD0C9"/><path d="M215 86 l6 6 l12-12" fill="none" stroke="#0A1422" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/></svg>'
  };

  function welcomeSlides() {
    const nm = data.name ? ', ' + esc(data.name) : '';
    return [
      { art: 'scull', kicker: 'A present for you', title: 'Merry Christmas' + nm, body: 'This is your own rowing app: your training, ergs and races, all in one place. Here’s a quick look round.' },
      { art: 'week', kicker: 'Training', title: 'Your week at a glance', body: 'See each day’s sessions with targets and levels, tick them off when they’re done, or paste in your coach’s plan.' },
      { art: 'erg', kicker: 'Ergo', title: 'Watch the PBs fall', body: 'Log tests and pieces in seconds. Splits per 500m, watts, power curves and every personal best, over time.' },
      { art: 'race', kicker: 'Racing', title: 'Ready for race day', body: 'Countdowns to the big regattas, a log of every result and crew, and prep for seat races with results by pairing.' },
      { art: 'safe', kicker: 'All yours', title: 'Kept on your phone', body: 'Your data stays on this phone, nowhere else. Tap Back up now and then to keep a copy safe.' }
    ];
  }

  function showWelcome() {
    if (document.getElementById('welcome')) return;
    const slides = welcomeSlides();
    const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    let snow = '';
    if (!reduce) {
      for (let i = 0; i < 42; i++) {
        const size = (2 + Math.random() * 4).toFixed(1);
        snow += '<i style="left:' + (Math.random() * 100).toFixed(1) + '%;width:' + size + 'px;height:' + size + 'px;opacity:' + (0.35 + Math.random() * 0.55).toFixed(2) +
          ';animation-duration:' + (7 + Math.random() * 9).toFixed(1) + 's,' + (3 + Math.random() * 3).toFixed(1) + 's;animation-delay:-' + (Math.random() * 14).toFixed(1) + 's,-' + (Math.random() * 3).toFixed(1) + 's"></i>';
      }
    }
    const el = document.createElement('div');
    el.id = 'welcome';
    el.className = 'welcome';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', 'Welcome');
    el.innerHTML = '<div class="wl-snow" aria-hidden="true">' + snow + '</div>' + LIGHTS +
      '<button type="button" class="wl-skip" data-wl="done">Skip</button>' +
      '<div class="wl-track">' + slides.map((s, i) =>
        '<section class="wl-slide" aria-roledescription="slide" aria-label="' + (i + 1) + ' of ' + slides.length + '">' +
        '<div class="wl-art">' + WL_ART[s.art] + '</div>' +
        '<div class="wl-text"><div class="caps wl-kicker">' + s.kicker + '</div><h2>' + s.title + '</h2><p>' + s.body + '</p></div></section>').join('') + '</div>' +
      '<div class="wl-foot"><div class="wl-dots">' + slides.map((_, i) => '<button type="button" class="wl-dot" data-wl="go" data-i="' + i + '" aria-label="Slide ' + (i + 1) + '"></button>').join('') + '</div>' +
      '<button type="button" class="btn btn-primary wl-next" data-wl="next">Next</button></div>';
    document.body.appendChild(el);
    document.body.classList.add('wl-open');

    const track = el.querySelector('.wl-track'), dots = el.querySelectorAll('.wl-dot'), next = el.querySelector('.wl-next');
    const idx = () => Math.round(track.scrollLeft / track.clientWidth);
    const go = (i) => track.scrollTo({ left: i * track.clientWidth, behavior: reduce ? 'auto' : 'smooth' });
    const sync = () => {
      const i = idx(), last = i >= slides.length - 1;
      dots.forEach((d, k) => { d.classList.toggle('on', k === i); d.setAttribute('aria-current', k === i ? 'step' : 'false'); });
      next.textContent = last ? 'Let’s go' : 'Next';
      next.dataset.wl = last ? 'done' : 'next';
      el.querySelector('.wl-skip').style.visibility = last ? 'hidden' : 'visible';
    };
    track.addEventListener('scroll', () => requestAnimationFrame(sync), { passive: true });
    el.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-wl]');
      if (!b) return;
      if (b.dataset.wl === 'next') go(idx() + 1);
      else if (b.dataset.wl === 'go') go(Number(b.dataset.i));
      else if (b.dataset.wl === 'done') closeWelcome();
    });
    el.addEventListener('keydown', (ev) => {
      if (ev.key === 'ArrowRight') go(Math.min(idx() + 1, slides.length - 1));
      else if (ev.key === 'ArrowLeft') go(Math.max(idx() - 1, 0));
      else if (ev.key === 'Escape') closeWelcome();
    });
    sync();
    next.focus({ preventScroll: true });
  }

  function closeWelcome() {
    const el = document.getElementById('welcome');
    if (!el) return;
    try { localStorage.setItem(WELCOME_SEEN_KEY, '1'); } catch (e) { /* no storage */ }
    el.classList.add('closing');
    document.body.classList.remove('wl-open');
    setTimeout(() => el.remove(), 380);
  }

  // ---------- Backup & restore ----------
  async function backup() {
    const payload = JSON.stringify({ app: 'rowing-training-log', version: 1, exportedAt: new Date().toISOString(), data }, null, 2);
    const fname = 'rowing-backup-' + iso(today()) + '.json';
    const blob = new Blob([payload], { type: 'application/json' });
    let shared = false;
    try {
      const file = new File([blob], fname, { type: 'application/json' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: 'Rowing backup' });
        shared = true;
      }
    } catch (err) {
      if (err && err.name === 'AbortError') return; // she cancelled the share sheet
    }
    if (!shared) {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = fname;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    }
    data.lastBackup = new Date().toISOString();
    save(); render(); toast('Backup made');
  }

  const restoreInput = $('#restore-input');
  restoreInput.addEventListener('change', async () => {
    const file = restoreInput.files && restoreInput.files[0];
    restoreInput.value = '';
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      const d = parsed && parsed.app === 'rowing-training-log' ? parsed.data : null;
      if (!d || !Array.isArray(d.sessions) || !Array.isArray(d.ergs)) throw new Error('bad');
      if (!Array.isArray(d.races)) d.races = [];
      if (!Array.isArray(d.seatRaces)) d.seatRaces = [];
      d.racesSeeded = true; d.levelsSeeded = true; d.curveSeeded = true; d.seatSeeded = true;
      const n = d.sessions.length + ' sessions, ' + d.ergs.length + ' ergo pieces and ' + d.races.length + ' races';
      if (!confirm('Replace what\'s on this phone with the backup (' + n + ')?')) return;
      data = Object.assign(emptyData(), d);
      save(); render(); toast('Backup restored');
    } catch (e) {
      toast('That file isn\'t a backup from this app');
    }
  });

  // ---------- Import a coach's plan ----------
  // Reads a plan pasted from a message, email or note (or a text/CSV file) line by line, on the phone.
  // Nothing is sent anywhere. Anything it isn't sure about is flagged for her to check before adding.
  const DAY_RE = /^(mon|tue|wed|thu|fri|sat|sun)[a-z]*\.?\b/i;
  const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  let importDraft = null; // { text, weekStart, items: [{ day, type, title, level, rate, notes, flags, keep }], unread: [] }

  // "Week of 21 Dec", "w/c 21/12", "21 December 2026": the Monday of that week, or null.
  function findWeekStart(line) {
    let m = line.match(/(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3})[a-z]*\.?(?:\s+(\d{4}))?/i);
    let d = null;
    if (m && MONTHS.includes(m[2].toLowerCase())) d = [Number(m[1]), MONTHS.indexOf(m[2].toLowerCase()), m[3] ? Number(m[3]) : null];
    if (!d && (m = line.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/))) d = [Number(m[1]), Number(m[2]) - 1, m[3] ? Number(m[3].length === 2 ? '20' + m[3] : m[3]) : null];
    if (!d || d[1] < 0 || d[1] > 11 || d[0] < 1 || d[0] > 31) return null;
    let year = d[2];
    if (!year) { // no year given: pick the one that puts the date nearest today
      const t = today(), y = t.getFullYear();
      year = [y - 1, y, y + 1].reduce((best, c) => Math.abs(new Date(c, d[1], d[0]) - t) < Math.abs(new Date(best, d[1], d[0]) - t) ? c : best, y);
    }
    return mondayOf(new Date(year, d[1], d[0]));
  }

  function readSession(text) {
    let rest = text.trim();
    const flags = [];
    let notes = '', assumed = false;
    const plus = rest.match(/\s\+\s*(.+)$/); // "70' steady + core after": the extra bit becomes a note
    if (plus) { notes = plus[1].trim(); rest = rest.slice(0, plus.index).trim(); }
    const low = rest.toLowerCase();
    let type = '';
    if (/^(off|rest|day off|rest day)\b|^rest$/.test(low) || /\b(day off|rest day)\b/.test(low) || low === 'off') type = 'Rest';
    else if (/\b(water|otw|on the water|outing|boat|scull|crew)\b/.test(low)) type = 'Water';
    else if (/\b(ergs?|ergo|rowing machine|c2|concept ?2)\b/.test(low)) type = 'Erg';
    else if (/\b(weights?|gym|lift(ing)?|strength|s&c|circuits?|core)\b/.test(low)) type = 'Weights';
    else if (/\b(bike|cycle|cycling|run|running|swim|cross[- ]?training|yoga|stretch)\b/.test(low)) type = 'Cross-training';
    if (type === 'Rest') return { type, title: 'Rest day', level: '', rate: '', notes, flags };

    let level = '';
    let m = rest.match(/\b(?:L|level\s*)([1-4])\b/i);
    if (m) { level = 'L' + m[1]; rest = rest.replace(m[0], ' '); }
    else {
      const guess = [[/\b(ut2|steady|easy|light|long)\b/i, 'L4'], [/\b(ut1|hard steady)\b/i, 'L3'], [/\b(at|threshold)\b/i, 'L2'], [/\b(tr|race pace|race-pace|max)\b/i, 'L1']]
        .find(([re]) => re.test(rest));
      if (guess && type !== 'Weights' && type !== 'Cross-training') { level = guess[1]; flags.push('Level guessed from “' + rest.match(guess[0])[0] + '”'); }
    }

    let rate = '';
    m = rest.match(/\b(?:r|rate|spm|s\/m)\s*(\d{2}(?:\s*[-–\/]\s*\d{2})*)\b/i);
    if (m) { rate = m[1].replace(/\s+/g, '').replace(/-/g, '–'); rest = rest.replace(m[0], ' '); }

    if (!type) {
      if (/\d/.test(rest) || level) type = 'Erg', assumed = true;
      else { type = 'Other'; flags.push('Type not clear'); }
    }

    let title = rest
      .replace(/^\s*(ergs?|ergo|water|otw|on the water)\b[:\s-]*/i, '')
      .replace(/(\d)\s*[x×]\s*(\d)/gi, '$1 × $2')
      .replace(/(\d)\s*(?:'|’|mins?\b|minutes?\b)/gi, '$1′')
      .replace(/\s*,\s*/g, ', ')
      .replace(/\s{2,}/g, ' ')
      .replace(/^[\s,;:–-]+|[\s,;:–-]+$/g, '');
    if (!title) title = type === 'Water' ? 'Water session' : type === 'Weights' ? 'Weights' : type;
    title = title.charAt(0).toUpperCase() + title.slice(1);
    if (type === 'Water' && !/\b(water|outing)\b/i.test(title) && /^\d+\s*(k|km)\b/i.test(title)) title = title.replace(/^(\d+)\s*(k|km)\b/i, '$1 km');
    return { type, title, level, rate, notes, flags, assumed };
  }

  function parsePlan(text) {
    const lines = text.split(/\r?\n/).map((l) => l.replace(/^[\s•*·>-]+/, '').replace(/[\t,]+/g, (sep) => (sep.includes('\t') ? ' ' : sep)).trim()).filter(Boolean);
    let weekStart = null, day = null;
    const items = [], unread = [];
    lines.forEach((line) => {
      const dm = line.match(DAY_RE);
      if (!dm) {
        if (!weekStart && /\b(week|w\/c|wc|from)\b/i.test(line) && findWeekStart(line)) { weekStart = findWeekStart(line); return; }
        if (day === null) { if (!weekStart && findWeekStart(line)) weekStart = findWeekStart(line); else unread.push(line); return; }
      } else {
        day = DOW.findIndex((d) => d.toLowerCase() === dm[1].toLowerCase());
        line = line.slice(dm[0].length);
        // "Mon 21 Dec –": a date after the day name can set the week too
        const dd = line.match(/^\s*(\d{1,2}(?:st|nd|rd|th)?\s+[a-z]{3,9}\.?|\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)/i);
        if (dd) { if (!weekStart && findWeekStart(dd[1])) weekStart = addDays(findWeekStart(dd[1]), 0); line = line.slice(dd[0].length); }
        line = line.replace(/^[\s:–—-]+/, '');
      }
      // "am: water 16k; pm: weights" → two sessions on the same day
      line.split(/;|\s+(?=\b(?:am|pm)\b\s*[:–-])/i).map((p) => p.replace(/^\s*(am|pm)\s*[:–-]?\s*/i, '').trim()).filter(Boolean).forEach((part) => {
        const s = readSession(part);
        // A line with no day that doesn't look like a session ("thanks, coach") isn't one.
        if (!dm && s.type === 'Other') { unread.push(part); return; }
        items.push(Object.assign({ day, keep: true }, s));
      });
    });
    return { weekStart, items, unread };
  }

  function defaultWeekStart() {
    const t = today(), mon = mondayOf(t);
    return (t.getDay() + 6) % 7 === 0 ? mon : addDays(mon, 7); // next Monday, unless today is Monday
  }

  function importForm() {
    const text = importDraft ? importDraft.text : '';
    openSheet('<form id="import-form" novalidate><h2>Add coach\'s plan</h2>' +
      '<p class="hint" style="margin:-6px 0 12px;font-size:14px">Paste it from a message, email or note. One day per line works best, like “Tue – 2x6k L3 r24-28”. Nothing leaves the phone.</p>' +
      '<div class="field"><label for="if-text">The plan</label><textarea id="if-text" name="text" rows="9" placeholder="Week of 21 Dec&#10;Mon – 60\' L4 r18-20&#10;Tue – 2x6k L3 r24-28, 5\' rest&#10;Wed – water 16k steady&#10;Sun – off">' + esc(text) + '</textarea></div>' +
      '<p class="hint" style="margin:-4px 0 12px">Got it as a photo? On iPhone, press and hold the words in the photo, tap Copy, then paste here.</p>' +
      '<div class="row-btns" style="margin:0 0 12px"><button class="btn btn-ghost btn-small" style="flex:1" type="button" id="if-file-btn">Open a text or CSV file</button></div>' +
      '<input id="if-file" type="file" accept=".txt,.csv,text/plain,text/csv" hidden>' +
      '<p class="error" id="if-error" hidden></p>' +
      '<div class="row-btns"><button class="btn btn-ghost" type="button" data-action="close-sheet">Cancel</button><button class="btn btn-primary" type="submit">Read the plan</button></div></form>', (root) => {
      const f = $('#import-form', root), file = $('#if-file', root);
      $('#if-file-btn', root).addEventListener('click', () => file.click());
      file.addEventListener('change', async () => {
        const fl = file.files && file.files[0]; file.value = '';
        if (!fl) return;
        try { f.text.value = (await fl.text()).slice(0, 20000); } catch (e) { toast('Couldn\'t open that file'); }
      });
      f.addEventListener('submit', (ev) => {
        ev.preventDefault();
        const t = f.text.value.trim();
        const r = parsePlan(t);
        if (!r.items.length) { const err = $('#if-error', root); err.textContent = t ? 'Couldn\'t find any days in that. Start each line with the day, like “Mon – 60′ steady”.' : 'Paste the plan first.'; err.hidden = false; return; }
        importDraft = { text: t, weekStart: r.weekStart || defaultWeekStart(), weekFound: !!r.weekStart, items: r.items, unread: r.unread };
        importReview();
      });
    });
  }

  function importReview() {
    const d = importDraft, ws = d.weekStart;
    const kept = d.items.filter((x) => x.keep).length;
    const already = data.sessions.filter((s) => s.date >= iso(ws) && s.date <= iso(addDays(ws, 6))).length;
    const rows = d.items.map((x, i) => {
      const date = addDays(ws, x.day);
      const auto = autoTarget({ type: x.type, level: x.level, rate: x.rate });
      return '<label class="imp-row' + (x.flags.length ? ' flag' : '') + (x.keep ? '' : ' off') + '">' +
        '<input type="checkbox" data-imp="' + i + '"' + (x.keep ? ' checked' : '') + '>' +
        '<span class="imp-day">' + DOW[x.day] + ' ' + date.getDate() + '</span>' +
        '<span class="imp-body"><span class="t"><span class="type">' + esc(x.type) + '</span>' + levelBadge(x.level) + esc(x.title) + '</span>' +
        ((auto || x.notes) ? '<span class="m">' + [auto, x.notes ? 'Note: ' + x.notes : ''].filter(Boolean).map(esc).join(' · ') + '</span>' : '') +
        x.flags.map((fl) => '<span class="imp-flag">' + esc(fl) + '</span>').join('') + '</span></label>';
    }).join('');
    const unread = d.unread.length ? '<div class="imp-unread"><div class="flabel">Lines it couldn\'t place (not added)</div>' + d.unread.map((u) => '<div>' + esc(u) + '</div>').join('') + '</div>' : '';
    openSheet('<div class="sheet-body"><h2>' + d.items.length + ' session' + (d.items.length === 1 ? '' : 's') + ' found</h2>' +
      '<div class="field"><label for="ir-week">Week starting (Monday)' + (d.weekFound ? ', from the plan' : '') + '</label><input id="ir-week" type="date" value="' + iso(ws) + '"></div>' +
      '<p class="hint" style="margin:-4px 0 10px">Untick anything you don\'t want. You can edit any session after adding it.' +
        (d.items.some((x) => x.assumed) ? ' Sessions that don\'t say erg or water are set to Erg.' : '') + (already ? ' That week already has ' + already + ' session' + (already === 1 ? '' : 's') + '; these go alongside.' : '') + '</p>' +
      '<div class="imp-list">' + rows + '</div>' + unread +
      '<div class="row-btns"><button class="btn btn-ghost" type="button" data-action="import-back">Back</button><button class="btn btn-primary" type="button" data-action="import-add"' + (kept ? '' : ' disabled') + '>Add ' + kept + ' session' + (kept === 1 ? '' : 's') + '</button></div></div>', (root) => {
      root.querySelectorAll('[data-imp]').forEach((cb) => cb.addEventListener('change', () => { d.items[Number(cb.dataset.imp)].keep = cb.checked; importReview(); }));
      $('#ir-week', root).addEventListener('change', (ev) => {
        if (/^\d{4}-\d{2}-\d{2}$/.test(ev.target.value)) { d.weekStart = mondayOf(parseISO(ev.target.value)); d.weekFound = false; importReview(); }
      });
    });
  }

  function importAdd() {
    const d = importDraft; if (!d) return;
    const add = d.items.filter((x) => x.keep).map((x) => ({ id: uid(), date: iso(addDays(d.weekStart, x.day)), time: '', type: x.type, title: x.title, target: x.notes, level: x.level, rate: x.rate, notes: '', done: false }));
    data.sessions = data.sessions.concat(add);
    save();
    weekOffset = Math.round((d.weekStart - mondayOf(today())) / (7 * 86400000));
    importDraft = null;
    closeSheet(); location.hash = '#/week'; render();
    toast(add.length + ' session' + (add.length === 1 ? '' : 's') + ' added');
  }

  // ---------- Actions ----------
  document.addEventListener('click', (ev) => {
    const el = ev.target.closest('[data-action]');
    if (!el) return;
    const a = el.dataset.action, id = el.dataset.id;
    switch (a) {
      case 'toggle-done': {
        const s = data.sessions.find((x) => x.id === id);
        if (s) { s.done = !s.done; save(); render(); if (s.done) toast('Nice work'); }
        break;
      }
      case 'open-log-menu': logMenu(); break;
      case 'import-plan': importDraft = null; importForm(); break;
      case 'import-back': importForm(); break;
      case 'import-add': importAdd(); break;
      case 'close-sheet': closeSheet(); break;
      case 'add-session': sessionForm(null, el.dataset.date); break;
      case 'edit-session': sessionForm(data.sessions.find((x) => x.id === id)); break;
      case 'delete-session':
        if (confirm('Delete this session?')) { data.sessions = data.sessions.filter((x) => x.id !== id); save(); closeSheet(); render(); toast('Deleted'); }
        break;
      case 'add-erg': ergForm(null); break;
      case 'log-erg-for': {
        const s = data.sessions.find((x) => x.id === id);
        ergForm(null, { name: s ? s.title : '', date: s ? s.date : iso(today()), sessionId: id });
        break;
      }
      case 'edit-erg': ergForm(data.ergs.find((x) => x.id === id)); break;
      case 'delete-erg':
        if (confirm('Delete this piece?')) { data.ergs = data.ergs.filter((x) => x.id !== id); save(); closeSheet(); render(); toast('Deleted'); }
        break;
      case 'pick-test': ergoTest = el.dataset.test; render(); break;
      case 'week-prev': weekOffset -= 1; render(); break;
      case 'week-next': weekOffset += 1; render(); break;
      case 'week-now': weekOffset = 0; render(); break;
      case 'clear-sample': closeSheet(); clearSample(); break;
      case 'load-sample': {
        const tmp = emptyData(); addSampleData(tmp);
        data.sessions = data.sessions.concat(tmp.sessions); data.ergs = data.ergs.concat(tmp.ergs); data.races = data.races.concat(tmp.races); data.seatRaces = data.seatRaces.concat(tmp.seatRaces); data.hasSample = true;
        save(); closeSheet(); render(); toast('Sample data added');
        break;
      }
      case 'erase-all':
        if (confirm('Erase all sessions, ergo pieces and races on this phone? This can\'t be undone unless you have a backup.')) { data = emptyData(); save(); closeSheet(); render(); toast('Everything erased'); }
        break;
      case 'add-race': raceForm(null); break;
      case 'edit-race': raceForm(data.races.find((x) => x.id === id)); break;
      case 'delete-race':
        if (confirm('Delete this race?')) { data.races = data.races.filter((x) => x.id !== id); save(); closeSheet(); location.hash = '#/races'; render(); toast('Deleted'); }
        break;
      case 'settings': settingsSheet(); break;
      case 'add-seat': seatForm(null); break;
      case 'edit-seat': seatForm(data.seatRaces.find((x) => x.id === id)); break;
      case 'delete-seat':
        if (confirm('Delete this seat race?')) { data.seatRaces = data.seatRaces.filter((x) => x.id !== id); save(); closeSheet(); location.hash = '#/seat'; render(); toast('Deleted'); }
        break;
      case 'seat-check': {
        const x = data.seatRaces.find((r) => r.id === id), k = x && x.checks.find((c) => c.id === el.dataset.k);
        if (k) { k.done = !k.done; save(); render(); }
        break;
      }
      case 'add-seat-piece': { const x = data.seatRaces.find((r) => r.id === id); if (x) seatPieceForm(x); break; }
      case 'edit-seat-piece': { const x = data.seatRaces.find((r) => r.id === id); if (x) seatPieceForm(x, Number(el.dataset.k)); break; }
      case 'delete-seat-piece': {
        const x = data.seatRaces.find((r) => r.id === id);
        if (x && confirm('Delete this piece?')) { x.pieces.splice(Number(el.dataset.k), 1); save(); closeSheet(); render(); toast('Deleted'); }
        break;
      }
      case 'mode-real': setMode('real'); break;
      case 'mode-empty': setMode('empty'); break;
      case 'mode-sample': setMode('sample'); break;
      case 'welcome-off': case 'welcome-once': case 'welcome-always': {
        const v = a.slice(8); setWelcome(v); settingsSheet();
        toast(v === 'off' ? 'Welcome slides off' : v === 'once' ? 'Welcome slides will show next open' : 'Welcome slides show every open');
        break;
      }
      case 'welcome-show': closeSheet(); showWelcome(); break;
      case 'backup': backup(); break;
      case 'restore': restoreInput.click(); break;
    }
  });

  // Adding to a seat race checklist
  document.addEventListener('submit', (ev) => {
    const f = ev.target.closest('form.add-check');
    if (!f) return;
    ev.preventDefault();
    const text = f.text.value.trim(), x = data.seatRaces.find((r) => r.id === f.dataset.seat);
    if (!text || !x) return;
    x.checks.push({ id: uid(), text, done: false }); save(); render();
    const again = $('form.add-check input'); if (again) again.focus();
  });

  // Re-render at midnight-ish when the app is reopened so "today" stays right.
  document.addEventListener('visibilitychange', () => { if (!document.hidden) render(); });

  save();
  render();
  if (shouldShowWelcome()) showWelcome();

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();

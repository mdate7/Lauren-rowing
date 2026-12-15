/* Rowing training app: everything runs in the browser and is saved on the phone. */
(function () {
  'use strict';

  // ---------- Storage ----------
  const KEY = 'rowing-app-data-v1';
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

  let data; // loaded once the helpers below exist

  function emptyData() {
    return { version: 1, name: '', sessions: [], ergs: [], lastBackup: null, hasSample: false };
  }

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) return Object.assign(emptyData(), JSON.parse(raw));
    } catch (e) { /* fall through to a fresh start */ }
    const fresh = emptyData();
    addSampleData(fresh);
    return fresh;
  }

  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(data));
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

  // ---------- Sample data ----------
  function addSampleData(d) {
    const mon = mondayOf(today());
    const day = (n) => iso(addDays(mon, n));
    const s = (n, time, type, title, target, done) => ({ id: uid(), date: day(n), time, type, title, target, notes: '', done, sample: true });
    const todayIdx = (today().getDay() + 6) % 7;
    const plan = [
      s(0, '07:00', 'Water', '16 km steady (UT2)', 'Rate 18–20, long and loose'),
      s(0, '18:00', 'Weights', 'Lower body + core', '3 × 8 at 75%'),
      s(1, '07:00', 'Water', '4 × 2 km', 'Rate 24, crew 2k pace +4s'),
      s(1, '17:30', 'Erg', '3 × 10′ r20 / 22 / 24', '1:58 → 1:54 /500m'),
      s(2, '07:00', 'Water', '18 km steady (UT2)', 'Rate 18, HR under 150'),
      s(3, '17:30', 'Erg', '8 × 500m / 1′ rest', '1:47 /500m'),
      s(4, '', 'Rest', 'Rest day', 'Stretch, sleep, eat well'),
      s(5, '08:00', 'Water', '6 × 4′ pieces', 'Rate 28–30, 2′ easy between'),
      s(6, '09:00', 'Erg', '2 × 6k UT1', '1:56 /500m')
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
      e(8, '30′ steady', '', 7525, 1800, 18),
      e(5, '8 × 500m / 1′ rest', '', 4000, 854.4, 30),
      e(2, '2 × 6k UT1', '', 12000, 2793, 20)
    ];
    d.hasSample = true;
  }

  function clearSample() {
    data.sessions = data.sessions.filter((s) => !s.sample);
    data.ergs = data.ergs.filter((e) => !e.sample);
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
    return 'home';
  }

  function render() {
    const r = route();
    if (r === 'week') app.innerHTML = renderWeek();
    else if (r === 'ergo') app.innerHTML = renderErgo();
    else app.innerHTML = renderHome();
    document.title = r === 'week' ? 'Week · Rowing' : r === 'ergo' ? 'Ergo · Rowing' : 'Rowing';
  }

  window.addEventListener('hashchange', () => { weekOffset = 0; render(); window.scrollTo(0, 0); });

  const sampleBanner = () => data.hasSample && (data.sessions.some((s) => s.sample) || data.ergs.some((e) => e.sample))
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
      sampleBanner() + nextUpCard() + weekCard() + ergoCard() + comingSoonCards() + backupCard() +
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
        '<div class="row-btns"><button class="btn btn-primary" type="button" data-action="add-session">Add a session</button></div></section>';
    }
    const d = parseISO(s.date);
    const when = s.date === iso(today()) ? 'Today' : (s.date === iso(addDays(today(), 1)) ? 'Tomorrow' : dayName(d) + ' ' + shortDate(d));
    const logBtn = s.type === 'Erg' ? '<button class="btn btn-ghost" type="button" data-action="log-erg-for" data-id="' + s.id + '">Log splits</button>' : '';
    return '<section class="card" aria-label="Next session"><div class="caps" style="color:var(--accent)">Next up · ' + esc(s.type) + ' · ' + when + (s.time ? ' ' + esc(s.time) : '') + '</div>' +
      '<div class="next-title">' + esc(s.title) + '</div>' +
      (s.target ? '<div class="muted">Target: ' + esc(s.target) + '</div>' : '') +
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

  function comingSoonCards() {
    return '<div class="grid2">' +
      '<section class="card placeholder"><div class="caps muted">Next race</div><div class="muted" style="font-size:14px;margin-top:6px">Race calendar with countdowns is coming next.</div></section>' +
      '<section class="card placeholder"><div class="caps muted">Seat racing</div><div class="muted" style="font-size:14px;margin-top:6px">Prep checklist and results are coming soon.</div></section>' +
      '</div>';
  }

  function backupCard() {
    const lb = data.lastBackup ? new Date(data.lastBackup) : null;
    const days = lb ? Math.floor((Date.now() - lb.getTime()) / 86400000) : null;
    const hasReal = data.sessions.some((s) => !s.sample) || data.ergs.some((e) => !e.sample);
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
          '<button class="info" type="button" data-action="edit-session" data-id="' + s.id + '"><div class="t"><span class="type">' + esc(s.type) + '</span>' + esc(s.title) + '</div>' +
          '<div class="m">' + [s.time, s.target].filter(Boolean).map(esc).join(' · ') + '</div></button>' +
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
      '<div style="margin-top:18px">' + list + '</div>';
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
      pbCard +
      '<section class="card"><div class="card-head"><h2>All pieces</h2></div>' +
      '<div class="table-head"><span>Piece</span><span>/500m</span><span>W</span><span>SR</span></div>' + rows + '</section>';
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
      '<button class="menu-btn" type="button" data-action="add-session"><div><div class="t">Training session</div><div class="m">Add something from the coach\'s plan.</div></div></button>' +
      '<button class="btn btn-ghost" style="width:100%" type="button" data-action="close-sheet">Cancel</button></div>');
  }

  function sessionForm(s, presetDate) {
    const isNew = !s;
    s = s || { date: presetDate || iso(today()), time: '', type: 'Water', title: '', target: '', notes: '', done: false };
    const opts = SESSION_TYPES.map((t) => '<option' + (t === s.type ? ' selected' : '') + '>' + t + '</option>').join('');
    openSheet('<form id="session-form" novalidate><h2>' + (isNew ? 'Add session' : 'Edit session') + '</h2>' +
      '<div class="field-row"><div class="field"><label for="sf-date">Date</label><input id="sf-date" name="date" type="date" required value="' + esc(s.date) + '"></div>' +
      '<div class="field"><label for="sf-time">Time (optional)</label><input id="sf-time" name="time" type="time" value="' + esc(s.time) + '"></div></div>' +
      '<div class="field"><label for="sf-type">Type</label><select id="sf-type" name="type">' + opts + '</select></div>' +
      '<div class="field"><label for="sf-title">What</label><input id="sf-title" name="title" required placeholder="e.g. 3 × 10′ r20/22/24" value="' + esc(s.title) + '"></div>' +
      '<div class="field"><label for="sf-target">Target</label><input id="sf-target" name="target" placeholder="e.g. 1:58 → 1:54 /500m" value="' + esc(s.target) + '"></div>' +
      '<div class="field"><label for="sf-notes">Notes</label><textarea id="sf-notes" name="notes">' + esc(s.notes) + '</textarea></div>' +
      '<label class="toggle"><input type="checkbox" name="done"' + (s.done ? ' checked' : '') + '> Done</label>' +
      '<p class="error" id="sf-error" hidden></p>' +
      '<div class="row-btns" style="margin-top:4px"><button class="btn btn-ghost" type="button" data-action="close-sheet">Cancel</button><button class="btn btn-primary" type="submit">Save</button></div>' +
      (isNew ? '' : '<div class="row-btns"><button class="btn btn-danger" type="button" data-action="delete-session" data-id="' + s.id + '">Delete session</button></div>') +
      '</form>', (root) => {
      const f = $('#session-form', root);
      f.addEventListener('submit', (ev) => {
        ev.preventDefault();
        const fd = new FormData(f);
        const title = String(fd.get('title') || '').trim();
        const date = String(fd.get('date') || '');
        if (!title || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
          const err = $('#sf-error', root); err.textContent = !title ? 'Add what the session is.' : 'Pick a date.'; err.hidden = false; return;
        }
        const rec = { date, time: String(fd.get('time') || ''), type: String(fd.get('type')), title, target: String(fd.get('target') || '').trim(), notes: String(fd.get('notes') || '').trim(), done: fd.get('done') === 'on' };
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

  function settingsSheet() {
    openSheet('<form id="settings-form"><h2>Settings</h2>' +
      '<div class="field"><label for="st-name">Name for the greeting</label><input id="st-name" name="name" autocomplete="given-name" value="' + esc(data.name) + '"></div>' +
      '<div class="row-btns"><button class="btn btn-ghost" type="button" data-action="close-sheet">Close</button><button class="btn btn-primary" type="submit">Save</button></div>' +
      (data.hasSample ? '<div class="row-btns"><button class="btn btn-ghost" type="button" data-action="clear-sample">Clear sample data</button></div>' : '<div class="row-btns"><button class="btn btn-ghost" type="button" data-action="load-sample">Show sample data again</button></div>') +
      '<div class="row-btns"><button class="btn btn-danger" type="button" data-action="erase-all">Erase everything</button></div>' +
      '<p class="hint" style="margin-top:14px">Data is kept in this phone\'s browser storage. Back up now and then, and keep the file somewhere safe like Files or email.</p>' +
      '</form>', (root) => {
      $('#settings-form', root).addEventListener('submit', (ev) => {
        ev.preventDefault();
        data.name = String(new FormData(ev.target).get('name') || '').trim();
        save(); closeSheet(); render(); toast('Saved');
      });
    });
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
      const n = d.sessions.length + ' sessions and ' + d.ergs.length + ' ergo pieces';
      if (!confirm('Replace what\'s on this phone with the backup (' + n + ')?')) return;
      data = Object.assign(emptyData(), d);
      save(); render(); toast('Backup restored');
    } catch (e) {
      toast('That file isn\'t a backup from this app');
    }
  });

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
        data.sessions = data.sessions.concat(tmp.sessions); data.ergs = data.ergs.concat(tmp.ergs); data.hasSample = true;
        save(); closeSheet(); render(); toast('Sample data added');
        break;
      }
      case 'erase-all':
        if (confirm('Erase all sessions and ergo pieces on this phone? This can\'t be undone unless you have a backup.')) { data = emptyData(); save(); closeSheet(); render(); toast('Everything erased'); }
        break;
      case 'settings': settingsSheet(); break;
      case 'backup': backup(); break;
      case 'restore': restoreInput.click(); break;
    }
  });

  // Re-render at midnight-ish when the app is reopened so "today" stays right.
  document.addEventListener('visibilitychange', () => { if (!document.hidden) render(); });

  save();
  render();

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();

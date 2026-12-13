let DATA = { sessions: [], accLastSync: null, lmuLastSync: null };
// Which page this is: 'results' (index.html) or 'leaderboards' (leaderboards.html).
// It comes from <body data-page="..."> in each page.
const PAGE = document.body.dataset.page || 'results';
let GAME = PAGE === 'leaderboards' ? 'LMU' : 'ACC';
let ACTIVE_ID = null;
let ACTIVE_CATEGORY = 'All';
let ACTIVE_SEASON = 'All';
let ACTIVE_DIVISION = null;

// ACC seasons. List the NEWEST season first. A session belongs to the first season
// whose start date for its category (PROAM = Wednesday, PRO = Thursday) is on or
// before the session date (YYMMDD, from the file name), and which is before its
// "ends" date if it has one. A category with no start date is not part of that season
// (Season 13 is Wednesday only). "rounds: true" numbers the race nights.
// Anything that fits no season, and anything that is not PRO or PROAM, is "Other".
// For a new season, add a line at the top of this list.
const ACC_SEASONS = [
  { name: 'Season 13', starts: { PROAM: '270203' }, rounds: true },
  { name: 'Season 12', starts: { PROAM: '261007', PRO: '261008' }, ends: '261212', rounds: true },
  { name: 'Season 11', ends: '261007', rounds: false },
];
const ACC_CATEGORY_ORDER = ['PRO', 'PROAM', 'Other'];
const accCategoryRank = c => { const i = ACC_CATEGORY_ORDER.indexOf(c); return i === -1 ? 99 : i; };

function accSeasonOf(s) {
  const cat = s.category || 'Other';
  if (cat !== 'PRO' && cat !== 'PROAM') return 'Other';
  const date = String(s.id || '').slice(0, 6);
  for (const season of ACC_SEASONS) {
    const start = season.starts && season.starts[cat];
    const started = !season.starts || (start && date >= start);
    const notEnded = !season.ends || date < season.ends;
    if (started && notEnded) return season.name;
  }
  return 'Other';
}

// Tag every ACC session with its season, and number the rounds (one round per race
// night, counted separately for PRO and PROAM) in the seasons that have rounds: true.
function tagAccSessions(list) {
  list.forEach(s => { s.accSeason = accSeasonOf(s); s.accRound = null; });
  for (const season of ACC_SEASONS.filter(x => x.rounds)) {
    for (const cat of ['PRO', 'PROAM']) {
      const inSeason = list.filter(s => s.accSeason === season.name && s.category === cat);
      const dates = [...new Set(inSeason.map(s => String(s.id).slice(0, 6)))].sort();
      inSeason.forEach(s => { s.accRound = dates.indexOf(String(s.id).slice(0, 6)) + 1; });
    }
  }
  // On a date with more than one race, call them Race 1, Race 2 ... in the order they ran.
  list.forEach(s => { s.displayName = s.sessionName; });
  const nights = new Map();
  list.filter(s => String(s.sessionType || '').startsWith('R')).forEach(s => {
    const key = String(s.id).slice(0, 6) + '|' + (s.category || 'Other');
    if (!nights.has(key)) nights.set(key, []);
    nights.get(key).push(s);
  });
  nights.forEach(races => {
    if (races.length > 1) {
      races.sort((a, b) => String(a.id).localeCompare(String(b.id)));
      races.forEach((s, i) => { s.displayName = 'Race ' + (i + 1); });
    }
  });
  // Newest first (file names start with the date and time, so this is a text sort).
  return list.sort((a, b) => String(b.id).localeCompare(String(a.id)));
}

// Order of the division buttons (first = leftmost). Anything not listed goes after these.
const DIVISION_ORDER = ['LMP3', 'Mixed Class'];
const divisionRank = d => { const i = DIVISION_ORDER.indexOf(d); return i === -1 ? 99 : i; };
let ACTIVE_CLASS = 'Overall';
let ACTIVE_VIEW = 'results';

// LMU leaderboards (fastest laps / race pace across every uploaded session)
let LB_SEASON = 'All';
let LB_TRACK = null;
let LB_CLASS = null;
let LB_TYPE = 'laps';          // 'laps' | 'pace'

async function fetchJson(path) {
  try {
    const res = await fetch(path, { cache: 'no-store' });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function load() {
  const [accData, lmuData, importData] = await Promise.all([
    PAGE === 'leaderboards' ? Promise.resolve(null) : fetchJson('data/acc-results.json'),
    fetchJson('data/lmu-results.json'),
    fetchJson('data/lmu-imports.json'),
  ]);

  // LMU results can come from two places: SimGrid pages (data/lmu-results.json)
  // and uploaded game result files (data/lmu-imports.json). Where a season has
  // uploaded files, those are used for that whole season, because the SimGrid
  // pages only show logged-out visitors the top 5 of each class.
  const imported = (importData && importData.sessions) || [];
  const importedSeasons = new Set(imported.map(x => x.season));
  const scraped = ((lmuData && lmuData.sessions) || []).filter(x => !importedSeasons.has(x.season));

  // Newest first: latest season, then latest session within it.
  const lmuSessions = [...scraped, ...imported]
    .map((x, i) => ({ x, i }))
    .sort((a, b) =>
      (b.x.seasonOrder ?? 0) - (a.x.seasonOrder ?? 0) ||
      (a.x.startTime && b.x.startTime ? b.x.startTime.localeCompare(a.x.startTime) : b.i - a.i))
    .map(e => e.x);

  const lastLmu = [lmuData?.lastSync, importData?.lastSync].filter(Boolean).sort().pop() ?? null;

  DATA = {
    sessions: [...tagAccSessions((accData && accData.sessions) || []), ...lmuSessions],
    accLastSync: accData?.lastSync ?? null,
    lmuLastSync: lastLmu,
  };
  render();
}

function formatSyncTime(iso) {
  if (!iso) return 'Not synced yet';
  const d = new Date(iso);
  return 'Last synced ' + d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

function render() {
  const allSessions = DATA.sessions || [];

  // ACC | LMU buttons (results page only; the leaderboards page is LMU only)
  document.getElementById('game-tabs').innerHTML = PAGE === 'leaderboards' ? '' : ['ACC', 'LMU'].map(g => `
    <button class="game-tab" data-game="${g}" aria-selected="${g === GAME}">${g}</button>
  `).join('');
  document.querySelectorAll('.game-tab').forEach(btn => {
    btn.addEventListener('click', () => {
      GAME = btn.dataset.game;
      ACTIVE_ID = null;
      ACTIVE_CATEGORY = 'All';
      ACTIVE_SEASON = 'All';
      ACTIVE_DIVISION = null;
      ACTIVE_CLASS = 'Overall';
      render();
    });
  });

  document.getElementById('sync-note').textContent =
    formatSyncTime(GAME === 'ACC' ? DATA.accLastSync : DATA.lmuLastSync);

  const gameSessions = allSessions.filter(s => s.game === GAME);

  // LMU only: Results | Leaderboards (two separate pages, so these are links).
  const modeBox = document.getElementById('mode-tabs');
  modeBox.innerHTML = '';

  if (gameSessions.length === 0) {
    document.getElementById('category-tabs').innerHTML = '';
    document.getElementById('division-tabs').innerHTML = '';
    document.getElementById('session-tabs').innerHTML = '';
    document.getElementById('board').innerHTML = `
      <div class="empty">
        <h2>Waiting on the first ${GAME} sync</h2>
        <p>Once the sync workflow finds new results, sessions will show up here automatically.<br>
        Data source: <code>data/acc-results.json</code> / <code>data/lmu-results.json</code></p>
      </div>`;
    return;
  }

  if (GAME === 'LMU') {
    modeBox.innerHTML = [['index.html', 'Results'], ['leaderboards.html', 'Leaderboards']].map(([href, label]) => `
      <a class="mode-tab" href="${href}" aria-selected="${(href === 'leaderboards.html') === (PAGE === 'leaderboards')}">${label}</a>
    `).join('');
  }
  if (PAGE === 'leaderboards') {
    document.getElementById('category-tabs').innerHTML = '';
    document.getElementById('division-tabs').innerHTML = '';
    document.getElementById('session-tabs').innerHTML = '';
    renderLeaderboards(gameSessions);
    return;
  }

  // ACC has a PRO/PROAM (Wed/Thu) category split; LMU has a season split
  // (multiple championships tracked over time). Both reuse the same
  // #category-tabs element/styling since visually they're the same idea.
  if (GAME === 'ACC') {
    const names = ACC_SEASONS.map(x => x.name).filter(n => gameSessions.some(s => s.accSeason === n));
    const seasons = ['All', ...names, ...(gameSessions.some(s => s.accSeason === 'Other') ? ['Other'] : [])];
    if (!seasons.includes(ACTIVE_SEASON)) ACTIVE_SEASON = 'All';
    document.getElementById('category-tabs').innerHTML = seasons.map(season => `
      <button class="category-tab" data-season="${season}" aria-selected="${season === ACTIVE_SEASON}">${season}</button>
    `).join('');
    document.querySelectorAll('.category-tab').forEach(btn => {
      btn.addEventListener('click', () => {
        ACTIVE_SEASON = btn.dataset.season;
        ACTIVE_CATEGORY = 'All';
        ACTIVE_ID = null;
        ACTIVE_CLASS = 'Overall';
        render();
      });
    });
  } else {
    const seasonOrder = new Map();
    gameSessions.forEach(s => seasonOrder.set(s.season || 'Other', s.seasonOrder ?? 0));
    const seasons = ['All', ...[...seasonOrder.entries()].sort((a, b) => b[1] - a[1]).map(([label]) => label)];
    document.getElementById('category-tabs').innerHTML = seasons.map(season => `
      <button class="category-tab" data-season="${season}" aria-selected="${season === ACTIVE_SEASON}">${season}</button>
    `).join('');
    document.querySelectorAll('.category-tab').forEach(btn => {
      btn.addEventListener('click', () => {
        ACTIVE_SEASON = btn.dataset.season;
        ACTIVE_DIVISION = null;
        ACTIVE_ID = null;
        ACTIVE_CLASS = 'Overall';
        render();
      });
    });
  }

  let sessions = GAME === 'ACC'
    ? (ACTIVE_SEASON !== 'All' ? gameSessions.filter(s => s.accSeason === ACTIVE_SEASON) : gameSessions)
    : (ACTIVE_SEASON !== 'All' ? gameSessions.filter(s => (s.season || 'Other') === ACTIVE_SEASON) : gameSessions);

  // Some LMU seasons run more than one night (e.g. an LMP3 night and a Mixed Class
  // night). With a season picked, a second row of buttons switches between them.
  // With "All" seasons showing, the division is added to each session's label instead.
  const divisionBox = document.getElementById('division-tabs');
  divisionBox.innerHTML = '';
  let showDivisionInTabs = false;
  if (GAME === 'ACC') {
    const cats = [...new Set(sessions.map(s => s.category || 'Other'))].sort((a, b) => accCategoryRank(a) - accCategoryRank(b));
    if (cats.length > 1) {
      if (ACTIVE_CATEGORY !== 'All' && !cats.includes(ACTIVE_CATEGORY)) ACTIVE_CATEGORY = 'All';
      divisionBox.innerHTML = ['All', ...cats].map(c => `
        <button class="division-tab" data-cat="${c}" aria-selected="${c === ACTIVE_CATEGORY}">${c}</button>
      `).join('');
      divisionBox.querySelectorAll('.division-tab').forEach(btn => {
        btn.addEventListener('click', () => {
          ACTIVE_CATEGORY = btn.dataset.cat;
          ACTIVE_ID = null;
          ACTIVE_CLASS = 'Overall';
          render();
        });
      });
      if (ACTIVE_CATEGORY !== 'All') sessions = sessions.filter(s => (s.category || 'Other') === ACTIVE_CATEGORY);
    } else {
      ACTIVE_CATEGORY = 'All';
    }
  }
  if (GAME === 'LMU' && sessions.some(x => x.division)) {
    if (ACTIVE_SEASON === 'All') {
      showDivisionInTabs = true;
    } else {
      const divisions = [...new Set(sessions.map(x => x.division || 'Other'))]
        .sort((a, b) => divisionRank(a) - divisionRank(b) || a.localeCompare(b));
      if (!divisions.includes(ACTIVE_DIVISION)) ACTIVE_DIVISION = sessions[0].division || 'Other'; // newest session's division
      divisionBox.innerHTML = divisions.map(d => `
        <button class="division-tab" data-division="${esc(d)}" aria-selected="${d === ACTIVE_DIVISION}">${esc(d)}</button>
      `).join('');
      divisionBox.querySelectorAll('.division-tab').forEach(btn => {
        btn.addEventListener('click', () => {
          ACTIVE_DIVISION = btn.dataset.division;
          ACTIVE_ID = null;
          ACTIVE_CLASS = 'Overall';
          render();
        });
      });
      sessions = sessions.filter(x => (x.division || 'Other') === ACTIVE_DIVISION);
    }
  }

  if (sessions.length === 0) {
    document.getElementById('session-tabs').innerHTML = '';
    const activeLabel = GAME === 'ACC' ? (ACTIVE_CATEGORY !== 'All' ? ACTIVE_CATEGORY : ACTIVE_SEASON) : ACTIVE_SEASON;
    document.getElementById('board').innerHTML = `<div class="empty"><h2>No ${activeLabel} sessions yet</h2></div>`;
    return;
  }

  if (!ACTIVE_ID || !sessions.find(s => s.id === ACTIVE_ID)) {
    ACTIVE_ID = sessions[0].id;
  }

  document.getElementById('session-tabs').innerHTML = sessions.map(s => `
    <button class="session-tab" data-id="${s.id}" aria-selected="${s.id === ACTIVE_ID}">
      <span class="tab-main">${s.displayName || s.sessionName}<span class="track">${s.accRound ? (ACTIVE_CATEGORY === 'All' ? s.category + ' ' : '') + 'Round ' + s.accRound + ' · ' : ''}${s.trackName}${showDivisionInTabs && s.division ? ' · ' + esc(s.division) : ''}</span></span>
      <span class="date">${s.sessionDate || ''}</span>
    </button>
  `).join('');

  document.querySelectorAll('.session-tab').forEach(btn => {
    btn.addEventListener('click', () => {
      ACTIVE_ID = btn.dataset.id;
      ACTIVE_CLASS = 'Overall';
      render();
    });
  });

  const session = sessions.find(s => s.id === ACTIVE_ID);
  renderBoard(session);
}

function renderBoard(session) {
  if (session.game === 'LMU') {
    renderLmuBoard(session);
  } else {
    renderAccBoard(session);
  }
}

// ---- ACC: single flat `standings` array, with a combined "Overall" view ----
function renderAccBoard(session) {
  const isRace = session.sessionType.startsWith('R');
  const classes = ['Overall', ...new Set(session.standings.map(s => s.driverClass))];

  const rows = ACTIVE_CLASS === 'Overall'
    ? session.standings
    : session.standings.filter(s => s.driverClass === ACTIVE_CLASS);

  const leaderRef = rows[0]?.referenceTimeMs;
  const fastestMs = Math.min(...rows.map(r => r.bestLapMs ?? Infinity));

  const displayRows = rows.map((s, i) => {
    const position = ACTIVE_CLASS === 'Overall' ? s.position : s.classPosition;
    let gap = s.gap;
    if (ACTIVE_CLASS !== 'Overall') {
      const gapMs = (s.referenceTimeMs != null && leaderRef != null) ? s.referenceTimeMs - leaderRef : null;
      gap = i === 0 ? '-' : formatGap(gapMs);
    }
    return { ...s, position, gap, isFastestInView: s.bestLapMs === fastestMs };
  });

  const maxGapMs = Math.max(1, ...displayRows.map(s => (s.gap && s.gap !== '-') ? parseGapMs(s.gap) : 0));

  const rowsHtml = displayRows.map(s => {
    const gapMs = (s.gap && s.gap !== '-') ? parseGapMs(s.gap) : 0;
    const barPct = maxGapMs ? Math.min(100, (gapMs / maxGapMs) * 100) : 0;
    return `
      <tr>
        <td class="pos">${s.position}</td>
        <td class="num">#${s.raceNumber ?? '–'}</td>
        <td class="driver">
          ${s.driver}${s.hasMandatoryPitstopIssue ? '<span class="pit-flag">NO PIT</span>' : ''}
          <span class="car">${s.car} · ${s.driverClass}</span>
        </td>
        <td class="num">${s.laps ?? '–'}</td>
        <td class="time ${s.isFastestInView ? 'best' : ''}">${s.bestLap ?? '–'}</td>
        <td>
          <div class="gap-cell">
            <div class="gap-bar-track"><div class="gap-bar-fill" style="width:${barPct}%"></div></div>
            <span class="gap-value">${s.gap}</span>
          </div>
        </td>
      </tr>`;
  }).join('');

  document.getElementById('board').innerHTML = `
    <div class="board-head">
      <h2>${session.displayName || session.sessionName} — ${session.trackName}</h2>
      <span class="meta">${session.accRound ? 'Round ' + session.accRound + ' · ' : ''}${session.isWetSession ? 'Wet' : 'Dry'} · ${session.penaltyCount} penalt${session.penaltyCount === 1 ? 'y' : 'ies'}</span>
    </div>
    <div class="class-tabs">
      ${classes.map(cls => `<button class="class-tab" data-class="${cls}" aria-selected="${cls === ACTIVE_CLASS}">${cls}</button>`).join('')}
    </div>
    <div class="table-scroll">
    <table>
      <thead>
        <tr>
          <th>Pos</th><th>No.</th><th>Driver</th><th>Laps</th><th>Best lap</th>
          <th>${isRace ? 'Gap' : 'Gap to P1'}</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>
    </div>
  `;

  document.querySelectorAll('.class-tab').forEach(btn => {
    btn.addEventListener('click', () => {
      ACTIVE_CLASS = btn.dataset.class;
      renderAccBoard(session);
    });
  });
}

// ---- LMU: classes kept fully separate, no combined "Overall" view ----
function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function fmtLap(ms) {
  if (ms == null) return '–';
  const m = Math.floor(ms / 60000);
  const sec = Math.floor((ms % 60000) / 1000);
  return `${m}:${String(sec).padStart(2, '0')}.${String(Math.round(ms % 1000)).padStart(3, '0')}`;
}
const fmtSector = ms => (ms == null ? '–' : (ms / 1000).toFixed(3));
const fmtDelta = ms => (ms == null ? '–' : ms === 0 ? '-' : `+${(ms / 1000).toFixed(3)}`);

const VIEW_LABELS = { results: 'Results', pace: 'Race pace', sectors: 'Sectors' };

// Stewards' penalties, shown as a visible line (a hover tooltip wouldn't work on a phone).
function penaltyLine(s) {
  let text = [s.status === 'DSQ' ? 'Disqualified' : null, s.penaltyNote].filter(Boolean).join(' · ');
  if (s.penaltyReason) text += (text ? ' — ' : '') + s.penaltyReason;
  if (text && s.originalClassPosition && s.status !== 'DSQ') text += ` (was P${s.originalClassPosition})`;
  return text ? `<span class="pen-line">${esc(text)}</span>` : '';
}

function driverCell(s) {
  const flag = s.status && s.status !== 'FINISHED'
    ? `<span class="status-flag"${s.statusNote ? ` title="${esc(s.statusNote)}"` : ''}>${esc(s.status)}</span>` : '';
  return `<td class="driver">${esc(s.driver)}${flag}<span class="car">${esc(s.car || '')}</span>${penaltyLine(s)}</td>`;
}

// The standard results table (same as before).
function lmuResultsView(rows, isRace) {
  const leaderRef = rows[0]?.referenceTimeMs;
  const fastestMs = Math.min(...rows.map(r => r.bestLapMs ?? Infinity));
  const maxGapMs = Math.max(1, ...rows.map(r => {
    if (isRace) return parseRaceGapMs(r.gapDisplay) || 0;
    if (r.referenceTimeMs == null || leaderRef == null) return 0;
    return Math.max(0, r.referenceTimeMs - leaderRef);
  }));

  const body = rows.map((s, i) => {
    let gapDisplay, barPct;
    if (isRace) {
      gapDisplay = i === 0 ? '-' : (s.status !== 'FINISHED' ? s.status : (s.gapDisplay || '–'));
      const gapMs = parseRaceGapMs(s.gapDisplay);
      barPct = gapMs ? Math.min(100, (gapMs / maxGapMs) * 100) : (i === 0 ? 0 : 100);
    } else {
      const gapMs = (s.referenceTimeMs != null && leaderRef != null) ? s.referenceTimeMs - leaderRef : null;
      gapDisplay = i === 0 ? '-' : (s.status !== 'FINISHED' ? s.status : formatGap(gapMs));
      barPct = (maxGapMs && gapMs) ? Math.min(100, (gapMs / maxGapMs) * 100) : 0;
    }
    const isFastest = s.bestLapMs != null && s.bestLapMs === fastestMs;
    return `
      <tr>
        <td class="pos">${s.position}</td>
        <td class="num">#${esc(s.raceNumber ?? '–')}</td>
        ${driverCell(s)}
        <td class="num">${s.laps ?? '–'}</td>
        <td class="time ${isFastest ? 'best' : ''}">${s.bestLap ?? '–'}</td>
        <td>
          <div class="gap-cell">
            <div class="gap-bar-track"><div class="gap-bar-fill" style="width:${barPct}%"></div></div>
            <span class="gap-value">${gapDisplay}</span>
          </div>
        </td>
      </tr>`;
  }).join('');

  return {
    head: `<th>Pos</th><th>No.</th><th>Driver</th><th>Laps</th><th>Best lap</th><th>${isRace ? 'Gap' : 'Gap to P1'}</th>`,
    body,
  };
}

// Race pace: average of clean laps (no lap 1, pit laps, out-laps or laps >107% of the driver's median).
function lmuPaceView(rows) {
  const bestPace = Math.min(...rows.map(r => r.avgPaceMs ?? Infinity));
  const body = rows.map(s => {
    const g = s.positionsGained;
    const moved = g == null ? '–' : g > 0 ? `<span class="up">▲${g}</span>` : g < 0 ? `<span class="down">▼${-g}</span>` : '–';
    return `
      <tr>
        <td class="pos">${s.position}</td>
        <td class="num">#${esc(s.raceNumber ?? '–')}</td>
        ${driverCell(s)}
        <td class="time ${s.avgPaceMs != null && s.avgPaceMs === bestPace ? 'best' : ''}">${fmtLap(s.avgPaceMs)}</td>
        <td class="num nw">${fmtDelta(s.paceGapMs)}</td>
        <td class="num nw">${s.consistencyMs != null ? '±' + (s.consistencyMs / 1000).toFixed(2) + 's' : '–'}</td>
        <td class="num">${s.pitstops ?? '–'}</td>
        <td class="num nw">${esc(s.tyres || '–')}</td>
        <td class="num nw">${s.topSpeed != null ? Math.round(s.topSpeed) + ' km/h' : '–'}</td>
        <td class="num">${s.gridPosition ?? '–'}</td>
        <td class="num">${moved}</td>
      </tr>`;
  }).join('');
  return {
    head: '<th>Pos</th><th>No.</th><th>Driver</th><th>Avg pace</th><th>Gap to best</th><th>Consistency</th><th>Pits</th><th>Tyres</th><th>Top speed</th><th>Start</th><th>+/-</th>',
    body,
  };
}

// Best sector times and the "ideal lap" (best S1 + best S2 + best S3).
function lmuSectorsView(rows) {
  const minOf = k => Math.min(...rows.map(r => r[k] ?? Infinity));
  const best = { s1: minOf('bestS1Ms'), s2: minOf('bestS2Ms'), s3: minOf('bestS3Ms'), ideal: minOf('idealLapMs'), lap: minOf('bestLapMs') };
  const cell = (v, b, fmt) => `<td class="time ${v != null && v === b ? 'best' : ''}">${fmt(v)}</td>`;
  const body = rows.map(s => `
      <tr>
        <td class="pos">${s.position}</td>
        <td class="num">#${esc(s.raceNumber ?? '–')}</td>
        ${driverCell(s)}
        ${cell(s.bestS1Ms, best.s1, fmtSector)}
        ${cell(s.bestS2Ms, best.s2, fmtSector)}
        ${cell(s.bestS3Ms, best.s3, fmtSector)}
        ${cell(s.idealLapMs, best.ideal, fmtLap)}
        ${cell(s.bestLapMs, best.lap, fmtLap)}
      </tr>`).join('');
  return {
    head: '<th>Pos</th><th>No.</th><th>Driver</th><th>Best S1</th><th>Best S2</th><th>Best S3</th><th>Ideal lap</th><th>Best lap</th>',
    body,
  };
}

function renderLmuBoard(session) {
  const isRace = session.sessionType === 'R';
  const classNames = Object.keys(session.standingsByClass || {});

  if (classNames.length === 0) {
    document.getElementById('board').innerHTML = `<div class="empty"><h2>No results in this session</h2></div>`;
    return;
  }

  if (ACTIVE_CLASS === 'Overall' || !classNames.includes(ACTIVE_CLASS)) {
    ACTIVE_CLASS = classNames[0];
  }

  // Sessions built from the game's result files carry lap-by-lap data, so they
  // get extra views. Sessions from SimGrid pages only have the results table.
  const views = session.source !== 'xml' ? ['results'] : isRace ? ['results', 'pace', 'sectors'] : ['results', 'sectors'];
  if (!views.includes(ACTIVE_VIEW)) ACTIVE_VIEW = 'results';

  const rows = session.standingsByClass[ACTIVE_CLASS] || [];
  const table = ACTIVE_VIEW === 'pace' ? lmuPaceView(rows)
    : ACTIVE_VIEW === 'sectors' ? lmuSectorsView(rows)
    : lmuResultsView(rows, isRace);

  const viewTabs = views.length > 1
    ? `<div class="view-tabs">${views.map(v => `<button class="view-tab" data-view="${v}" aria-selected="${v === ACTIVE_VIEW}">${VIEW_LABELS[v]}</button>`).join('')}</div>`
    : '';
  const duration = isRace && session.raceMinutes ? `${session.raceMinutes} min · ` : '';

  document.getElementById('board').innerHTML = `
    <div class="board-head">
      <h2>${esc(session.sessionName)} — ${esc(session.trackName)}</h2>
      <span class="meta">${session.division ? esc(session.division) + ' · ' : ''}${duration}${session.totalDrivers ?? rows.length} driver(s)</span>
    </div>
    <div class="class-tabs">
      ${classNames.map(cls => `<button class="class-tab" data-class="${esc(cls)}" aria-selected="${cls === ACTIVE_CLASS}">${esc(cls)}</button>`).join('')}
    </div>
    ${viewTabs}
    <div class="table-scroll">
    <table>
      <thead><tr>${table.head}</tr></thead>
      <tbody>${table.body}</tbody>
    </table>
    </div>
  `;

  document.querySelectorAll('.class-tab').forEach(btn => {
    btn.addEventListener('click', () => {
      ACTIVE_CLASS = btn.dataset.class;
      renderLmuBoard(session);
    });
  });
  document.querySelectorAll('.view-tab').forEach(btn => {
    btn.addEventListener('click', () => {
      ACTIVE_VIEW = btn.dataset.view;
      renderLmuBoard(session);
    });
  });
}

// ---- LMU leaderboards: fastest laps and race pace, per track and class ----
const LB_CLASS_ORDER = ['Hypercar', 'LMP2', 'LMP3', 'LMGT3'];
const lbClassRank = c => { const i = LB_CLASS_ORDER.indexOf(c); return i === -1 ? 99 : i; };
const LB_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sept', 'Oct', 'Nov', 'Dec'];
const LB_MIN_PACE_LAPS = 5;        // a pace entry needs at least this many clean laps...
const LB_MIN_PACE_SHARE = 0.5;     // ...and at least this share of the class's most clean laps in that race

// Laps are only comparable on the same layout, so a "track" is the layout name.
const lbTrackKey = s => s.trackCourse || s.venue || s.trackName;
// The label is the layout name written in the game's own file (e.g. "Fuji Speedway Classic"), so it is
// the same for every track and two layouts of one venue can never look alike. If a file has no layout
// name, fall back to the round's folder name without its "Round 1" prefix.
const lbTrackLabel = s => String(s.trackCourse || s.venue || '').trim()
  || (String(s.trackName || '').replace(/^round\s*\d+\s*[-–:.]?\s*/i, '').trim())
  || s.trackName || 'Unknown track';
const lbRoundOf = s => (String(s.trackName || '').match(/^round\s*\d+/i) || [''])[0].replace(/^round\s*(\d+)/i, 'Round $1');
const lbDriverKey = r => String(r.driver || '').trim().toLowerCase();
const lbTime = (iso, fallbackIso) => { const t = Date.parse(iso || fallbackIso || ''); return Number.isFinite(t) ? t : Infinity; };

// UK time, e.g. "8 Sept 2026, 20:25". Built from parts so the month names are the same in every browser.
function lbUkParts(iso) {
  const d = new Date(iso);
  if (isNaN(d)) return null;
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/London', day: 'numeric', month: 'numeric', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(d).map(p => [p.type, p.value]));
  return { date: `${parseInt(parts.day, 10)} ${LB_MONTHS[parseInt(parts.month, 10) - 1]} ${parts.year}`, time: `${parts.hour}:${parts.minute}` };
}
const lbDateOnly = iso => (lbUkParts(iso) || {}).date || '–';
const lbDateTime = (iso, sessionIso) => {
  const p = lbUkParts(iso);
  if (p) return `${p.date}, ${p.time}`;
  return lbDateOnly(sessionIso); // no lap timestamp: fall back to the session's date
};

function lbSessionLabel(s) {
  const round = lbRoundOf(s);
  const where = [s.season, s.division, round].filter(Boolean).join(' · ');
  return { name: s.sessionName || (s.sessionType === 'R' ? 'Race' : 'Qualifying'), where };
}

// Each driver's single best lap at this track in this class, from qualifying or any race.
function lbFastest(sessions, cls) {
  const best = new Map();
  for (const s of sessions) {
    for (const r of (s.standingsByClass || {})[cls] || []) {
      if (r.status === 'DSQ' || r.bestLapMs == null) continue;
      const cand = { r, s, ms: r.bestLapMs, when: lbTime(r.bestLapAt, s.startTime) };
      const key = lbDriverKey(r);
      const cur = best.get(key);
      if (!cur || cand.ms < cur.ms || (cand.ms === cur.ms && cand.when < cur.when)) best.set(key, cand);
    }
  }
  return [...best.values()].sort((a, b) => a.ms - b.ms || a.when - b.when);
}

// Each driver's best race pace at this track in this class (race sessions only).
function lbPace(sessions, cls) {
  const best = new Map();
  for (const s of sessions) {
    if (s.sessionType !== 'R') continue;
    const rows = ((s.standingsByClass || {})[cls] || []).filter(r => r.status !== 'DSQ' && r.avgPaceMs != null);
    if (!rows.length) continue;
    // a short race can't top the table: enough clean laps, relative to the class's most in this race
    const most = Math.max(...rows.map(r => r.paceLapsUsed ?? 0));
    const need = Math.max(LB_MIN_PACE_LAPS, LB_MIN_PACE_SHARE * most);
    for (const r of rows) {
      if ((r.paceLapsUsed ?? 0) < need) continue;
      const cand = { r, s, ms: r.avgPaceMs, when: lbTime(s.startTime) };
      const key = lbDriverKey(r);
      const cur = best.get(key);
      if (!cur || cand.ms < cur.ms || (cand.ms === cur.ms && cand.when < cur.when)) best.set(key, cand);
    }
  }
  return [...best.values()].sort((a, b) => a.ms - b.ms || a.when - b.when);
}

function lbGap(ms, leaderMs, i) {
  if (i === 0) return '-';
  const d = ms - leaderMs;
  return d === 0 ? '+0.000' : formatGap(d);
}

function lbFastestTable(entries) {
  const leader = entries[0]?.ms;
  const body = entries.map((e, i) => {
    const lab = lbSessionLabel(e.s);
    return `
      <tr>
        <td class="pos">${i + 1}</td>
        <td class="driver">${esc(e.r.driver)}</td>
        <td class="num">${esc(e.r.car || '–')}</td>
        <td class="time nw ${i === 0 ? 'best' : ''}">${fmtLap(e.ms)}</td>
        <td class="num nw">${lbGap(e.ms, leader, i)}</td>
        <td class="num">${esc(lab.name)}<span class="lb-sub">${esc(lab.where)}</span></td>
        <td class="num nw">${esc(lbDateTime(e.r.bestLapAt, e.s.startTime))}</td>
        <td class="num nw">${esc(e.s.gameVersion || '–')}</td>
      </tr>`;
  }).join('');
  return {
    head: '<th>Pos</th><th>Driver</th><th>Car</th><th>Lap time</th><th>Gap</th><th>Set in</th><th>Date &amp; time set</th><th>LMU version</th>',
    body,
  };
}

function lbPaceTable(entries) {
  const leader = entries[0]?.ms;
  const body = entries.map((e, i) => {
    const lab = lbSessionLabel(e.s);
    return `
      <tr>
        <td class="pos">${i + 1}</td>
        <td class="driver">${esc(e.r.driver)}</td>
        <td class="num">${esc(e.r.car || '–')}</td>
        <td class="time nw ${i === 0 ? 'best' : ''}">${fmtLap(e.ms)}</td>
        <td class="num nw">${lbGap(e.ms, leader, i)}</td>
        <td class="num nw">${e.r.consistencyMs != null ? '±' + (e.r.consistencyMs / 1000).toFixed(2) + 's' : '–'}</td>
        <td class="num">${e.r.paceLapsUsed ?? '–'}</td>
        <td class="num">${esc(lab.name)}<span class="lb-sub">${esc(lab.where)}</span></td>
        <td class="num nw">${esc(lbDateOnly(e.s.startTime))}</td>
        <td class="num nw">${esc(e.s.gameVersion || '–')}</td>
      </tr>`;
  }).join('');
  return {
    head: '<th>Pos</th><th>Driver</th><th>Car</th><th>Avg pace</th><th>Gap</th><th>Consistency</th><th>Laps</th><th>Race</th><th>Race date</th><th>LMU version</th>',
    body,
  };
}

function renderLeaderboards(gameSessions) {
  const board = document.getElementById('board');
  const xml = gameSessions.filter(s => s.source === 'xml');
  if (!xml.length) {
    board.innerHTML = `<div class="empty"><h2>No leaderboard data yet</h2>
      <p>Leaderboards are built from uploaded game result files, which hold every lap.<br>
      Upload some under <code>lmu-imports/</code> and they will appear here.</p></div>`;
    return;
  }

  // Season
  const seasonOrder = new Map();
  xml.forEach(s => seasonOrder.set(s.season || 'Other', s.seasonOrder ?? 0));
  const seasons = ['All', ...[...seasonOrder.entries()].sort((a, b) => b[1] - a[1]).map(([label]) => label)];
  if (!seasons.includes(LB_SEASON)) LB_SEASON = 'All';
  const inSeason = LB_SEASON === 'All' ? xml : xml.filter(s => (s.season || 'Other') === LB_SEASON);

  // Track: alphabetical, defaulting to the one raced most recently
  const tracks = new Map(); // key -> { label, latest }
  for (const s of inSeason) {
    const t = lbTime(s.startTime);
    const k = lbTrackKey(s);
    const cur = tracks.get(k);
    if (!cur || (Number.isFinite(t) && (t > cur.latest || !Number.isFinite(cur.latest)))) tracks.set(k, { label: lbTrackLabel(s), latest: t });
  }
  const trackList = [...tracks.entries()].sort((a, b) => a[1].label.localeCompare(b[1].label));
  if (!tracks.has(LB_TRACK)) {
    const newest = [...tracks.entries()].reduce((m, e) => (m == null || (Number.isFinite(e[1].latest) ? e[1].latest : -Infinity) > (Number.isFinite(m[1].latest) ? m[1].latest : -Infinity) ? e : m), null);
    LB_TRACK = newest ? newest[0] : null;
  }
  const trackSessions = inSeason.filter(s => lbTrackKey(s) === LB_TRACK);

  // Class
  const classes = [...new Set(trackSessions.flatMap(s => Object.keys(s.standingsByClass || {})))]
    .sort((a, b) => lbClassRank(a) - lbClassRank(b) || a.localeCompare(b));
  if (!classes.includes(LB_CLASS)) LB_CLASS = classes[0] || null;

  const entries = LB_CLASS == null ? [] : (LB_TYPE === 'pace' ? lbPace(trackSessions, LB_CLASS) : lbFastest(trackSessions, LB_CLASS));
  const table = LB_TYPE === 'pace' ? lbPaceTable(entries) : lbFastestTable(entries);
  const trackLabel = tracks.get(LB_TRACK)?.label || '';

  const pills = (items, attr, active, extra = '') => items.map(([value, label]) =>
    `<button class="lb-pill ${extra}" data-${attr}="${esc(value)}" aria-selected="${value === active}">${esc(label)}</button>`).join('');

  board.innerHTML = `
    <div class="board-head">
      <h2>Leaderboards — ${esc(trackLabel)}</h2>
      <span class="meta">${esc(LB_CLASS || '')}${entries.length ? ' · ' + entries.length + ' driver' + (entries.length === 1 ? '' : 's') : ''}</span>
    </div>
    <div class="lb-filters">
      <div class="lb-row"><span class="lb-label">Season</span>${pills(seasons.map(x => [x, x]), 'season', LB_SEASON)}</div>
      <div class="lb-row"><span class="lb-label">Track</span>${pills(trackList.map(([k, v]) => [k, v.label]), 'track', LB_TRACK)}</div>
      <div class="lb-row"><span class="lb-label">Class</span>${pills(classes.map(c => [c, c]), 'class', LB_CLASS, 'cls')}</div>
    </div>
    <div class="view-tabs">
      <button class="view-tab" data-type="laps" aria-selected="${LB_TYPE === 'laps'}">Fastest laps</button>
      <button class="view-tab" data-type="pace" aria-selected="${LB_TYPE === 'pace'}">Race pace</button>
    </div>
    ${entries.length ? `
    <div class="table-scroll">
      <table class="lb">
        <thead><tr>${table.head}</tr></thead>
        <tbody>${table.body}</tbody>
      </table>
    </div>` : `<div class="empty"><h2>Nothing to show yet</h2><p>${LB_TYPE === 'pace' ? 'No driver has enough clean race laps here yet.' : 'No timed laps for this class at this track.'}</p></div>`}
    <div class="lb-note">
      Times are UK time.
      ${LB_TYPE === 'pace'
        ? `Race pace is each driver's best race at this track: the average of their clean laps (no lap 1, pit laps, the lap after a pit stop, or laps slower than 107% of their own median). A race only counts with at least ${LB_MIN_PACE_LAPS} clean laps and half the class's most clean laps, so a short race can't top the table. Disqualified drivers are left out.`
        : `Each driver's single best lap at this track, from qualifying or any race. Disqualified drivers are left out; if two laps tie exactly, the one set first stays ahead.`}
      Only sessions loaded from the game's result files are included.
    </div>
  `;

  const on = (sel, fn) => board.querySelectorAll(sel).forEach(btn => btn.addEventListener('click', () => fn(btn)));
  on('[data-season]', b => { LB_SEASON = b.dataset.season; renderLeaderboards(gameSessions); });
  on('[data-track]', b => { LB_TRACK = b.dataset.track; renderLeaderboards(gameSessions); });
  on('[data-class]', b => { LB_CLASS = b.dataset.class; renderLeaderboards(gameSessions); });
  on('[data-type]', b => { LB_TYPE = b.dataset.type; renderLeaderboards(gameSessions); });
}

function formatGap(ms) {
  if (ms == null) return '–';
  if (ms <= 0) return '-';
  const totalMs = Math.round(ms);
  const minutes = Math.floor(totalMs / 60000);
  const seconds = ((totalMs % 60000) / 1000).toFixed(3);
  return minutes > 0 ? `+${minutes}:${seconds.padStart(6, '0')}` : `+${seconds}`;
}

function parseGapMs(gapStr) {
  // "+1:23.456" or "+12.345"
  const clean = gapStr.replace('+', '');
  const parts = clean.split(':');
  if (parts.length === 2) {
    return (parseInt(parts[0], 10) * 60 + parseFloat(parts[1])) * 1000;
  }
  return parseFloat(clean) * 1000;
}

// Parses SimGrid's own race gap text ("+39.800", "+1:38.461") back to ms for
// the proportional gap bar. Lap-based gaps ("+2 Laps") can't convert to a
// time, so those just render a full bar to visually flag "laps behind".
function parseRaceGapMs(gapText) {
  if (!gapText) return null;
  if (/lap/i.test(gapText)) return null;
  return parseGapMs(gapText);
}

load();

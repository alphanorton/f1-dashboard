const fs = require('node:fs');
const path = require('node:path');
const root = path.join(process.cwd(), 'public', 'data');
const read = (name) => JSON.parse(fs.readFileSync(path.join(root, name), 'utf8'));
const calendar = read('calendar.json');
const results = read('results.json');
const standings = read('standings.json');
const drivers = read('drivers.json');
const constructors = read('constructors.json');
const fastest = read(`fastest_laps_${calendar.season}.json`);
// Detailed per-race datasets are named results_<season>_r<officialRound>.json
// with a matching tyre_stints_<season>_r<officialRound>.json (e.g. the 2026
// Sepang pair, official round 16 = project round 18). Discover every pair
// instead of hardcoding one season/round, so a new detailed dataset for a
// future season is audited automatically. Historical files keep their names.
const detailedPairs = fs.readdirSync(root)
  .map(name => /^results_(\d{4})_r(\d+)\.json$/.exec(name))
  .filter(Boolean)
  .map(match => {
    const [, season, officialRound] = match;
    const stintFile = `tyre_stints_${season}_r${officialRound}.json`;
    return {
      season: Number(season),
      officialRound: Number(officialRound),
      detailed: read(match[0]),
      stints: fs.existsSync(path.join(root, stintFile)) ? read(stintFile) : null,
      stintFile,
    };
  })
  .sort((a, b) => a.season - b.season || a.officialRound - b.officialRound);
let errors = 0;
let warnings = 0;
const fail = (m) => { errors++; console.error(`FAIL  ${m}`); };
const warn = (m) => { warnings++; console.warn(`WARN  ${m}`); };
const pass = (m) => console.log(`PASS  ${m}`);
const assert = (condition, message) => condition ? pass(message) : fail(message);

console.log('=== F1 DASHBOARD DATA INTEGRITY AUDIT ===');

// Track maps: every local map must exist and be a PNG (placeholder SVGs drew wrong circuits), and
// every circuit must carry a well-formed lap record ("m:ss.mmm (Driver, Team, Year)").
{
  const circuits = read('circuits.json').circuits;
  for (const c of circuits) {
    const url = c.trackMapUrl || '';
    if (url.startsWith('/data/')) {
      const ok = url.endsWith('.png') && fs.existsSync(path.join(process.cwd(), 'public', url));
      if (!ok) fail(`${c.id}: track map ${url} is missing or not a PNG`);
    }
    if (!/^\d:\d{2}\.\d{3} \(.+, \d{4}\)$/.test(c.lapRecord || '')) fail(`${c.id}: malformed lap record "${c.lapRecord}"`);
  }
  assert(circuits.every((c) => !(c.trackMapUrl || '').endsWith('.svg')), 'no circuit uses a placeholder SVG track map');
}

// Calendar schema and round integrity.
assert(calendar.season === 2026, 'calendar season is 2026');
assert(Array.isArray(calendar.races) && calendar.races.length > 0, 'calendar has races');
assert(calendar.totalRounds === calendar.races.filter(r => r.status !== 'cancelled').length, 'calendar totalRounds excludes cancelled schedule slots');
const rounds = calendar.races.map(r => r.round);
assert(rounds.every((r, i) => Number.isInteger(r) && r === i + 1), 'calendar round numbers are unique and sequential');
assert(new Set(calendar.races.map(r => r.name)).size === calendar.races.length, 'calendar race names are unique');
assert(calendar.races.every(r => /^\d{4}-\d{2}-\d{2}$/.test(r.date) && !Number.isNaN(Date.parse(r.date))), 'calendar dates use valid ISO dates');
const completed = calendar.races.filter(r => r.status === 'completed');
const cancelled = calendar.races.filter(r => r.status === 'cancelled');
assert(calendar.races.filter(r => r.status === 'next').length <= 1, 'at most one calendar race is marked next');
assert(cancelled.every(r => !results.races[String(r.round)]), 'cancelled events do not have fabricated race classifications');

// Race result integrity, keyed by project calendar round (which includes cancelled slots).
assert(results.season === calendar.season, 'results and calendar seasons match');
assert(results.asOfRound === Number(results.asOfRound) && results.asOfRound >= 1, 'results asOfRound is numeric');
const resultKeys = Object.keys(results.races || {});
assert(resultKeys.length === completed.length, 'results exist for every completed race and no cancelled/upcoming race');
for (const key of resultKeys) {
  const race = results.races[key];
  const round = Number(key);
  const event = calendar.races.find(r => r.round === round);
  if (!event) { fail(`results round ${key} has no matching calendar row`); continue; }
  assert(event.status === 'completed', `R${key} is marked completed in the calendar`);
  assert(race.round === round, `R${key} stored round matches its key`);
  assert(race.name === event.name, `R${key} race name matches the calendar`);
  assert(race.date === event.date, `R${key} date matches the calendar`);
  const winner = race.results?.find(r => r.pos === 1)?.driver;
  assert(Boolean(winner), `R${key} has a classified winner`);
  assert((event.winner || '').startsWith(winner || '\u0000'), `R${key} winner matches the calendar`);
  assert(Array.isArray(race.results) && race.results.length === 22, `R${key} has 22 driver result rows`);
  const codes = race.results.map(r => r.code);
  assert(new Set(codes).size === codes.length, `R${key} has no duplicate driver codes`);
  const positions = race.results.filter(r => Number.isInteger(r.pos)).map(r => r.pos);
  assert(new Set(positions).size === positions.length, `R${key} has no duplicate classified positions`);
  assert(race.results.every(r => ['Finished', 'DNF', 'DNS', 'DSQ', 'NC'].includes(r.status)), `R${key} uses recognized result statuses`);
  assert(race.results.every(r => Number.isFinite(r.points) && r.points >= 0), `R${key} points are non-negative numbers`);
}

// Championship snapshot integrity.
assert(standings.season === calendar.season, 'standings season is 2026');
assert(Array.isArray(standings.drivers) && standings.drivers.length === 22, 'driver standings contain 22 drivers');
assert(Array.isArray(standings.constructors) && standings.constructors.length === 11, 'constructor standings contain 11 teams');
assert(standings.asOfRace === results.races[String(standings.asOfRound)]?.name, 'standings snapshot race matches the results snapshot');
assert(standings.officialAsOfRound === results.officialAsOfRound, 'official-round metadata agrees across snapshots');
assert(standings.drivers.every((d, i) => d.position === i + 1), 'driver standings positions are contiguous');
assert(standings.constructors.every((c, i) => c.position === i + 1), 'constructor standings positions are contiguous');
assert(standings.drivers.every((d, i, a) => i === 0 || a[i - 1].points >= d.points), 'driver standings are sorted by points');
assert(standings.constructors.every((c, i, a) => i === 0 || a[i - 1].points >= c.points), 'constructor standings are sorted by points');
assert(standings.drivers.every(d => d.gap === standings.drivers[0].points - d.points), 'driver points gaps are correct');
assert(standings.constructors.every(c => c.gap === standings.constructors[0].points - c.points), 'constructor points gaps are correct');
const latestRaceRound = Math.max(...resultKeys.map(Number));
assert(standings.asOfRound === latestRaceRound, 'standings snapshot is aligned with the latest race results');

// Detailed per-race datasets (results_<season>_r<officialRound>.json +
// tyre_stints_<season>_r<officialRound>.json). The official round in the
// filename may differ from the project calendar round when rounds were
// cancelled (2026 Sepang: official 16, project 18); both mappings must agree.
assert(detailedPairs.length > 0, 'at least one detailed per-race dataset pair is present');
for (const pair of detailedPairs) {
  const label = `${pair.season} official round ${pair.officialRound}`;
  const { detailed, stints } = pair;
  assert(detailed.season === pair.season && detailed.officialRound === pair.officialRound,
    `${label}: detailed dataset season/official round match its filename`);
  assert(Number.isInteger(detailed.projectRound) && detailed.projectRound >= 1,
    `${label}: detailed dataset records its project round`);
  if (pair.season === calendar.season) {
    assert(results.races[String(detailed.projectRound)]?.officialRound === detailed.officialRound,
      `${label}: round mapping agrees with results.json`);
  }
  assert(Array.isArray(detailed.results) && detailed.results.length === standings.drivers.length,
    `${label}: detailed classification contains the full grid (${standings.drivers.length} drivers)`);
  assert(stints && stints.season === pair.season && stints.officialRound === pair.officialRound,
    `${label}: matching tyre stint dataset ${pair.stintFile} is present`);
  if (!stints) continue;
  assert(Array.isArray(stints.stints) && stints.stints.length > 0, `${label}: detailed tyre stint dataset is present`);
  assert(stints.stints.every(s => ['confirmed', 'partial', 'unknown'].includes(s.confidence)), `${label}: tyre stint confidence values are valid`);
  assert(stints.stints.every(s => s.confidence === 'unknown' || Boolean(s.compound)), `${label}: known/partial tyre stints have a compound`);
  assert(stints.stints.every(s => Number.isInteger(s.start_lap) && Number.isInteger(s.end_lap) && s.start_lap >= 1 && s.end_lap >= s.start_lap && s.end_lap <= detailed.raceLaps), `${label}: tyre stints have valid lap ranges`);
}

// Driver and constructor reference data sanity.
{
  const refNum = new Map(drivers.MRData.DriverTable.Drivers.map(x => [x.code, Number(x.permanentNumber)]));
  const currentStints = detailedPairs.filter(pair => pair.season === calendar.season && pair.stints)
    .flatMap(pair => pair.stints.stints);
  const tyreNum = new Map(currentStints.map(x => [x.driver_code, x.driver_number]));
  assert(standings.drivers.every(x => refNum.get(x.code) === x.driverNumber), 'driver numbers agree between standings.json and drivers.json');
  assert([...tyreNum].every(([c, n]) => refNum.get(c) === n), 'driver numbers agree between tyre stints and drivers.json');
  assert(new Set(standings.drivers.map(x => x.driverNumber)).size === standings.drivers.length, 'driver numbers are unique on the current grid');
}
assert(Array.isArray(drivers.MRData?.DriverTable?.Drivers) && drivers.MRData.DriverTable.Drivers.length >= 22, 'driver reference data is populated');
assert(Array.isArray(constructors.MRData?.ConstructorTable?.Constructors) && constructors.MRData.ConstructorTable.Constructors.length >= 11, 'constructor reference data is populated');
assert(Array.isArray(fastest.races) && fastest.races.length > 0, 'fastest-lap dataset is populated');
const fastestRounds = fastest.races.map(r => r.round);
assert(new Set(fastestRounds).size === fastestRounds.length, 'fastest-lap dataset has no duplicate rounds');

console.log(`\nCompleted events: ${completed.length}; cancelled schedule slots: ${cancelled.length}; race-result snapshots: ${resultKeys.length}`);
// Points integrity: Grand Prix + sprint points from results.json must reproduce the standings exactly.
{
  const results = read('results.json');
  const standings = read('standings.json');
  const calendar = read('calendar.json').races;
  const blocks = Object.values(results.races);

  const sprintRounds = calendar.filter((r) => r.isSprint && r.status === 'completed').map((r) => r.round).sort((a, b) => a - b);
  const haveSprint = blocks.filter((b) => b.sprint).map((b) => b.round).sort((a, b) => a - b);
  assert(JSON.stringify(sprintRounds) === JSON.stringify(haveSprint), `sprint results exist for exactly the completed sprint rounds (${sprintRounds.join(', ')})`);
  for (const b of blocks.filter((x) => x.sprint)) {
    const ok = b.sprint.length === 8 && b.sprint.every((r, i) => r.pos === i + 1 && r.points === 8 - i) && new Set(b.sprint.map((r) => r.code)).size === 8;
    assert(ok, `round ${b.round} sprint lists eight unique drivers scoring 8-1`);
    const sameTeam = b.sprint.every((r) => { const gp = b.results.find((x) => x.code === r.code); return !gp || gp.team === r.team; });
    assert(sameTeam, `round ${b.round} sprint teams match that weekend's Grand Prix teams`);
  }

  const total = {}, perTeam = {};
  for (const b of blocks) {
    for (const r of b.results) { total[r.code] = (total[r.code] || 0) + (r.points || 0); perTeam[r.team] = (perTeam[r.team] || 0) + (r.points || 0); }
    for (const r of b.sprint || []) { total[r.code] = (total[r.code] || 0) + r.points; perTeam[r.team] = (perTeam[r.team] || 0) + r.points; }
  }
  const driverMismatch = standings.drivers.filter((d) => (total[d.code] || 0) !== d.points).map((d) => `${d.code} ${d.points} vs ${total[d.code] || 0}`);
  assert(driverMismatch.length === 0, `driver standings equal Grand Prix + sprint points from results.json${driverMismatch.length ? ' (' + driverMismatch.join('; ') + ')' : ''}`);
  const teamMismatch = standings.constructors.filter((c) => (perTeam[c.shortName] || 0) !== c.points).map((c) => `${c.shortName} ${c.points} vs ${perTeam[c.shortName] || 0}`);
  assert(teamMismatch.length === 0, `constructor standings equal the points scored by each team's cars${teamMismatch.length ? ' (' + teamMismatch.join('; ') + ')' : ''}`);
  const listed = new Set(standings.drivers.map((d) => d.code));
  for (const [code, pts] of Object.entries(total)) if (pts > 0 && !listed.has(code)) warn(`${code} scored ${pts} point(s) in results.json but is missing from the drivers' standings`);

  try {
    require('node:child_process').execFileSync(process.execPath, [path.join(__dirname, 'tools', 'derive-standings-stats.cjs')], { stdio: 'pipe' });
    pass('standings wins, podiums and sprintPoints match results.json');
  } catch {
    fail('standings wins/podiums/sprintPoints are out of date: run `node tools/derive-standings-stats.cjs --write`');
  }
}

// Images: every referenced photo and headshot must exist.
{
  const standings = read('standings.json');
  const photosSrc = fs.readFileSync(path.join(__dirname, 'src', 'lib', 'circuitPhotos.ts'), 'utf8');
  const photoFiles = [...photosSrc.matchAll(/src: '(\/circuits\/[^']+)'/g)].map((m) => m[1]);
  const missingPhotos = photoFiles.filter((f) => !fs.existsSync(path.join(__dirname, 'public', f)));
  assert(photoFiles.length > 0 && missingPhotos.length === 0, `all ${photoFiles.length} circuit photos exist${missingPhotos.length ? ' (missing: ' + missingPhotos.join(', ') + ')' : ''}`);
  const missingHeads = standings.drivers.filter((d) => !fs.existsSync(path.join(__dirname, 'public', 'headshots', `${d.code.toLowerCase()}.webp`))).map((d) => d.code);
  assert(missingHeads.length === 0, `every driver in the standings has a headshot${missingHeads.length ? ' (missing: ' + missingHeads.join(', ') + ')' : ''}`);
}

// Track outlines must run in the real lap direction (arrows and animated cars follow the path).
try {
  require('node:child_process').execFileSync(process.execPath, [path.join(__dirname, 'tools', 'orient-track-paths.cjs')], { stdio: 'pipe' });
  pass('traced track outlines run in the real lap direction');
} catch {
  fail('some traced outlines run against the real lap direction: run `node tools/orient-track-paths.cjs --write`');
}

console.log(`Audit result: ${errors} error(s), ${warnings} warning(s).`);
if (errors) process.exit(1);

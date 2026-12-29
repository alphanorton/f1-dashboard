#!/usr/bin/env node
/**
 * Builds public/data/search-index.json — the static, bundled-first index
 * behind global search (command palette).
 *
 * Sources are only bundled data: completed-season snapshots
 * (public/data/seasons/<year>.json), the current-season standings/calendar
 * (public/data/standings.json + calendar.json) and circuits.json.
 * No network, no API keys. Re-run after a data sync:
 *
 *   node tools/build-search-index.mjs
 *
 * Entry shape is deliberately terse to keep the lazy-loaded file small:
 *   { t: title, s: subtitle, k: kind, p: path, w: keywords }
 * kind: section | driver | team | race | circuit
 */
import { readFile, writeFile, readdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = join(root, 'public', 'data');

async function readJson(path) {
  return JSON.parse(await readFile(path, 'utf8'));
}

// Persian aliases so Persian-speaking users can search in their own script
// (e.g. ورشتپن -> Verstappen, موناکو -> Monaco). Keywords only; titles stay
// in English like the rest of the UI.
const DRIVER_ALIASES_FA = {
  VER: 'ورشتپن مکس ورشتاپن', NOR: 'نوریس لاندو', LEC: 'لکلرک شارل لوکلر', HAM: 'همیلتون لوییس',
  RUS: 'راسل جورج', ANT: 'آنتونلی کیمی انتونلی', PIA: 'پیاستری اسکار', SAI: 'ساینز کارلوس',
  ALO: 'آلونسو فرناندو', PER: 'پرز سرجیو', GAS: 'گسلی پیر گاسلی', OCO: 'اوکون استبان',
  ALB: 'آلبون الکس', STR: 'استرول لنس', TSU: 'سونودا یوکی', HUL: 'هالکنبرگ نیکو هولکنبرگ',
  BOT: 'بوتاس والتری', ZHO: 'ژو گوانیو', MAG: 'مگنوسن کوین', RIC: 'ریکاردو دنیل',
  VET: 'فتل سباستین وتل', RAI: 'رایکونن کیمی', GIO: 'جیوویناتزی', LAT: 'لتیفی نیکولاس',
  MSC: 'شوماخر میک', MAZ: 'مازپین نیکیتا', DEV: 'دورایس نیک', SAR: 'سارجنت لوگان',
  LAW: 'لاوسون لیام', COL: 'کولاپینتو فرانکو', BEA: 'بیرمن اولیور برمن', DOO: 'دوهان جک',
  HAD: 'حجار ایزاک هاجار', BOR: 'بورتولتو گابریل', LIN: 'لیندبلاد اروید',
};
const TEAM_ALIASES_FA = {
  ferrari: 'فراری', mercedes: 'مرسدس', red_bull: 'ردبول رد بول', mclaren: 'مک‌لارن مکلارن',
  aston_martin: 'استون مارتین آستون', alpine: 'آلپین الپین', williams: 'ویلیامز',
  haas: 'هاس', audi: 'آئودی اودی', sauber: 'سائوبر زائوبر', alfa_romeo: 'آلفارومئو الفا رومئو',
  alphatauri: 'آلفاتائوری الفا تائوری', racing_bulls: 'راسینگ بولز', cadillac: 'کادیلاک',
};
const PLACE_ALIASES_FA = {
  monaco: 'موناکو', monza: 'مونزا ایتالیا', silverstone: 'سیلورستون بریتانیا انگلیس',
  spa: 'اسپا بلژیک', suzuka: 'سوزوکا ژاپن', bahrain: 'بحرین', jeddah: 'جده عربستان',
  melbourne: 'ملبورن استرالیا', albert_park: 'ملبورن استرالیا', shanghai: 'شانگهای چین',
  miami: 'میامی آمریکا', imola: 'ایمولا', montreal: 'مونترال کانادا', barcelona: 'بارسلونا اسپانیا کاتالونیا',
  spielberg: 'اتریش ردبول رینگ', hungaroring: 'مجارستان بوداپست', zandvoort: 'هلند زندوورت',
  baku: 'باکو آذربایجان', singapore: 'سنگاپور', austin: 'آستین آمریکا تگزاس', cota: 'آستین آمریکا',
  mexico: 'مکزیک', interlagos: 'برزیل سائوپائولو اینترلاگوس', las_vegas: 'لاس‌وگاس لاس وگاس',
  losail: 'قطر لوسیل', yas_marina: 'ابوظبی یاس مارینا امارات', abu_dhabi: 'ابوظبی امارات',
  sepang: 'سپانگ مالزی', madring: 'مادرید اسپانیا', madrid: 'مادرید اسپانیا',
  portimao: 'پرتغال پورتیمائو', istanbul: 'استانبول ترکیه', sochi: 'سوچی روسیه',
  paul_ricard: 'فرانسه پل ریکار', nurburgring: 'نوربرگرینگ آلمان',
};

const TEAM_ID_ALIASES = {
  'red bull racing': 'red_bull', 'red bull': 'red_bull', 'oracle red bull racing': 'red_bull',
  mercedes: 'mercedes', 'mercedes-amg petronas f1 team': 'mercedes', 'mercedes-amg petronas': 'mercedes',
  ferrari: 'ferrari', 'scuderia ferrari': 'ferrari', 'scuderia ferrari hp': 'ferrari',
  mclaren: 'mclaren', 'mclaren f1 team': 'mclaren',
  'racing bulls': 'racing_bulls', rb: 'racing_bulls', 'rb f1 team': 'racing_bulls',
  'visa cash app rb': 'racing_bulls', 'visa cash app rb f1 team': 'racing_bulls',
  'visa cash app racing bulls': 'racing_bulls',
  alphatauri: 'alphatauri', 'scuderia alphatauri': 'alphatauri',
  alpine: 'alpine', 'alpine f1 team': 'alpine', 'bwt alpine f1 team': 'alpine',
  haas: 'haas', 'haas f1 team': 'haas', 'moneygram haas f1 team': 'haas',
  audi: 'audi', 'audi f1 team': 'audi',
  sauber: 'sauber', 'kick sauber': 'sauber', 'stake f1 team kick sauber': 'sauber',
  'alfa romeo': 'alfa_romeo', 'alfa romeo racing': 'alfa_romeo',
  williams: 'williams', 'williams racing': 'williams',
  'aston martin': 'aston_martin', 'aston martin aramco': 'aston_martin',
  'aston martin aramco f1 team': 'aston_martin',
  cadillac: 'cadillac', 'cadillac f1': 'cadillac', 'cadillac f1 team': 'cadillac',
};
const TEAM_DISPLAY = {
  red_bull: 'Red Bull Racing', mercedes: 'Mercedes', ferrari: 'Ferrari', mclaren: 'McLaren',
  racing_bulls: 'Racing Bulls', alphatauri: 'AlphaTauri', alpine: 'Alpine', haas: 'Haas',
  audi: 'Audi', sauber: 'Sauber', alfa_romeo: 'Alfa Romeo', williams: 'Williams',
  aston_martin: 'Aston Martin', cadillac: 'Cadillac',
};

function teamId(name) {
  const cleaned = String(name ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  return TEAM_ID_ALIASES[cleaned] ?? cleaned.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}

function placeAliases(...texts) {
  const hay = texts.join(' ').toLowerCase();
  const found = [];
  for (const [key, alias] of Object.entries(PLACE_ALIASES_FA)) {
    if (hay.includes(key.replace(/_/g, ' ')) || hay.includes(key)) found.push(alias);
  }
  return found.join(' ');
}

const SECTIONS = [
  ['Season Overview', 'Dashboard home championship summary', '/', 'خانه داشبورد مرور فصل'],
  ['Grand Prix', 'Race calendar and results', '/grand-prix', 'تقویم مسابقه جایزه بزرگ گرندپری'],
  ['Championship Standings', 'Driver standings points table', '/standings', 'جدول رده‌بندی قهرمانی امتیاز'],
  ['Constructor Standings', 'Team standings points table', '/standings?tab=constructors', 'جدول تیم‌ها سازندگان'],
  ['Teammate Battles', 'Head-to-head within each team', '/standings?tab=teammates', 'هم‌تیمی نبرد هم تیمی'],
  ['Driver Comparison', 'Compare two drivers', '/standings?tab=comparison', 'مقایسه راننده‌ها'],
  ['Team Comparison', 'Compare two teams', '/standings?tab=constructor-comparison', 'مقایسه تیم‌ها'],
  ['Drivers', 'All drivers and profiles', '/drivers', 'راننده‌ها رانندگان'],
  ['Teams', 'All teams and profiles', '/teams', 'تیم‌ها سازندگان'],
  ['Live Timing', 'Timing tower during a session', '/live', 'زنده پخش زنده تایمینگ'],
  ['Session Replay', 'Rewatch a finished session lap by lap', '/replay', 'بازپخش ریپلی'],
  ['Tyre Strategy', 'Stints and compounds', '/tyres', 'لاستیک تایر استراتژی'],
  ['Pit Stops', 'Stop times and team pace', '/pit-stops', 'پیت استاپ پیت‌استاپ توقف'],
  ['Fastest Laps', 'Best laps by driver and team', '/fastest-laps', 'سریع‌ترین دور دور سریع'],
  ['Lap Telemetry', 'Speed traces and sectors', '/telemetry', 'تله‌متری سرعت سکتور'],
  ['Track Map', 'Circuits, corners and weather', '/track-map', 'نقشه پیست مدار آب‌وهوا'],
  ['Settings', 'Preferences and about', '/settings', 'تنظیمات'],
];

async function main() {
  const entries = SECTIONS.map(([t, s, p, fa]) => ({ t, s, k: 'section', p, w: `${t} ${s} ${fa}` }));

  const seasonFiles = (await readdir(join(dataDir, 'seasons')))
    .filter((f) => /^\d{4}\.json$/.test(f))
    .sort();
  const seasons = [];
  for (const file of seasonFiles) seasons.push(await readJson(join(dataDir, 'seasons', file)));

  const currentStandings = await readJson(join(dataDir, 'standings.json'));
  const currentCalendar = await readJson(join(dataDir, 'calendar.json'));
  const currentSeason = currentCalendar.season ?? currentStandings.season;
  seasons.push({
    season: currentSeason,
    calendar: currentCalendar,
    standings: {
      drivers: currentStandings.drivers ?? [],
      constructors: currentStandings.constructors ?? [],
    },
  });
  seasons.sort((a, b) => a.season - b.season);

  const drivers = new Map();
  const teams = new Map();
  for (const season of seasons) {
    const year = season.season;
    for (const d of season.standings?.drivers ?? []) {
      if (!d.code || !d.name) continue;
      const prev = drivers.get(d.code);
      drivers.set(d.code, {
        name: d.name,
        code: d.code,
        team: d.team ?? prev?.team ?? '',
        nationality: d.nationality ?? prev?.nationality ?? '',
        seasons: [...new Set([...(prev?.seasons ?? []), year])],
        lastSeason: year,
      });
    }
    for (const c of season.standings?.constructors ?? []) {
      const id = teamId(c.shortName || c.name);
      if (!id) continue;
      const prev = teams.get(id);
      teams.set(id, {
        id,
        names: [...new Set([...(prev?.names ?? []), c.name, c.shortName].filter(Boolean))],
        seasons: [...new Set([...(prev?.seasons ?? []), year])],
        lastSeason: year,
      });
    }
    for (const race of season.calendar?.races ?? []) {
      if (!race.name || !race.round) continue;
      const seasonQuery = year === currentSeason ? '' : `?season=${year}`;
      entries.push({
        t: `${race.name} ${year}`,
        s: [race.circuit, race.locality, race.country].filter(Boolean).join(' · '),
        k: 'race',
        p: `/grand-prix/${race.round}${seasonQuery}`,
        w: `${race.name} ${year} ${race.circuit ?? ''} ${race.locality ?? ''} ${race.country ?? ''} round ${race.round} ${placeAliases(race.name, race.circuit ?? '', race.locality ?? '')}`,
      });
    }
  }

  for (const d of drivers.values()) {
    const seasonQuery = d.lastSeason === currentSeason ? '' : `?season=${d.lastSeason}`;
    entries.push({
      t: d.name,
      s: `${d.code} · ${d.team} · ${d.seasons[0]}–${d.seasons[d.seasons.length - 1]}`,
      k: 'driver',
      p: `/drivers/${d.code.toLowerCase()}${seasonQuery}`,
      w: `${d.name} ${d.code} ${d.team} ${d.nationality} driver ${DRIVER_ALIASES_FA[d.code] ?? ''}`,
    });
  }
  for (const team of teams.values()) {
    const seasonQuery = team.lastSeason === currentSeason ? '' : `?season=${team.lastSeason}`;
    entries.push({
      t: TEAM_DISPLAY[team.id] ?? team.names[0],
      s: `Team · ${team.seasons[0]}–${team.seasons[team.seasons.length - 1]}`,
      k: 'team',
      p: `/teams/${team.id}${seasonQuery}`,
      w: `${team.names.join(' ')} ${team.id.replace(/_/g, ' ')} team constructor ${TEAM_ALIASES_FA[team.id] ?? ''}`,
    });
  }

  const circuits = await readJson(join(dataDir, 'circuits.json'));
  for (const circuit of circuits.circuits ?? []) {
    if (!circuit.id || !circuit.name) continue;
    entries.push({
      t: circuit.name,
      s: [circuit.city, circuit.country].filter(Boolean).join(' · '),
      k: 'circuit',
      p: `/track-map?circuit=${encodeURIComponent(circuit.id)}`,
      w: `${circuit.name} ${circuit.city ?? ''} ${circuit.country ?? ''} circuit track ${placeAliases(circuit.id, circuit.name, circuit.city ?? '')}`,
    });
  }

  const out = { generatedFrom: 'bundled season snapshots', entries };
  const json = JSON.stringify(out);
  await writeFile(join(dataDir, 'search-index.json'), `${json}\n`);
  const counts = {};
  for (const e of entries) counts[e.k] = (counts[e.k] ?? 0) + 1;
  console.log(`search-index.json: ${entries.length} entries`, counts, `${(json.length / 1024).toFixed(1)} KB raw`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

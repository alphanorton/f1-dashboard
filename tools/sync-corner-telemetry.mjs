#!/usr/bin/env node
/**
 * Syncs verified 2026 Qualifying corner speeds & gear telemetry from OpenF1
 * onto the traced SVG track outlines (/public/data/track-paths.json),
 * saving results into /public/data/corner_telemetry_2026.json.
 *
 * Designed to respect OpenF1's 30 req/min limit: skips circuits already stored
 * unless --force is passed, and supports --limit=N to sync cleanly in batches.
 *
 * Usage:
 *   node --experimental-strip-types tools/sync-corner-telemetry.mjs --limit=8
 */
import fs from 'node:fs';
import path from 'node:path';
import { buildCircuitCornerTelemetry } from '../src/lib/cornerTelemetry.ts';

const ROOT = process.cwd();
const OUT_FILE = path.join(ROOT, 'public', 'data', 'corner_telemetry_2026.json');
const TRACK_PATHS = JSON.parse(fs.readFileSync(path.join(ROOT, 'public', 'data', 'track-paths.json'), 'utf8'));
const CIRCUITS = JSON.parse(fs.readFileSync(path.join(ROOT, 'public', 'data', 'circuits.json'), 'utf8')).circuits;

const args = process.argv.slice(2);
const force = args.includes('--force');
const limitArg = args.find((a) => a.startsWith('--limit='));
const limit = limitArg ? Math.max(1, Number(limitArg.split('=')[1])) : 25;

/** Map circuits.json id -> { slug in track-paths.json, OpenF1 circuit_short_name match } */
const CIRCUIT_MAP = {
  albert_park: { slug: 'albert_park', openf1: /melbourne/i },
  shanghai: { slug: 'shanghai', openf1: /shanghai/i },
  suzuka: { slug: 'suzuka', openf1: /suzuka/i },
  miami: { slug: 'miami', openf1: /miami/i },
  gilles_villeneuve: { slug: 'montreal', openf1: /montreal/i },
  monaco: { slug: 'monaco', openf1: /monte carlo/i },
  catalunya: { slug: 'barcelona', openf1: /catalunya/i },
  red_bull_ring: { slug: 'red_bull_ring', openf1: /spielberg/i },
  silverstone: { slug: 'silverstone', openf1: /silverstone/i },
  spa: { slug: 'spa', openf1: /spa/i },
  hungaroring: { slug: 'hungaroring', openf1: /hungaroring/i },
  zandvoort: { slug: 'zandvoort', openf1: /zandvoort/i },
  monza: { slug: 'monza', openf1: /monza/i },
  madring: { slug: 'madrid', openf1: /madring/i },
  baku: { slug: 'baku', openf1: /baku/i },
  sepang: { slug: 'sepang', openf1: /kuala lumpur|sepang/i },
  marina_bay: { slug: 'singapore', openf1: /singapore/i },
  cota: { slug: 'cota', openf1: /austin/i },
  rodriguez: { slug: 'mexico', openf1: /mexico/i },
  interlagos: { slug: 'interlagos', openf1: /interlagos/i },
  las_vegas: { slug: 'las_vegas', openf1: /las vegas/i },
  lusail: { slug: 'losail', openf1: /lusail|losail/i },
  yas_marina: { slug: 'yas_marina', openf1: /yas marina/i },
};

let lastReqAt = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchJson(url) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const wait = Math.max(0, lastReqAt + 430 - Date.now());
    if (wait > 0) await sleep(wait);
    lastReqAt = Date.now();
    const res = await fetch(url);
    if (res.status === 429 && attempt < 2) {
      await sleep(2500 * (attempt + 1));
      continue;
    }
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw new Error(`HTTP ${res.status} for ${url}: ${txt.slice(0, 120)}`);
    }
    return res.json();
  }
}

const existing = fs.existsSync(OUT_FILE)
  ? JSON.parse(fs.readFileSync(OUT_FILE, 'utf8'))
  : { season: 2026, generatedAt: '', circuits: {} };

const pending = CIRCUITS.filter((c) => force || !existing.circuits[c.id]);
if (pending.length === 0) {
  console.log('All circuits already synced:', Object.keys(existing.circuits).length);
  process.exit(0);
}

const sessions = await fetchJson('https://api.openf1.org/v1/sessions?year=2026&session_name=Qualifying');
const batch = pending.slice(0, limit);
console.log(`Syncing ${batch.length} of ${pending.length} pending circuits...`);

let synced = 0;
for (const c of batch) {
  const mapping = CIRCUIT_MAP[c.id];
  if (!mapping) {
    console.warn(`No mapping for ${c.id}`);
    continue;
  }
  const trackPath = TRACK_PATHS[mapping.slug];
  const session = sessions.find((s) => mapping.openf1.test(s.circuit_short_name || ''));
  if (!trackPath || !session) {
    console.warn(`Missing trackPath or OpenF1 session for ${c.id}`);
    continue;
  }

  const allLaps = await fetchJson(`https://api.openf1.org/v1/laps?session_key=${session.session_key}`);
  const timed = allLaps
    .filter((l) => !l.is_pit_out_lap && typeof l.lap_duration === 'number' && l.lap_duration > 40 && l.date_start)
    .sort((a, b) => a.lap_duration - b.lap_duration);

  let built = null;
  for (const lap of timed.slice(0, 3)) {
    const t0 = Date.parse(lap.date_start);
    const t1 = t0 + lap.lap_duration * 1000;
    const sIso = encodeURIComponent(new Date(t0 - 300).toISOString());
    const eIso = encodeURIComponent(new Date(t1 + 300).toISOString());
    const drivers = await fetchJson(`https://api.openf1.org/v1/drivers?session_key=${session.session_key}&driver_number=${lap.driver_number}`);
    const locations = await fetchJson(`https://api.openf1.org/v1/location?session_key=${session.session_key}&driver_number=${lap.driver_number}&date>=${sIso}&date<=${eIso}`);
    const carSamples = await fetchJson(`https://api.openf1.org/v1/car_data?session_key=${session.session_key}&driver_number=${lap.driver_number}&date>=${sIso}&date<=${eIso}`);
    const drv = Array.isArray(drivers) ? drivers[0] : null;
    built = buildCircuitCornerTelemetry({
      circuitId: c.id,
      circuitSlug: mapping.slug,
      season: 2026,
      sessionKey: session.session_key,
      sessionName: session.session_name,
      driverNumber: lap.driver_number,
      driverCode: drv?.name_acronym || `#${lap.driver_number}`,
      driverName: drv?.full_name || drv?.broadcast_name || `Driver #${lap.driver_number}`,
      teamName: drv?.team_name || undefined,
      lapNumber: lap.lap_number,
      lapStartIso: lap.date_start,
      lapDurationSec: lap.lap_duration,
      trackPath,
      locations,
      carSamples,
    });
    if (built && built.alignmentRmsePx < 15 && built.corners.length >= 4) break;
  }

  if (built) {
    existing.circuits[c.id] = built;
    existing.generatedAt = new Date().toISOString();
    fs.writeFileSync(OUT_FILE, JSON.stringify(existing));
    synced += 1;
    console.log(
      `OK ${c.id.padEnd(18)} corners=${String(built.corners.length).padEnd(3)} rmse=${built.alignmentRmsePx}px drv=${built.driverCode} L${built.lapNumber} (${built.lapDurationSec}s)`,
    );
  } else {
    console.warn(`FAILED ${c.id}`);
  }
}

console.log(`Saved ${Object.keys(existing.circuits).length}/${CIRCUITS.length} circuits (+${synced} this run).`);

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'vitest';
import type { ResultsFile } from '../../lib/teammates.ts';
import {
  extractSnapshotQualifying,
  snapshotQualifyingToRaces,
} from '../../lib/snapshotQualifying.ts';
import {
  buildDriverComparisonData,
  buildMatchupPresets,
  formatFinishBadge,
  formatMetric,
  type ComparisonDriver,
  type QualifyingApiRace,
} from './driverComparisonStats.ts';

const sampleDrivers: ComparisonDriver[] = [
  { position: 1, driverNumber: 12, code: 'ANT', name: 'Kimi Antonelli', nationality: 'IT', team: 'Mercedes', points: 442, wins: 10, podiums: 18, gap: 0 },
  { position: 2, driverNumber: 3, code: 'VER', name: 'Max Verstappen', nationality: 'NL', team: 'Red Bull Racing', points: 341, wins: 4, podiums: 12, gap: 101 },
  { position: 3, driverNumber: 63, code: 'RUS', name: 'George Russell', nationality: 'GB', team: 'Mercedes', points: 335, wins: 3, podiums: 11, gap: 107 },
];

const sampleRaces: ResultsFile = {
  races: {
    r1: {
      round: 1,
      name: 'Australian Grand Prix',
      results: [
        { pos: 1, code: 'ANT', driver: 'Kimi Antonelli', team: 'Mercedes', status: 'Finished', points: 25 },
        { pos: 2, code: 'VER', driver: 'Max Verstappen', team: 'Red Bull Racing', status: 'Finished', points: 18 },
      ],
      sprint: [
        { pos: 1, code: 'ANT', driver: 'Kimi Antonelli', team: 'Mercedes', status: 'Finished', points: 8 },
      ],
    },
    r2: {
      round: 2,
      name: 'Chinese Grand Prix',
      results: [
        { pos: null, code: 'ANT', driver: 'Kimi Antonelli', team: 'Mercedes', status: 'DNF', points: 0 },
        { pos: null, code: 'VER', driver: 'Max Verstappen', team: 'Red Bull Racing', status: 'DNF', points: 0 },
      ],
    },
    r3: {
      round: 3,
      name: 'Japanese Grand Prix',
      results: [
        { pos: 2, code: 'ANT', driver: 'Kimi Antonelli', team: 'Mercedes', status: 'Finished', points: 18 },
        { pos: 1, code: 'VER', driver: 'Max Verstappen', team: 'Red Bull Racing', status: 'Finished', points: 25 },
      ],
    },
  },
};

test('formatMetric and formatFinishBadge handle nulls and classification statuses', () => {
  assert.equal(formatMetric(null, 'P'), 'N/A');
  assert.equal(formatMetric(2, 'P'), 'P2');
  assert.equal(formatMetric(2.34, 'P'), 'P2.3');
  assert.equal(formatFinishBadge(1, 'Finished'), 'P1');
  assert.equal(formatFinishBadge(null, 'DNS'), 'DNS');
  assert.equal(formatFinishBadge(null, 'DSQ'), 'DSQ');
  assert.equal(formatFinishBadge(null, 'Collision'), 'DNF');
});

test('buildMatchupPresets derives title rivals, teammate, and closest fight presets', () => {
  const presets = buildMatchupPresets(sampleDrivers);
  assert.equal(presets.length, 3);
  assert.equal(presets[0].id, 'title');
  assert.equal(presets[1].id, 'teammates');
  assert.equal(presets[1].b, 'RUS');
  assert.equal(presets[2].id, 'closest');
  assert.deepEqual([presets[2].a, presets[2].b], ['VER', 'RUS']);
});

test('buildDriverComparisonData computes cumulative GP+Sprint progression and skips double-DNF rounds in H2H', () => {
  const races = Object.values(sampleRaces.races).sort((a, b) => a.round - b.round);
  const result = buildDriverComparisonData({
    left: sampleDrivers[0],
    right: sampleDrivers[1],
    races,
    qualifyingRaces: [],
    apiSprintRaces: [],
    apiSprintAvailable: null,
    hasLocalSprints: true,
  });

  assert.equal(result.raceH2H.total, 2); // R2 double-DNF skipped
  assert.equal(result.raceH2H.left, 1);
  assert.equal(result.raceH2H.right, 1);
  assert.equal(result.leftStats.sprintPoints, 8);
  assert.equal(result.leftStats.sprintWins, 1);
  assert.equal(result.chartData[0].leftRound, 33); // 25 GP + 8 Sprint
  assert.equal(result.chartData[2].leftCum, 51);
  assert.equal(result.chartData[2].rightCum, 43);
});

function qualiDriver(code: string, team: string): ComparisonDriver {
  return {
    position: 1,
    driverNumber: null,
    code,
    name: code,
    nationality: null,
    team,
    points: 0,
    wins: null,
    podiums: null,
    gap: null,
  };
}

function qualiH2H(left: ComparisonDriver, right: ComparisonDriver, qualifyingRaces: QualifyingApiRace[]) {
  return buildDriverComparisonData({
    left,
    right,
    races: [],
    qualifyingRaces,
    apiSprintRaces: [],
    apiSprintAvailable: null,
    hasLocalSprints: false,
  }).qualiH2H;
}

test('qualifying H2H counts only shared sessions; no-time counts, duplicate positions tie', () => {
  const left = qualiDriver('AAA', 'Team A');
  const right = qualiDriver('BBB', 'Team A'); // teammates, part-season overlap
  const races: QualifyingApiRace[] = [
    // Shared: AAA ahead.
    { QualifyingResults: [
      { position: '3', Driver: { code: 'AAA' }, Q1: '1:30.000' },
      { position: '5', Driver: { code: 'BBB' }, Q1: '1:30.500' },
    ] },
    // BBB did not enter (absent): session must not count for the pair, and
    // AAA's P1 here must not drag the shared-session average down.
    { QualifyingResults: [{ position: '1', Driver: { code: 'AAA' }, Q1: '1:29.000' }] },
    // AAA classified last with no time (crash/no-run): counts, BBB wins it.
    { QualifyingResults: [
      { position: '20', Driver: { code: 'AAA' } },
      { position: '8', Driver: { code: 'BBB' }, Q1: '1:31.000' },
    ] },
    // Duplicate position (disqualified driver retained): shared, no winner.
    { QualifyingResults: [
      { position: '14', Driver: { code: 'AAA' }, Q1: '1:32.000' },
      { position: '14', Driver: { code: 'BBB' }, Q1: '1:31.500' },
    ] },
  ];

  const h2h = qualiH2H(left, right, races);
  assert.equal(h2h.total, 3);
  assert.equal(h2h.left, 1);
  assert.equal(h2h.right, 1);
  // Averages over the 3 shared sessions only: AAA (3+20+14)/3, BBB (5+8+14)/3.
  assert.equal(h2h.leftAvg, 37 / 3);
  assert.equal(h2h.rightAvg, 9);
});

test('qualifying H2H from bundled snapshots matches verified teammate samples', () => {
  // Expected values derived from the committed snapshot classifications
  // (per-round positions cross-checked against the files), not assumed:
  // 2023 Verstappen outqualified Pérez 20-2 over 22 shared sessions
  // (Pérez's wins: Saudi Arabia P1 vs P15, Miami P1 vs P9; Pérez P20
  // no-time in Australia counts as a Verstappen win).
  // 2025 Norris outqualified Piastri 13-11 over 24 shared sessions
  // (Miami counts despite missing Q times upstream: Norris P2, Piastri P4).
  const load = (season: number) => {
    const file = path.join(process.cwd(), 'public', 'data', 'seasons', `${season}.json`);
    const races = extractSnapshotQualifying(JSON.parse(readFileSync(file, 'utf8')), season);
    assert.ok(races, `${season} snapshot qualifying must validate`);
    return snapshotQualifyingToRaces(races);
  };

  const verPer = qualiH2H(
    qualiDriver('VER', 'Red Bull Racing'),
    qualiDriver('PER', 'Red Bull Racing'),
    load(2023),
  );
  assert.deepEqual(
    { left: verPer.left, right: verPer.right, total: verPer.total },
    { left: 20, right: 2, total: 22 },
  );
  assert.equal(verPer.leftAvg, 66 / 22); // P3.0 average
  assert.equal(verPer.rightAvg, 199 / 22);

  const norPia = qualiH2H(
    qualiDriver('NOR', 'McLaren'),
    qualiDriver('PIA', 'McLaren'),
    load(2025),
  );
  assert.deepEqual(
    { left: norPia.left, right: norPia.right, total: norPia.total },
    { left: 13, right: 11, total: 24 },
  );
  assert.equal(norPia.leftAvg, 71 / 24);
  assert.equal(norPia.rightAvg, 73 / 24);
});

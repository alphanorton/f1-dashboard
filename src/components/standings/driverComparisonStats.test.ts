import assert from 'node:assert/strict';
import { test } from 'vitest';
import type { ResultsFile } from '../../lib/teammates.ts';
import {
  buildDriverComparisonData,
  buildMatchupPresets,
  formatFinishBadge,
  formatMetric,
  type ComparisonDriver,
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

import { test } from 'vitest';

interface TinyAssert {
  equal(actual: unknown, expected: unknown, message?: string): void;
  deepEqual(actual: unknown, expected: unknown, message?: string): void;
  ok(value: unknown, message?: string): void;
}

const assert: TinyAssert = {
  equal(actual, expected, message) {
    const ok = actual === expected;
    if (!ok) throw new Error(message ?? `expected ${String(expected)}, got ${String(actual)}`);
  },
  deepEqual(actual, expected, message) {
    const a = JSON.stringify(actual);
    const b = JSON.stringify(expected);
    if (a !== b) throw new Error(message ?? `expected ${b}, got ${a}`);
  },
  ok(value, message) {
    if (!value) throw new Error(message ?? 'expected truthy value');
  },
};

import {
  TYRE_COMPOUND_ORDER,
  tyreCompoundKey,
  tyreStintLapCount,
  tyreNormalizeStint,
  tyreDefaultRaceSessionKey,
  tyreDefaultMeetingKey,
  tyreLatestMeetingWithSource,
  tyreIsRaceLikeSession,
  tyreMeetingRaceNumber,
  tyreRaceMeetings,
} from './TireStrategy.helpers.ts';

test('default meeting key returns null for empty meeting list', () => {
  assert.equal(tyreDefaultMeetingKey([], Date.now()), null);
});

const meetingFixture = (key: number, name: string, date: string) => ({
  meeting_key: key,
  meeting_name: name,
  meeting_official_name: name,
  location: null,
  country_name: null,
  date_start: date,
});

test('default meeting prefers the latest started race that has a telemetry source', () => {
  const meetings = [
    meetingFixture(1300, 'Monaco Grand Prix', '2026-05-24T00:00:00Z'),
    meetingFixture(1308, 'Malaysia Grand Prix', '2026-10-04T00:00:00Z'),
    meetingFixture(-23, 'Qatar Grand Prix', '2026-11-29T00:00:00Z'),
  ];
  const now = Date.parse('2026-12-05T00:00:00Z');
  assert.equal(tyreDefaultMeetingKey(meetings, now), 1308);
  assert.equal(tyreLatestMeetingWithSource(meetings, now), 1308);
});

test('default meeting falls back to calendar-only entries when no source-backed race has started', () => {
  const meetings = [meetingFixture(-1, 'Australian Grand Prix', '2026-03-08T00:00:00Z')];
  assert.equal(tyreDefaultMeetingKey(meetings, Date.parse('2026-12-05T00:00:00Z')), -1);
  assert.equal(tyreLatestMeetingWithSource(meetings, Date.parse('2026-12-05T00:00:00Z')), null);
});

test('default meeting ignores pre-season testing', () => {
  const meetings = [
    meetingFixture(1200, 'Pre-Season Testing', '2026-02-20T00:00:00Z'),
    meetingFixture(1201, 'Australian Grand Prix', '2026-03-08T00:00:00Z'),
  ];
  assert.equal(tyreDefaultMeetingKey(meetings, Date.parse('2026-12-05T00:00:00Z')), 1201);
});

test('default race session key returns null for empty session list', () => {
  assert.equal(tyreDefaultRaceSessionKey([], Date.now()), null);
});

test('compound normalization supports five compounds plus an internal missing-data sentinel', () => {
  assert.deepEqual([...TYRE_COMPOUND_ORDER], ['SOFT', 'MEDIUM', 'HARD', 'INTERMEDIATE', 'WET']);
});

test('compound key maps known compounds case-insensitively', () => {
  assert.equal(tyreCompoundKey('SOFT'), 'SOFT');
  assert.equal(tyreCompoundKey('soft'), 'SOFT');
  assert.equal(tyreCompoundKey('MEDIUM'), 'MEDIUM');
  assert.equal(tyreCompoundKey('HARD'), 'HARD');
  assert.equal(tyreCompoundKey('INTERMEDIATE'), 'INTERMEDIATE');
  assert.equal(tyreCompoundKey('WET'), 'WET');
});

test('compound key returns null for missing or unsupported compounds instead of inventing a label', () => {
  assert.equal(tyreCompoundKey(null), null);
  assert.equal(tyreCompoundKey(undefined), null);
  assert.equal(tyreCompoundKey(''), null);
  assert.equal(tyreCompoundKey('SUPERGLUE'), null);
});

test('stint lap count handles null lap_end and inverted ranges', () => {
  assert.equal(tyreStintLapCount(5, null), 0);
  assert.equal(tyreStintLapCount(5, 5), 1);
  assert.equal(tyreStintLapCount(5, 12), 8);
  assert.equal(tyreStintLapCount(10, 4), 0);
});

test('normalize preserves missing lap_start instead of fabricating 1', () => {
  const row = tyreNormalizeStint({
    driver_number: 1,
    stint_number: 2,
    lap_start: null,
    lap_end: 12,
    compound: 'SOFT',
    tyre_age_at_start: null,
  });
  assert.equal(row.lapStart, null);
  assert.equal(row.lapEnd, 12);
  assert.equal(row.lapCount, null);
});

test('normalize preserves unsupported raw compound for diagnostics without mapping it to a tyre', () => {
  const row = tyreNormalizeStint({
    driver_number: 1,
    stint_number: 2,
    lap_start: 10,
    lap_end: null,
    compound: 'SUPERGLUE',
    tyre_age_at_start: null,
  });
  assert.equal(row.compoundKey, null);
  assert.equal(row.compoundRaw, 'SUPERGLUE');
  assert.equal(row.ageAtStart, null);
  assert.equal(row.lapCount, null);
});

test('normalize keeps numeric age and computes lap count', () => {
  const row = tyreNormalizeStint({
    driver_number: 44,
    stint_number: 1,
    lap_start: 1,
    lap_end: 20,
    compound: 'MEDIUM',
    tyre_age_at_start: 0,
  });
  assert.equal(row.compoundKey, 'MEDIUM');
  assert.equal(row.ageAtStart, 0);
  assert.equal(row.lapCount, 20);
});

const BASE = { session_type: null as string | null, session_name: null as string | null, date_start: null as string | null, session_key: 0 };

test('race session key prefers latest started race over sprint', () => {
  const picked = tyreDefaultRaceSessionKey(
    [
      { ...BASE, session_type: 'Race', session_name: 'Race', date_start: '2024-07-07T15:00:00Z', session_key: 9201 },
      { ...BASE, session_type: 'Race', session_name: 'Sprint', date_start: '2024-07-06T14:00:00Z', session_key: 9200 },
    ],
    Date.parse('2024-07-07T16:00:00Z')
  );
  assert.equal(picked, 9201);
});

test('race session key falls back to earliest upcoming race when none started', () => {
  const picked = tyreDefaultRaceSessionKey(
    [
      { ...BASE, session_type: 'Race', session_name: 'Race', date_start: '2024-07-07T15:00:00Z', session_key: 9201 },
      { ...BASE, session_type: 'Race', session_name: 'Sprint', date_start: '2024-07-06T14:00:00Z', session_key: 9200 },
    ],
    Date.parse('2024-07-01T00:00:00Z')
  );
  assert.equal(picked, 9200);
});

test('race session key returns null when only practice sessions exist', () => {
  const picked = tyreDefaultRaceSessionKey(
    [{ ...BASE, session_type: 'Practice', session_name: 'Practice 1', date_start: '2024-07-05T10:00:00Z', session_key: 9199 }],
    Date.parse('2024-07-07T16:00:00Z')
  );
  assert.equal(picked, null);
});

test('race-like detection covers type race and name race or sprint', () => {
  assert.equal(tyreIsRaceLikeSession({ session_type: 'Race', session_name: 'Race' }), true);
  assert.equal(tyreIsRaceLikeSession({ session_type: 'Qualifying', session_name: 'Sprint' }), true);
  assert.equal(tyreIsRaceLikeSession({ session_type: 'Qualifying', session_name: 'Qualifying' }), false);
});


test('pre-season testing is not numbered as a race', () => {
  const meetings = [
    meetingFixture(1, 'Pre-Season Testing', '2025-02-26T00:00:00Z'),
    meetingFixture(2, 'Australian Grand Prix', '2025-03-16T00:00:00Z'),
    meetingFixture(3, 'Chinese Grand Prix', '2025-03-23T00:00:00Z'),
    meetingFixture(25, 'Abu Dhabi Grand Prix', '2025-12-07T00:00:00Z'),
  ];
  assert.equal(tyreRaceMeetings(meetings).length, 3);
  assert.equal(tyreMeetingRaceNumber(meetings, 1), null);
  assert.equal(tyreMeetingRaceNumber(meetings, 2), 1);
  assert.equal(tyreMeetingRaceNumber(meetings, 25), 3);
});

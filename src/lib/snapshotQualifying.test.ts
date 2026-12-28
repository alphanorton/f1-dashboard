// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockFetchStaticJson = vi.fn();

vi.mock('@/hooks/useCachedData', () => ({
  fetchStaticJson: (...args: unknown[]) => mockFetchStaticJson(...args),
}));

import { SNAPSHOT_SEASONS } from './seasonData';
import {
  extractSnapshotQualifying,
  isSnapshotQualifyingSeason,
  loadSnapshotQualifying,
  SNAPSHOT_QUALIFYING_SEASONS,
  snapshotQualifyingToRaces,
} from './snapshotQualifying';

function readSnapshot(season: number): Record<string, unknown> {
  const file = path.join(process.cwd(), 'public', 'data', 'seasons', `${season}.json`);
  return JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
}

// Verified against the committed snapshot files (and cross-checked with the
// calendar/result rounds in each file): every Grand Prix round 2021-2025 has
// a qualifying classification. 19-entry rounds are genuine non-entries
// (2021 Monaco MSC, 2024 Australia SAR, 2025 São Paulo BOR). No-time entries
// are classified-last crash/no-run rows, except 2025 Miami (20) where the
// source has positions but no Q times for the whole session.
const EXPECTED: Record<
  number,
  { rounds: number; entries: number; nineteenEntryRounds: number[]; noTimeEntries: number }
> = {
  2021: { rounds: 22, entries: 439, nineteenEntryRounds: [5], noTimeEntries: 7 },
  2022: { rounds: 22, entries: 440, nineteenEntryRounds: [], noTimeEntries: 4 },
  2023: { rounds: 22, entries: 440, nineteenEntryRounds: [], noTimeEntries: 4 },
  2024: { rounds: 24, entries: 479, nineteenEntryRounds: [3], noTimeEntries: 3 },
  2025: { rounds: 24, entries: 479, nineteenEntryRounds: [21], noTimeEntries: 27 },
};

describe('snapshot qualifying', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('covers exactly the bundled snapshot seasons, never 2026', () => {
    expect([...SNAPSHOT_QUALIFYING_SEASONS]).toEqual([...SNAPSHOT_SEASONS]);
    expect([2021, 2022, 2023, 2024, 2025].every(isSnapshotQualifyingSeason)).toBe(true);
    expect(isSnapshotQualifyingSeason(2026)).toBe(false);
    expect(isSnapshotQualifyingSeason(2020)).toBe(false);
  });

  it('committed 2021-2025 snapshots contain complete qualifying for every round', () => {
    for (const season of SNAPSHOT_QUALIFYING_SEASONS) {
      const raw = readSnapshot(season);
      const races = extractSnapshotQualifying(raw, season);
      expect(races, `${season} qualifying must validate`).not.toBeNull();
      const expected = EXPECTED[season];
      expect(races).toHaveLength(expected.rounds);
      expect(races!.map((r) => r.round)).toEqual(
        Array.from({ length: expected.rounds }, (_, i) => i + 1),
      );
      const entries = races!.flatMap((r) => r.results);
      expect(entries).toHaveLength(expected.entries);
      expect(races!.filter((r) => r.results.length === 19).map((r) => r.round)).toEqual(
        expected.nineteenEntryRounds,
      );
      for (const race of races!) {
        expect(race.results.length).toBeGreaterThanOrEqual(19);
        expect(race.results.length).toBeLessThanOrEqual(20);
        expect(new Set(race.results.map((r) => r.code)).size).toBe(race.results.length);
        expect(race.results[0].pos).toBe(1);
        // Classification order after normalisation (upstream rows are
        // occasionally scrambled, e.g. Austria/São Paulo 2024).
        const positions = race.results.map((r) => r.pos);
        expect(positions).toEqual([...positions].sort((a, b) => a - b));
      }
      expect(entries.filter((e) => !e.q1 && !e.q2 && !e.q3)).toHaveLength(expected.noTimeEntries);
    }
  });

  it('converts to the Jolpica race-table shape DriverComparison consumes', () => {
    const races = extractSnapshotQualifying(readSnapshot(2024), 2024)!;
    const converted = snapshotQualifyingToRaces(races);
    expect(converted).toHaveLength(24);
    const austria = converted.find((r) => r.round === '11')!;
    expect(austria.raceName).toBe('Austrian Grand Prix');
    expect(austria.QualifyingResults[0]).toMatchObject({
      position: '1',
      Driver: { code: 'VER' },
      Q3: '1:04.314',
    });
    // No-time entry keeps its position and simply omits the Q fields.
    const dutch = converted.find((r) => r.round === '15')!;
    const sargeant = dutch.QualifyingResults.find((r) => r.Driver.code === 'SAR')!;
    expect(sargeant.position).toBe('20');
    expect(sargeant).not.toHaveProperty('Q1');
  });

  it('rejects missing, truncated, or mismatched qualifying instead of serving it', () => {
    const raw = readSnapshot(2023);
    interface MutableSnapshot {
      qualifying: Array<{ results: Array<{ pos: number; code: string }> }>;
    }
    const clone = () => JSON.parse(JSON.stringify(raw)) as MutableSnapshot;

    const missingRound = clone();
    missingRound.qualifying = missingRound.qualifying.slice(0, -1);
    expect(extractSnapshotQualifying(missingRound, 2023)).toBeNull();

    const truncated = clone();
    truncated.qualifying[0].results = truncated.qualifying[0].results.slice(0, 10);
    expect(extractSnapshotQualifying(truncated, 2023)).toBeNull();

    const duplicateCode = clone();
    duplicateCode.qualifying[0].results[1].code = duplicateCode.qualifying[0].results[0].code;
    expect(extractSnapshotQualifying(duplicateCode, 2023)).toBeNull();

    const badPosition = clone();
    badPosition.qualifying[0].results[0].pos = 0;
    expect(extractSnapshotQualifying(badPosition, 2023)).toBeNull();

    const noPole = clone();
    noPole.qualifying[0].results[0].pos = 2;
    expect(extractSnapshotQualifying(noPole, 2023)).toBeNull();

    expect(extractSnapshotQualifying(raw, 2024)).toBeNull(); // wrong season
    expect(extractSnapshotQualifying(null, 2023)).toBeNull();
    expect(extractSnapshotQualifying({ season: 2023 }, 2023)).toBeNull();
  });

  it('loads from the bundled snapshot file and returns null on any failure', async () => {
    mockFetchStaticJson.mockResolvedValue(readSnapshot(2025));
    const races = await loadSnapshotQualifying(2025);
    expect(mockFetchStaticJson).toHaveBeenCalledWith('/data/seasons/2025.json');
    expect(races).toHaveLength(24);
    expect(races![0].QualifyingResults[0].Driver.code).toBe('NOR');

    mockFetchStaticJson.mockRejectedValue(new Error('404'));
    await expect(loadSnapshotQualifying(2025)).resolves.toBeNull();

    mockFetchStaticJson.mockResolvedValue({ season: 2025, qualifying: [] });
    await expect(loadSnapshotQualifying(2025)).resolves.toBeNull();
  });

  it('never fetches a snapshot for 2026 (no bundled qualifying data)', async () => {
    await expect(loadSnapshotQualifying(2026)).resolves.toBeNull();
    expect(mockFetchStaticJson).not.toHaveBeenCalled();
  });
});

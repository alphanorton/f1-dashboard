import assert from 'node:assert/strict';
import { test } from 'vitest';
import { carNameFor, enrichConstructorCarNames } from './carNames.ts';

test('carNameFor returns published chassis names for 2021-2025', () => {
  assert.equal(carNameFor(2021, 'Mercedes'), 'W12');
  assert.equal(carNameFor(2021, 'Red Bull'), 'RB16B'); // raw Jolpica alias
  assert.equal(carNameFor(2022, 'Ferrari'), 'F1-75');
  assert.equal(carNameFor(2023, 'Red Bull Racing'), 'RB19');
  assert.equal(carNameFor(2024, 'RB F1 Team'), 'VCARB 01');
  assert.equal(carNameFor(2025, 'McLaren'), 'MCL39');
  assert.equal(carNameFor(2025, 'Alpine F1 Team'), 'A525');
  assert.equal(carNameFor(2026, 'Mercedes'), null); // ships in standings.json
  assert.equal(carNameFor(2025, 'Unknown Team'), null);
  assert.equal(carNameFor(2025, null), null);
});

test('every 2021-2025 constructor in snapshot standings gets a car name', async () => {
  const { readFile } = await import('node:fs/promises');
  for (const season of [2021, 2022, 2023, 2024, 2025]) {
    const raw = JSON.parse(
      await readFile(new URL(`../../public/data/seasons/${season}.json`, import.meta.url), 'utf8'),
    ) as { standings: { constructors: Array<{ name: string; shortName: string; carName: string | null }> } };
    const constructors = raw.standings.constructors;
    enrichConstructorCarNames(season, constructors);
    assert.equal(constructors.length, 10, `${season} constructor count`);
    for (const team of constructors) {
      assert.ok(team.carName, `${season} ${team.name} should have a car name`);
    }
  }
});

test('enrichConstructorCarNames never overwrites an existing name', () => {
  const teams = [{ name: 'Mercedes', shortName: 'Mercedes', carName: 'W17 E Performance' }];
  enrichConstructorCarNames(2025, teams);
  assert.equal(teams[0].carName, 'W17 E Performance');
});

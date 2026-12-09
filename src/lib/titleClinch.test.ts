import { findClinchRound, clinchSentence, clinchHeadline } from './titleClinch.ts';
import type { ClinchBlock, ClinchRace } from './titleClinch.ts';

declare const process: { exit(code: number): void };
const tests: Array<[string, () => void]> = [];
const test = (n: string, f: () => void) => tests.push([n, f]);
const eq = (a: unknown, b: unknown, m = '') => { if (a !== b) throw new Error(`${m} expected ${String(b)}, got ${String(a)}`); };

// A wins every round, B is second. 25 points per round for A, 18 for B.
const block = (round: number, sprint = false): ClinchBlock => ({
  round,
  name: `Race ${round}`,
  results: [{ code: 'A', points: 25 }, { code: 'B', points: 18 }],
  sprint: sprint ? [{ code: 'A', points: 8 }, { code: 'B', points: 7 }] : undefined,
});
const cal = (n: number): ClinchRace[] => Array.from({ length: n }, (_, i) => ({ round: i + 1, status: 'completed' }));

test('a short season clinches before the last race', () => {
  // lead grows by 7 per round: 28 after round 4 (50 left, no), 35 after round 5 (25 left, yes)
  const r = findClinchRound([1, 2, 3, 4, 5, 6].map((n) => block(n)), cal(6));
  eq(r?.round, 5); eq(r?.racesLeft, 1);
});
test('clinch found mid-season with races to spare', () => {
  const blocks = Array.from({ length: 10 }, (_, i) => block(i + 1));
  // lead after round 8 = 56, points left = 2 * 25 = 50 -> clinched; after round 7 lead 49, left 75 -> not.
  const r = findClinchRound(blocks, cal(10));
  eq(r?.round, 8); eq(r?.racesLeft, 2); eq(r?.pointsLeft, 50); eq(r?.name, 'Race 8');
});
test('a later sprint weekend raises the points still available', () => {
  const calendar = cal(10).map((c) => (c.round === 9 ? { ...c, isSprint: true } : c));
  const r = findClinchRound(Array.from({ length: 10 }, (_, i) => block(i + 1)), calendar);
  eq(r?.round, 9, 'with a sprint left (58 points) the lead of 56 is not enough after round 8');
});
test('cancelled rounds are not counted as races to come', () => {
  const calendar = cal(10).map((c) => (c.round === 8 || c.round === 9 ? { ...c, status: 'cancelled' } : c));
  // after round 7 the lead is 49 and only round 10 (25 points) is left, so it is decided
  const r = findClinchRound(Array.from({ length: 7 }, (_, i) => block(i + 1)), calendar);
  eq(r?.round, 7); eq(r?.racesLeft, 1);
  // the same results with nothing cancelled are not decided yet (75 points left)
  eq(findClinchRound(Array.from({ length: 7 }, (_, i) => block(i + 1)), cal(10)), null);
});
test('no calendar rounds means no answer', () => { eq(findClinchRound([block(1), block(2)], []), null); });
test('close fight never clinches before the end', () => {
  const close: ClinchBlock[] = [1, 2, 3].map((round) => ({ round, results: [{ code: 'A', points: 25 }, { code: 'B', points: 24 }] }));
  eq(findClinchRound(close, cal(25)), null);
});

const clinch = { round: 21, name: 'Mexico City Grand Prix', racesLeft: 4, pointsLeft: 100 };
test('sentence: decided early, season over', () => {
  eq(clinchSentence({ clinch, remainingCount: 0, gap: 101, second: 'Max Verstappen', maxLeft: 0 }),
    'Title clinched at Round 21 (Mexico City Grand Prix) with 4 races to spare. Finished 101 points clear of Max Verstappen.');
});
test('sentence: decided early, season still running', () => {
  eq(clinchSentence({ clinch, remainingCount: 4, gap: 108, second: 'Max Verstappen', maxLeft: 100 }),
    'Title clinched at Round 21 (Mexico City Grand Prix) with 4 races to spare. Now 108 points clear of Max Verstappen.');
});
test('sentence: no results data, races still to run', () => {
  eq(clinchSentence({ clinch: null, remainingCount: 1, gap: 60, second: 'X', maxLeft: 25 }),
    'Title clinched with 1 race to spare: 60 points clear of X, while only 25 points are still on offer.');
});
test('sentence: never says 0 races to spare or repeats the margin', () => {
  const s = clinchSentence({ clinch: null, remainingCount: 0, gap: 101, second: 'X', maxLeft: 0 });
  eq(s, 'Champion by 101 points over X.');
  eq(/to spare|on offer/.test(s), false);
  eq(clinchSentence({ clinch: { ...clinch, racesLeft: 0 }, remainingCount: 0, gap: 5, second: 'X', maxLeft: 0 }),
    'Champion by 5 points over X, decided at the final round.');
});
test('sentence: singular point remaining and zero-point countback wording', () => {
  eq(
    clinchSentence({ clinch: null, remainingCount: 1, gap: 2, second: 'X', maxLeft: 1 }),
    'Title clinched with 1 race to spare: 2 points clear of X, while only 1 point is still on offer.',
  );
  eq(
    clinchSentence({ clinch: null, remainingCount: 0, gap: 0, second: 'X', maxLeft: 0 }),
    'Champion on countback over X.',
  );
  eq(
    clinchSentence({ clinch: { ...clinch, racesLeft: 0 }, remainingCount: 0, gap: 0, second: 'X', maxLeft: 0 }),
    'Champion on countback over X, decided at the final round.',
  );
  eq(
    clinchSentence({ clinch, remainingCount: 0, gap: 0, second: 'X', maxLeft: 0 }),
    'Title clinched at Round 21 (Mexico City Grand Prix) with 4 races to spare. Finished ahead of X on countback.',
  );
});
test('headline', () => {
  eq(clinchHeadline({ clinch, remainingCount: 0 }), 'Title clinched at Round 21 · 4 races to spare');
  eq(clinchHeadline({ clinch: null, remainingCount: 3 }), 'Title clinched with 3 races to spare');
  eq(clinchHeadline({ clinch: null, remainingCount: 0 }), 'World Champion');
});

let failed = 0;
for (const [name, fn] of tests) {
  try { fn(); console.log(`ok   ${name}`); } catch (e) { failed++; console.error(`FAIL ${name}: ${(e as Error).message}`); }
}
if (failed) process.exit(1);
console.log(`${tests.length - failed}/${tests.length} passed`);

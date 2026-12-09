/**
 * Selects evenly-spaced round numbers for chart X-axes so long seasons (20-25 rounds)
 * don't drop ticks unpredictably or collide on narrow screens, while always anchoring the
 * opening and latest round.
 */
export function buildRoundAxisTicks(rounds: number[], maxTicks = 8): number[] {
  if (rounds.length <= 10 || rounds.length <= maxTicks) return [...rounds];
  const step = Math.ceil((rounds.length - 1) / Math.max(2, maxTicks - 1));
  const ticks: number[] = [];
  for (let i = 0; i < rounds.length - 1; i += step) {
    ticks.push(rounds[i]);
  }
  const lastIndex = rounds.length - 1;
  const lastTickIndex = (ticks.length - 1) * step;
  if (lastIndex - lastTickIndex < Math.max(2, Math.floor(step / 2)) && ticks.length > 1) {
    ticks.pop();
  }
  const finalRound = rounds[lastIndex];
  if (ticks[ticks.length - 1] !== finalRound) {
    ticks.push(finalRound);
  }
  return ticks;
}

import { test } from 'vitest';
import { TYRE_ALLOCATIONS_2026, findTyreAllocation2026 } from './tyreAllocations2026.ts';

const assert = (condition: unknown, message: string) => {
  if (!condition) throw new Error(message);
};

test('2026 Pirelli tyre allocations cover all 25 rounds and map replacement circuits cleanly', () => {
  assert(TYRE_ALLOCATIONS_2026.length === 25, `expected 25 calendar entries, got ${TYRE_ALLOCATIONS_2026.length}`);
  assert(findTyreAllocation2026(['FORMULA 1 AUSTRALIAN GRAND PRIX 2026', 'Melbourne'])?.hard === 'C3', 'Australia compounds');
  assert(findTyreAllocation2026(['Belgian Grand Prix', 'Spa-Francorchamps'])?.medium === 'C3', 'Belgium compounds');
  assert(findTyreAllocation2026(['Spanish Grand Prix', 'Madrid', 'Madring'])?.soft === 'C4', 'Madrid compounds');
  assert(findTyreAllocation2026(['Bahrain Grand Prix in Malaysia', 'Sepang'])?.hard === 'C2', 'Sepang replacement must not match cancelled Bahrain');
  assert(findTyreAllocation2026(['Bahrain Grand Prix', 'Sakhir'])?.status === 'cancelled', 'cancelled Bahrain status');
  assert(findTyreAllocation2026(['Las Vegas Grand Prix'])?.status === 'confirmed', 'Las Vegas allocation confirmed');
  assert(findTyreAllocation2026(['Las Vegas Grand Prix'])?.soft === 'C5', 'Las Vegas C3/C4/C5');
  assert(findTyreAllocation2026(['Qatar Grand Prix', 'Lusail'])?.hard === 'C1', 'Qatar C1/C2/C3');
  assert(findTyreAllocation2026(['Abu Dhabi Grand Prix', 'Yas Marina'])?.medium === 'C4', 'Abu Dhabi C3/C4/C5');
});

import { describe, expect, it } from 'vitest';
import {
  buildCsvFilename,
  escapeCsvCell,
  generateCsv,
  JOLPICA_CSV_ATTRIBUTION,
  slugifyCsvSegment,
  UTF8_BOM,
} from './csvExport';

describe('csvExport helpers', () => {
  it('escapes commas, quotes, newlines, and nullish values per RFC 4180', () => {
    expect(escapeCsvCell('Max Verstappen')).toBe('Max Verstappen');
    expect(escapeCsvCell('Red Bull, Racing')).toBe('"Red Bull, Racing"');
    expect(escapeCsvCell('Oscar "OP" Piastri')).toBe('"Oscar ""OP"" Piastri"');
    expect(escapeCsvCell('Line 1\nLine 2')).toBe('"Line 1\nLine 2"');
    expect(escapeCsvCell('Line 1\r\nLine 2')).toBe('"Line 1\r\nLine 2"');
    expect(escapeCsvCell(null)).toBe('');
    expect(escapeCsvCell(undefined)).toBe('');
    expect(escapeCsvCell(0)).toBe('0');
    expect(escapeCsvCell(25.5)).toBe('25.5');
  });

  it('slugifies filename segments with diacritics and punctuation', () => {
    expect(slugifyCsvSegment('São Paulo Grand Prix')).toBe('sao-paulo-grand-prix');
    expect(slugifyCsvSegment('Red Bull Racing')).toBe('red-bull-racing');
    expect(slugifyCsvSegment('R18: Singapore GP!')).toBe('r18-singapore-gp');
  });

  it('builds descriptive CSV filenames including season and dataset', () => {
    expect(buildCsvFilename({ season: 2026, dataset: 'driver-standings' })).toBe(
      'f1-2026-driver-standings.csv',
    );
    expect(
      buildCsvFilename({ season: 2025, dataset: 'driver-standings', qualifier: 'filtered' }),
    ).toBe('f1-2025-driver-standings-filtered.csv');
    expect(
      buildCsvFilename({ season: 2026, dataset: 'qualifying-results', qualifier: 'r18-Singapore Grand Prix' }),
    ).toBe('f1-2026-qualifying-results-r18-singapore-grand-prix.csv');
  });

  it('generates UTF-8 BOM CSV with attribution comment, headers, escaped rows, and CRLF', () => {
    const csv = generateCsv({
      headers: ['Position', 'Driver', 'Notes'],
      rows: [
        [1, 'Max Verstappen', 'Fastest lap, P1'],
        [2, 'Charles "CL" Leclerc', 'Line 1\nLine 2'],
      ],
      attribution: JOLPICA_CSV_ATTRIBUTION,
    });

    expect(csv.startsWith(UTF8_BOM)).toBe(true);
    const body = csv.slice(UTF8_BOM.length);
    const lines = body.split('\r\n');

    expect(lines[0]).toBe(`# ${JOLPICA_CSV_ATTRIBUTION}`);
    expect(lines[1]).toBe('Position,Driver,Notes');
    expect(lines[2]).toBe('1,Max Verstappen,"Fastest lap, P1"');
    expect(lines[3]).toBe('2,"Charles ""CL"" Leclerc","Line 1\nLine 2"');
  });

  it('supports omitting BOM and attribution comment when requested', () => {
    const csv = generateCsv({
      headers: ['A', 'B'],
      rows: [[1, 2]],
      attribution: null,
      includeBom: false,
    });

    expect(csv).toBe('A,B\r\n1,2');
  });
});

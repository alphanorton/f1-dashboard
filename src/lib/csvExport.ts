// Pure client-side CSV export utility with UTF-8 BOM (Excel compatible),
// RFC 4180 escaping, optional attribution header comment, and safe filenames.

export type CsvValue = string | number | boolean | null | undefined;

export const UTF8_BOM = '\uFEFF';

export const DEFAULT_CSV_ATTRIBUTION =
  'Data source: Jolpica F1 / Ergast mirror & OpenF1 (non-commercial terms; do not redistribute raw upstream feeds).';

export const JOLPICA_CSV_ATTRIBUTION =
  'Data source: Jolpica F1 / Ergast mirror (non-commercial terms).';

export const OPENF1_CSV_ATTRIBUTION =
  'Data source: OpenF1 & Jolpica F1 (non-commercial terms).';

/**
 * Escapes a single cell value according to RFC 4180.
 * Quotes the value when it contains commas, double quotes, CR, or LF,
 * doubling any embedded double quotes.
 */
export function escapeCsvCell(value: CsvValue): string {
  if (value === null || value === undefined) return '';
  const text = String(value);
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

/** Converts arbitrary label text into a safe, lowercase hyphenated filename segment. */
export function slugifyCsvSegment(value: string | number): string {
  return String(value)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

/** Builds a descriptive CSV filename including season, dataset name, and optional qualifier. */
export function buildCsvFilename(params: {
  season?: number | string;
  dataset: string;
  qualifier?: string | number;
}): string {
  const parts = ['f1'];
  if (params.season !== undefined && params.season !== '') {
    parts.push(slugifyCsvSegment(params.season));
  }
  const datasetSlug = slugifyCsvSegment(params.dataset);
  if (datasetSlug) parts.push(datasetSlug);
  if (params.qualifier !== undefined && params.qualifier !== '') {
    const qSlug = slugifyCsvSegment(params.qualifier);
    if (qSlug) parts.push(qSlug);
  }
  return `${parts.join('-')}.csv`;
}

export interface GenerateCsvOptions {
  headers: string[];
  rows: CsvValue[][];
  /** Optional attribution comment line placed before headers (pass null to omit). */
  attribution?: string | null;
  /** Prepends UTF-8 BOM for clean Unicode rendering in Excel (default: true). */
  includeBom?: boolean;
}

/** Serializes tabular data into a UTF-8 CSV string with CRLF line endings. */
export function generateCsv(options: GenerateCsvOptions): string {
  const {
    headers,
    rows,
    attribution = DEFAULT_CSV_ATTRIBUTION,
    includeBom = true,
  } = options;

  const lines: string[] = [];
  if (attribution && attribution.trim().length > 0) {
    // Prefix comment line with # so tools and readers see source attribution clearly.
    const cleanComment = attribution.replace(/[\r\n]+/g, ' ').trim();
    lines.push(escapeCsvCell(`# ${cleanComment}`));
  }
  lines.push(headers.map(escapeCsvCell).join(','));
  for (const row of rows) {
    lines.push(row.map(escapeCsvCell).join(','));
  }

  return `${includeBom ? UTF8_BOM : ''}${lines.join('\r\n')}`;
}

/** Triggers a client-side browser download for a generated CSV string. */
export function downloadCsvFile(filename: string, csvContent: string): void {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Convenience helper that generates and immediately downloads a CSV file. */
export function exportToCsv(
  filename: string,
  options: GenerateCsvOptions,
): string {
  const content = generateCsv(options);
  downloadCsvFile(filename, content);
  return content;
}

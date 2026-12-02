// Bewerbungen als Excel-Datei. Wird erst beim Klick geladen.
import { COLUMNS, applicationRows } from './applications-table.js';
import { buildXlsx } from './xlsx.js';

export const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export function applicationsXlsx(offers, marks) {
  return buildXlsx({ sheetName: 'Bewerbungen', columns: COLUMNS, rows: applicationRows(offers, marks) });
}

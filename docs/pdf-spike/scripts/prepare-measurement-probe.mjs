import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const XLSX = require('../../../apps/api/node_modules/xlsx');

const input = process.env.INPUT_XLSX;
const output = process.env.OUTPUT_XLSX;
if (!input || !output) {
  throw new Error('INPUT_XLSX and OUTPUT_XLSX are required.');
}

const workbook = XLSX.readFile(input, { cellNF: true, cellStyles: true });
const sheet = workbook.Sheets['Cash Flow'];
if (!sheet) throw new Error('The demo workbook has no Cash Flow sheet.');

// The first PDF is the unmodified product export. This copy adds only a
// measurement row so every requested Vietnamese glyph is visible in one
// rendered document; it is never fed back into the product exporter.
XLSX.utils.sheet_add_aoa(sheet, [
  ['Visual probe (measurement only)', ''],
  ['Vietnamese diacritics', 'ế ữ ợ ằ ẵ ọ đ — Dòng tiền điều chỉnh'],
  ['Currency formatting', 1234567890, 'VND'],
], { origin: 'A18' });

sheet.B20 = { t: 'n', v: 1234567890, z: '[$VND]#,##0' };
sheet.C20 = { t: 's', v: 'VND' };
sheet['!cols'] = [
  { wch: 44 },
  { wch: 34 },
  { wch: 10 },
];
sheet['!pageSetup'] = {
  orientation: 'landscape',
  fitToWidth: 1,
  fitToHeight: 1,
  paperSize: 9,
};

fs.mkdirSync(path.dirname(output), { recursive: true });
XLSX.writeFile(workbook, output, { cellStyles: true });
console.log(JSON.stringify({ input, output, sheet: 'Cash Flow', probeRows: 'A18:C20' }));

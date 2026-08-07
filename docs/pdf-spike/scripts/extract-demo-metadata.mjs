import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const XLSX = require('../../../apps/api/node_modules/xlsx');

const input = process.env.INPUT_XLSX;
const output = process.env.OUTPUT_JSON;
if (!input || !output) throw new Error('INPUT_XLSX and OUTPUT_JSON are required.');

const workbook = XLSX.readFile(input, { cellNF: true });
const sheet = workbook.Sheets['Cash Flow'];
if (!sheet) throw new Error('The demo workbook has no Cash Flow sheet.');

const rows = [10, 11, 12, 13, 14, 15, 16].map((row) => ({
  label: sheet[`A${row}`]?.v ?? '',
  value: typeof sheet[`B${row}`]?.v === 'number' ? sheet[`B${row}`].v : null,
  format: sheet[`B${row}`]?.z ?? null,
}));

const metadata = {
  source_xlsx: input,
  source_bytes: fs.statSync(input).size,
  submission_code: '00000000-0000-4000-8000-000000000903',
  version_no: 1,
  snapshot_id: '00000000-0000-4000-8000-000000000910',
  approver: 'seed-approver',
  approved_at: '2026-01-31T08:00:00.000Z',
  rows,
};

fs.mkdirSync(path.dirname(output), { recursive: true });
fs.writeFileSync(output, `${JSON.stringify(metadata, null, 2)}\n`);
console.log(JSON.stringify({ output, source_bytes: metadata.source_bytes, rows }));

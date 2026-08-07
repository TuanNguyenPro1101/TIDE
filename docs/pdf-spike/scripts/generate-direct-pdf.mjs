import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const fontkit = require('../direct/node_modules/@pdf-lib/fontkit');
const { PDFDocument, rgb } = require('../direct/node_modules/pdf-lib');

const metadataPath = process.env.METADATA_JSON;
const fontPath = process.env.FONT_PATH;
const output = process.env.OUTPUT_PDF;
if (!metadataPath || !fontPath || !output) {
  throw new Error('METADATA_JSON, FONT_PATH and OUTPUT_PDF are required.');
}

const metadata = JSON.parse(await fs.readFile(metadataPath, 'utf8'));
const fontBytes = await fs.readFile(fontPath);
const pdf = await PDFDocument.create();
pdf.registerFontkit(fontkit);
const font = await pdf.embedFont(fontBytes, { subset: true });
const page = pdf.addPage([841.89, 595.28]);

const ink = rgb(0.08, 0.1, 0.12);
const muted = rgb(0.32, 0.36, 0.4);
const line = rgb(0.78, 0.81, 0.84);
const panel = rgb(0.96, 0.97, 0.98);
const green = rgb(0.04, 0.34, 0.2);
const left = 42;
const right = 800;
const valueRight = 570;
const currencyRight = 640;

const text = (value, x, y, size, color = ink) => {
  page.drawText(String(value), { x, y, size, font, color });
};
const rightText = (value, rightEdge, y, size, color = ink) => {
  const content = String(value);
  text(content, rightEdge - font.widthOfTextAtSize(content, size), y, size, color);
};
const money = (value) => value === null ? '—' : `VND ${new Intl.NumberFormat('en-US').format(value)}`;

text('Dòng tiền', left, 548, 20);
text('Internal approval evidence · rendered directly', left, 526, 9, muted);
page.drawLine({ start: { x: left, y: 514 }, end: { x: right, y: 514 }, thickness: 1, color: line });

text('Chỉ tiêu', left, 492, 10, muted);
rightText('Giá trị', valueRight, 492, 10, muted);
rightText('Mã tiền tệ', currencyRight, 492, 10, muted);

let y = 464;
for (const row of metadata.rows) {
  text(row.label || '—', left, y, 11);
  rightText(money(row.value), valueRight, y, 11);
  rightText('VND', currencyRight, y, 11, muted);
  page.drawLine({ start: { x: left, y: y - 8 }, end: { x: currencyRight, y: y - 8 }, thickness: 0.5, color: line });
  y -= 25;
}

page.drawRectangle({ x: left, y: 202, width: right - left, height: 54, color: panel, borderColor: line, borderWidth: 0.5 });
text('Kiểm tra chữ tiếng Việt', left + 12, 234, 10, muted);
text('ế ữ ợ ằ ẵ ọ đ — Dòng tiền điều chỉnh', left + 12, 214, 12, green);

page.drawRectangle({ x: left, y: 38, width: right - left, height: 133, color: panel, borderColor: line, borderWidth: 0.5 });
text('Provenance', left + 12, 148, 10, muted);
const provenance = [
  ['Submission code', metadata.submission_code],
  ['version_no', metadata.version_no],
  ['snapshot_id', metadata.snapshot_id],
  ['approver', metadata.approver],
  ['approval timestamp', metadata.approved_at],
];
let provenanceY = 126;
for (const [label, value] of provenance) {
  text(`${label}:`, left + 12, provenanceY, 10, muted);
  text(value, left + 170, provenanceY, 10);
  provenanceY -= 17;
}

await fs.mkdir(path.dirname(output), { recursive: true });
await fs.writeFile(output, await pdf.save());
console.log(JSON.stringify({ output, bytes: (await fs.stat(output)).size, font: path.basename(fontPath) }));

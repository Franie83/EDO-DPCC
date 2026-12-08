import * as fs from 'node:fs';
import { extractTextFromPdfBuffer } from './server/pdf.js';

(async () => {
  const pdf = process.argv[2];
  console.log('Testing:', pdf);
  const buf = fs.readFileSync(pdf);
  console.log('Input bytes:', buf.length);

  const text = await extractTextFromPdfBuffer(buf);
  console.log('Extracted chars:', text.length);
  console.log('First 200:', JSON.stringify(text.slice(0, 200)));
  console.log('Last 100:', JSON.stringify(text.slice(-100)));
})().catch((err) => {
  console.error('ERROR:', err);
  process.exit(1);
});

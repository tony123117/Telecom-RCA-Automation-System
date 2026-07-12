const XLSX = require('xlsx');
const fs = require('fs');
const p = process.argv[2];
if (!p) { console.error('Usage: node inspect_xlsx.cjs <file>'); process.exit(2); }
if (!fs.existsSync(p)) { console.error('File not found:', p); process.exit(2); }
const buf = fs.readFileSync(p);
const wb = XLSX.read(buf, { type: 'buffer' });
const out = { sheetNames: wb.SheetNames, sheets: {} };
for (const name of wb.SheetNames) {
    const ws = wb.Sheets[name];
    const rows = XLSX.utils.sheet_to_json(ws, { defval: null });
    out.sheets[name] = rows.slice(0, 20);
}
console.log(JSON.stringify(out, null, 2));

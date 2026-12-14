"""Run python3 economy_specs.py in the Next.js project root."""
from pathlib import Path
import shutil,tempfile,re
e=Path('components/admin/PriceListEditor.tsx')
t=Path('lib/priceListTypes.ts')
p=Path('lib/priceListPdf.ts')
w=Path('app/price-list/[slug]/page.tsx')
files=[e,t,p,w]
if not all(f.exists() for f in files):raise SystemExit('Run from the project root.')
s={f:f.read_text(encoding='utf8') for f in files}
if 'function specificationGrades(' in s[t]:raise SystemExit('Already installed.')
def sub(f,a,b):
    if s[f].count(a)!=1:raise SystemExit('Unexpected version of '+str(f)+' near '+a[:45]+'. No changes made.')
    s[f]=s[f].replace(a,b)
sub(t,'export type PriceListSpec = { particular: string;','export type PriceListSpec = { particular: string; economy?: string;')
sub(t,'particular: cleanText(s.particular, SHORT), deluxe:', 'particular: cleanText(s.particular, SHORT), economy: optional(s.economy, LONG), deluxe:')
s[t]+="""

export function specificationGrades(rows: PriceListSpec[]) {
  const grades = [
    {key: 'economy', label: 'Economy', weight: 1.35},
    {key: 'deluxe', label: 'Deluxe', weight: 1.3},
    {key: 'luxury', label: 'Luxury', weight: 1.6},
  ] as const;
  return grades.filter(({key}) => rows.some(row => row[key]?.trim()));
}
"""
sub(p,'  type PriceListSpec,','  specificationGrades,')
i=s[p].index('        // Flat-only projects list a single specification')
j=s[p].index('        if (p.specificationNote)',i)
sub(p,s[p][i:j],"""        const rows = [
          [L.particularColumn, ...grades.map(g => g.key === 'deluxe' ? L.deluxeColumn : g.key === 'luxury' ? L.luxuryColumn : g.label)],
          ...p.specifications.map(row => [row.particular, ...grades.map(g => row[g.key]?.trim() || '-')]),
        ];
        if (grades.length) {
          const weights = [1, ...grades.map(g => grades.length === 1 ? 2 : g.weight)];
          y = drawSpecTable(doc, c, x + indent, y, w - indent, rows, weights, z.spec);
        }

""")
sub(p,'        if (!p.specifications?.length) return y;',"""        if (!p.specifications?.length) return y;
        const grades = specificationGrades(p.specifications);
        if (!grades.length && !p.specificationNote) return y;""")
sub(w,'type PriceListProject } from', 'specificationGrades, type PriceListProject } from')
sub(w,'const hasLuxurySpec = specs.some((item) => item.luxury);','const grades = specificationGrades(specs);')
sub(w,'const specColumns = specs.length > 1 ?', 'const specColumns = !grades.length ? [] : specs.length > 1 && grades.length < 3 ?')
sub(w,'{specColumns.length ? (','{specColumns.length || (specs.length && project.specificationNote) ? (')
sub(w,"""                          <th scope="col">{hasLuxurySpec ? 'Deluxe' : 'Specification'}</th>
                          {hasLuxurySpec && <th scope="col">Luxury</th>}""",'''                          {grades.map(g => <th key={g.key} scope="col">{g.label}</th>)}''')
sub(w,"""                            <td>{item.deluxe || '—'}</td>
                            {hasLuxurySpec && <td>{item.luxury || '—'}</td>}""","""                            {grades.map(g => <td key={g.key}>{item[g.key]?.trim() || '—'}</td>)}""")
sub(w,'<div className={styles.tableShell} key={`spec-col-', '<div className={styles.tableShell} style={{overflowX: "auto"}} key={`spec-col-')
sub(e,"const importSpec = { particular: '', deluxe:", "const importSpec = { particular: '', economy: '', deluxe:")
sub(e,"  { key: 'deluxe', label: 'Deluxe (or the only grade)', wide: true },","""  { key: 'economy', label: 'Economy', wide: true },
  { key: 'deluxe', label: 'Deluxe', wide: true },""")
s[e]=s[e].replace('Use deluxe for a single specification grade.', 'Use deluxe for an unlabeled single specification column.').replace('Preserve additional specification grades verbatim in specificationNote if the template has no dedicated key.', 'Preserve grades beyond Economy, Deluxe and Luxury in specificationNote.')
sub(e,'const extractionPrompt = [',"""const extractionPrompt = [
  'SPECIFICATIONS: Transcribe each residential specification row into specifications with particular, economy, deluxe and luxury in that order. Map by the printed header even if only one grade appears. Use deluxe only for an unlabeled generic specification. Keep an explicit N/A as text. Leave missing cells empty. Never move Economy specifications to notes, prices or specificationNote. Keep shopSpecifications separate.',
  'Example specification row: {"particular":"Flooring","economy":"Only PCC","deluxe":"24 x 24 Tiles","luxury":"24 x 48 Tiles"}. Use actual source values.',""")
sub(e,'const SPEC_COLUMNS:',"""// Only recover the exact pair of notes produced by the earlier Alipurduar import.
const alipurNotes = ["Economy specifications: Structure – R.C.C. Frame; wall – 5” brick work; flooring – only PCC; kitchen top – only piping work; AC points – only consult wiring, no fitting.", "Economy specifications marked N/A: wall interior and exterior, bathroom tiles, kitchen wall tiles, CP fitting, door frame, door shutter, windows, stair railing, stair top and electric fitting."];
const alipurEconomy: Record<string,string> = {"structure": "R.C.C. Frame", "wall": "5” Brick Work", "flooring": "Only PCC", "wall interior": "N/A", "wall exterior": "N/A", "bathroom tiles": "N/A", "kitchen wall tiles": "N/A", "kitchen top": "Only Piping Work", "cp fitting": "N/A", "door frame": "N/A", "door shutter": "N/A", "windows": "N/A", "stair railing": "N/A", "stair top": "N/A", "no. of ac points": "Only Consult wiring no fitting", "electric fitting": "N/A"};
function alipurRows(rows: PriceListSpec[], notes: string[]) {
  if (!alipurNotes.every(note => notes.includes(note))) return null;
  const keys = rows.map(row => row.particular.trim().toLowerCase());
  if (!Object.keys(alipurEconomy).every(key => keys.filter(k => k === key).length === 1)) return null;
  return rows.map((row,i) => !row.economy?.trim() && Object.prototype.hasOwnProperty.call(alipurEconomy, keys[i])
    ? {...row, economy: alipurEconomy[keys[i]]} : row);
}

const SPEC_COLUMNS:""")
sub(e,'Fill only the first grade column for a single-grade list. The Luxury column is then hidden.', 'Fill the available grades. Empty grade columns are hidden in the PDF and on the website.')
sub(e,'                rows={form.specifications}', '                rows={form.specifications}')
anchor='              <RowsEditor\n                rows={form.specifications}'
sub(e,anchor,"""              {!usesCity('notes') && alipurRows(form.specifications, form.notes) && (
                <button type="button" className={styles.small} onClick={() => {
                  const specifications = alipurRows(form.specifications, form.notes);
                  if (specifications) update({specifications, notes: form.notes.filter(n => !alipurNotes.includes(n))});
                }}>Restore Alipurduar Economy specifications from notes</button>
              )}
"""+anchor)
backup=Path(tempfile.mkdtemp(prefix='spec-backup-',dir=Path.cwd().parent))
for f in files:
    (backup/f).parent.mkdir(parents=True,exist_ok=True)
    shutil.copy2(f,backup/f)
try:
    for f in files:f.write_text(s[f],encoding='utf8')
except BaseException:
    for f in files:shutil.copy2(backup/f,f)
    raise
print('Installed. Restart Next.js. Backup:',backup)

"""Run python3 unit_names.py from the project root."""
from pathlib import Path
import json,shutil,tempfile
t=Path('lib/priceListTypes.ts')
e=Path('components/admin/PriceListEditor.tsx')
p=Path('lib/priceListPdf.ts')
w=Path('app/price-list/[slug]/page.tsx')
files=[t,e,p,w]
if not all(f.exists() for f in files):raise SystemExit('Run from the project root.')
s={f:f.read_text(encoding='utf-8') for f in files}
if 'function homeUnit(' in s[t]:raise SystemExit('Already installed.')
if 'function unitAreas(' not in s[t]:raise SystemExit('Install sba_fields.py first.')
def sub(f,a,b,n=1):
    if s[f].count(a)!=n:raise SystemExit('Unexpected version of '+str(f)+' near '+a[:55]+'. No files changed.')
    s[f]=s[f].replace(a,b)
s[t]+=r"""

/** Consolidate residential descriptions. Keep shop measurements separate. */
export function homeUnit(raw: PriceListUnit): PriceListUnit {
  const row = unitAreas(raw);
  let name = row.name.trim();
  if (!name) return row;
  const key = (text: string) => ' ' + text.toLowerCase()
    .replace(/\b(\d+)\s*[- ]?\s*b\.?\s*h\.?\s*k\b/g, '$1bhk')
    .replace(/\bg\s*[-+]?\s*(\d+)\b/g, 'g$1')
    .replace(/\b(?:bungalows?|bunglows?|bung)\b/g, 'bungalow')
    .replace(/\bflats\b/g, 'flat')
    .replace(/[\s.,:()\/-]+/g, ' ').trim() + ' ';
  const add = (value: string) => {
    if (!value.trim() || key(name).includes(key(value))) return;
    const pieces = value.split(/(\b\d+\s*[- ]?\s*b\.?\s*h\.?\s*k\b|\bg\s*[-+]?\s*\d+\b|\b(?:flats?|bungalows?|bunglows?|bung)\b)/gi);
    for (let piece of pieces) {
      piece = piece.replace(/^[\s,()/:-]+|[\s,()/:-]+$/g, '').trim();
      if (piece && key(piece).trim() && !key(name).includes(key(piece))) name += ' ' + piece;
    }
  };
  if (row.model) add(row.model);
  const fields = row.fields?.filter(field => {
    const label = field.name.toLowerCase().replace(/[\s.]/g, '');
    let value = field.value.trim();
    if (label === 'bhk' && /^\d+$/.test(value)) value += ' BHK';
    if (!['bhk','model','propertytype','unittype','configuration','buildingtype','floortype','structure','floors','floor'].includes(label)) return true;
    if (!/(\b\d+\s*[- ]?\s*bhk\b|\bg\s*[-+]?\s*\d+\b|\b(?:flats?|bungalows?|bunglows?)\b)/i.test(value)) return true;
    add(value);
    return false;
  });
  return {...row, name, model: undefined, fields: fields?.length ? fields : undefined};
}
"""
sub(t,'function units(value: unknown, errors: string[])','function units(value: unknown, errors: string[], shop = false)')
sub(t,'.map(unitAreas)\n    .filter((u) => u.name);', '.map(shop ? unitAreas : homeUnit)\n    .filter((u) => u.name);')
sub(t,'shops: units(input.shops, errors)','shops: units(input.shops, errors, true)')
sub(e,'  unitAreas,','  homeUnit, unitAreas,')
for prop in ['p.bungalows','p.flats','table.units']:
    sub(e,'('+prop+' || []).map(unitAreas)','('+prop+' || []).map(homeUnit)')
sub(e,'columns={UNIT_COLUMNS}',"columns={UNIT_COLUMNS.filter(col => col.key !== 'model')}",4)
sub(e,"rows={form.shops} columns={UNIT_COLUMNS.filter(col => col.key !== 'model')}","rows={form.shops} columns={UNIT_COLUMNS}")
sub(e,'<p className={styles.subheading}>Bungalows</p>',"""<p className={styles.hint}>Include BHK, Flat or Bungalow, G+1/G+2 and floor in the unit name once. Keep shop dimensions in Model.</p>
              <p className={styles.subheading}>Bungalows</p>""")
for f in [p,w]:sub(f,'unitAreas, detailColumns,','homeUnit, unitAreas, detailColumns,')
sub(p,'items = items.map(unitAreas);','items = items.map(shop ? unitAreas : homeUnit);')
sub(p,'return shop && doc.getTextWidth(clean) > room(i)', 'return (shop || i === 0) && doc.getTextWidth(clean) > room(i)')
sub(w,'items = items.map(unitAreas);',"items = items.map(title === 'Shops' ? unitAreas : homeUnit);")
sub(w,'function DataTable({','function DataTable({\n  isShop = false,')
sub(w,'  items: PriceListUnit[];', '  items: PriceListUnit[];\n  isShop?: boolean;')
sub(w,"title === 'Shops' ?",'isShop ?',2)
sub(w,'title === "Shops" ?', 'isShop ?')
sub(w,'<DataTable key="shops"', '<DataTable isShop key="shops"')
instructions=[
'RESIDENTIAL UNIT NAMES',
'For every bungalow, flat and additional flat table, put the full description in name. Include the model name, BHK count, Flat or Bungalow, G+1, G+2 or other configuration, floor and variant when printed in the row or its applicable table heading. Preserve floor and configuration separately. Do not infer missing details.',
'Include each detail once. Treat 2BHK and 2 BHK, G1 and G+1, G2 and G+2, and Bunglow and Bungalow as equivalent for duplicate checks. If the name already includes the detail, do not append it again.',
'Examples of name values are "Ganga 2 BHK Flat 1st Floor" and "Jayanti 3 BHK Bungalow G+1". Never put these parts in model, fields, prices or separate BHK/type keys. Reserve model for shop dimensions. Keep projectName and phaseLabel as the phase identifier.',
'']
anchor='  JSON.stringify(importShape, null, 2),'
prompt="""  JSON.stringify({
    ...importShape,
    bungalows: [{ ...importUnit, model: undefined }],
    flats: [{ ...importUnit, model: undefined }],
    flatTables: importShape.flatTables.map(table => ({ ...table, units: [{ ...importUnit, model: undefined }] })),
  }, null, 2),"""
sub(e,anchor,prompt)
loc='  "UNITS AND AREAS",' if '  "UNITS AND AREAS",' in s[e] else '  JSON.stringify({\n    ...importShape,'
sub(e,loc,''.join('  '+json.dumps(x)+',\n' for x in instructions)+loc)
s[e]=s[e].replace(r'\"name\":\"Ganga 1st Floor\",\"model\":\"2 BHK\"',r'\"name\":\"Ganga 2 BHK Flat 1st Floor\"')
for a,b in [('Ganga 1st Floor','Ganga 2 BHK Flat 1st Floor'),('Nano 1st Floor','Nano 1 BHK Flat 1st Floor'),('Aditi 1st Floor','Aditi 3 BHK Flat 1st Floor'),('Ganga 2nd Floor','Ganga 2 BHK Flat 2nd Floor')]:
    s[e]=s[e].replace(a,b)
backup=Path(tempfile.mkdtemp(prefix='unit-name-backup-',dir=Path.cwd().parent))
for f in files:
    (backup/f).parent.mkdir(parents=True,exist_ok=True)
    shutil.copy2(f,backup/f)
try:
    for f in files:f.write_text(s[f],encoding='utf8')
except BaseException:
    for f in files:shutil.copy2(backup/f,f)
    raise
print('Installed. Restart Next.js. Backup:',backup)

"""Run python3 sba_fields.py from the project root."""
from pathlib import Path
import tempfile,shutil
folder=Path('app/price-list/[slug]')
page=folder/'page.tsx'
css=folder/'price-list-detail.module.css'
types=Path('lib/priceListTypes.ts')
pdf=Path('lib/priceListPdf.ts')
editor=Path('components/admin/PriceListEditor.tsx')
files=[page,css,types,pdf,editor]
if not all(f.is_file() for f in files): raise SystemExit('Run in the full project root.')
src={f:f.read_text() for f in files}
if 'function unitAreas(' in src[types]:raise SystemExit('Already installed.')
if 'namedPriceColumns' not in src[types]:raise SystemExit('Install update_price_fields.py first. No changes made.')
def sub(f,a,b):
    if src[f].count(a)!=1:raise SystemExit('Unexpected version of '+str(f)+' near '+a[:50]+'. No changes made.')
    src[f]=src[f].replace(a,b)
def section(f,a,b,text):
    i=src[f].index(a)
    sub(f,src[f][i:src[f].index(b,i)],text)
if 'function pdfMeasurement(' not in src[pdf]:
    if 'function orderedPriceColumns(' not in src[types]:
            src[types]+=r"""

/** Share one column order between web and PDF, including sparse rows. */
export function orderedPriceColumns(items: PriceListUnit[], labels = {
  deluxeColumn: 'Deluxe Price', luxuryColumn: 'Luxury Price', priceColumn: 'Price'
}) {
  const fields = namedPriceColumns(items);
  const luxury = items.some(u => u.luxuryPrice);
  const columns = fields.map(field => {
    const key = field.label.toLowerCase().replace(/[^a-z0-9]/g, '');
    const rank = /^economy(price|rate|cost|charge|charges)?$/.test(key) ? 0 :
      /^delux(e)?(price|rate)?$/.test(key) ? 1 : /^luxury(price|rate)?$/.test(key) ? 2 :
      /^(ooe|ooc)(price|charge|charges|fee|fees|cost|rate)?$/.test(key) ? 3 : 4;
    return { ...field, rank };
  });
  if (items.some(u => u.deluxePrice)) columns.push({
    rank: 1, label: luxury || fields.length ? labels.deluxeColumn : labels.priceColumn,
    get: (u: PriceListUnit) => u.deluxePrice,
  });
  if (luxury) columns.push({rank: 2, label: labels.luxuryColumn, get: (u: PriceListUnit) => u.luxuryPrice});
  return columns.sort((a, b) => a.rank - b.rank);
}
"""
            for f in [page,pdf]:sub(f,'namedPriceColumns,','orderedPriceColumns,')
            section(page,'  const extra = namedPriceColumns(items);','  return (','  const prices = orderedPriceColumns(items);\n\n')
            section(page,'              {hasDeluxe && <th','            </tr>',"""              {prices.map((field, i) => <th scope="col" key={i}>{field.label}</th>)}
""")
            section(page,'                {hasDeluxe && <td','              </tr>',"""                {prices.map((field, i) => (
                  <td className={styles.priceCell} key={i}>{formatPrice(field.get(item))}</td>
                ))}
""")
            sub(page,'<section className={styles.unitCard}>','<section className={styles.unitCard} data-shop={title === "Shops" ? "yes" : undefined}>')
            for name in ['carpetArea','builtUpArea','landArea']:
                    sub(page,'{item.'+name+'} <span className={styles.areaUnit}>sq.ft.</span>',r"""{item.FIELD} {/^\s*[\d,.]+\s*$/.test(item.FIELD) && <span className={styles.areaUnit}>sq.ft.</span>}""".replace('FIELD',name))
            src[css]+="""

.unitCard[data-shop="yes"] .tableShell { min-width: 0; overflow-x: auto; }
.unitCard[data-shop="yes"] .table :is(th, td) {
    white-space: normal;
    overflow-wrap: anywhere;
    min-width: 7rem;
    max-width: 16rem;
    line-height: 1.45;
}
.unitCard[data-shop="yes"] .table .priceCell { min-width: 8rem; }
.unitCard[data-shop="yes"] .areaUnit { display: inline-block; }
"""
            section(pdf,"  const hasLuxury = has('luxuryPrice');",'  const sub =','')
            section(pdf,"  if (has('deluxePrice'))", '  return {',"""  for (const field of orderedPriceColumns(items, L)) cols.push({ ...field, weight: 1.15 });

""")
            sub(pdf,'rows: string[][], st: TableStyle) {','rows: string[][], st: TableStyle, shop = false) {')
            for t in ['headlineTable','smallTable']:src[pdf]=src[pdf].replace('w, cols, rows, z.'+t+') +','w, cols, rows, z.'+t+", id === 'shops') +",1)
            section(pdf,'  const pad = 2.5;\n  const bodyTop', '  setFill(doc, c.primary);',"""  const pad = Math.min(2.5, Math.min(...widths) * 0.12);
  const bodyTop = y + st.headH;
  const room = (i: number) => widths[i] - 2 * pad;
  const lineHeight = st.bodySize * PT * 1.22;
  setFont(doc, st.bodySize, 'bold');
  const wrapped = rows.map(row => row.map((value, i) => {
    const clean = value.replace(/[\\r\\n]+/g, ' ').trim() || '-';
    return shop && doc.getTextWidth(clean) > room(i)
      ? doc.splitTextToSize(clean, room(i)) as string[] : [clean];
  }));
  const edges = [bodyTop];
  wrapped.forEach(row => {
    const lines = Math.max(1, ...row.map(cell => cell.length));
    const height = lines > 1 ? Math.max(st.rowH, lines * lineHeight + 1.6) : st.rowH;
    edges.push(edges[edges.length - 1] + height);
  });
  const bottom = edges[edges.length - 1];
  const fitCell = (value: string, i: number, size: number) => {
    const fitted = fitSize(doc, value, room(i), size);
    const width = doc.getTextWidth(value);
    if (width > room(i)) doc.setFontSize(fitted * room(i) / width * 0.98);
  };

""")
            sub(pdf,'fitSize(doc, col.label, widths[i] - 2 * pad, st.headSize);','fitCell(col.label, i, st.headSize);')
            sub(pdf,'      doc.text(col.sub, tx,','      fitCell(col.sub, i, Math.max(st.headSize * 0.42, 5));\n      doc.text(col.sub, tx,')
            section(pdf,'  rows.forEach((row, r) => {\n    const cy = bodyTop', '  // Grid',"""  wrapped.forEach((row, r) => {
    const cy = (edges[r] + edges[r + 1]) / 2;
    row.forEach((lines, i) => {
      const left = cols[i].left;
      setInk(doc, i === 0 && st.redNames ? c.primary : c.text);
      lines.forEach((line, j) => {
        setFont(doc, st.bodySize, 'bold');
        fitCell(line, i, st.bodySize);
        const ty = cy + (j - (lines.length - 1) / 2) * lineHeight;
        doc.text(line, left ? xs[i] + pad : xs[i] + widths[i] / 2, ty, { align: left ? 'left' : 'center', baseline: 'middle' });
      });
    });
  });

""")
            sub(pdf,'doc.line(x, bodyTop + r * st.rowH, x + w, bodyTop + r * st.rowH);','doc.line(x, edges[r], x + w, edges[r]);')

    src[types]+=r"""
export function shopModelHeading(items: PriceListUnit[], fallback: string) {
  const models = items.map(u => u.model?.trim() || '').filter(Boolean);
  const count = models.filter(v => /\d[^a-z]*[x×✕]\s*\d/i.test(v) || /\d\s*(?:ft|feet).*[x×✕]\s*\d/i.test(v)).length;
  return !count ? fallback : count === models.length ? 'Dimensions' : 'Model / Dimensions';
}
"""
    for f in (page,pdf):sub(f,'orderedPriceColumns,','orderedPriceColumns, shopModelHeading,')
    sub(page,'<th scope="col">Model</th>',"""<th scope="col">{title === 'Shops' ? shopModelHeading(items, 'Model') : 'Model'}</th>""")
    sub(pdf,'function unitColumns(title: string, items: Unit[], t: PdfTemplate) {',r"""// Built-in PDF fonts cannot reliably encode Unicode prime marks.
function pdfMeasurement(value: string) {
  return value
    .replace(/[″“”‟‶＂]/g, '"')
    .replace(/[′‘’‛‵ʼ＇]/g, "'")
    .replace(/([0-9])''/g, '$1"')
    .replace(/\s*[×✕]\s*/g, ' x ')
    .replace(/[\u00a0\u202f]/g, ' ');
}

function unitColumns(title: string, items: Unit[], t: PdfTemplate, shop = false) {""")
    sub(pdf,"if (has('model')) cols.push({ label: L.modelColumn, weight: 0.75, get: (u) => u.model });","""if (has('model')) cols.push({
    label: shop ? shopModelHeading(items, L.modelColumn) : L.modelColumn,
    weight: shop ? 1.65 : 0.75, get: (u) => u.model,
  });""")
    sub(pdf,'unitColumns(title || unitTitle(id), units, t);',"unitColumns(title || unitTitle(id), units, t, id === 'shops');")
    sub(pdf,"const clean = value.replace(", "const clean = pdfMeasurement(value).replace(")
sub(types,'  builtUpArea?: string;',"""  builtUpArea?: string;
  superBuiltUpArea?: string;
  fields?: { name: string; value: string }[];""")
src[types]+=r"""

function visibleValue(raw?: string) {
  const text = String(raw ?? '').trim();
  return /^(?:[-–—]+|n\.?\s*\/?\s*a\.?|not available|null)$/i.test(text) ? '' : text;
}

/** Recognize only clearly labelled measurements from earlier imports. */
export function unitAreas(row: PriceListUnit): PriceListUnit {
  let sba = visibleValue(row.superBuiltUpArea);
  const standard = (raw?: string) => visibleValue(raw).replace(/^(0+(?:\.0+)?)\s*(?:sq\.?\s*ft\.?)?$/i, '') || undefined;
  const fields = (row.fields || []).filter(field => {
    if (!/^(?:s\.?\s*b\.?\s*a\.?|super[\s-]*built[\s-]*up(?: area)?)$/i.test(field.name.trim())) return true;
    const value = standard(field.value);
    if (value && sba && value !== sba) return true;
    if (value) sba = value;
    return false;
  });
  const model = visibleValue(row.model).replace(/(?:^|\s+)s\.?\s*b\.?\s*a\.?\s*[:=]?\s*([\d,]+(?:\.\d+)?)\s*(?:sq\.?\s*ft\.?|ft²)?$/i,
    (whole: string, value: string) => {
      if (sba && sba !== value) return whole;
      sba = value;
      return '';
    }).trim();
  return {...row, model: model || undefined, carpetArea: standard(row.carpetArea),
    builtUpArea: standard(row.builtUpArea), superBuiltUpArea: standard(sba), landArea: standard(row.landArea),
    fields: fields.length ? fields : undefined};
}

export function detailColumns(rows: PriceListUnit[]) {
  const labels = new Map<string,string>();
  for (const row of rows) for (const f of row.fields || []) {
    const key = priceKey(f.name);
    if (key && visibleValue(f.value) && !labels.has(key)) labels.set(key, f.name.trim());
  }
  return Array.from(labels, ([key,label]) => ({
    label, get: (u: PriceListUnit) => visibleValue(u.fields?.find(f => priceKey(f.name) === key)?.value),
  }));
}
"""
sub(types,'      builtUpArea: optional(u.builtUpArea),',"""      builtUpArea: optional(u.builtUpArea),
      superBuiltUpArea: optional(u.superBuiltUpArea),
      fields: cleanUnitFields(u.fields, errors, cleanText(u.name, SHORT) || 'Unnamed unit'),""")
block=src[types].split('function cleanNamedPrices(',1)[1].split('function units(',1)[0]
sub(types,'function units(value: unknown, errors:', 'function cleanUnitFields('+block.replace('prices','fields').replace('price','field').replace('fieldKey','priceKey').replace('if (!name && !value) continue;', 'if (!visibleValue(value)) continue;')+'function units(value: unknown, errors:')
sub(types,'    .filter((u) => u.name);','    .map(unitAreas)\n    .filter((u) => u.name);')
for f in [pdf,page]:sub(f,'orderedPriceColumns,','unitAreas, detailColumns, orderedPriceColumns,')
sub(pdf,'  const has = (key: keyof Unit)', '  items = items.map(unitAreas);\n  const has = (key: keyof Unit)')
sub(pdf,"  if (has('landArea'))", """  if (has('superBuiltUpArea')) cols.push({ label: 'S.B.A.', sub, weight: 1, get: u => u.superBuiltUpArea });
  if (has('landArea'))""")
sub(pdf,'  for (const field of orderedPriceColumns',"""  for (const field of detailColumns(items)) cols.push({ ...field, weight: 1.15 });
  for (const field of orderedPriceColumns""")
sub(page,'  const hasModel = items.some',"""  items = items.map(unitAreas);
  const details = detailColumns(items);
  const hasSba = items.some(item => item.superBuiltUpArea);
  const hasModel = items.some""")
sub(page,'              {hasLand && <th',"""              {hasSba && <th scope="col">S.B.A.</th>}
              {hasLand && <th""")
sub(page,'              {prices.map((field, i) => <th',"""              {details.map(field => <th scope="col" key={field.label}>{field.label}</th>)}
              {prices.map((field, i) => <th""")
sub(page,'                {hasLand && (',r"""                {hasSba && <td>{item.superBuiltUpArea || '—'} {item.superBuiltUpArea && /^[\d,.]+$/.test(item.superBuiltUpArea) && <span className={styles.areaUnit}>sq.ft.</span>}</td>}
                {hasLand && (""")
sub(page,'                {prices.map((field, i) => (',"""                {details.map(field => <td key={field.label}>{field.get(item) || '—'}</td>)}
                {prices.map((field, i) => (""")
sub(editor,'  type PriceListUnit,','  unitAreas,\n  type PriceListUnit,')
for key in ['bungalows','flats','shops']:
    sub(editor,key+': p.'+key+' || [],',key+': (p.'+key+' || []).map(unitAreas),')
sub(editor,'units: table.units || []','units: (table.units || []).map(unitAreas)')
sub(editor,"builtUpArea: '', landArea: ''","builtUpArea: '', superBuiltUpArea: '', fields: [{ name: '', value: '' }], landArea: ''")
sub(editor,"  'Use empty strings for missing", """  'Keep S.B.A. (Super Built-up Area) in superBuiltUpArea and B.U.A. in builtUpArea. Use square feet as numeric strings without unit suffixes. Never copy one into the other. If only S.B.A. is printed, leave builtUpArea empty. Never put S.B.A. in model.',
  'For other non-price columns use fields on each unit, for example "fields":[{"name":"Balcony Area (sq.ft.)","value":"45"}]. Keep the original label and units. Omit missing fields. Use [] if none. Put extra prices and charges only in prices.',
  'Use empty strings for missing""")
sub(editor,"  { key: 'builtUpArea', label: 'Built-up (sq.ft.)' },","""  { key: 'builtUpArea', label: 'B.U.A. (sq.ft.)' },
  { key: 'superBuiltUpArea', label: 'S.B.A. (sq.ft.)' },""")
sub(editor,"  { key: 'prices', label: 'Named prices & charges' },","""  { key: 'prices', label: 'Named prices & charges' },
  { key: 'fields', label: 'Other fields' },""")
sub(editor,"{col.key === 'prices' ? (","{col.key === 'prices' || col.key === 'fields' ? (")
sub(editor,'                        <NamedPrices\n','                        <NamedPrices custom={col.key === \x27fields\x27}\n')
sub(editor,'{ ...item, prices }','{ ...item, [col.key]: prices }')
sub(editor,'function NamedPrices({ fields, onChange }: {','function NamedPrices({ fields, onChange, custom }: {\n  custom: boolean;')
sub(editor,"'Price ' + key", "(custom ? 'Field ' : 'Price ') + key")
sub(editor,"placeholder={key === 'name' ? 'OOC Charge' : '50,000'}","placeholder={custom ? (key === 'name' ? 'Field name' : 'Value') : (key === 'name' ? 'OOC Charge' : '50,000')}")
sub(editor,"'Remove price ' +", "(custom ? 'Remove field ' : 'Remove price ') +")
sub(editor,'>+ Add price</button>',""">+ Add {custom ? 'field' : 'price'}</button>""")
backup=Path(tempfile.mkdtemp(prefix='price-table-backup-',dir=Path.cwd().parent))
for f in files:
    (backup/f).parent.mkdir(parents=True,exist_ok=True)
    shutil.copy2(f,backup/f)
try:
    for f in files:f.write_text(src[f])
except BaseException:
    for f in files:shutil.copy2(backup/f,f)
    raise
print('Installed. Restart Next.js. Backup:',backup)

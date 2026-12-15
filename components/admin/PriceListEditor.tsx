'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  cleanPriceList,
  applyCityDetails,
  cityHas,
  defaultLayout,
  formatScheduleDate,
  layoutBlockName,
  newFlatTableId,
  priceListStatus,
  resolveCitySlug,
  resolveLayout,
  slugify,
  statesInOrder,
  STATUS_NAMES,
  type PdfTemplate,
  type PriceListCity,
  type SharedField,
  type PriceListLayout,
  type PriceListParking,
  type PriceListProject,
  mergeFlatLuxury, type PriceListSpec,
  homeUnit, unitAreas,
  type PriceListUnit,
} from '@/lib/priceListTypes';
import DesignPanel from './DesignPanel';
import PdfDesignForm from './PdfDesignForm';
import PdfPreview from './PdfPreview';
import styles from './PriceLists.module.css';

/** The editor keeps every list present (possibly empty) so inputs stay controlled. */
type Form = Required<
  Pick<
    PriceListProject,
    | 'bungalows'
    | 'flats'
    | 'flatTables'
    | 'shops'
    | 'parking'
    | 'paymentSchedules'
    | 'specifications'
    | 'shopSpecifications'
    | 'notes'
  >
> &
  Omit<PriceListProject, 'bungalows' | 'flats' | 'flatTables' | 'shops' | 'parking' | 'paymentSchedules' | 'specifications' | 'shopSpecifications' | 'notes'>;

export type EditorTarget = {
  project: PriceListProject;
  isNew: boolean;
  isBuiltIn: boolean;
  isPublished: boolean;
  activeFrom: string | null;
  activeUntil: string | null;
  pdfDesign: PdfTemplate | null;
};

/** "(01) Booking amount" → "Booking amount". The PDF and the page number the lines. */
const stripNumber = (line: string) => line.replace(/^\(?\(?\d+\)\s*/, '');

/** Older lists name their city as text; the form always works with the city slug. */
function toForm(p: PriceListProject, cities: PriceListCity[]): Form {
  const { state: _state, city: _city, ...rest } = p;
  return {
    ...rest,
    citySlug: resolveCitySlug(p, cities) ?? undefined,
    bungalows: (p.bungalows || []).map(homeUnit),
    flats: (p.flats || []).map(homeUnit),
    flatTables: (p.flatTables || []).map((table) => ({ id: table.id || newFlatTableId(), title: table.title, priceHeading: table.priceHeading, units: (table.units || []).map(homeUnit) })),
    shops: (p.shops || []).map(unitAreas),
    parking: (p.parking || []).map((item) => ({ ...item, price: item.price == null ? undefined : String(item.price) })),
    paymentSchedules: (p.paymentSchedules || []).map((s) => ({ title: s.title, steps: s.steps.map(stripNumber) })),
    specifications: mergeFlatLuxury(p.specifications || []),
    shopSpecifications: p.shopSpecifications || [],
    notes: (p.notes || []).map(stripNumber),
  };
}

/** The form as the PDF and the API see it: blank lines and rows dropped. */
function toProject(f: Form): PriceListProject {
  const lines = (items: string[]) => items.map((line) => line.trim()).filter(Boolean);
  return {
    ...f,
    bungalows: f.bungalows.filter((u) => u.name.trim()),
    flats: f.flats.filter((u) => u.name.trim()),
    flatTables: f.flatTables
      .map((table) => ({ ...table, units: table.units.filter((u) => u.name.trim()) }))
      .filter((table) => table.units.length),
    shops: f.shops.filter((u) => u.name.trim()),
    parking: f.parking.filter((p) => p.name.trim()),
    paymentSchedules: f.paymentSchedules.map((s) => ({ title: s.title, steps: lines(s.steps) })).filter((s) => s.title || s.steps.length),
    specifications: f.specifications.filter((s) => s.particular.trim()),
    shopSpecifications: f.shopSpecifications.filter((s) => s.particular.trim()),
    notes: lines(f.notes),
  };
}


// The prompt and validator use the same field template.
const importUnit = { name: '', model: '', carpetArea: '', builtUpArea: '', superBuiltUpArea: '', fields: [{ name: '', value: '' }], landArea: '', deluxePrice: '', luxuryPrice: '', prices: [{ name: '', value: '' }] };
const importSpec = { particular: '', economy: '', deluxe: '', luxury: '', flatLuxury: '' };
const importShape = {
  projectName: '', city: '', state: '', phaseLabel: '', effectiveDate: '', officeAddress: '',
  siteAddress: '', contactPhones: '', email: '', bookingStatus: '',
  bungalows: [importUnit], flats: [importUnit], shops: [importUnit],
  flatPriceHeading: '', flatTables: [{ title: '', priceHeading: '', units: [importUnit] }],
  parking: [{ name: '', size: '', price: '' }],
  paymentSchedules: [{ title: '', steps: [''] }],
  specifications: [importSpec], specificationNote: '',
  shopSpecifications: [{ particular: '', deluxe: '' }], notes: [''],
};
function phaseImportSlug(name: string, city?: PriceListCity) {
  const title = slugify(name);
  if (!city || !title) return title;
  const prefix = slugify(city.name);
  if (title === prefix || title.startsWith(prefix + '-') || title.startsWith(city.slug + '-')) return title;
  return slugify(city.slug + '-' + title).replace(/-+$/, '');
}

function phaseEntries(raw: string): unknown[] {
  const data: unknown = JSON.parse(raw.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, '$1'));
  return Array.isArray(data) ? data : [data];
}

const extractionPrompt = [
  "SPECIFICATIONS: Use one row per printed particular. Map headers in order Economy, Deluxe, Luxury, Flat Luxury to economy, deluxe, luxury, flatLuxury respectively, even when some headers are missing. For Flat Luxury or Luxury (Flat), use flatLuxury on the same row, never luxury, a separate Flat – row, prices or notes. Leave missing cells empty. Preserve printed None and N/A as text. Use deluxe for an unlabeled single specification. Keep shopSpecifications separate. Preserve other unsupported specification grades with their headings in specificationNote.",
  "Example specification row: {\"particular\":\"Structure\",\"economy\":\"\",\"deluxe\":\"R.C.C. Frame\",\"luxury\":\"R.C.C. Frame\",\"flatLuxury\":\"Frame\"}. Use actual source values.",
  'The PDF design supplies the footer. Omit footerMessage entirely. Do not copy footer greetings, slogans, helplines or website branding into notes or other fields. Keep actual legal terms and project contact details.',
  "Transcribe the supplied Vastu Vihar price-list images into valid JSON. Return only JSON, without Markdown, comments or explanations. Use the template below as the allowed structure. Keep every scalar value a double-quoted string. Use [] for absent lists and \"\" for absent text. Never copy example amounts or invent missing facts.",
  "",
  "OUTPUT",
  "Return one object for a single list, including an overwrite. For multiple lists in one city return an array of complete objects, one per distinct phase or list. Merge pages of the same list in order. Keep different cities in separate imports. Omit city and state when using dropdowns. Never include slug, citySlug, IDs or publishing settings. Each overwrite replaces the full list, so include all visible sections.",
  "",
  "PHASE",
  "Use the printed phase or project identifier for both projectName and phaseLabel. For \"Vastu Vihar Samastipur Phase 2 Extension 4\" use \"Phase 2 Extension 4\". Preserve extension numbers, blocks and distinguishing list types. Never use the company, city or state as the project name. If there is no phase, use a distinct printed list title. If none is visible, leave the name blank for manual review.",
  "",
  "RESIDENTIAL UNIT NAMES",
  "For every bungalow, flat and additional flat table, put the full description in name. Include the model name, BHK count, Flat or Bungalow, G+1, G+2 or other configuration, floor and variant when printed in the row or its applicable table heading. Preserve floor and configuration separately. Do not infer missing details.",
  "Include each detail once. Treat 2BHK and 2 BHK, G1 and G+1, G2 and G+2, and Bunglow and Bungalow as equivalent for duplicate checks. If the name already includes the detail, do not append it again.",
  "Examples of name values are \"Ganga 2 BHK Flat 1st Floor\" and \"Jayanti 3 BHK Bungalow G+1\". Never put these parts in model, fields, prices or separate BHK/type keys. Reserve model for shop dimensions. Keep projectName and phaseLabel as the phase identifier.",
  "",
  "UNITS AND AREAS",
  "Keep the original row order, model names, BHK, floors and variants. Put the first flat table in flats and subsequent tables in flatTables with the printed title and units. Keep shops and parking separate. Use the following mappings for every unit.",
  "Carpet area → carpetArea",
  "B.U.A. or built-up area → builtUpArea",
  "S.B.A. or super built-up area → superBuiltUpArea",
  "Land or plot area → landArea",
  "Use numeric strings for square feet. Keep measurements independent. If only S.B.A. is printed, fill superBuiltUpArea and leave builtUpArea empty. If both appear, preserve both. Never copy or calculate a missing measurement. Never put S.B.A. in model. Leave unavailable area values empty, including dash or N/A placeholders, so empty columns disappear.",
  "Keep shop dimensions in model using feet and inches. Example JSON fragment \"model\":\"11'6\\\" x 14'6\\\"\". Never treat dimensions as square footage. Preserve any separate printed area.",
  "Put other non-price columns in fields, preserving the heading and units. Example \"fields\":[{\"name\":\"Balcony Area (sq.ft.)\",\"value\":\"45\"}]. Keep unfamiliar area types or units here without converting them. Use [] if absent.",
  "",
  "PRICES",
  "Read by column heading, even when the order differs between sheets. Display order is Economy, Deluxe, Luxury, O.O.E., then other charges. Use deluxePrice for Deluxe or a single generic Unit Cost or Price. Use luxuryPrice only for Luxury. For Economy, O.O.E., OOC, development charges and other named amounts use prices on the corresponding row. Keep O.O.E. and OOC distinct. Preserve exact printed labels, Indian digit grouping, percentages and per-area rates. Do not add charges into the unit price, duplicate them in notes or repeat a field name within a row. Omit empty named entries.",
  "Example unit with S.B.A. only and additional charges",
  "{\"name\":\"Ganga 2 BHK Flat 1st Floor\",\"superBuiltUpArea\":\"680\",\"builtUpArea\":\"\",\"deluxePrice\":\"20,00,000\",\"luxuryPrice\":\"22,00,000\",\"prices\":[{\"name\":\"Economy\",\"value\":\"18,00,000\"},{\"name\":\"O.O.E. Charge\",\"value\":\"50,000\"}],\"fields\":[]}",
  "",
  "FLAT PRICE HEADINGS",
  "Read the heading of EACH flat table independently, including additional tables in the same image. Never infer a grade from its amount, another table or the specification section.",
  "For the first table, set flatPriceHeading on the project alongside flats. For every additional table, set priceHeading alongside title and units inside flatTables. Never put either heading in a unit row.",
  "Use exactly one of these four values per table.",
  "• Price or Unit Cost → \"Price\". Store the single amount in deluxePrice.",
  "• Deluxe or Delux → \"Deluxe\". Store the amount in deluxePrice, even when Luxury is absent.",
  "• Luxury → \"Luxury\". Store the amount in luxuryPrice and leave deluxePrice empty.",
  "• Separate Deluxe and Luxury columns → \"Auto\". Preserve both fields separately in each row. Leave a missing cell empty. Never copy one price into both fields.",
  "If no standard price column exists, use \"Auto\" and store named amounts in prices. If a grade heading is unclear, do not guess the grade. Never treat Economy or a fee as a generic price. If there are no flat tables, omit flatPriceHeading and use empty arrays for flats and flatTables.",
  "Example of the flat section only. Do not copy these sample amounts.",
  "{\"flatPriceHeading\":\"Deluxe\",\"flats\":[{\"name\":\"Ganga 2 BHK Flat 1st Floor\",\"deluxePrice\":\"20,00,000\"}],\"flatTables\":[{\"title\":\"1 BHK\",\"priceHeading\":\"Luxury\",\"units\":[{\"name\":\"Nano 1 BHK Flat 1st Floor\",\"luxuryPrice\":\"13,00,000\"}]},{\"title\":\"3 BHK\",\"priceHeading\":\"Auto\",\"units\":[{\"name\":\"Aditi 3 BHK Flat 1st Floor\",\"deluxePrice\":\"32,00,000\",\"luxuryPrice\":\"35,00,000\"}]},{\"title\":\"2 BHK Extension\",\"priceHeading\":\"Price\",\"units\":[{\"name\":\"Ganga 2 BHK Flat 2nd Floor\",\"deluxePrice\":\"19,00,000\"}]}]}",
  "",
  "OTHER SECTIONS",
  "Preserve dates, addresses, phone numbers, email, booking details, schedules, specifications, parking and notes exactly as printed. Keep each payment schedule with its own ordered steps. Remove only list numbering from steps and notes. Use deluxe for an unlabeled single specification column. Preserve grades beyond Economy, Deluxe and Luxury in specificationNote. Do not infer dates, fix contradictory amounts or silently discard unusual charges.",
  "",
  "Before returning, check every row and column against the image. Verify each value belongs to its original heading, empty sections contain no dummy rows, and all quotation marks inside values are escaped.",
  "",
  "ALLOWED JSON TEMPLATE",
  JSON.stringify({
    ...importShape,
    bungalows: [{ ...importUnit, model: undefined }],
    flats: [{ ...importUnit, model: undefined }],
    flatTables: importShape.flatTables.map(table => ({ ...table, units: [{ ...importUnit, model: undefined }] })),
  }, null, 2),
].join('\n');

function checkImport(value: unknown, template: unknown, path: string): void {
  if (typeof template === 'string') {
    if (typeof value !== 'string') throw new Error(path + ' must be text in double quotes.');
    return;
  }
  if (Array.isArray(template)) {
    if (!Array.isArray(value)) throw new Error(path + ' must be an array.');
    value.forEach((item, i) => checkImport(item, template[0], path + '[' + i + ']'));
    return;
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(path + ' must be an object.');
  const fields = template as Record<string, unknown>;
  for (const [key, item] of Object.entries(value)) {
    if (!Object.prototype.hasOwnProperty.call(fields, key)) throw new Error('Unknown field: ' + path + '.' + key);
    checkImport(item, fields[key], path + '.' + key);
  }
  for (const key of ['name', 'value', 'particular', 'steps', 'title', 'units']) {
    if (key in fields && !(key in value)) throw new Error(path + '.' + key + ' is missing.');
  }
}

function parseImport(raw: string): PriceListProject {
  const data = JSON.parse(raw.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, '$1'));
  // Older exports may still carry a footer. The PDF design owns this text.
  if (data && typeof data === 'object' && !Array.isArray(data)) delete data.footerMessage;
  checkImport(data, importShape, 'project');
  function heading(value?: string) {
    const text = value?.trim().toLowerCase();
    if (!text || text === 'auto') return undefined;
    if (text === 'delux') return 'Deluxe';
    const result = ['Price', 'Deluxe', 'Luxury'].find(label => label.toLowerCase() === text);
    if (!result) throw new Error('Invalid flat price heading. Choose Auto, Price, Deluxe or Luxury.');
    return result;
  }
  if (data.flatPriceHeading !== undefined) data.flatPriceHeading = heading(data.flatPriceHeading);
  for (const table of data.flatTables || []) table.priceHeading = heading(table.priceHeading);
  if (!Object.keys(data).length) throw new Error('Paste a price-list object with at least one field.');
  return { projectName: '', effectiveDate: '', officeAddress: '', siteAddress: '', contactPhones: '',
    notes: [], paymentSchedules: [], ...data, slug: slugify(data.projectName || '') };
}

function recoverPrices(form: Form) {
  const units = [...form.bungalows, ...form.flats, ...form.shops, ...form.flatTables.flatMap(t => t.units)];
  const proposals: { note: string; row: PriceListUnit; name: string; value: string }[] = [];
  const key = (s: string) => s.toLowerCase().replace(/[.\s]/g, '');
  for (const note of form.notes) {
    const match = /^(Economy price|O\.?O\.?[EC]\.? charge)\s+[–-]\s+(.+):\s*₹\s*([\d,]+)\.?$/i.exec(note.trim());
    if (!match) continue;
    const rows = units.filter(u => u.name.trim() === match[2].trim());
    if (rows.length !== 1) continue;
    const name = /^economy/i.test(match[1]) ? 'Economy' : /c/i.test(match[1].split(' ')[0]) ? 'OOC Charge' : 'O.O.E. Charge';
    proposals.push({note, row: rows[0], name, value: match[3]});
  }
  const special = 'Economy prices in lakh INR – Yamuna 60, Kaveri 45, Jayanti 42, Simplex 35.';
  if (form.projectName === 'Bhagalpur Project 4 Tentative' && form.notes.includes(special)) {
    const values = [['Yamuna 5 BHK','60,00,000'],['Kaveri 4 BHK','45,00,000'],['Jayanti 3 BHK','42,00,000'],['Simplex 2 BHK','35,00,000']];
    for (const [label,value] of values) {
      const rows = form.bungalows.filter(u => u.name === label);
      if (rows.length === 1) proposals.push({note:special,row:rows[0],name:'Economy',value});
    }
  }
  const safe = proposals.filter(p =>
    !p.row.prices?.some(f => key(f.name) === key(p.name)) &&
    proposals.filter(q => q.row === p.row && key(q.name) === key(p.name)).length === 1
  );
  const accepted = safe.filter(p => p.note !== special || safe.filter(q => q.note === special).length === 4);
  const apply = (row: PriceListUnit) => {
    const add = accepted.filter(p => p.row === row).map(({name,value}) => ({name,value}));
    return add.length ? {...row,prices:[...(row.prices || []),...add]} : row;
  };
  return {
    changes: accepted.map(p => p.row.name + ' — ' + p.name + ' ₹' + p.value),
    patch: {
      bungalows: form.bungalows.map(apply), flats: form.flats.map(apply), shops: form.shops.map(apply),
      flatTables: form.flatTables.map(t => ({...t,units:t.units.map(apply)})),
      notes: form.notes.filter(n => !accepted.some(p => p.note === n)),
    },
  };
}

function move<T>(items: T[], index: number, by: number) {
  const next = [...items];
  const [item] = next.splice(index, 1);
  next.splice(index + by, 0, item);
  return next;
}

function RowButtons({ index, count, onMove, onRemove }: { index: number; count: number; onMove: (by: number) => void; onRemove: () => void }) {
  return (
    <span className={styles.rowButtons}>
      <button type="button" className={styles.iconButton} disabled={index === 0} onClick={() => onMove(-1)} aria-label="Move up">
        ↑
      </button>
      <button type="button" className={styles.iconButton} disabled={index === count - 1} onClick={() => onMove(1)} aria-label="Move down">
        ↓
      </button>
      <button type="button" className={styles.iconButton} onClick={onRemove} aria-label="Remove row">
        ✕
      </button>
    </span>
  );
}

type Column<T> = { key: keyof T & string; label: string; wide?: boolean; placeholder?: string };

/** Editable grid of rows with add, remove and reorder. */
function RowsEditor<T extends Record<string, unknown>>({
  rows,
  columns,
  blank,
  addLabel,
  onChange,
}: {
  rows: T[];
  columns: Column<T>[];
  blank: T;
  addLabel: string;
  onChange: (rows: T[]) => void;
}) {
  // A row is draggable only while its handle is held, so text in the inputs stays selectable.
  const [armed, setArmed] = useState<number | null>(null);
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [dropAt, setDropAt] = useState<{ index: number; after: boolean } | null>(null);

  const endDrag = () => {
    setArmed(null);
    setDragFrom(null);
    setDropAt(null);
  };

  function dropRow() {
    if (dragFrom !== null && dropAt) {
      let to = dropAt.index + (dropAt.after ? 1 : 0);
      if (dragFrom < to) to -= 1;
      if (to !== dragFrom) onChange(move(rows, dragFrom, to - dragFrom));
    }
    endDrag();
  }

  return (
    <div>
      {rows.length ? (
        <div className={styles.rowsScroll}>
          <table className={styles.rowsTable}>
            <thead>
              <tr>
                <th aria-label="Drag to reorder" />
                {columns.map((col) => (
                  <th key={col.key}>{col.label}</th>
                ))}
                <th aria-label="Row actions" />
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => (
                <tr
                  key={index}
                  draggable={armed === index}
                  className={[
                    dragFrom === index ? styles.rowDragging : '',
                    dropAt?.index === index ? (dropAt.after ? styles.rowDropAfter : styles.rowDropBefore) : '',
                  ].join(' ')}
                  onDragStart={(event) => {
                    event.dataTransfer.effectAllowed = 'move';
                    event.dataTransfer.setData('text/plain', String(index));
                    setDragFrom(index);
                  }}
                  onDragOver={(event) => {
                    if (dragFrom === null) return;
                    event.preventDefault();
                    const box = event.currentTarget.getBoundingClientRect();
                    const after = event.clientY > box.top + box.height / 2;
                    if (dropAt?.index !== index || dropAt.after !== after) setDropAt({ index, after });
                  }}
                  onDrop={(event) => {
                    event.preventDefault();
                    dropRow();
                  }}
                  onDragEnd={endDrag}
                >
                  <td
                    className={styles.rowHandle}
                    title="Drag to reorder"
                    onPointerDown={() => setArmed(index)}
                    onPointerUp={() => dragFrom === null && setArmed(null)}
                  >
                    ⠿
                  </td>
                  {columns.map((col) => (
                    <td key={col.key}>
                      {col.key === 'prices' || col.key === 'fields' ? (
                        <NamedPrices custom={col.key === 'fields'}
                          fields={(row[col.key] as PriceListUnit['prices']) || []}
                          onChange={prices => onChange(rows.map((item, i) => i === index ? { ...item, [col.key]: prices } : item))}
                        />
                      ) : (
                      <input
                        className={`${styles.cellInput} ${col.wide ? styles.wideCell : ''}`}
                        aria-label={`${col.label}, row ${index + 1}`}
                        placeholder={col.placeholder}
                        value={(row[col.key] as string | undefined) ?? ''}
                        onChange={(e) => {
                          const next = [...rows];
                          next[index] = { ...row, [col.key]: e.target.value || undefined };
                          if (col.key === columns[0].key) next[index] = { ...next[index], [col.key]: e.target.value };
                          onChange(next);
                        }}
                      />
                      )}
                    </td>
                  ))}
                  <td>
                    <RowButtons
                      index={index}
                      count={rows.length}
                      onMove={(by) => onChange(move(rows, index, by))}
                      onRemove={() => onChange(rows.filter((_, i) => i !== index))}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      <button type="button" className={styles.small} onClick={() => onChange([...rows, { ...blank }])}>
        + {addLabel}
      </button>
    </div>
  );
}

function NamedPrices({ fields, onChange, custom }: {
  custom: boolean;
  fields: NonNullable<PriceListUnit['prices']>;
  onChange: (next: NonNullable<PriceListUnit['prices']>) => void;
}) {
  return (
    <div style={{ display: 'grid', gap: 6, justifyItems: 'start' }}>
      {fields.map((field, i) => (
        <div key={i} style={{ display: 'flex', gap: 6 }}>
          {(['name', 'value'] as const).map(key => (
            <input key={key} className={styles.cellInput} style={{ minWidth: 130 }}
              aria-label={(custom ? 'Field ' : 'Price ') + key + ' ' + (i + 1)}
              placeholder={custom ? (key === 'name' ? 'Field name' : 'Value') : (key === 'name' ? 'OOC Charge' : '50,000')}
              value={field[key]}
              onChange={e => onChange(fields.map((item, j) =>
                i === j ? { ...item, [key]: e.target.value } : item))}
            />
          ))}
          <button type="button" className={styles.iconButton} aria-label={(custom ? 'Remove field ' : 'Remove price ') + (i + 1)}
            onClick={() => onChange(fields.filter((_, j) => i !== j))}>×</button>
        </div>
      ))}
      <button type="button" className={styles.small}
        onClick={() => onChange([...fields, { name: '', value: '' }])}>+ Add {custom ? 'field' : 'price'}</button>
    </div>
  );
}

function FlatHeadingSelect({ rows, value, onChange }: {
  rows: PriceListUnit[];
  value?: string;
  onChange: (value: string) => void;
}) {
  const both = rows.some(r => r.deluxePrice?.trim()) && rows.some(r => r.luxuryPrice?.trim());
  return (
    <label className={styles.field} style={{maxWidth: 340, marginBottom: 12}}>
      Flat price heading
      <select disabled={both} value={both ? 'Auto' : value || 'Auto'} onChange={ev => onChange(ev.target.value)}>
        <option value="Auto">{both ? 'Deluxe and Luxury' : 'Auto'}</option>
        <option value="Price">Price</option>
        <option value="Deluxe">Deluxe</option>
        <option value="Luxury">Luxury</option>
      </select>
      <span className={styles.hint}>{both ? 'Both grades have prices and will appear separately.' : 'Changes the single price heading without changing amounts.'}</span>
    </label>
  );
}

const UNIT_COLUMNS: Column<PriceListUnit>[] = [
  { key: 'name', label: 'Name', wide: true, placeholder: 'Kaveri 4 BHK' },
  { key: 'model', label: 'Model' },
  { key: 'carpetArea', label: 'Carpet (sq.ft.)' },
  { key: 'builtUpArea', label: 'B.U.A. (sq.ft.)' },
  { key: 'superBuiltUpArea', label: 'S.B.A. (sq.ft.)' },
  { key: 'landArea', label: 'Land (sq.ft.)' },
  { key: 'deluxePrice', label: 'Deluxe / price', placeholder: '56,50,000' },
  { key: 'luxuryPrice', label: 'Luxury price' },
  { key: 'prices', label: 'Named prices & charges' },
  { key: 'fields', label: 'Other fields' },
];

// Only recover the exact pair of notes produced by the earlier Alipurduar import.
const alipurNotes = ["Economy specifications: Structure – R.C.C. Frame; wall – 5” brick work; flooring – only PCC; kitchen top – only piping work; AC points – only consult wiring, no fitting.", "Economy specifications marked N/A: wall interior and exterior, bathroom tiles, kitchen wall tiles, CP fitting, door frame, door shutter, windows, stair railing, stair top and electric fitting."];
const alipurEconomy: Record<string,string> = {"structure": "R.C.C. Frame", "wall": "5” Brick Work", "flooring": "Only PCC", "wall interior": "N/A", "wall exterior": "N/A", "bathroom tiles": "N/A", "kitchen wall tiles": "N/A", "kitchen top": "Only Piping Work", "cp fitting": "N/A", "door frame": "N/A", "door shutter": "N/A", "windows": "N/A", "stair railing": "N/A", "stair top": "N/A", "no. of ac points": "Only Consult wiring no fitting", "electric fitting": "N/A"};
function alipurRows(rows: PriceListSpec[], notes: string[]) {
  if (!alipurNotes.every(note => notes.includes(note))) return null;
  const keys = rows.map(row => row.particular.trim().toLowerCase());
  if (!Object.keys(alipurEconomy).every(key => keys.filter(k => k === key).length === 1)) return null;
  return rows.map((row,i) => !row.economy?.trim() && Object.prototype.hasOwnProperty.call(alipurEconomy, keys[i])
    ? {...row, economy: alipurEconomy[keys[i]]} : row);
}

const SPEC_COLUMNS: Column<PriceListSpec>[] = [
  { key: 'particular', label: 'Particular', placeholder: 'Flooring' },
  { key: 'economy', label: 'Economy', wide: true },
  { key: 'deluxe', label: 'Deluxe', wide: true },
  { key: 'luxury', label: 'Luxury', wide: true },
  { key: 'flatLuxury', label: 'Flat Luxury', wide: true },
];

const SHOP_SPEC_COLUMNS: Column<PriceListSpec>[] = [
  { key: 'particular', label: 'Particular' },
  { key: 'deluxe', label: 'Specification', wide: true },
];

const PARKING_COLUMNS: Column<PriceListParking>[] = [
  { key: 'name', label: 'Type', wide: true, placeholder: 'Car parking' },
  { key: 'size', label: 'Size' },
  { key: 'price', label: 'Price' },
];

/** One line per item; numbering is added in the PDF and on the page. */
function LinesField({ label, value, onChange, rows = 4 }: { label: string; value: string[]; onChange: (v: string[]) => void; rows?: number }) {
  return (
    <label className={styles.field}>
      {label}
      <textarea rows={rows} value={value.join('\n')} onChange={(e) => onChange(e.target.value.split('\n'))} />
    </label>
  );
}

const leavePriceMessage = 'You have unsaved changes. Go back without saving?';

// The manager navigates via popstate. Handle a cancelled traversal before
// its listener can unmount the editor. A native prompt covers page unloads.
function guardPriceDraft() {
  const editorHref = window.location.href;
  const nav = (window as Window & { navigation?: { currentEntry?: { index: number } } }).navigation;
  const editorIndex = nav?.currentEntry?.index;
  let returning = false;
  const back = (event: PopStateEvent) => {
    if (returning && window.location.href === editorHref) {
      returning = false;
      event.stopImmediatePropagation();
      return;
    }
    const dest = new URL(window.location.href);
    const source = new URL(editorHref);
    if (dest.pathname === source.pathname && ['tab','view','list','from'].every(
      key => dest.searchParams.get(key) === source.searchParams.get(key)
    )) return;
    if (window.confirm(leavePriceMessage)) return;
    event.stopImmediatePropagation();
    // popstate runs after the address changes. Restore the original entry
    // where supported, preserving both Back and Forward history.
    const index = nav?.currentEntry?.index;
    if (editorIndex !== undefined && index !== undefined && editorIndex >= 0 && index >= 0 && index !== editorIndex) {
      returning = true;
      window.history.go(editorIndex - index);
    } else {
      window.history.pushState(null, '', editorHref);
    }
  };
  const unload = (event: BeforeUnloadEvent) => {
    event.preventDefault();
    event.returnValue = true;
  };
  window.addEventListener('popstate', back, true);
  window.addEventListener('beforeunload', unload);
  return () => {
    window.removeEventListener('popstate', back, true);
    window.removeEventListener('beforeunload', unload);
  };
}

export default function PriceListEditor({
  target,
  sharedTemplate,
  cities,
  onSaved,
  onCancel,
}: {
  target: EditorTarget;
  sharedTemplate: PdfTemplate;
  cities: PriceListCity[];
  onSaved: (message: string) => void;
  onCancel: () => void;
}) {
  const [form, setForm] = useState<Form>(() => toForm(target.project, cities));
  const chosenCity = cities.find((city) => city.slug === form.citySlug);
  const [isPublished, setIsPublished] = useState(target.isPublished);
  const [activeFrom, setActiveFrom] = useState(target.activeFrom || '');
  const [activeUntil, setActiveUntil] = useState(target.activeUntil || '');
  const [ownDesign, setOwnDesign] = useState<PdfTemplate | null>(target.pdfDesign);
  const [slugTouched, setSlugTouched] = useState(!target.isNew || Boolean(target.project.slug));
  const [dirty, setDirty] = useState(false);


  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const [singleImport, setSingleImport] = useState(false);
  const update = (patch: Partial<Form>) => {
    setForm((current) => {
      const next = { ...current, ...patch };
      if (target.isNew && !slugTouched && (patch.projectName !== undefined || (singleImport && 'citySlug' in patch))) {
        next.slug = singleImport ? phaseImportSlug(next.projectName, cities.find(c => c.slug === next.citySlug)) : slugify(next.projectName);
      }
      return next;
    });
    setDirty(true);
  };

  const project = useMemo(() => toProject(form), [form]);
  const previewProject = useMemo(() => applyCityDetails(project, chosenCity), [project, chosenCity]);
  const liveStatus = priceListStatus({ isPublished, isDeleted: false, activeFrom: activeFrom || null, activeUntil: activeUntil || null });
  const previewTemplate = ownDesign ?? sharedTemplate;
  const boardLayout = useMemo(() => resolveLayout(form, previewTemplate), [form, previewTemplate]);
  const blockName = (id: string) => layoutBlockName(form, id);

  // ---- Visual design: selection and undo / redo of layout changes ----
  const [selectedBlock, setSelectedBlock] = useState<string | null>(null);
  type LayoutState = PriceListLayout | undefined;
  const [layoutHistory, setLayoutHistory] = useState<{ past: LayoutState[]; future: LayoutState[]; mergeKey?: string; at?: number }>({
    past: [],
    future: [],
  });

  /** Records an undo step, except while the same field keeps changing (typing, sliding). */
  function changeLayout(next: LayoutState, mergeKey?: string) {
    const now = Date.now();
    setLayoutHistory((h) => {
      const merge = mergeKey && h.mergeKey === mergeKey && h.at && now - h.at < 1500;
      return {
        past: merge ? h.past : [...h.past.slice(-79), form.layout],
        future: [],
        mergeKey,
        at: now,
      };
    });
    update({ layout: next });
  }

  function undoLayout() {
    if (!layoutHistory.past.length) return;
    const previous = layoutHistory.past[layoutHistory.past.length - 1];
    setLayoutHistory({ past: layoutHistory.past.slice(0, -1), future: [form.layout, ...layoutHistory.future] });
    update({ layout: previous });
  }

  function redoLayout() {
    if (!layoutHistory.future.length) return;
    const [next, ...rest] = layoutHistory.future;
    setLayoutHistory({ past: [...layoutHistory.past, form.layout], future: rest });
    update({ layout: next });
  }

  // Ctrl+Z / Ctrl+Y (Ctrl+Shift+Z) undo layout changes, except while typing, where the field's own undo runs.
  const undoRef = useRef({ undoLayout, redoLayout });
  undoRef.current = { undoLayout, redoLayout };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey)) return;
      const el = document.activeElement as HTMLElement | null;
      if (el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName))) return;
      const key = event.key.toLowerCase();
      if (key === 'z' && !event.shiftKey) {
        event.preventDefault();
        undoRef.current.undoLayout();
      } else if (key === 'y' || (key === 'z' && event.shiftKey)) {
        event.preventDefault();
        undoRef.current.redoLayout();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);


  const [jsonText, setJsonText] = useState('');
  const [importMessage, setImportMessage] = useState('');
  const promptBox = useRef<HTMLTextAreaElement>(null);


  const [batchState, setBatchState] = useState('');
  const [batchCity, setBatchCity] = useState('');
  const [batchText, setBatchText] = useState('');
  const hasDraft = dirty || Boolean(jsonText.trim() || batchText.trim()) || isPublished !== target.isPublished;
  useEffect(() => {
    if (hasDraft) return guardPriceDraft();
  }, [hasDraft]);

  const [batchMessage, setBatchMessage] = useState('');

  async function checkBatchStatus() {
    const city = cities.find(c => c.slug === batchCity && c.state === batchState);
    if (!city || saving) return;
    setSaving(true);
    setBatchMessage('Checking saved lists…');
    try {
      const response = await fetch('/api/admin/price-lists', { cache: 'no-store' });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.success || !Array.isArray(data.lists))
        throw new Error(data?.error || 'Cannot read saved lists. Check your session and refresh.');
      type Row = {project:{slug:string;projectName:string};citySlug:string|null;status:string;isDeleted:boolean};
      const rows: Row[] = data.lists;
      const describe = (r: Row) => r.project.projectName + ' (' + r.project.slug + ') — ' +
        (r.isDeleted ? 'deleted' : r.status) +
        (r.citySlug !== city.slug ? ' — assigned to ' + (r.citySlug || 'no city') : '');
      const lines = [city.name + (city.isActive ? '' : ' — city hidden on website')];
      if (batchText.trim()) {
        const entries = phaseEntries(batchText);
        if (!Array.isArray(entries) || !entries.length) throw new Error('Paste a non-empty JSON array.');
        const seen = new Set<string>();
        entries.forEach((entry, index) => {
          try {
            const parsed = parseImport(JSON.stringify(entry));
            if ((parsed.city && parsed.city.trim().toLowerCase() !== city.name.trim().toLowerCase()) ||
                (parsed.state && parsed.state.trim().toLowerCase() !== city.state.trim().toLowerCase()))
              throw new Error('Location differs from selection.');
            const result = cleanPriceList({...parsed, slug: phaseImportSlug(parsed.projectName, city), citySlug: city.slug});
            if (!result.project) throw new Error(result.errors.join(' '));
            const slug = result.project.slug;
            if (seen.has(slug)) throw new Error('Repeated URL in batch: ' + slug);
            seen.add(slug);
            const match = rows.find(r => r.project.slug === slug);
            lines.push(match ? (match.citySlug !== city.slug ? 'Blocked: ' : match.isDeleted ? 'Restore inactive: ' : 'Overwrite: ') + describe(match) : slug + ' — no existing URL found');
          } catch (err) { lines.push('Entry ' + (index + 1) + ': ' + (err as Error).message); }
        });
      } else {
        const matches = rows.filter(r => r.citySlug === city.slug || r.project.projectName.toLowerCase().startsWith(city.name.toLowerCase() + ' '));
        lines.push(...matches.map(describe));
        if (!matches.length) lines.push('No matching saved lists found.');
      }
      setBatchMessage(lines.join('\n'));
    } catch (err) { setBatchMessage((err as Error).message); }
    finally { setSaving(false); }
  }

  async function createPhaseBatch() {
    const city = cities.find(c => c.slug === batchCity && c.state === batchState);
    if (!city || saving) return;
    setSaving(true);
    let created = 0;
    let updated = 0;
    let restored = 0;
    const counts = () => created + ' created, ' + updated + ' updated, ' + restored + ' restored as inactive';
    try {
      const entries = phaseEntries(batchText);
      if (!Array.isArray(entries) || !entries.length) throw new Error('Paste a phase object or a non-empty array.');
      const seen = new Set<string>();
      const projects = entries.map((entry, index) => {
        try {
          const parsed = parseImport(JSON.stringify(entry));
          for (const [value, selected] of [[parsed.city, city.name], [parsed.state, city.state]]) {
            if (value && value.trim().toLowerCase() !== selected!.trim().toLowerCase())
              throw new Error('The location in the JSON differs from the selected city or state.');
          }
          const result = cleanPriceList({ ...parsed, slug: phaseImportSlug(parsed.projectName, city), citySlug: city.slug });
          if (!result.project) throw new Error(result.errors.join(' '));
          if (seen.has(result.project.slug)) throw new Error('Duplicate project name in this batch.');
          seen.add(result.project.slug);
          return result.project;
        } catch (error) {
          throw new Error('Entry ' + (index + 1) + ': ' + (error as Error).message);
        }
      });
      for (const project of projects) {
        setBatchMessage('Saving ' + project.projectName + '…');
        const response = await fetch('/api/admin/price-lists', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ overwriteBatch: true, project, isPublished, activeFrom: activeFrom || null, activeUntil: activeUntil || null, pdfDesign: ownDesign }),
        });
        const result = await response.json().catch(() => null);
        if (!response.ok || !result?.success || result.slug !== project.slug) {
          throw new Error(project.projectName + ': ' + (result?.error || 'Save unconfirmed (HTTP ' + response.status + ')'));
        }
        if (result.action === 'restored') restored++;
        else if (result.action === 'updated') updated++;
        else if (response.status === 201) created++;
        else throw new Error('Unexpected response for ' + project.slug);
      }
      onSaved(city.name + ' — ' + counts());
    } catch (error) {
      setBatchMessage(counts() + '. ' + (error as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function copyPrompt() {
    try {
      await navigator.clipboard.writeText(extractionPrompt);
      setImportMessage('Prompt copied.');
    } catch {
      promptBox.current?.focus();
      promptBox.current?.select();
      setImportMessage('Prompt selected. Press Ctrl+C or Command+C to copy.');
    }
  }

  function loadJson() {
    try {
      const imported = parseImport(jsonText);
      if (chosenCity && ((imported.city && imported.city.trim().toLowerCase() !== chosenCity.name.trim().toLowerCase()) ||
          (imported.state && imported.state.trim().toLowerCase() !== chosenCity.state.trim().toLowerCase()))) {
        throw new Error('JSON location differs from the selected city.');
      }
      const draft = toForm(imported, cities);
      if ((dirty || target.project.projectName) && !window.confirm('Replace the current price-list details with the pasted JSON?')) return;
      draft.citySlug = form.citySlug || draft.citySlug;
      draft.slug = target.isNew ? phaseImportSlug(draft.projectName, cities.find(c => c.slug === draft.citySlug)) : target.project.slug;
      if (!target.isNew) {
        draft.layout = form.layout;
        if (!draft.projectName.trim()) draft.projectName = form.projectName;
        if (!draft.phaseLabel?.trim()) draft.phaseLabel = form.phaseLabel;
      }
      setForm(draft);
      setSingleImport(true);
      setSlugTouched(!target.isNew);
      setSelectedBlock(null);
      setLayoutHistory({ past: [], future: [] });
      setDirty(true);
      setError('');
      setImportMessage('Loaded into the form. Review the city, prices and any blank fields before saving.');
    } catch (err) {
      setImportMessage(err instanceof Error ? err.message : 'Invalid price-list JSON.');
    }
  }
  async function save() {
    setSaving(true);
    setError('');
    try {
      if (singleImport && target.isNew && !chosenCity) throw new Error('Select the city before saving imported JSON.');
      const url = target.isNew ? '/api/admin/price-lists' : `/api/admin/price-lists/${encodeURIComponent(target.project.slug)}`;
      const response = await fetch(url, {
        method: target.isNew ? 'POST' : 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ overwriteBatch: singleImport && target.isNew, project, isPublished, activeFrom: activeFrom || null, activeUntil: activeUntil || null, pdfDesign: ownDesign }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.success) throw new Error(data.error || 'Could not confirm save.');
      setDirty(false);
      onSaved(data.action === 'restored' ? 'Restored as inactive: ' + project.projectName :
        data.action === 'updated' ? 'Updated: ' + project.projectName : target.isNew ? `Created "${project.projectName}".` : `Saved "${project.projectName}".`);
    } catch (err) {
      setError((err as Error).message);
    }
    setSaving(false);
  }

  function cancel() {
    if (hasDraft && !window.confirm(leavePriceMessage)) return;
    onCancel();
  }

  const text = (key: keyof Form, label: string, props: { placeholder?: string; type?: string } = {}) => (
    <label className={styles.field}>
      {label}
      <input
        type={props.type || 'text'}
        placeholder={props.placeholder}
        value={(form[key] as string | undefined) ?? ''}
        onChange={(e) => update({ [key]: e.target.value } as Partial<Form>)}
      />
    </label>
  );

  // ---- Details shared with the city ----
  const usesCity = (field: SharedField) => (form.useCityDetails || []).includes(field);
  const cityOffers = (field: SharedField) => Boolean(chosenCity && cityHas(chosenCity.details, field));
  /** Showing the city's value: ticked, and the city has one. */
  const fromCity = (field: SharedField) => usesCity(field) && cityOffers(field);
  const setUsesCity = (field: SharedField, on: boolean) => {
    const current = new Set(form.useCityDetails || []);
    if (on) current.add(field);
    else current.delete(field);
    update({ useCityDetails: current.size ? [...current] : undefined });
  };

  const sameAsCity = (field: SharedField) =>
    chosenCity && (cityOffers(field) || usesCity(field)) ? (
      <label className={styles.sameAs}>
        <input type="checkbox" checked={usesCity(field)} onChange={(e) => setUsesCity(field, e.target.checked)} />
        Same as {chosenCity.name}
      </label>
    ) : null;

  const missingNote = (field: SharedField) =>
    usesCity(field) && !cityOffers(field) ? (
      <span className={styles.slug}>{chosenCity ? `${chosenCity.name} has no value for this yet, so this list's own is used.` : 'Choose a city to use its details.'}</span>
    ) : null;

  /** A text field that can come from the city instead. */
  const shared = (field: Exclude<SharedField, 'notes'>, label: string, props: { placeholder?: string; type?: string } = {}) => (
    <div className={styles.field}>
      <span className={styles.fieldHead}>
        <span>{label}</span>
        {sameAsCity(field)}
      </span>
      <input
        type={props.type || 'text'}
        aria-label={label}
        placeholder={props.placeholder}
        disabled={fromCity(field)}
        value={fromCity(field) ? String(chosenCity?.details[field] ?? '') : ((form[field] as string | undefined) ?? '')}
        onChange={(e) => update({ [field]: e.target.value } as Partial<Form>)}
      />
      {missingNote(field)}
    </div>
  );

  return (
    <div className={styles.panel}>
      <div className={styles.toolbar}>
        <h2 className={styles.title}>{target.isNew ? 'New price list' : `Edit: ${target.project.projectName}`}</h2>
        <div className={styles.toolbarGroup}>
          {!target.isNew ? (
            <a className={styles.secondary} href={`/price-list/${target.project.slug}/`} target="_blank" rel="noreferrer">
              View page ↗
            </a>
          ) : null}
          <button type="button" className={styles.secondary} onClick={cancel} disabled={saving}>
            Back to list
          </button>
        </div>
      </div>

      <div className={styles.editorLayout}>
        <div className={styles.editorForm}>


          {target.isNew && (
            <details className={styles.section}>
              <summary>Add in batch</summary>
              <p className={styles.hint}>Matching URLs in this city replace the full list content. Existing visibility and schedules stay unchanged. Deleted matches return as inactive. Missing URLs create new lists.</p>
              <fieldset className={styles.sectionBody} disabled={saving}>
                <label className={styles.field}>State
                  <select value={batchState} onChange={e => { setBatchMessage(''); setBatchState(e.target.value); setBatchCity(''); }}>
                    <option value="">Choose state</option>
                    {Array.from(new Set(cities.map(c => c.state))).sort().map(s => <option key={s}>{s}</option>)}
                  </select>
                </label>
                <label className={styles.field}>City
                  <select disabled={!batchState} value={batchCity} onChange={e => { setBatchMessage(''); setBatchCity(e.target.value); }}>
                    <option value="">Choose city</option>
                    {cities.filter(c => c.state === batchState).map(c => <option key={c.slug} value={c.slug}>{c.name}</option>)}
                  </select>
                </label>
                <label className={styles.field}>One JSON object or an array of phases
                  <textarea disabled={!batchCity} rows={10} value={batchText} spellCheck={false} onChange={e => { setBatchMessage(''); setBatchText(e.target.value); }} />
                </label>
                <button type="button" className={styles.secondary} disabled={!batchCity} onClick={checkBatchStatus}>Check saved lists</button>
                <label><input type="checkbox" checked={isPublished} onChange={e => setIsPublished(e.target.checked)} /> Publish new lists (subject to schedule)</label>
                <p className={styles.hint}>Unchecked new lists are inactive.</p>
                <button type="button" className={styles.secondary} disabled={!batchCity || !batchText.trim()} onClick={createPhaseBatch}>Create or overwrite price lists</button>
                <p role="status" style={{whiteSpace:'pre-wrap'}}>{batchMessage}</p>
              </fieldset>
            </details>
          )}
          <details className={styles.section}>
              <summary>{target.isNew ? 'Add from JSON' : 'Overwrite from JSON'}</summary>
              <p className={styles.hint}>{target.isNew ? 'Saving replaces matching URLs in the selected city. Deleted matches return inactive.' : 'Load a full JSON object. Saving replaces the current content and keeps this URL.'}</p>
              <div className={styles.sectionBody}>
                <label className={styles.field}>Image extraction prompt
                  <textarea ref={promptBox} rows={4} readOnly value={extractionPrompt} />
                </label>
                <button type="button" className={styles.small} onClick={copyPrompt}>Copy prompt</button>
                <label className={styles.field}>Price-list JSON
                  <textarea rows={8} spellCheck={false} value={jsonText} onChange={(e) => {
                    setJsonText(e.target.value);
                    setImportMessage('');
                  }} />
                </label>
                <button type="button" className={styles.secondary} disabled={!jsonText.trim() || saving} onClick={loadJson}>
                  Load into form
                </button>
                <p role="status" className={styles.hint}>{importMessage}</p>
              </div>
          </details>
          <details className={styles.section} open>
            <summary>Project details</summary>
            <div className={styles.sectionBody}>
              <div className={styles.grid2}>
                {text('projectName', 'Project name *', { placeholder: 'Phase 2 Extension' })}
                <label className={styles.field}>
                  URL slug *
                  <input
                    value={form.slug}
                    disabled={!target.isNew}
                    onChange={(e) => {
                      setSlugTouched(true);
                      update({ slug: e.target.value.toLowerCase() });
                    }}
                  />
                </label>
                {text('effectiveDate', 'Effective date *', { placeholder: '16 Oct. 2026 to 31 Mar. 2027' })}
                {text('bookingStatus', 'Booking status stamp', { placeholder: 'Booking Open' })}
                {shared('contactPhones', 'Contact phones *', { placeholder: '8102921821 / 7488049821' })}
                {shared('email', 'Email', { type: 'email' })}
              </div>
              {target.isNew ? null : <p className={styles.hint}>The URL can&apos;t change once a list exists. Duplicate the list to publish it at a new URL.</p>}
              {shared('officeAddress', 'Office address *')}
              {shared('siteAddress', 'Site address *')}
              {chosenCity && Object.keys(chosenCity.details).length ? (
                <p className={styles.hint}>
                  Ticked fields show {chosenCity.name}&apos;s shared details (set under Cities), so changing them there updates every phase that uses
                  them. Untick a field to give this list its own value.
                </p>
              ) : chosenCity ? (
                <p className={styles.hint}>
                  {chosenCity.name} has no shared details yet. Add them under Cities to fill phases in once.
                </p>
              ) : null}
            </div>
          </details>

          <details className={styles.section} open>
            <summary>Status &amp; schedule</summary>
            <div className={styles.sectionBody}>
              <label className={styles.switchRow}>
                <span
                  role="switch"
                  tabIndex={0}
                  aria-checked={isPublished}
                  aria-label="Active"
                  className={`${styles.switch} ${isPublished ? styles.switchOn : ''}`}
                  onClick={() => {
                    setIsPublished(!isPublished);
                    setDirty(true);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === ' ' || e.key === 'Enter') {
                      e.preventDefault();
                      setIsPublished(!isPublished);
                      setDirty(true);
                    }
                  }}
                />
                <span>{isPublished ? 'Active: shown on the website' : 'Inactive: hidden from the website'}</span>
              </label>
              <div className={styles.grid2}>
                <label className={styles.field}>
                  Active from (optional)
                  <input
                    type="date"
                    value={activeFrom}
                    max={activeUntil || undefined}
                    onChange={(e) => {
                      setActiveFrom(e.target.value);
                      setDirty(true);
                    }}
                  />
                </label>
                <label className={styles.field}>
                  Active until (optional, includes that day)
                  <input
                    type="date"
                    value={activeUntil}
                    min={activeFrom || undefined}
                    onChange={(e) => {
                      setActiveUntil(e.target.value);
                      setDirty(true);
                    }}
                  />
                </label>
              </div>
              <p className={styles.hint}>
                Now: <strong>{STATUS_NAMES[liveStatus]}</strong>
                {liveStatus === 'scheduled' && activeFrom ? ` (goes live on ${formatScheduleDate(activeFrom)})` : ''}
                {liveStatus === 'expired' && activeUntil ? ` (ended after ${formatScheduleDate(activeUntil)}; change the date to show it again)` : ''}
                {liveStatus === 'active' && activeUntil ? ` (until ${formatScheduleDate(activeUntil)})` : ''}
                . Dates follow India time. Leave both blank to keep the list active until you switch it off.
              </p>
            </div>
          </details>

          <details className={styles.section} open>
            <summary>Where it appears on /price-list</summary>
            <div className={styles.sectionBody}>
              <div className={styles.grid2}>
                <label className={styles.field}>
                  City
                  <select
                    value={form.citySlug || ''}
                    onChange={(e) => {
                      const citySlug = e.target.value || undefined;
                      const city = cities.find((c) => c.slug === citySlug);
                      if (target.isNew && city) {
                        const empty = (field: SharedField) => {
                          const own = form[field];
                          return Array.isArray(own) ? own.length === 0 : !own;
                        };
                        const fields = (['officeAddress', 'siteAddress', 'contactPhones', 'email', 'notes'] as SharedField[]).filter(
                          (field) => cityHas(city.details, field) && (empty(field) || usesCity(field)),
                        );
                        update({ citySlug, useCityDetails: fields.length ? fields : undefined });
                      } else {
                        update({ citySlug });
                      }
                    }}
                  >
                    <option value="">Not on the index (link only)</option>
                    {statesInOrder(cities).map((state) => (
                      <optgroup key={state} label={state}>
                        {cities
                          .filter((city) => city.state === state)
                          .map((city) => (
                            <option key={city.slug} value={city.slug}>
                              {city.name}
                              {city.isActive ? '' : ' (city switched off)'}
                            </option>
                          ))}
                      </optgroup>
                    ))}
                  </select>
                </label>
                {text('phaseLabel', 'Button label under the city', { placeholder: 'Phase 02 Ext' })}
              </div>
              {chosenCity && !chosenCity.isActive ? (
                <p className={styles.hint}>{chosenCity.name} is switched off, so it is hidden on the index. Switch it on under Cities.</p>
              ) : null}
              <p className={styles.hint}>
                A missing city? Add it under <strong>Cities</strong> on the price list screen. Without a city the list stays reachable by its link.
              </p>
            </div>
          </details>

          <details className={styles.section} open>
            <summary>Units &amp; prices</summary>
            <div className={styles.sectionBody}>
              <button type="button" className={styles.small} onClick={() => {
                const { changes, patch } = recoverPrices(form);
                if (!changes.length) {
                  window.alert('No unambiguous price notes to move. Existing values are protected. Use + Add price for missing fields.');
                  return;
                }
                if (window.confirm('Move these values from notes to columns? Review the draft before saving.\n\n' + changes.join('\n'))) update(patch);
              }}>Recover prices from notes</button>
              <p className={styles.hint}>
                Use + Add price for Economy, OOC Charge or any other heading. Matching names share a column within each table. Empty columns are hidden. Prices are written as shown (for example 56,50,000). The first table with rows is the
                big headline table in the PDF.
              </p>
              <p className={styles.hint}>Include BHK, Flat or Bungalow, G+1/G+2 and floor in the unit name once. Keep shop dimensions in Model.</p>
              <p className={styles.subheading}>Bungalows</p>
              <RowsEditor rows={form.bungalows} columns={UNIT_COLUMNS.filter(col => col.key !== 'model')} blank={{ name: '' }} addLabel="Add bungalow" onChange={(v) => update({ bungalows: v })} />
              <p className={styles.subheading}>Flats</p>
              <FlatHeadingSelect rows={form.flats} value={form.flatPriceHeading}
                onChange={flatPriceHeading => update({flatPriceHeading})} />
              <RowsEditor rows={form.flats} columns={UNIT_COLUMNS.filter(col => col.key !== 'model')} blank={{ name: '' }} addLabel="Add flat" onChange={(v) => update({ flats: v })} />
              {form.flatTables.map((table, index) => (
                <div key={index} className={styles.schedule}>
                  <div className={styles.toolbar}>
                    <label className={styles.field} style={{ flex: 1 }}>
                      Flat table title
                      <input
                        value={table.title}
                        placeholder="Model Flat (2 BHK)"
                        onChange={(e) => {
                          const next = [...form.flatTables];
                          next[index] = { ...table, title: e.target.value };
                          update({ flatTables: next });
                        }}
                      />
                    </label>
                    <RowButtons
                      index={index}
                      count={form.flatTables.length}
                      onMove={(by) => update({ flatTables: move(form.flatTables, index, by) })}
                      onRemove={() => update({ flatTables: form.flatTables.filter((_, i) => i !== index) })}
                    />
                  </div>
                  <FlatHeadingSelect rows={table.units} value={table.priceHeading}
                    onChange={priceHeading => update({flatTables: form.flatTables.map((row, i) =>
                      i === index ? {...row, priceHeading} : row)})} />
                  <RowsEditor
                    rows={table.units}
                    columns={UNIT_COLUMNS.filter(col => col.key !== 'model')}
                    blank={{ name: '' }}
                    addLabel="Add flat"
                    onChange={(units) => {
                      const next = [...form.flatTables];
                      next[index] = { ...table, units };
                      update({ flatTables: next });
                    }}
                  />
                </div>
              ))}
              <button
                type="button"
                className={styles.small}
                onClick={() => update({ flatTables: [...form.flatTables, { id: newFlatTableId(), title: '', units: [{ name: '' }] }] })}
              >
                + Add another flat table
              </button>
              <p className={styles.hint}>Each extra flat table gets its own title. Drag it on the PDF preview to place it.</p>
              <p className={styles.subheading}>Shops</p>
              <RowsEditor rows={form.shops} columns={UNIT_COLUMNS} blank={{ name: '' }} addLabel="Add shop" onChange={(v) => update({ shops: v })} />
              <p className={styles.subheading}>Parking</p>
              <RowsEditor rows={form.parking} columns={PARKING_COLUMNS} blank={{ name: '' }} addLabel="Add parking" onChange={(v) => update({ parking: v })} />
              <p className={styles.hint}>Drag a row by its ⠿ handle to reorder it.</p>
            </div>
          </details>

          <details className={styles.section} open>
            <summary>Payment schedules</summary>
            <div className={styles.sectionBody}>
              {form.paymentSchedules.map((schedule, index) => (
                <div key={index} className={styles.schedule}>
                  <div className={styles.toolbar}>
                    <label className={styles.field} style={{ flex: 1 }}>
                      Title
                      <input
                        value={schedule.title}
                        placeholder="Payment Schedule for Bungalow"
                        onChange={(e) => {
                          const next = [...form.paymentSchedules];
                          next[index] = { ...schedule, title: e.target.value };
                          update({ paymentSchedules: next });
                        }}
                      />
                    </label>
                    <RowButtons
                      index={index}
                      count={form.paymentSchedules.length}
                      onMove={(by) => update({ paymentSchedules: move(form.paymentSchedules, index, by) })}
                      onRemove={() => update({ paymentSchedules: form.paymentSchedules.filter((_, i) => i !== index) })}
                    />
                  </div>
                  <LinesField
                    label="Steps, one per line (numbered automatically)"
                    value={schedule.steps}
                    rows={Math.max(4, schedule.steps.length + 1)}
                    onChange={(steps) => {
                      const next = [...form.paymentSchedules];
                      next[index] = { ...schedule, steps };
                      update({ paymentSchedules: next });
                    }}
                  />
                </div>
              ))}
              <button
                type="button"
                className={styles.small}
                onClick={() => update({ paymentSchedules: [...form.paymentSchedules, { title: '', steps: [] }] })}
              >
                + Add payment schedule
              </button>
            </div>
          </details>

          <details className={styles.section}>
            <summary>Specifications</summary>
            <div className={styles.sectionBody}>
              <p className={styles.hint}>Fill the available grades. Empty grade columns are hidden in the PDF and on the website.</p>
              {!usesCity('notes') && alipurRows(form.specifications, form.notes) && (
                <button type="button" className={styles.small} onClick={() => {
                  const specifications = alipurRows(form.specifications, form.notes);
                  if (specifications) update({specifications, notes: form.notes.filter(n => !alipurNotes.includes(n))});
                }}>Restore Alipurduar Economy specifications from notes</button>
              )}
              <RowsEditor
                rows={form.specifications}
                columns={SPEC_COLUMNS}
                blank={{ particular: '' }}
                addLabel="Add specification"
                onChange={(v) => update({ specifications: v })}
              />
              <label className={styles.field}>
                Specification note (highlighted box under the table)
                <textarea value={form.specificationNote || ''} onChange={(e) => update({ specificationNote: e.target.value })} />
              </label>
              <p className={styles.subheading}>Shop specification</p>
              <RowsEditor
                rows={form.shopSpecifications}
                columns={SHOP_SPEC_COLUMNS}
                blank={{ particular: '' }}
                addLabel="Add shop specification"
                onChange={(v) => update({ shopSpecifications: v })}
              />
            </div>
          </details>

          <details className={styles.section} open>
            <summary>Notes &amp; terms</summary>
            <div className={styles.sectionBody}>
              {sameAsCity('notes')}
              {fromCity('notes') ? (
                <label className={styles.field}>
                  {chosenCity?.name}&apos;s notes (edit them under Cities)
                  <textarea rows={Math.max(5, (chosenCity?.details.notes || []).length + 1)} value={(chosenCity?.details.notes || []).join('\n')} disabled />
                </label>
              ) : (
                <LinesField label="One note per line (numbered automatically)" value={form.notes} rows={Math.max(5, form.notes.length + 1)} onChange={(notes) => update({ notes })} />
              )}
              {missingNote('notes')}
            </div>
          </details>

          <details className={styles.section} open={Boolean(ownDesign)}>
            <summary>PDF design for this list</summary>
            <div className={styles.sectionBody}>
              <label className={styles.check}>
                <input
                  type="radio"
                  name="design-mode"
                  checked={!ownDesign}
                  onChange={() => {
                    setOwnDesign(null);
                    setDirty(true);
                  }}
                />
                Use the shared PDF design
              </label>
              <label className={styles.check}>
                <input
                  type="radio"
                  name="design-mode"
                  checked={Boolean(ownDesign)}
                  onChange={() => {
                    setOwnDesign({ ...sharedTemplate });
                    setDirty(true);
                  }}
                />
                Give this list its own design (starts as a copy of the shared one)
              </label>
              {ownDesign ? (
                <PdfDesignForm
                  value={ownDesign}
                  open={false}
                  onChange={(next) => {
                    setOwnDesign(next);
                    setDirty(true);
                  }}
                />
              ) : null}
            </div>
          </details>

          <div className={styles.stickyBar}>
            <span className={styles.hint}>{hasDraft ? 'Unsaved changes' : 'No unsaved changes'}</span>
            <div className={styles.toolbarGroup}>
              <button type="button" className={styles.secondary} onClick={cancel} disabled={saving}>
                Cancel
              </button>
              <button type="button" className={styles.primary} onClick={save} disabled={saving}>
                {saving ? 'Saving…' : target.isNew ? (singleImport ? 'Create or overwrite' : 'Create price list') : 'Save changes'}
              </button>
            </div>
          </div>
          {error ? (
            <p role="alert" className={`${styles.message} ${styles.error}`}>
              {error}
            </p>
          ) : null}
        </div>

        <div className={styles.previewColumn}>
          <PdfPreview
            project={previewProject}
            template={previewTemplate}
            editing={{
              layout: boardLayout,
              isCustom: Boolean(form.layout),
              blockName,
              onChange: (layout) => changeLayout(layout),
              onReset: () => changeLayout(undefined),
              selected: selectedBlock,
              onSelect: setSelectedBlock,
              canUndo: layoutHistory.past.length > 0,
              canRedo: layoutHistory.future.length > 0,
              onUndo: undoLayout,
              onRedo: redoLayout,
            }}
          />
          <DesignPanel
            project={form as PriceListProject}
            template={previewTemplate}
            layout={boardLayout}
            onChange={changeLayout}
            selected={selectedBlock}
            onSelect={setSelectedBlock}
            blockName={blockName}
            defaultZone={(id) => {
              const fallback = defaultLayout(form, previewTemplate);
              return (['top', 'left', 'right', 'hidden'] as const).find((zone) => fallback[zone].includes(id)) ?? 'left';
            }}
          />
        </div>
      </div>
    </div>
  );
}

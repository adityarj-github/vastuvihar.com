// Shapes, defaults and input cleaning for the price lists and their PDF design.
// Used by the admin API, the admin editor, the public pages and lib/priceListPdf.ts,
// so it must stay free of server-only imports.
import { cleanText } from '@/lib/validation';

export type PriceListUnit = {
  name: string;
  model?: string;
  carpetArea?: string;
  builtUpArea?: string;
  superBuiltUpArea?: string;
  fields?: { name: string; value: string }[];
  landArea?: string;
  deluxePrice?: string;
  luxuryPrice?: string;
  prices?: NamedPrice[];
};

export type PriceListSpec = { particular: string; economy?: string; deluxe?: string; luxury?: string; flatLuxury?: string };

/** An extra flat table with its own title, for example "Nano Flat" next to "2 BHK Flat". */
export type PriceListFlatTable = {
  priceHeading?: string;
  /** Stable id, so the layout can point at this table while tables are reordered. */
  id: string;
  title: string;
  units: PriceListUnit[];
};

export type PriceListParking ={ name: string; size?: string; price?: string };

export type PriceListProject = {
  slug: string;
  projectName: string;
  /** The city (PriceListCity slug) it appears under on /price-list. None = reachable only by link. */
  citySlug?: string;
  /** Older lists name their city as text instead; resolveCitySlug() matches these by name. */
  state?: string;
  city?: string;
  /** The button label under the city, for example "Phase 02". */
  phaseLabel?: string;
  /** Fields taken from the city's shared details instead of this list's own values. */
  useCityDetails?: SharedField[];
  effectiveDate: string;
  officeAddress: string;
  siteAddress: string;
  contactPhones: string;
  email?: string;
  bookingStatus?: string;
  footerMessage?: string;
  bungalows?: PriceListUnit[];
  flats?: PriceListUnit[];
  flatPriceHeading?: string;
  /** More flat tables, each with its own title, shown after the flats table. */
  flatTables?: PriceListFlatTable[];
  shops?: PriceListUnit[];
  parking?: PriceListParking[];
  paymentSchedules: Array<{ title: string; steps: string[] }>;
  specifications?: PriceListSpec[];
  specificationNote?: string;
  shopSpecifications?: PriceListSpec[];
  notes: string[];
  /** Where each table sits in the PDF, set by dragging in the editor. None = the design's order. */
  layout?: PriceListLayout;
};

// ---------------------------------------------------------------------------
// Per-list PDF layout. Every table or text block is a "block" placed in a
// zone: across the top, the left or right column, or left out of the PDF.
// ---------------------------------------------------------------------------

export const LAYOUT_ZONES = ['top', 'left', 'right', 'hidden'] as const;
export type LayoutZone = (typeof LAYOUT_ZONES)[number];
/** How one block looks, set from the preview. Anything unset follows the PDF design. */
export type BlockStyle = {
  /** Share of its zone's width, in percent. Blocks narrower than 100 sit side by side. */
  width?: number;
  /** Text and row size, 1 = the design's size. */
  scale?: number;
  /** Replaces the table's first header or the ribbon heading. */
  title?: string;
  /** Header / ribbon colour. */
  color?: string;
  /** Table row fill colour. */
  fill?: string;
};

export type PriceListLayout = Record<LayoutZone, string[]> & {
  /** Left column width in mm; the right column takes the rest. */
  leftWidth?: number;
  blocks?: Record<string, BlockStyle>;
};

/** Limits shared by the editor's handles and the server's cleaning. */
export const DESIGN_LIMITS = {
  width: { min: 20, max: 100 },
  scale: { min: 0.5, max: 2 },
  leftWidth: { min: 60, max: 150, standard: 112 },
} as const;

/** Blocks with a heading the panel can rename. */
export const blockHasTitle = (id: string) => id !== 'paymentSchedules' && id !== 'bookingStatus';
/** Blocks drawn as filled tables. */
export const blockHasFill = (id: string) => !['paymentSchedules', 'notes', 'bookingStatus'].includes(id);

/** Rounds to a step without float noise (50.12, not 50.120000000000005). */
const roundTo = (value: number, step: number) => Number((Math.round(value / step) * step).toFixed(4));
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** The layout with one block's style changed. Undefined values go back to the design. */
export function withBlockStyle(layout: PriceListLayout, id: string, patch: Partial<BlockStyle>): PriceListLayout {
  const merged: BlockStyle = { ...layout.blocks?.[id], ...patch };
  const style = Object.fromEntries(Object.entries(merged).filter(([, v]) => v !== undefined && v !== '')) as BlockStyle;
  const blocks = { ...layout.blocks };
  if (Object.keys(style).length) blocks[id] = style;
  else delete blocks[id];
  return { ...layout, blocks: Object.keys(blocks).length ? blocks : undefined };
}

/** The layout with one block moved; `index` counts the zone without the block. */
export function moveLayoutBlock(layout: PriceListLayout, id: string, zone: LayoutZone, index: number): PriceListLayout {
  const next: PriceListLayout = { ...layout };
  LAYOUT_ZONES.forEach((z) => {
    next[z] = layout[z].filter((item) => item !== id);
  });
  next[zone].splice(clamp(index, 0, next[zone].length), 0, id);
  return next;
}

export const LAYOUT_ZONE_NAMES: Record<LayoutZone, string> = {
  top: 'Top (full width)',
  left: 'Left column',
  right: 'Right column',
  hidden: 'Not in the PDF',
};

/** Blocks every list has, whether or not they have content yet. */
export const FIXED_BLOCKS = [
  'bungalows',
  'flats',
  'shops',
  'parking',
  'specifications',
  'paymentSchedules',
  'notes',
  'shopSpecifications',
  'bookingStatus',
] as const;

const FIXED_BLOCK_NAMES: Record<(typeof FIXED_BLOCKS)[number], string> = {
  bungalows: 'Bungalows',
  flats: 'Flats',
  shops: 'Shops',
  parking: 'Parking',
  specifications: 'Specification',
  paymentSchedules: 'Payment schedules',
  notes: 'Notes',
  shopSpecifications: 'Shop specification',
  bookingStatus: 'Booking status stamp',
};

const FLAT_TABLE_ID = /^[a-z0-9]{1,12}$/;
export const flatTableBlock = (id: string) => `flatTable:${id}`;
const BLOCK_ID = /^(?:bungalows|flats|shops|parking|specifications|paymentSchedules|notes|shopSpecifications|bookingStatus|flatTable:[a-z0-9]{1,12})$/;

/** A short random id for a new flat table. */
export function newFlatTableId() {
  return Math.random().toString(36).slice(2, 10) || 'table';
}

type LayoutSource = Pick<PriceListProject, 'flatTables' | 'layout'> & Partial<PriceListProject>;

/** Every block this list can place: the fixed ones, plus one per extra flat table. */
export function layoutBlocks(p: LayoutSource): string[] {
  return [...FIXED_BLOCKS, ...(p.flatTables || []).map((table) => flatTableBlock(table.id))];
}

/** The unit tables in their natural order: bungalows, flats, extra flat tables, shops. */
function unitBlocks(p: LayoutSource) {
  return ['bungalows', 'flats', ...(p.flatTables || []).map((table) => flatTableBlock(table.id)), 'shops'];
}

/** Rows in a unit block, or undefined when the block is not a unit table. */
export function unitBlockRows(p: Partial<PriceListProject>, id: string): PriceListUnit[] | undefined {
  if (id === 'bungalows') return p.bungalows || [];
  if (id === 'flats') return p.flats || [];
  if (id === 'shops') return p.shops || [];
  if (id.startsWith('flatTable:')) return p.flatTables?.find((table) => flatTableBlock(table.id) === id)?.units || [];
  return undefined;
}

/** True when the block has something to draw. */
export function blockHasContent(p: Partial<PriceListProject>, id: string): boolean {
  const units = unitBlockRows(p, id);
  if (units) return units.some((u) => u.name?.trim());
  switch (id) {
    case 'parking':
      return Boolean(p.parking?.some((item) => item.name?.trim()));
    case 'specifications':
      return Boolean(p.specifications?.some((s) => s.particular?.trim()));
    case 'shopSpecifications':
      return Boolean(p.shopSpecifications?.some((s) => s.particular?.trim()));
    case 'paymentSchedules':
      return Boolean(p.paymentSchedules?.some((s) => s.title?.trim() || s.steps.some((step) => step.trim())));
    case 'notes':
      return Boolean(p.notes?.some((note) => note.trim()));
    case 'bookingStatus':
      return Boolean(p.bookingStatus?.trim());
    default:
      return false;
  }
}

/** The name shown on a block's card in the layout editor. */
export function layoutBlockName(p: LayoutSource, id: string) {
  if (id in FIXED_BLOCK_NAMES) return FIXED_BLOCK_NAMES[id as keyof typeof FIXED_BLOCK_NAMES];
  const table = p.flatTables?.find((t) => flatTableBlock(t.id) === id);
  return `Flats: ${table?.title?.trim() || 'untitled table'}`;
}

/**
 * The arrangement a list gets from its PDF design: the first unit table with rows
 * across the top, the rest where the design puts "Flat / shop tables".
 */
export function defaultLayout(p: LayoutSource, t: Pick<PdfTemplate, 'leftSections' | 'rightSections'>): PriceListLayout {
  const units = unitBlocks(p);
  const headline = units.find((id) => blockHasContent(p, id)) ?? units[0];
  const others = units.filter((id) => id !== headline);
  const expand = (section: string) => (section === 'otherUnits' ? others : [section]);
  const left = t.leftSections.flatMap(expand);
  const right = t.rightSections.flatMap(expand);
  const placed = new Set([headline, ...left, ...right]);
  return { top: [headline], left, right, hidden: layoutBlocks(p).filter((id) => !placed.has(id)) };
}

/**
 * The list's layout with every block placed exactly once. Blocks the saved layout
 * does not mention (a flat table added later) go where the design would put them.
 */
export function resolveLayout(p: LayoutSource, t: Pick<PdfTemplate, 'leftSections' | 'rightSections'>): PriceListLayout {
  const fallback = defaultLayout(p, t);
  if (!p.layout) return fallback;
  const known = new Set(layoutBlocks(p));
  const seen = new Set<string>();
  const result: PriceListLayout = Object.fromEntries(
    LAYOUT_ZONES.map((zone) => [
      zone,
      (p.layout?.[zone] || []).filter((id) => {
        if (!known.has(id) || seen.has(id)) return false;
        seen.add(id);
        return true;
      }),
    ]),
  ) as Record<LayoutZone, string[]>;
  LAYOUT_ZONES.forEach((zone) => {
    fallback[zone].forEach((id) => {
      if (!seen.has(id)) result[zone].push(id);
    });
  });
  if (p.layout.leftWidth !== undefined) result.leftWidth = p.layout.leftWidth;
  if (p.layout.blocks) result.blocks = p.layout.blocks;
  return result;
}

function cleanColor(value: unknown) {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value.trim()) ? value.trim().toLowerCase() : undefined;
}

function cleanNumber(value: unknown, min: number, max: number, step: number) {
  const n = typeof value === 'number' ? value : Number(value);
  return value === undefined || value === null || value === '' || !Number.isFinite(n) ? undefined : clamp(roundTo(n, step), min, max);
}

function cleanBlockStyles(value: unknown): Record<string, BlockStyle> | undefined {
  if (!isObject(value)) return undefined;
  const entries = Object.entries(value)
    .filter(([id, style]) => BLOCK_ID.test(id) && isObject(style))
    .slice(0, 40)
    .map(([id, raw]) => {
      const s = raw as Record<string, unknown>;
      const width = cleanNumber(s.width, DESIGN_LIMITS.width.min, DESIGN_LIMITS.width.max, 0.01);
      const scale = cleanNumber(s.scale, DESIGN_LIMITS.scale.min, DESIGN_LIMITS.scale.max, 0.01);
      const style = compact({
        width: width === 100 ? undefined : width,
        scale: scale === 1 ? undefined : scale,
        title: optional(s.title, 120),
        color: cleanColor(s.color),
        fill: cleanColor(s.fill),
      }) as BlockStyle;
      return [id, style] as const;
    })
    .filter(([, style]) => Object.keys(style).length);
  return entries.length ? Object.fromEntries(entries) : undefined;
}

/** Cleans a submitted layout: known block ids only, each once. */
function cleanLayout(value: unknown): PriceListLayout | undefined {
  if (!isObject(value)) return undefined;
  const seen = new Set<string>();
  const layout: PriceListLayout = Object.fromEntries(
    LAYOUT_ZONES.map((zone) => [
      zone,
      list(value[zone]).filter((id): id is string => {
        if (typeof id !== 'string' || !BLOCK_ID.test(id) || seen.has(id)) return false;
        seen.add(id);
        return true;
      }),
    ]),
  ) as Record<LayoutZone, string[]>;
  const { min, max, standard } = DESIGN_LIMITS.leftWidth;
  const leftWidth = cleanNumber(value.leftWidth, min, max, 0.5);
  if (leftWidth !== undefined && leftWidth !== standard) layout.leftWidth = leftWidth;
  const blocks = cleanBlockStyles(value.blocks);
  if (blocks) layout.blocks = blocks;
  return seen.size || layout.leftWidth !== undefined || blocks ? layout : undefined;
}

/** Flat tables with a valid, unique id each; rows cleaned, empty tables dropped. */
function cleanFlatHeading(raw: unknown, errors: string[]) {
  if (raw === undefined || raw === '') return undefined;
  const text = typeof raw === 'string' ? raw.trim().toLowerCase() : 'invalid';
  if (!text || text === 'auto') return undefined;
  if (text === 'delux' || text === 'deluxe') return 'Deluxe';
  if (text === 'price') return 'Price';
  if (text === 'luxury') return 'Luxury';
  errors.push('Flat price heading must be Auto, Price, Deluxe or Luxury.');
  return undefined;
}

function cleanFlatTables(value: unknown, errors: string[]): PriceListFlatTable[] {
  const used = new Set<string>();
  return list(value)
    .filter(isObject)
    .slice(0, 10)
    .map((table, index) => {
      let id = typeof table.id === 'string' && FLAT_TABLE_ID.test(table.id) ? table.id : `t${index + 1}`;
      while (used.has(id)) id = newFlatTableId();
      used.add(id);
      return { id, priceHeading: cleanFlatHeading(table.priceHeading, errors), title: cleanText(table.title, SHORT), units: units(table.units, errors).map((u) => compact(u)) };
    })
    .filter((table) => table.units.length);
}

/** Sections drawn in the PDF's left and right columns, in the order listed. */
export const LEFT_SECTIONS = ['otherUnits', 'parking', 'specifications'] as const;
export const RIGHT_SECTIONS = ['paymentSchedules', 'notes', 'shopSpecifications', 'bookingStatus'] as const;
export type LeftSection = (typeof LEFT_SECTIONS)[number];
export type RightSection = (typeof RIGHT_SECTIONS)[number];

export const SECTION_NAMES: Record<LeftSection | RightSection, string> = {
  otherUnits: 'Flat / shop tables (after the headline table)',
  parking: 'Parking table',
  specifications: 'Specification table',
  paymentSchedules: 'Payment schedules',
  notes: 'Notes',
  shopSpecifications: 'Shop specification',
  bookingStatus: 'Booking status stamp',
};

export const PDF_COLOR_KEYS = [
  'primary',
  'primaryDark',
  'background',
  'tableFill',
  'gridLine',
  'headerGridLine',
  'text',
  'mutedText',
  'onPrimary',
] as const;
export type PdfColorKey = (typeof PDF_COLOR_KEYS)[number];

export const PDF_COLOR_NAMES: Record<PdfColorKey, string> = {
  primary: 'Main colour (header, ribbons, table heads, footer)',
  primaryDark: 'Ribbon fold',
  background: 'Page background',
  tableFill: 'Table rows',
  gridLine: 'Table grid lines',
  headerGridLine: 'Lines inside table heads',
  text: 'Body text',
  mutedText: 'Project name',
  onPrimary: 'Text on the main colour',
};

export const PDF_LABEL_KEYS = [
  'officeLabel',
  'callLabel',
  'emailLabel',
  'siteLabel',
  'effectiveFrom',
  'priceListOf',
  'bungalowTitle',
  'flatTitle',
  'shopTitle',
  'parkingTitle',
  'modelColumn',
  'carpetAreaColumn',
  'builtUpAreaColumn',
  'landAreaColumn',
  'areaUnit',
  'priceColumn',
  'deluxeColumn',
  'luxuryColumn',
  'sizeColumn',
  'specificationHeading',
  'particularColumn',
  'specificationColumn',
  'notesHeading',
  'shopSpecificationHeading',
  'footerContactLabel',
  'defaultFooterMessage',
] as const;
export type PdfLabelKey = (typeof PDF_LABEL_KEYS)[number];

export const PDF_LABEL_NAMES: Record<PdfLabelKey, string> = {
  officeLabel: 'Header: office address label',
  callLabel: 'Header: phone label',
  emailLabel: 'Header: email label',
  siteLabel: 'Header: site address label',
  effectiveFrom: 'Before the effective date',
  priceListOf: 'Before the unit kinds ("Price List of Bungalow & Flat")',
  bungalowTitle: 'Bungalow table title',
  flatTitle: 'Flat table title',
  shopTitle: 'Shop table title',
  parkingTitle: 'Parking table title',
  modelColumn: 'Column: model',
  carpetAreaColumn: 'Column: carpet area',
  builtUpAreaColumn: 'Column: built-up area',
  landAreaColumn: 'Column: land area',
  areaUnit: 'Area unit, under the area columns',
  priceColumn: 'Column: price (lists with one grade)',
  deluxeColumn: 'Column: deluxe price / grade',
  luxuryColumn: 'Column: luxury price / grade',
  sizeColumn: 'Column: parking size',
  specificationHeading: 'Specification ribbon',
  particularColumn: 'Specification column: particular',
  specificationColumn: 'Specification column (one grade)',
  notesHeading: 'Notes ribbon',
  shopSpecificationHeading: 'Shop specification ribbon',
  footerContactLabel: 'Footer: before the helpline',
  defaultFooterMessage: 'Footer message',
};

export const PDF_SIZE_KEYS = [
  'companyName',
  'headerInfo',
  'projectName',
  'effectiveDate',
  'headlineTable',
  'smallTable',
  'ribbon',
  'list',
  'specTable',
  'bookingStatus',
  'footer',
] as const;
export type PdfSizeKey = (typeof PDF_SIZE_KEYS)[number];

export const PDF_SIZE_NAMES: Record<PdfSizeKey, string> = {
  companyName: 'Company name',
  headerInfo: 'Header addresses',
  projectName: 'Project name',
  effectiveDate: 'Effective date',
  headlineTable: 'Headline (first) table',
  smallTable: 'Other tables',
  ribbon: 'Ribbon headings',
  list: 'Payment schedule and notes',
  specTable: 'Specification table',
  bookingStatus: 'Booking status stamp',
  footer: 'Footer helpline',
};

export type PdfTemplate = {
  companyName: string;
  helpline: string;
  website: string;
  /** Image URL on this site; empty hides the logo. */
  logoUrl: string;
  showLogo: boolean;
  showSignatures: boolean;
  signatureLabels: string[];
  showFooter: boolean;
  colors: Record<PdfColorKey, string>;
  labels: Record<PdfLabelKey, string>;
  /** Font sizes in points, at full scale. */
  sizes: Record<PdfSizeKey, number>;
  leftSections: LeftSection[];
  rightSections: RightSection[];
  /** Long lists shrink to this scale (0.5–1) before the page grows past A4. */
  minScale: number;
  /** Lets a long list run onto a taller page instead of staying A4. */
  allowTallPage: boolean;
  /** "{slug}" is replaced with the list's slug. */
  fileName: string;
  author: string;
};

export const DEFAULT_PDF_TEMPLATE: PdfTemplate = {
  companyName: 'TECHNOCULTURE BUILDING CENTRE PVT. LTD.',
  helpline: '95340 95340',
  website: 'www.vastuvihar.org',
  logoUrl: '/images/vastu-logo.webp',
  showLogo: true,
  showSignatures: true,
  signatureLabels: ['Marketing Signature', 'Project Head Signature', 'Customer Signature'],
  showFooter: true,
  colors: {
    primary: '#ed1c24',
    primaryDark: '#a01016',
    background: '#fdf7dc',
    tableFill: '#fde9a6',
    gridLine: '#f0a531',
    headerGridLine: '#f7bec0',
    text: '#1d1d1b',
    mutedText: '#3a3a3a',
    onPrimary: '#ffffff',
  },
  labels: {
    officeLabel: 'Office Address',
    callLabel: 'Call',
    emailLabel: 'Email',
    siteLabel: 'Site Address',
    effectiveFrom: 'Effective From',
    priceListOf: 'Price List of',
    bungalowTitle: 'Model Bungalow',
    flatTitle: 'Model Flat',
    shopTitle: 'Model Shop',
    parkingTitle: 'Parking',
    modelColumn: 'Model',
    carpetAreaColumn: 'Carpet Area',
    builtUpAreaColumn: 'B.U.A',
    landAreaColumn: 'Land Area',
    areaUnit: '(Sq. Ft.)',
    priceColumn: 'Price',
    deluxeColumn: 'Deluxe',
    luxuryColumn: 'Luxury',
    sizeColumn: 'Size',
    specificationHeading: 'SPECIFICATION',
    particularColumn: 'Particular',
    specificationColumn: 'Specification',
    notesHeading: 'Note:-',
    shopSpecificationHeading: 'Shop Specification',
    footerContactLabel: 'For Any Cities :',
    defaultFooterMessage: 'Thanks For Visit',
  },
  sizes: {
    companyName: 21,
    headerInfo: 9.5,
    projectName: 19,
    effectiveDate: 14,
    headlineTable: 17,
    smallTable: 11,
    ribbon: 11,
    list: 8.3,
    specTable: 7,
    bookingStatus: 24,
    footer: 12.5,
  },
  leftSections: [...LEFT_SECTIONS],
  rightSections: [...RIGHT_SECTIONS],
  minScale: 0.8,
  allowTallPage: true,
  fileName: 'vastu-vihar-{slug}-price-list',
  author: 'Vastu Vihar',
};

// ---------------------------------------------------------------------------
// Input cleaning. Everything an admin sends goes through these before it is stored.
// ---------------------------------------------------------------------------

const SHORT = 200;
const LONG = 2000;
const MAX_ROWS = 100;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const list = (value: unknown) => (Array.isArray(value) ? value.slice(0, MAX_ROWS) : []);

/** Text, or undefined when empty, so optional fields stay out of the stored JSON. */
function optional(value: unknown, max = SHORT) {
  const text = typeof value === 'number' ? String(value) : cleanText(value, max);
  return text || undefined;
}

export type NamedPrice = { name: string; value: string };

function priceKey(name: string) {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

/** One ordered set of headers per table, with sparse cells. */
export function namedPriceColumns(items: PriceListUnit[]) {
  const labels = new Map<string, string>();
  for (const unit of items) {
    for (const field of unit.prices || []) {
      const key = priceKey(field.name);
      if (key && field.value.trim() && !labels.has(key)) labels.set(key, field.name.trim());
    }
  }
  return Array.from(labels, ([key, label]) => ({
    label,
    get: (unit: PriceListUnit) => unit.prices?.find(field => priceKey(field.name) === key)?.value,
  }));
}

function cleanNamedPrices(raw: unknown, errors: string[], unit: string): NamedPrice[] | undefined {
  if (raw === undefined) return;
  if (!Array.isArray(raw) || raw.length > MAX_ROWS) {
    errors.push(unit + ': prices must be an array of up to ' + MAX_ROWS + ' fields.');
    return;
  }
  const prices: NamedPrice[] = [];
  const seen = new Set<string>();
  for (const field of raw) {
    if (!isObject(field) || typeof field.name !== 'string' || typeof field.value !== 'string' ||
        field.name.length > SHORT || field.value.length > SHORT) {
      errors.push(unit + ': each price needs a text name and value up to ' + SHORT + ' characters.');
      continue;
    }
    const name = cleanText(field.name, SHORT);
    const value = cleanText(field.value, SHORT);
    if (!name && !value) continue;
    if (!name || !value) {
      errors.push(unit + ': enter both a price name and a value.');
      continue;
    }
    const key = priceKey(name);
    if (seen.has(key)) errors.push(unit + ': duplicate price name "' + name + '".');
    seen.add(key);
    prices.push({ name, value });
  }
  return prices.length ? prices : undefined;
}

function cleanUnitFields(raw: unknown, errors: string[], unit: string): NamedPrice[] | undefined {
  if (raw === undefined) return;
  if (!Array.isArray(raw) || raw.length > MAX_ROWS) {
    errors.push(unit + ': fields must be an array of up to ' + MAX_ROWS + ' fields.');
    return;
  }
  const fields: NamedPrice[] = [];
  const seen = new Set<string>();
  for (const field of raw) {
    if (!isObject(field) || typeof field.name !== 'string' || typeof field.value !== 'string' ||
        field.name.length > SHORT || field.value.length > SHORT) {
      errors.push(unit + ': each field needs a text name and value up to ' + SHORT + ' characters.');
      continue;
    }
    const name = cleanText(field.name, SHORT);
    const value = cleanText(field.value, SHORT);
    if (!visibleValue(value)) continue;
    if (!name || !value) {
      errors.push(unit + ': enter both a field name and a value.');
      continue;
    }
    const key = priceKey(name);
    if (seen.has(key)) errors.push(unit + ': duplicate field name "' + name + '".');
    seen.add(key);
    fields.push({ name, value });
  }
  return fields.length ? fields : undefined;
}

function units(value: unknown, errors: string[], shop = false): PriceListUnit[] {
  return list(value)
    .filter(isObject)
    .map((u) => ({
      name: cleanText(u.name, SHORT),
      model: optional(u.model),
      carpetArea: optional(u.carpetArea),
      builtUpArea: optional(u.builtUpArea),
      superBuiltUpArea: optional(u.superBuiltUpArea),
      fields: cleanUnitFields(u.fields, errors, cleanText(u.name, SHORT) || 'Unnamed unit'),
      landArea: optional(u.landArea),
      deluxePrice: optional(u.deluxePrice),
      luxuryPrice: optional(u.luxuryPrice),
      prices: cleanNamedPrices(u.prices, errors, cleanText(u.name, SHORT) || 'Unnamed unit'),
    }))
    .map(shop ? unitAreas : homeUnit)
    .filter((u) => u.name);
}

function specs(value: unknown): PriceListSpec[] {
  return list(value)
    .filter(isObject)
    .map((s) => ({ particular: cleanText(s.particular, SHORT), economy: optional(s.economy, LONG), deluxe: optional(s.deluxe, LONG), luxury: optional(s.luxury, LONG), flatLuxury: optional(s.flatLuxury, LONG) }))
    .filter((s) => s.particular);
}

function lines(value: unknown, max = LONG) {
  return list(value).map((line) => cleanText(line, max)).filter(Boolean);
}

/** Drops undefined values and empty arrays so the stored JSON matches the hand-written file. */
function compact<T extends Record<string, unknown>>(obj: T): T {
  return Object.fromEntries(
    Object.entries(obj).filter(([, v]) => v !== undefined && !(Array.isArray(v) && v.length === 0)),
  ) as T;
}

export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function slugify(text: string) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

/** Cleans a submitted price list. Returns the problems found, if any. */
export function cleanPriceList(input: unknown): { project?: PriceListProject; errors: string[] } {
  if (!isObject(input)) return { errors: ['The price list is missing.'] };
  const errors: string[] = [];

  const project = compact({
    slug: cleanText(input.slug, 80).toLowerCase(),
    projectName: cleanText(input.projectName, SHORT),
    citySlug: optional(input.citySlug, 80)?.toLowerCase(),
    phaseLabel: optional(input.phaseLabel),
    useCityDetails: cleanSharedFields(input.useCityDetails),
    effectiveDate: cleanText(input.effectiveDate, SHORT),
    officeAddress: cleanText(input.officeAddress, 400),
    siteAddress: cleanText(input.siteAddress, 400),
    contactPhones: cleanText(input.contactPhones, SHORT),
    email: optional(input.email),
    bookingStatus: optional(input.bookingStatus),
    bungalows: units(input.bungalows, errors),
    flatPriceHeading: cleanFlatHeading(input.flatPriceHeading, errors),
    flats: units(input.flats, errors),
    flatTables: cleanFlatTables(input.flatTables, errors),
    shops: units(input.shops, errors, true),
    parking: list(input.parking)
      .filter(isObject)
      .map((p) => compact({ name: cleanText(p.name, SHORT), size: optional(p.size), price: optional(p.price) }))
      .filter((p) => p.name),
    paymentSchedules: list(input.paymentSchedules)
      .filter(isObject)
      .map((s) => ({ title: cleanText(s.title, SHORT), steps: lines(s.steps) }))
      .filter((s) => s.title || s.steps.length),
    specifications: mergeFlatLuxury(specs(input.specifications)),
    specificationNote: optional(input.specificationNote, LONG),
    shopSpecifications: specs(input.shopSpecifications),
    notes: lines(input.notes),
    layout: cleanLayout(input.layout),
  }) as PriceListProject;

  project.bungalows = project.bungalows?.map((u) => compact(u));
  project.flats = project.flats?.map((u) => compact(u));
  project.shops = project.shops?.map((u) => compact(u));
  project.specifications = project.specifications?.map((s) => compact(s));
  project.shopSpecifications = project.shopSpecifications?.map((s) => compact(s));
  project.paymentSchedules ??= [];
  project.notes ??= [];

  if (!SLUG_PATTERN.test(project.slug)) errors.push('The URL slug may use only lowercase letters, numbers and dashes.');
  if (!project.projectName) errors.push('Project name is required.');
  if (!project.effectiveDate) errors.push('Effective date is required.');
  // A field taken from the city is checked against the city by checkCityDetails().
  const fromCity = new Set(project.useCityDetails || []);
  if (!project.officeAddress && !fromCity.has('officeAddress')) errors.push('Office address is required.');
  if (!project.siteAddress && !fromCity.has('siteAddress')) errors.push('Site address is required.');
  if (!project.contactPhones && !fromCity.has('contactPhones')) errors.push('Contact phone is required.');
  if (fromCity.size && !project.citySlug) errors.push('Choose a city before using its shared details.');
  if (project.citySlug && !SLUG_PATTERN.test(project.citySlug)) errors.push('Choose a city from the list.');
  if (![project.bungalows, project.flats, ...(project.flatTables || []).map((t) => t.units), project.shops].some((group) => group?.length)) {
    errors.push('Add at least one bungalow, flat or shop.');
  }

  return errors.length ? { errors } : { project, errors };
}

const HEX = /^#[0-9a-f]{6}$/i;

function number(value: unknown, fallback: number, min: number, max: number) {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n * 100) / 100)) : fallback;
}

/** Known sections in the given order. A section left out of the list is hidden. */
function sectionOrder<T extends string>(value: unknown, known: readonly T[], fallback: T[]): T[] {
  if (!Array.isArray(value)) return fallback;
  const seen = new Set<T>();
  value.forEach((item) => {
    if (known.includes(item as T)) seen.add(item as T);
  });
  return [...seen];
}

/** Only same-site paths or https URLs, so the PDF never loads a script-capable scheme. */
function cleanImageUrl(value: unknown, fallback: string) {
  if (value === '') return '';
  const url = cleanText(value, 500);
  if (!url) return fallback;
  if (url.startsWith('/') && !url.startsWith('//')) return url;
  return fallback;
}

/** Fills a stored or submitted design with defaults for anything missing or invalid. */
export function cleanPdfTemplate(input: unknown, base: PdfTemplate = DEFAULT_PDF_TEMPLATE): PdfTemplate {
  const t = isObject(input) ? input : {};
  const colors = isObject(t.colors) ? t.colors : {};
  const labels = isObject(t.labels) ? t.labels : {};
  const sizes = isObject(t.sizes) ? t.sizes : {};
  const text = (value: unknown, fallback: string, max = SHORT) => (typeof value === 'string' ? cleanText(value, max) : fallback);
  const flag = (value: unknown, fallback: boolean) => (typeof value === 'boolean' ? value : fallback);

  return {
    companyName: text(t.companyName, base.companyName),
    helpline: text(t.helpline, base.helpline),
    website: text(t.website, base.website),
    logoUrl: cleanImageUrl(t.logoUrl, base.logoUrl),
    showLogo: flag(t.showLogo, base.showLogo),
    showSignatures: flag(t.showSignatures, base.showSignatures),
    signatureLabels: Array.isArray(t.signatureLabels)
      ? t.signatureLabels.slice(0, 4).map((label) => cleanText(label, 60)).filter(Boolean)
      : base.signatureLabels,
    showFooter: flag(t.showFooter, base.showFooter),
    colors: Object.fromEntries(
      PDF_COLOR_KEYS.map((key) => {
        const value = typeof colors[key] === 'string' ? (colors[key] as string).trim() : '';
        return [key, HEX.test(value) ? value.toLowerCase() : base.colors[key]];
      }),
    ) as PdfTemplate['colors'],
    labels: Object.fromEntries(PDF_LABEL_KEYS.map((key) => [key, text(labels[key], base.labels[key])])) as PdfTemplate['labels'],
    sizes: Object.fromEntries(
      PDF_SIZE_KEYS.map((key) => [key, number(sizes[key], base.sizes[key], 4, 48)]),
    ) as PdfTemplate['sizes'],
    leftSections: sectionOrder(t.leftSections, LEFT_SECTIONS, base.leftSections),
    rightSections: sectionOrder(t.rightSections, RIGHT_SECTIONS, base.rightSections),
    minScale: number(t.minScale, base.minScale, 0.5, 1),
    allowTallPage: flag(t.allowTallPage, base.allowTallPage),
    fileName: slugify(text(t.fileName, base.fileName).replace('{slug}', 'SLUGTOKEN')).replace('slugtoken', '{slug}') || base.fileName,
    author: text(t.author, base.author),
  };
}

// ---------------------------------------------------------------------------
// Active / inactive status. A list is shown only when it is switched on, not
// deleted, and today (India time) falls inside its optional active window.
// ---------------------------------------------------------------------------

export type PriceListStatus = 'active' | 'inactive' | 'scheduled' | 'expired' | 'deleted';

export const STATUS_NAMES: Record<PriceListStatus, string> = {
  active: 'Active',
  inactive: 'Inactive',
  scheduled: 'Scheduled',
  expired: 'Expired',
  deleted: 'Deleted',
};

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A real calendar date as YYYY-MM-DD, or null. */
export function cleanScheduleDate(value: unknown): string | null {
  if (typeof value !== 'string' || !DATE.test(value.trim())) return null;
  const date = value.trim();
  const parsed = new Date(`${date}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date ? date : null;
}

/** Today's date in India as YYYY-MM-DD. The schedule is in India time wherever the server runs. */
export function todayInIndia(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

export function priceListStatus(
  entry: { isPublished: boolean; isDeleted: boolean; activeFrom: string | null; activeUntil: string | null },
  today = todayInIndia(),
): PriceListStatus {
  if (entry.isDeleted) return 'deleted';
  if (!entry.isPublished) return 'inactive';
  if (entry.activeFrom && today < entry.activeFrom) return 'scheduled';
  if (entry.activeUntil && today > entry.activeUntil) return 'expired';
  return 'active';
}

/** Reads { activeFrom, activeUntil } from a request body. Blank means no limit. */
export function readSchedule(body: unknown): { activeFrom: string | null; activeUntil: string | null; error?: string } {
  const b = isObject(body) ? body : {};
  const blank = (value: unknown) => value === undefined || value === null || value === '';
  const activeFrom = cleanScheduleDate(b.activeFrom);
  const activeUntil = cleanScheduleDate(b.activeUntil);
  if (!blank(b.activeFrom) && !activeFrom) return { activeFrom, activeUntil, error: 'The "Active from" date is not valid.' };
  if (!blank(b.activeUntil) && !activeUntil) return { activeFrom, activeUntil, error: 'The "Active until" date is not valid.' };
  if (activeFrom && activeUntil && activeUntil < activeFrom) {
    return { activeFrom, activeUntil, error: '"Active until" must be on or after "Active from".' };
  }
  return { activeFrom, activeUntil };
}

/** "12 Jan 2027" from YYYY-MM-DD. */
export function formatScheduleDate(date: string) {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

/** Parses stored JSON without throwing. */
export function parseJson(value: string | null | undefined): unknown {
  if (!value) return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Cities on the /price-list index.
// ---------------------------------------------------------------------------

export type PriceListCity = {
  slug: string;
  state: string;
  name: string;
  sortOrder: number;
  isActive: boolean;
  /** Contact details its price lists can share (see SHARED_FIELDS). */
  details: CityDetails;
};

const sameText = (a?: string, b?: string) => Boolean(a && b) && a!.trim().toLowerCase() === b!.trim().toLowerCase();

/** The city a list belongs to: its citySlug, or for older lists the city named in its text fields. */
export function resolveCitySlug(project: Pick<PriceListProject, 'citySlug' | 'state' | 'city'>, cities: PriceListCity[]) {
  if (project.citySlug) return cities.some((c) => c.slug === project.citySlug) ? project.citySlug : null;
  if (!project.city) return null;
  const match =
    cities.find((c) => sameText(c.name, project.city) && (!project.state || sameText(c.state, project.state))) ??
    cities.find((c) => sameText(c.name, project.city));
  return match?.slug ?? null;
}

/** States in the order their first city appears. */
export function statesInOrder(cities: PriceListCity[]) {
  const sorted = [...cities].sort((a, b) => a.sortOrder - b.sortOrder);
  return [...new Set(sorted.map((c) => c.state))];
}

/** Cleans { state, name } for a new or renamed city. */
export function cleanCityInput(input: unknown): { state: string; name: string; error?: string } {
  const b = isObject(input) ? input : {};
  const state = cleanText(b.state, 80);
  const name = cleanText(b.name, 80);
  if (!state) return { state, name, error: 'Choose or type a state.' };
  if (!name) return { state, name, error: 'Type the city name.' };
  if (!slugify(name)) return { state, name, error: 'The city name needs at least one letter or number.' };
  return { state, name };
}

// ---------------------------------------------------------------------------
// Admin table rows: just what the grouped list shows. The full list is
// fetched when it is opened, so the table stays fast with many lists.
// ---------------------------------------------------------------------------

export type PriceListSummary = {
  project: Pick<PriceListProject, 'slug' | 'projectName' | 'phaseLabel' | 'effectiveDate'>;
  citySlug: string | null;
  isPublished: boolean;
  isBuiltIn: boolean;
  isModified: boolean;
  isDeleted: boolean;
  activeFrom: string | null;
  activeUntil: string | null;
  status: PriceListStatus;
  sortOrder: number;
  hasOwnDesign: boolean;
  updatedAt: string | null;
};

/** How many days "expiring soon" looks ahead. */
export const EXPIRING_DAYS = 30;

/** Whole days from today (India) to a YYYY-MM-DD date; negative once it has passed. */
export function daysUntil(date: string, today = todayInIndia()) {
  return Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
}

/** An active list whose "Active until" date is within the next EXPIRING_DAYS days (today included). */
export function isExpiringSoon(entry: { status: PriceListStatus; activeUntil: string | null }, today = todayInIndia()) {
  return entry.status === 'active' && Boolean(entry.activeUntil) && daysUntil(entry.activeUntil as string, today) <= EXPIRING_DAYS;
}

// ---------------------------------------------------------------------------
// Details a city shares with its price lists. A list picks, field by field,
// whether to use the city's value (useCityDetails) or its own.
// ---------------------------------------------------------------------------

export const SHARED_FIELDS = ['officeAddress', 'siteAddress', 'contactPhones', 'email', 'notes'] as const;
export type SharedField = (typeof SHARED_FIELDS)[number];

export const SHARED_FIELD_NAMES: Record<SharedField, string> = {
  officeAddress: 'Office address',
  siteAddress: 'Site address',
  contactPhones: 'Contact phones',
  email: 'Email',
  notes: 'Notes & terms',
};

/** Fields a list cannot do without; a city cannot clear one while lists rely on it. */
export const REQUIRED_SHARED: SharedField[] = ['officeAddress', 'siteAddress', 'contactPhones'];

export type CityDetails = {
  officeAddress?: string;
  siteAddress?: string;
  contactPhones?: string;
  email?: string;
  footerMessage?: string;
  notes?: string[];
};

export function cleanSharedFields(value: unknown): SharedField[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const fields = SHARED_FIELDS.filter((field) => value.includes(field));
  return fields.length ? fields : undefined;
}

/** Cleans stored or submitted city details; empty fields are left out. */
export function cleanCityDetails(input: unknown): CityDetails {
  const b = isObject(input) ? input : {};
  const notes = list(b.notes)
    .map((line) => cleanText(line, LONG).replace(/^\(?\(?\d+\)\s*/, ''))
    .filter(Boolean);
  return compact({
    officeAddress: optional(b.officeAddress, 400),
    siteAddress: optional(b.siteAddress, 400),
    contactPhones: optional(b.contactPhones),
    email: optional(b.email),
    notes: notes.length ? notes : undefined,
  }) as CityDetails;
}

/** True when the city has a usable value for this field. */
export function cityHas(details: CityDetails | undefined, field: SharedField) {
  const value = details?.[field];
  return Array.isArray(value) ? value.length > 0 : Boolean(value);
}

/**
 * The list as visitors see it: every field in useCityDetails replaced by the city's
 * value. A field the city has no value for keeps the list's own value.
 */
export function applyCityDetails<T extends Partial<PriceListProject>>(project: T, city: Pick<PriceListCity, 'details'> | null | undefined): T {
  const fields = project.useCityDetails || [];
  if (!fields.length || !city) return project;
  const next: Record<string, unknown> = { ...project };
  fields.forEach((field) => {
    if (cityHas(city.details, field)) next[field] = city.details[field];
  });
  return next as T;
}

/** Problems with a list's shared details against its city (null city = not found). */
export function checkCityDetails(project: PriceListProject, city: PriceListCity | null | undefined): string[] {
  const fields = project.useCityDetails || [];
  if (!fields.length) return [];
  if (!city) return ['Choose a city before using its shared details.'];
  return fields
    .filter((field) => REQUIRED_SHARED.includes(field) && !cityHas(city.details, field) && !project[field])
    .map((field) => `${city.name} has no ${SHARED_FIELD_NAMES[field].toLowerCase()} yet. Add it under Cities, or untick "Same as city".`);
}


/** Share one column order between web and PDF, including sparse rows. */
export function orderedPriceColumns(items: PriceListUnit[], labels = {
  deluxeColumn: 'Deluxe Price', luxuryColumn: 'Luxury Price', priceColumn: 'Price'
}, heading?: string) {
  const fields = namedPriceColumns(items);
  const deluxe = items.some(u => u.deluxePrice);
  // Never collapse two separate grades into a single amount.
  const override = deluxe && items.some(u => u.luxuryPrice) ? undefined :
    ['Price', 'Deluxe', 'Luxury'].find(name => name === heading);
  const luxury = items.some(u => u.luxuryPrice);
  const columns = fields.map(field => {
    const key = field.label.toLowerCase().replace(/[^a-z0-9]/g, '');
    const rank = /^economy(price|rate|cost|charge|charges)?$/.test(key) ? 0 :
      /^delux(e)?(price|rate)?$/.test(key) ? 1 : /^luxury(price|rate)?$/.test(key) ? 2 :
      /^(ooe|ooc)(price|charge|charges|fee|fees|cost|rate)?$/.test(key) ? 3 : 4;
    return { ...field, rank };
  });
  if (deluxe) columns.push({
    rank: override === 'Luxury' ? 2 : 1,
    label: override ?? (luxury || fields.length ? labels.deluxeColumn : labels.priceColumn),
    get: (u: PriceListUnit) => u.deluxePrice,
  });
  if (luxury) columns.push({rank: override === 'Deluxe' ? 1 : 2, label: override ?? labels.luxuryColumn, get: (u: PriceListUnit) => u.luxuryPrice});
  return columns.sort((a, b) => a.rank - b.rank);
}

export function shopModelHeading(items: PriceListUnit[], fallback: string) {
  const models = items.map(u => u.model?.trim() || '').filter(Boolean);
  const count = models.filter(v => /\d[^a-z]*[x×✕]\s*\d/i.test(v) || /\d\s*(?:ft|feet).*[x×✕]\s*\d/i.test(v)).length;
  return !count ? fallback : count === models.length ? 'Dimensions' : 'Model / Dimensions';
}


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



// Older imports kept the Flat Luxury column as separate Flat – rows.
export function mergeFlatLuxury(rows: PriceListSpec[]): PriceListSpec[] {
  const result = rows.slice();
  const removed = new Set<number>();
  const name = (row: PriceListSpec) => row.particular.trim().toLowerCase();
  rows.forEach((row,i) => {
    const match = /^flat\s+[–—-]\s+(.+)$/.exec(name(row));
    if (!match || !row.luxury?.trim() || row.deluxe?.trim() || row.economy?.trim() || row.flatLuxury?.trim()) return;
    const targets = rows.filter(r => name(r) === match[1]);
    if (targets.length !== 1 || /^flat\s+[–—-]\s+/.test(match[1])) return;
    const j = rows.indexOf(targets[0]);
    const old = result[j].flatLuxury?.trim();
    if (old && old !== row.luxury.trim()) return;
    result[j] = {...result[j], flatLuxury: row.luxury};
    removed.add(i);
  });
  return result.filter((_,i) => !removed.has(i));
}

export function specificationGrades(rows: PriceListSpec[]) {
  const grades = [
    {key: 'economy', label: 'Economy', weight: 1.35},
    {key: 'deluxe', label: 'Deluxe', weight: 1.3},
    {key: 'luxury', label: 'Luxury', weight: 1.6},
    {key: 'flatLuxury', label: 'Flat Luxury', weight: 1.55},
  ] as const;
  return grades.filter(({key}) => rows.some(row => row[key]?.trim()));
}

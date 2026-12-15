// Builds the downloadable project price list as a PDF laid out like the printed
// Vastu Vihar flyer (public/ara_ph_2_ext.jpeg): coloured company header with the logo
// tab, big headline table, flats + specification on the left, payment schedules
// + notes on the right, footer band.
//
// Every text, colour, size and section is read from a PdfTemplate, which admins edit
// in the admin panel (lib/priceListTypes.ts has the defaults, matching the flyer).
// A list can also place its own tables by dragging them in the editor (project.layout).
//
// Runs in the browser only. It is loaded on demand (the download button and the admin
// preview) so jsPDF never ships in the page bundle.
import { jsPDF } from 'jspdf';
import {
  DEFAULT_PDF_TEMPLATE,
  blockHasContent,
  DESIGN_LIMITS,
  flatTableBlock,
  resolveLayout,
  unitBlockRows,
  type BlockStyle,
  type PdfTemplate,
  type PriceListProject,
  mergeFlatLuxury, specificationGrades,
  homeUnit, unitAreas, detailColumns, orderedPriceColumns, shopModelHeading,
  type PriceListUnit,
} from '@/lib/priceListTypes';

/** Kept for older imports; the PDF takes the same shape as the public page. */
export type PriceListPdfProject = PriceListProject;

type Unit = PriceListUnit;
type RGB = [number, number, number];

type Palette = {
  primary: RGB;
  primaryDark: RGB;
  background: RGB;
  tableFill: RGB;
  gridLine: RGB;
  headerGridLine: RGB;
  text: RGB;
  mutedText: RGB;
  onPrimary: RGB;
};

const PAGE_W = 210;
const A4_H = 297;
const M = 8; // side margin, mm
const PT = 0.3528; // mm per point
const HEADER_H = 30;
const FOOTER_H = 9;
/** The lowest scale a non-growing (A4-only) page shrinks to. */
const HARD_MIN_SCALE = 0.5;

type Logo = { data: string; w: number; h: number };

function hexToRgb(hex: string): RGB {
  const n = Number.parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const hex = hexToRgb;

/** A deeper shade for the ribbon fold under a custom colour. */
function darken(c: RGB): RGB {
  return [Math.round(c[0] * 0.68), Math.round(c[1] * 0.68), Math.round(c[2] * 0.68)];
}

function palette(t: PdfTemplate): Palette {
  return Object.fromEntries(Object.entries(t.colors).map(([key, value]) => [key, hexToRgb(value)])) as Palette;
}

const setFill = (doc: jsPDF, c: RGB) => doc.setFillColor(c[0], c[1], c[2]);
const setStroke = (doc: jsPDF, c: RGB) => doc.setDrawColor(c[0], c[1], c[2]);
const setInk = (doc: jsPDF, c: RGB) => doc.setTextColor(c[0], c[1], c[2]);

function setFont(doc: jsPDF, size: number, style = 'bold', family = 'helvetica') {
  doc.setFont(family, style);
  doc.setFontSize(size);
}

/** Largest font size (down to `min`) at which `text` fits in `maxW`. */
function fitSize(doc: jsPDF, text: string, maxW: number, size: number, min = 5) {
  let s = size;
  doc.setFontSize(s);
  while (s > min && doc.getTextWidth(text) > maxW) {
    s -= 0.25;
    doc.setFontSize(s);
  }
  return s;
}

/** Filled closed polygon from absolute points. */
function polygon(doc: jsPDF, pts: Array<[number, number]>) {
  const deltas = pts.slice(1).map((p, i) => [p[0] - pts[i][0], p[1] - pts[i][1]]);
  doc.lines(deltas, pts[0][0], pts[0][1], [1, 1], 'F', true);
}

/** Splits "(01) Booking amount..." into "01" and "Booking amount...". */
function splitNumbered(text: string, index: number) {
  const match = text.match(/^\(?\(?(\d+)\)\s*/);
  if (!match) return { num: String(index + 1).padStart(2, '0'), body: text };
  return { num: match[1], body: text.slice(match[0].length) };
}

function unitKinds(p: PriceListProject) {
  const kinds = [
    p.bungalows?.length ? 'Bungalow' : null,
    p.flats?.length || p.flatTables?.some((table) => table.units.length) ? 'Flat' : null,
    p.shops?.length ? 'Shop' : null,
  ].filter(Boolean) as string[];
  if (kinds.length <= 1) return kinds.join('');
  return `${kinds.slice(0, -1).join(', ')} & ${kinds[kinds.length - 1]}`;
}

type Col = { label: string; sub?: string; weight: number; left?: boolean };

/** Columns and cell text for a unit table, showing only columns that have data. */
// Built-in PDF fonts cannot reliably encode Unicode prime marks.
function pdfMeasurement(value: string) {
  return value
    .replace(/[″“”‟‶＂]/g, '"')
    .replace(/[′‘’‛‵ʼ＇]/g, "'")
    .replace(/([0-9])''/g, '$1"')
    .replace(/\s*[×✕]\s*/g, ' x ')
    .replace(/[\u00a0\u202f]/g, ' ');
}

function unitColumns(title: string, items: Unit[], t: PdfTemplate, shop = false, priceHeading?: string) {
  const L = t.labels;
  items = items.map(shop ? unitAreas : homeUnit);
  const has = (key: keyof Unit) => items.some((item) => item[key]);
  const sub = L.areaUnit || undefined;
  const cols: Array<Col & { get: (u: Unit) => string | undefined }> = [
    { label: title, weight: 1.75, left: true, get: (u) => u.name },
  ];
  if (has('model')) cols.push({
    label: shop ? shopModelHeading(items, L.modelColumn) : L.modelColumn,
    weight: shop ? 1.65 : 0.75, get: (u) => u.model,
  });
  if (has('carpetArea')) cols.push({ label: L.carpetAreaColumn, sub, weight: 1, get: (u) => u.carpetArea });
  if (has('builtUpArea')) cols.push({ label: L.builtUpAreaColumn, sub, weight: 0.9, get: (u) => u.builtUpArea });
  if (has('superBuiltUpArea')) cols.push({ label: 'S.B.A.', sub, weight: 1, get: u => u.superBuiltUpArea });
  if (has('landArea')) cols.push({ label: L.landAreaColumn, sub, weight: 1, get: (u) => u.landArea });
  for (const field of detailColumns(items)) cols.push({ ...field, weight: 1.15 });
  for (const field of orderedPriceColumns(items, L, priceHeading)) cols.push({ ...field, weight: 1.15 });

  return {
    cols,
    rows: items.map((item) => cols.map((col) => col.get(item) || '-')),
  };
}

type TableStyle = {
  headH: number;
  rowH: number;
  headSize: number;
  bodySize: number;
  italicHead?: boolean;
  redNames?: boolean;
};

/** Coloured header, filled rows, grid. Returns the bottom y. */
function drawUnitTable(doc: jsPDF, c: Palette, x: number, y: number, w: number, cols: Col[], rows: string[][], st: TableStyle, shop = false) {
  const total = cols.reduce((sum, col) => sum + col.weight, 0);
  const widths = cols.map((col) => (w * col.weight) / total);
  const xs = widths.map((_, i) => x + widths.slice(0, i).reduce((a, b) => a + b, 0));
  const pad = Math.min(2.5, Math.min(...widths) * 0.12);
  const bodyTop = y + st.headH;
  const room = (i: number) => widths[i] - 2 * pad;
  const lineHeight = st.bodySize * PT * 1.22;
  setFont(doc, st.bodySize, 'bold');
  const wrapped = rows.map(row => row.map((value, i) => {
    const clean = pdfMeasurement(value).replace(/[\r\n]+/g, ' ').trim() || '-';
    return (shop || i === 0) && doc.getTextWidth(clean) > room(i)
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

  setFill(doc, c.primary);
  doc.rect(x, y, w, st.headH, 'F');
  setFill(doc, c.tableFill);
  doc.rect(x, bodyTop, w, bottom - bodyTop, 'F');

  setInk(doc, c.onPrimary);
  cols.forEach((col, i) => {
    const tx = col.left ? xs[i] + pad : xs[i] + widths[i] / 2;
    const align = col.left ? 'left' : 'center';
    setFont(doc, st.headSize, st.italicHead ? 'bolditalic' : 'bold');
    fitCell(col.label, i, st.headSize);
    doc.text(col.label, tx, col.sub ? y + st.headH * 0.4 : y + st.headH / 2, { align, baseline: 'middle' });
    if (col.sub) {
      setFont(doc, Math.max(st.headSize * 0.42, 5), 'italic');
      fitCell(col.sub, i, Math.max(st.headSize * 0.42, 5));
      doc.text(col.sub, tx, y + st.headH * 0.78, { align, baseline: 'middle' });
    }
  });

  wrapped.forEach((row, r) => {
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

  // Grid
  doc.setLineWidth(0.3);
  setStroke(doc, c.headerGridLine);
  xs.slice(1).forEach((lx) => doc.line(lx, y, lx, bodyTop));
  setStroke(doc, c.gridLine);
  xs.slice(1).forEach((lx) => doc.line(lx, bodyTop, lx, bottom));
  for (let r = 1; r < rows.length; r += 1) doc.line(x, edges[r], x + w, edges[r]);
  doc.setLineWidth(0.6);
  setStroke(doc, c.primary);
  doc.rect(x, y, w, bottom - y, 'S');

  return bottom;
}

/** Plain filled grid table with wrapping cells (specifications). Returns the bottom y. */
function drawSpecTable(doc: jsPDF, c: Palette, x: number, y: number, w: number, rows: string[][], weights: number[], size: number) {
  const total = weights.reduce((a, b) => a + b, 0);
  const widths = weights.map((wt) => (w * wt) / total);
  const xs = widths.map((_, i) => x + widths.slice(0, i).reduce((a, b) => a + b, 0));
  const pad = 1.5;
  const lineH = size * PT * 1.2;

  setFont(doc, size, 'bold');
  doc.setLineWidth(0.3);
  setStroke(doc, c.gridLine);
  let ry = y;
  rows.forEach((row) => {
    const lines = row.map((cell, i) => doc.splitTextToSize(cell || '-', widths[i] - 2 * pad) as string[]);
    const h = Math.max(...lines.map((l) => l.length)) * lineH + 2 * pad - 0.4;
    setFill(doc, c.tableFill);
    doc.rect(x, ry, w, h, 'F');
    setInk(doc, c.text);
    lines.forEach((cellLines, i) => {
      doc.text(cellLines, xs[i] + pad, ry + pad, { baseline: 'top', lineHeightFactor: 1.2 });
      doc.rect(xs[i], ry, widths[i], h, 'S');
    });
    ry += h;
  });
  return ry;
}

/** Heading strip with a cut right corner and a folded tab. Returns the bottom y. */
function drawRibbon(doc: jsPDF, c: Palette, x: number, y: number, text: string, size: number, k: number, maxW: number) {
  setFont(doc, size, 'bold');
  const s = fitSize(doc, text, maxW - 12 * k, size);
  const h = s * PT * 1.9;
  const w = doc.getTextWidth(text) + 12 * k;
  setFill(doc, c.primary);
  polygon(doc, [[x, y], [x + w, y], [x + w - 4 * k, y + h], [x, y + h]]);
  setFill(doc, c.primaryDark);
  polygon(doc, [[x, y + h], [x + 2.5 * k, y + h], [x + 2.5 * k, y + h + 2.2 * k]]);
  setInk(doc, c.onPrimary);
  doc.text(text, x + 3 * k, y + h / 2, { baseline: 'middle' });
  return y + h;
}

/** "(01) text" list with hanging indent. Returns the bottom y. */
function drawNumbered(doc: jsPDF, c: Palette, x: number, y: number, w: number, items: string[], size: number) {
  setFont(doc, size, 'bold');
  setInk(doc, c.text);
  const lineH = size * PT * 1.4;
  const numW = doc.getTextWidth('(00)') + 1.6;
  let cy = y;
  items.forEach((item, i) => {
    const { num, body } = splitNumbered(item, i);
    const lines = doc.splitTextToSize(body, w - numW) as string[];
    // Drawn as a one-item array so it shares the body's line metrics and sits level with it.
    doc.text([`(${num})`], x, cy, { baseline: 'top', lineHeightFactor: 1.4 });
    doc.text(lines, x + numW, cy, { baseline: 'top', lineHeightFactor: 1.4 });
    cy += lines.length * lineH + 0.5;
  });
  return cy;
}

/** Room kept free at the bottom of the page for the signature line and the footer band. */
function bottomReserve(t: PdfTemplate) {
  return (t.showFooter ? FOOTER_H : 0) + (t.showSignatures && t.signatureLabels.length ? 16 : 7);
}

/** Draws the whole sheet at scale `k` on a page `pageH` tall. Returns the bottom of the content. */
/** Where one block landed on the page, in mm. The admin preview lays drag handles over these. */
export type PdfBlockBox = { id: string; zone: 'top' | 'left' | 'right'; x: number; y: number; w: number; h: number };

/** The page's drop areas and drawn blocks, in mm, for the admin preview's drag and drop. */
export type PdfGeometry = {
  pageW: number;
  pageH: number;
  /** Where the top zone starts and where the two columns start. */
  topStart: number;
  columnsStart: number;
  full: { x: number; w: number };
  left: { x: number; w: number };
  right: { x: number; w: number };
  boxes: PdfBlockBox[];
};

function render(doc: jsPDF, p: PriceListProject, t: PdfTemplate, k: number, pageH: number, logo: Logo | null) {
  const c = palette(t);
  const L = t.labels;
  const S = t.sizes;

  setFill(doc, c.background);
  doc.rect(0, 0, PAGE_W, pageH, 'F');

  const tabX = 9;
  const tabW = 42;
  const textLeft = tabX + tabW + 4;
  const textW = PAGE_W - 5 - textLeft;
  const textX = textLeft + textW / 2;

  // Address lines shrink a little to stay on one line; past that they wrap and the band grows.
  const phones = p.contactPhones.split(/[\/,]/).map((s) => s.trim()).filter(Boolean).join(' / ');
  const infoSize = S.headerInfo;
  const infoMin = (infoSize / 9.5) * 8;
  const infoLines: Array<{ text: string; size: number }> = [];
  [
    `${L.officeLabel} : ${p.officeAddress}`,
    `${L.callLabel} : ${phones}${p.email ? `, ${L.emailLabel} : ${p.email}` : ''}`,
    `${L.siteLabel} : ${p.siteAddress}`,
  ].forEach((line) => {
    setFont(doc, infoSize, 'bold');
    const size = fitSize(doc, line, textW, infoSize, infoMin);
    if (doc.getTextWidth(line) <= textW) {
      infoLines.push({ text: line, size });
      return;
    }
    (doc.splitTextToSize(line, textW) as string[]).forEach((part) => infoLines.push({ text: part, size: infoMin }));
  });
  const infoStep = (infoSize / 9.5) * 4.6;
  const headerH = Math.max(HEADER_H, 16 + infoLines.length * infoStep);
  const tabH = headerH + 5;

  // ---- Header band with logo tab ----
  setFill(doc, c.primary);
  doc.rect(0, 0, PAGE_W, headerH, 'F');
  setFill(doc, c.onPrimary);
  polygon(doc, [[tabX, 0], [tabX + tabW, 0], [tabX + tabW, tabH], [tabX + tabW / 2, tabH - 5], [tabX, tabH]]);
  if (logo) {
    // 35 mm wide, or narrower when a tall logo would run past the tab's point.
    const maxH = tabH - 12;
    let lw = 35;
    let lh = (lw * logo.h) / logo.w;
    if (lh > maxH) {
      lh = maxH;
      lw = (lh * logo.w) / logo.h;
    }
    doc.addImage(logo.data, 'JPEG', tabX + (tabW - lw) / 2, 5, lw, lh);
  }

  setInk(doc, c.onPrimary);
  if (t.companyName) {
    setFont(doc, S.companyName, 'bold');
    fitSize(doc, t.companyName, textW, S.companyName);
    doc.text(t.companyName, textX, 9.5, { align: 'center', baseline: 'middle' });
  }

  infoLines.forEach((line, i) => {
    setFont(doc, line.size, 'bold');
    doc.text(line.text, textX, 17 + i * infoStep, { align: 'center', baseline: 'middle' });
  });

  // ---- Title row ----
  let y = headerH + 9;
  setInk(doc, c.mutedText);
  setFont(doc, S.projectName, 'bolditalic');
  fitSize(doc, p.projectName, PAGE_W - M - (tabX + tabW + 6), S.projectName);
  doc.text(p.projectName, PAGE_W - M, y, { align: 'right' });
  y += 7.5;
  setInk(doc, c.primary);
  const effective = [L.effectiveFrom, p.effectiveDate].filter(Boolean).join(' ');
  setFont(doc, S.effectiveDate, 'bolditalic');
  fitSize(doc, effective, 120, S.effectiveDate);
  doc.text(effective, PAGE_W - M, y, { align: 'right' });
  const kinds = unitKinds(p);
  setFont(doc, S.headerInfo, 'bolditalic');
  const subtitle = [L.priceListOf, kinds].filter(Boolean).join(' ');
  if (subtitle) doc.text(subtitle, M + 2, y);
  y += 3.5;

  const base = c;
  const sizes = (kk: number) => ({
    headlineTable: {
      headH: 14 * kk,
      rowH: 11 * kk,
      headSize: S.headlineTable * kk,
      bodySize: S.headlineTable * kk,
      italicHead: true,
      redNames: true,
    } as TableStyle,
    smallTable: {
      headH: 10 * kk,
      rowH: 8 * kk,
      headSize: S.smallTable * kk,
      bodySize: (S.smallTable / 11) * 10.5 * kk,
    } as TableStyle,
    ribbon: S.ribbon * kk,
    list: S.list * kk,
    spec: S.specTable * kk,
  });

  // The list's own layout when it has one, else the design's order with the
  // first unit table across the top.
  const layout = resolveLayout(p, t);
  const styleOf = (id: string): BlockStyle => layout.blocks?.[id] || {};

  const unitTitle = (id: string) => {
    if (id === 'bungalows') return L.bungalowTitle;
    if (id === 'shops') return L.shopTitle;
    if (id === 'flats') return L.flatTitle;
    return p.flatTables?.find((table) => flatTableBlock(table.id) === id)?.title || L.flatTitle;
  };

  /**
   * Draws one block with its top-left at (x, y), `w` wide, and returns where the next
   * block in the same zone starts. Unit tables across the top use the big headline style.
   * The block's own style (from the preview's panel) scales and recolours it.
   */
  function drawBlock(id: string, x: number, y: number, w: number, wide: boolean): number {
    const style = styleOf(id);
    const kk = k * (style.scale ?? 1);
    const z = sizes(kk);
    const c: Palette = {
      ...base,
      ...(style.color ? { primary: hex(style.color), primaryDark: darken(hex(style.color)) } : {}),
      ...(style.fill ? { tableFill: hex(style.fill) } : {}),
    };
    const title = style.title;

    const units = unitBlockRows(p, id);
    if (units) {
      if (!units.length) return y;
      const priceHeading = id === 'flats' ? p.flatPriceHeading :
        p.flatTables?.find(table => flatTableBlock(table.id) === id)?.priceHeading;
      const { cols, rows } = unitColumns(title || unitTitle(id), units, t, id === 'shops', priceHeading);
      return wide ? drawUnitTable(doc, c, x, y, w, cols, rows, z.headlineTable, id === 'shops') + 7 * k : drawUnitTable(doc, c, x, y, w, cols, rows, z.smallTable, id === 'shops') + 6 * k;
    }

    switch (id) {
      case 'parking': {
        if (!p.parking?.length) return y;
        const cols: Col[] = [
          { label: title || L.parkingTitle, weight: 1.6, left: true },
          { label: L.sizeColumn, weight: 1 },
          { label: L.priceColumn, weight: 1 },
        ];
        const rows = p.parking.map((item) => [
          item.name,
          item.size || '-',
          typeof item.price === 'number' ? (item.price as number).toLocaleString('en-IN') : item.price || '-',
        ]);
        return drawUnitTable(doc, c, x, y, w, cols, rows, z.smallTable) + 6 * k;
      }
      case 'specifications': {
        if (!p.specifications?.length) return y;
        const residentialSpecs = mergeFlatLuxury(p.specifications);
        const grades = specificationGrades(residentialSpecs);
        if (!grades.length && !p.specificationNote) return y;
        y = drawRibbon(doc, c, x, y, title || L.specificationHeading, (S.ribbon / 11) * 12 * kk, kk, w) + 3 * kk;
        const indent = 4 * kk;
        const rows = [
          [L.particularColumn, ...grades.map(g => g.key === 'deluxe' ? L.deluxeColumn : g.key === 'luxury' ? L.luxuryColumn : g.label)],
          ...residentialSpecs.map(row => [row.particular, ...grades.map(g => row[g.key]?.trim() || '-')]),
        ];
        if (grades.length) {
          const weights = [1, ...grades.map(g => grades.length === 1 ? 2 : g.weight)];
          y = drawSpecTable(doc, c, x + indent, y, w - indent, rows, weights, z.spec);
        }

        if (p.specificationNote) {
          const pad = 2 * kk;
          const noteSize = (S.specTable / 7) * 7.8 * kk;
          setFont(doc, noteSize, 'bold');
          const lines = doc.splitTextToSize(p.specificationNote, w - indent - 2 * pad) as string[];
          const h = lines.length * noteSize * PT * 1.35 + 2 * pad;
          setFill(doc, c.primary);
          doc.rect(x + indent, y + 1.5 * kk, w - indent, h, 'F');
          setInk(doc, c.onPrimary);
          doc.text(lines, x + indent + pad, y + 1.5 * kk + pad, { baseline: 'top', lineHeightFactor: 1.35 });
          y += 1.5 * kk + h;
        }
        return y + 5 * k;
      }
      case 'paymentSchedules':
        p.paymentSchedules.forEach((schedule) => {
          y = drawRibbon(doc, c, x, y, schedule.title, z.ribbon, kk, w) + 2.8 * kk;
          y = drawNumbered(doc, c, x + 3 * kk, y, w - 3 * kk, schedule.steps, z.list) + 3.5 * kk;
        });
        return y;
      case 'notes':
        if (!p.notes?.length) return y;
        y = drawRibbon(doc, c, x, y, title || L.notesHeading, z.ribbon, kk, w) + 2.8 * kk;
        return drawNumbered(doc, c, x + 3 * kk, y, w - 3 * kk, p.notes, z.list) + 3.5 * kk;
      case 'shopSpecifications': {
        if (!p.shopSpecifications?.length) return y;
        y = drawRibbon(doc, c, x, y, title || L.shopSpecificationHeading, z.ribbon, kk, w) + 2.8 * kk;
        const rows = p.shopSpecifications.map((s) => [s.particular, s.deluxe || s.luxury || '-']);
        return drawSpecTable(doc, c, x + 3 * kk, y, w - 3 * kk, rows, [1, 1.5], z.spec) + 4 * k;
      }
      case 'bookingStatus': {
        if (!p.bookingStatus) return y;
        const size = S.bookingStatus * kk;
        setFont(doc, size, 'bolditalic');
        setInk(doc, c.primary);
        const tw = Math.min(doc.getTextWidth(p.bookingStatus), w);
        y += size * PT + 2 * kk;
        doc.text(p.bookingStatus, x + w - tw, y, { angle: 5 });
        return y + 3 * kk;
      }
      default:
        return y;
    }
  }

  const boxes: PdfBlockBox[] = [];
  const GAP = 3;

  /**
   * Draws a zone's blocks from `startY`. Blocks narrower than the zone share a row
   * while their widths add up to 100%; a row is as tall as its tallest block.
   */
  function drawZone(zone: PdfBlockBox['zone'], ids: string[], area: { x: number; w: number }, startY: number) {
    let rowY = startY;
    let rowBottom = startY;
    let used = 0;
    ids.forEach((id) => {
      if (!blockHasContent(p, id)) return;
      const share = styleOf(id).width ?? 100;
      if (used > 0 && used + share > 100.01) {
        rowY = rowBottom;
        used = 0;
      }
      const left = used > 0 ? GAP / 2 : 0;
      const right = used + share < 99.99 ? GAP / 2 : 0;
      const x = area.x + (area.w * used) / 100 + left;
      const w = (area.w * share) / 100 - left - right;
      const end = drawBlock(id, x, rowY, w, zone === 'top');
      if (end > rowY) boxes.push({ id, zone, x, y: rowY, w, h: end - rowY });
      rowBottom = Math.max(rowBottom, end);
      used += share;
    });
    return rowBottom;
  }

  // ---- Top zone, full width ----
  const topStart = y;
  y = drawZone('top', layout.top, { x: M, w: PAGE_W - 2 * M }, y);
  if (y === topStart) y += 7 * k;

  // ---- Two columns, split where the list's layout says ----
  const { min, max, standard } = DESIGN_LIMITS.leftWidth;
  const leftX = M;
  const leftW = Math.min(max, Math.max(min, layout.leftWidth ?? standard));
  const rightX = leftX + leftW + 6;
  const rightW = PAGE_W - M - rightX;
  const ly = drawZone('left', layout.left, { x: leftX, w: leftW }, y);
  const ry = drawZone('right', layout.right, { x: rightX, w: rightW }, y);

  const contentBottom = Math.max(ly, ry);

  // ---- Signatures and footer band, pinned to the page bottom ----
  const bandTop = t.showFooter ? pageH - FOOTER_H : pageH;
  if (t.showSignatures && t.signatureLabels.length) {
    setInk(doc, c.text);
    setFont(doc, 6.5, 'bold');
    const signY = bandTop - 9;
    const step = t.signatureLabels.length > 3 ? (PAGE_W - 2 * M - 8) / t.signatureLabels.length : 44;
    t.signatureLabels.forEach((label, i) => {
      doc.text(label, leftX + 4 + i * step, signY);
    });
  }

  if (t.showFooter) {
    setFill(doc, c.primary);
    doc.rect(0, bandTop, PAGE_W, FOOTER_H, 'F');
    polygon(doc, [[146, bandTop], [153, bandTop - 6], [PAGE_W, bandTop - 6], [PAGE_W, bandTop]]);
    setInk(doc, c.onPrimary);
    const contact = [[L.footerContactLabel, t.helpline].filter(Boolean).join(' '), t.website].filter(Boolean).join('    |    ');
    if (contact) {
      setFont(doc, S.footer, 'bold');
      fitSize(doc, contact, 138, S.footer);
      doc.text(contact, 70, bandTop + 4.8, { align: 'center', baseline: 'middle' });
    }
    const message = L.defaultFooterMessage;
    if (message) {
      const size = (S.footer / 12.5) * 17;
      setFont(doc, size, 'bolditalic', 'times');
      fitSize(doc, message, 60, size);
      doc.text(message, 178, bandTop + 1.2, { align: 'center', baseline: 'middle' });
    }
  }

  const geometry: PdfGeometry = {
    pageW: PAGE_W,
    pageH,
    topStart,
    columnsStart: y,
    full: { x: M, w: PAGE_W - 2 * M },
    left: { x: leftX, w: leftW },
    right: { x: rightX, w: rightW },
    boxes,
  };
  return { bottom: contentBottom, geometry };
}

const logoCache = new Map<string, Promise<Logo>>();

/** The logo as a JPEG on white (jsPDF cannot embed WebP), cached per URL. */
function loadLogo(src: string): Promise<Logo> {
  let pending = logoCache.get(src);
  if (!pending) {
    pending = (async () => {
      const img = new Image();
      img.src = src;
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0);
      return { data: canvas.toDataURL('image/jpeg', 0.92), w: canvas.width, h: canvas.height };
    })();
    pending.catch(() => logoCache.delete(src));
    logoCache.set(src, pending);
  }
  return pending;
}

/**
 * Builds the PDF for one project. One A4 page; long lists shrink down to the design's
 * minimum scale, then the page grows (or, when the design keeps A4, shrinks further).
 */
export async function buildPriceListPdf(p: PriceListProject, template: PdfTemplate = DEFAULT_PDF_TEMPLATE) {
  return (await buildPriceListPdfWithGeometry(p, template)).doc;
}

/** The PDF plus where each block was drawn, for the admin preview's drag and drop. */
export async function buildPriceListPdfWithGeometry(p: PriceListProject, template: PdfTemplate = DEFAULT_PDF_TEMPLATE) {
  const t = template;
  const logo = t.showLogo && t.logoUrl ? await loadLogo(t.logoUrl).catch(() => null) : null;
  const reserve = bottomReserve(t);
  const floor = t.allowTallPage ? t.minScale : HARD_MIN_SCALE;

  let k = 1;
  let bottom = 0;
  for (;;) {
    bottom = render(new jsPDF({ unit: 'mm', format: 'a4' }), p, t, k, A4_H, null).bottom;
    if (bottom <= A4_H - reserve || k <= floor) break;
    k = Math.max(floor, Math.round((k - 0.05) * 100) / 100);
  }

  const pageH = t.allowTallPage ? Math.max(A4_H, Math.ceil(bottom + reserve)) : A4_H;
  const doc = new jsPDF({ unit: 'mm', format: pageH === A4_H ? 'a4' : [PAGE_W, pageH], orientation: 'portrait' });
  const { geometry } = render(doc, p, t, k, pageH, logo);
  doc.setProperties({ title: `${p.projectName} Price List`, author: t.author, subject: `Effective ${p.effectiveDate}` });
  return { doc, geometry };
}

export function priceListFileName(p: PriceListProject, template: PdfTemplate = DEFAULT_PDF_TEMPLATE) {
  return `${(template.fileName || DEFAULT_PDF_TEMPLATE.fileName).replace('{slug}', p.slug || 'price-list')}.pdf`;
}

export async function downloadPriceListPdf(p: PriceListProject, template: PdfTemplate = DEFAULT_PDF_TEMPLATE) {
  const doc = await buildPriceListPdf(p, template);
  doc.save(priceListFileName(p, template));
}

/** An object URL for showing the PDF in an iframe. The caller revokes it. */
export async function priceListPdfUrl(p: PriceListProject, template: PdfTemplate = DEFAULT_PDF_TEMPLATE) {
  const doc = await buildPriceListPdf(p, template);
  return URL.createObjectURL(doc.output('blob'));
}

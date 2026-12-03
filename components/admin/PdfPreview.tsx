'use client';

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import type { PdfBlockBox, PdfGeometry } from '@/lib/priceListPdf';
import {
  DESIGN_LIMITS,
  moveLayoutBlock,
  withBlockStyle,
  type LayoutZone,
  type PdfTemplate,
  type PriceListLayout,
  type PriceListProject,
} from '@/lib/priceListTypes';
import styles from './PriceLists.module.css';

type PdfJs = typeof import('pdfjs-dist');

let pdfjsPromise: Promise<PdfJs> | null = null;

/**
 * pdf.js draws the PDF onto a canvas. An iframe would need the browser's PDF viewer,
 * which the site's CSP (object-src 'none', no blob: frames) blocks and phones lack.
 */
function loadPdfJs() {
  pdfjsPromise ??= import('pdfjs-dist').then((pdfjs) => {
    pdfjs.GlobalWorkerOptions.workerPort = new Worker(new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url), {
      type: 'module',
    });
    return pdfjs;
  });
  return pdfjsPromise;
}

/** Turns the preview into a design surface: move, resize and select tables on the page. */
export type LayoutEditing = {
  /** Every block placed exactly once (resolveLayout), with the list's sizes and styles. */
  layout: PriceListLayout;
  isCustom: boolean;
  blockName: (id: string) => string;
  onChange: (next: PriceListLayout) => void;
  onReset: () => void;
  selected: string | null;
  onSelect: (id: string | null) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
};

type Marker = { x: number; y: number; w?: number; h?: number };
type Drop = { zone: LayoutZone; index: number; marker: Marker | null };

type Drag =
  | { kind: 'move'; id: string; startX: number; startY: number; x: number; y: number; moving: boolean }
  | { kind: 'width'; id: string; box: PdfBlockBox; areaW: number; value: number; snapped: boolean }
  | { kind: 'scale'; id: string; box: PdfBlockBox; start: number; startY: number; value: number; snapped: boolean }
  | { kind: 'split'; value: number; snapped: boolean };

const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2];
/** Widths a table snaps to while its edge is dragged, in percent. */
const WIDTH_SNAPS = [25, 100 / 3, 50, 200 / 3, 75, 100];
const GAP = 3;

const pct = (value: number, of: number) => `${(value / of) * 100}%`;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Live preview of the PDF as it will download, rebuilt shortly after each change. */
export default function PdfPreview({
  project,
  template,
  editing,
}: {
  project: PriceListProject;
  template: PdfTemplate;
  editing?: LayoutEditing;
}) {
  const holder = useRef<HTMLDivElement>(null);
  const overlay = useRef<HTMLDivElement>(null);
  const tray = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<'working' | 'ready' | 'failed'>('working');
  const [error, setError] = useState('');
  const [pageInfo, setPageInfo] = useState('');
  const [geometry, setGeometry] = useState<PdfGeometry | null>(null);
  const [zoom, setZoom] = useState(1);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [target, setTarget] = useState<Drop | null>(null);

  useEffect(() => {
    let cancelled = false;
    setState('working');
    const timer = window.setTimeout(async () => {
      let task: ReturnType<PdfJs['getDocument']> | null = null;
      try {
        const [{ buildPriceListPdfWithGeometry }, pdfjs] = await Promise.all([import('@/lib/priceListPdf'), loadPdfJs()]);
        const { doc, geometry: drawn } = await buildPriceListPdfWithGeometry(project, template);
        const bytes = new Uint8Array(doc.output('arraybuffer'));
        task = pdfjs.getDocument({ data: bytes });
        const pdf = await task.promise;
        const page = await pdf.getPage(1);
        if (cancelled || !holder.current) return;

        // Rendered at the holder's width (which follows the zoom), sharp on high-density screens.
        const base = page.getViewport({ scale: 1 });
        const ratio = window.devicePixelRatio || 1;
        const cssWidth = holder.current.clientWidth || 600;
        const viewport = page.getViewport({ scale: (cssWidth / base.width) * ratio });
        const canvas = document.createElement('canvas');
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        canvas.style.width = '100%';
        canvas.style.display = 'block';
        await page.render({ canvas, viewport }).promise;
        if (cancelled || !holder.current) return;

        holder.current.replaceChildren(canvas);
        setGeometry(drawn);
        const heightMm = Math.round((base.height / 72) * 25.4);
        setPageInfo(heightMm > 298 ? `Tall page (${heightMm} mm)` : 'A4');
        setState('ready');
      } catch (err) {
        if (cancelled) return;
        console.error('PDF preview failed', err);
        setError((err as Error).message || 'Unknown error');
        setState('failed');
      } finally {
        // Frees this document; the shared worker keeps running for the next preview.
        task?.destroy().catch(() => {});
      }
    }, 500);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [project, template, zoom]);

  async function download() {
    const { downloadPriceListPdf } = await import('@/lib/priceListPdf');
    await downloadPriceListPdf(project, template);
  }

  // ---- Page geometry helpers ----

  /** A screen point in page millimetres, or null when it is off the page. */
  function toMm(clientX: number, clientY: number, allowOutside = false) {
    const box = overlay.current?.getBoundingClientRect();
    if (!box || !geometry) return null;
    const inside = clientX >= box.left && clientX <= box.right && clientY >= box.top && clientY <= box.bottom;
    if (!inside && !allowOutside) return null;
    return { x: ((clientX - box.left) / box.width) * geometry.pageW, y: ((clientY - box.top) / box.height) * geometry.pageH };
  }

  const areaOf = (g: PdfGeometry, zone: Exclude<LayoutZone, 'hidden'>) => (zone === 'top' ? g.full : g[zone]);

  /** Where a block dropped at this screen point goes, with the red marker to show. */
  function dropAt(clientX: number, clientY: number, id: string): Drop | null {
    if (!editing || !geometry) return null;
    const trayBox = tray.current?.getBoundingClientRect();
    if (trayBox && clientX >= trayBox.left && clientX <= trayBox.right && clientY >= trayBox.top && clientY <= trayBox.bottom) {
      return { zone: 'hidden', index: editing.layout.hidden.filter((item) => item !== id).length, marker: null };
    }
    const at = toMm(clientX, clientY);
    if (!at) return null;

    const g = geometry;
    const zone: Exclude<LayoutZone, 'hidden'> = at.y < g.columnsStart ? 'top' : at.x < g.left.x + g.left.w + GAP ? 'left' : 'right';
    const area = areaOf(g, zone);
    const order = editing.layout[zone].filter((item) => item !== id);
    const drawn = g.boxes.filter((b) => b.zone === zone && b.id !== id);

    // Over a table: before or after it. Narrow tables (side by side) split left/right.
    const under = drawn.find((b) => at.x >= b.x && at.x <= b.x + b.w && at.y >= b.y && at.y <= b.y + b.h);
    if (under) {
      const sideways = under.w < area.w - GAP;
      const after = sideways ? at.x > under.x + under.w / 2 : at.y > under.y + under.h / 2;
      const marker = sideways
        ? { x: after ? under.x + under.w + GAP / 2 : under.x - GAP / 2, y: under.y, h: under.h }
        : { x: area.x, w: area.w, y: after ? under.y + under.h - 1.5 : under.y - 0.8 };
      return { zone, index: order.indexOf(under.id) + (after ? 1 : 0), marker };
    }

    const below = drawn.find((b) => at.y < b.y + b.h / 2);
    if (below) return { zone, index: order.indexOf(below.id), marker: { x: area.x, w: area.w, y: below.y - 0.8 } };
    const last = drawn[drawn.length - 1];
    const y = last ? Math.max(...drawn.map((b) => b.y + b.h)) - 1.5 : zone === 'top' ? g.topStart : g.columnsStart;
    return { zone, index: last ? order.indexOf(last.id) + 1 : order.length, marker: { x: area.x, w: area.w, y } };
  }

  // ---- Pointer gestures: move, resize width, resize text, column split ----

  function startMove(event: ReactPointerEvent, id: string) {
    if (!editing || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    setDrag({ kind: 'move', id, startX: event.clientX, startY: event.clientY, x: event.clientX, y: event.clientY, moving: false });
  }

  function startWidth(event: ReactPointerEvent, box: PdfBlockBox) {
    if (!editing || !geometry || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const value = editing.layout.blocks?.[box.id]?.width ?? 100;
    setDrag({ kind: 'width', id: box.id, box, areaW: areaOf(geometry, box.zone).w, value, snapped: false });
  }

  function startScale(event: ReactPointerEvent, box: PdfBlockBox) {
    if (!editing || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const start = editing.layout.blocks?.[box.id]?.scale ?? 1;
    setDrag({ kind: 'scale', id: box.id, box, start, startY: event.clientY, value: start, snapped: false });
  }

  function startSplit(event: ReactPointerEvent) {
    if (!editing || !geometry || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    setDrag({ kind: 'split', value: geometry.left.w, snapped: false });
  }

  useEffect(() => {
    if (!drag || !editing || !geometry) return;
    const g = geometry;

    const move = (event: PointerEvent) => {
      if (drag.kind === 'move') {
        const moving = drag.moving || Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) > 4;
        setDrag({ ...drag, x: event.clientX, y: event.clientY, moving });
        if (moving) setTarget(dropAt(event.clientX, event.clientY, drag.id));
        return;
      }
      const at = toMm(event.clientX, event.clientY, true);
      if (!at) return;
      if (drag.kind === 'width') {
        let value = clamp(((at.x - drag.box.x + GAP / 2) / drag.areaW) * 100, DESIGN_LIMITS.width.min, DESIGN_LIMITS.width.max);
        const snap = WIDTH_SNAPS.find((s) => Math.abs(s - value) < 2.5);
        if (snap !== undefined) value = snap;
        setDrag({ ...drag, value: Math.round(value * 100) / 100, snapped: snap !== undefined });
      } else if (drag.kind === 'scale') {
        const box = overlay.current?.getBoundingClientRect();
        const mmPerPx = box ? g.pageH / box.height : 1;
        const grown = 1 + ((event.clientY - drag.startY) * mmPerPx) / Math.max(drag.box.h, 10);
        let value = clamp(Math.round(drag.start * grown * 20) / 20, DESIGN_LIMITS.scale.min, DESIGN_LIMITS.scale.max);
        const snapped = Math.abs(value - 1) < 0.04;
        if (snapped) value = 1;
        setDrag({ ...drag, value, snapped });
      } else {
        const { min, max, standard } = DESIGN_LIMITS.leftWidth;
        let value = clamp(Math.round((at.x - g.left.x - GAP) * 2) / 2, min, max);
        const half = (g.full.w - 2 * GAP) / 2;
        const snap = [standard, half].find((s) => Math.abs(s - value) < 3);
        if (snap !== undefined) value = snap;
        setDrag({ ...drag, value, snapped: snap !== undefined });
      }
    };

    const up = (event: PointerEvent) => {
      const layout = editing.layout;
      let next: PriceListLayout | null = null;
      if (drag.kind === 'move') {
        if (!drag.moving) editing.onSelect(drag.id);
        const drop = drag.moving ? dropAt(event.clientX, event.clientY, drag.id) : null;
        if (drop) next = moveLayoutBlock(layout, drag.id, drop.zone, drop.index);
      } else if (drag.kind === 'width') {
        next = withBlockStyle(layout, drag.id, { width: drag.value >= 100 ? undefined : drag.value });
      } else if (drag.kind === 'scale') {
        next = withBlockStyle(layout, drag.id, { scale: drag.value === 1 ? undefined : drag.value });
      } else {
        next = { ...layout, leftWidth: drag.value === DESIGN_LIMITS.leftWidth.standard ? undefined : drag.value };
      }
      if (next && !same(next, layout)) editing.onChange(next);
      setDrag(null);
      setTarget(null);
    };

    const cancel = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setDrag(null);
      setTarget(null);
    };

    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    window.addEventListener('keydown', cancel);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      window.removeEventListener('keydown', cancel);
    };
    // Re-subscribed on every change, so the handlers always see the current geometry and layout.
  }, [drag, editing, geometry]);

  /** Keyboard: arrows move within and between zones, T to the top, Delete to the tray, Esc deselects. */
  function keyMove(event: KeyboardEvent, id: string, zone: LayoutZone) {
    if (!editing) return;
    if (event.key === 'Escape') {
      editing.onSelect(null);
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      editing.onSelect(id);
      return;
    }
    const index = editing.layout[zone].indexOf(id);
    let to: { zone: LayoutZone; index: number } | null = null;
    if (event.key === 'ArrowUp') to = { zone, index: index - 1 };
    else if (event.key === 'ArrowDown') to = { zone, index: index + 1 };
    else if (event.key === 'ArrowLeft') to = { zone: 'left', index: editing.layout.left.length };
    else if (event.key === 'ArrowRight') to = { zone: 'right', index: editing.layout.right.length };
    else if (event.key.toLowerCase() === 't') to = { zone: 'top', index: editing.layout.top.length };
    else if (event.key === 'Delete' || event.key === 'Backspace') to = { zone: 'hidden', index: editing.layout.hidden.length };
    if (!to || to.index < 0) return;
    event.preventDefault();
    const next = moveLayoutBlock(editing.layout, id, to.zone, to.index);
    if (!same(next, editing.layout)) editing.onChange(next);
  }

  // ---- Drawing the surface ----

  const ready = state === 'ready' && geometry;
  const name = (id: string) => editing?.blockName(id) ?? id;
  const selected = editing?.selected ?? null;
  const zoomIndex = ZOOMS.indexOf(zoom);

  function overlayContent(g: PdfGeometry) {
    if (!editing) return null;
    const columnBoxes = g.boxes.filter((b) => b.zone !== 'top');
    const columnsBottom = Math.max(g.columnsStart + 30, ...columnBoxes.map((b) => b.y + b.h));
    const splitX = drag?.kind === 'split' ? g.left.x + drag.value + GAP : g.left.x + g.left.w + GAP;
    const marker = drag?.kind === 'move' && drag.moving ? target?.marker : null;

    return (
      <>
        {drag?.kind === 'move' && drag.moving ? (
          <div
            className={styles.pdfTopZone}
            style={{ top: pct(g.topStart, g.pageH), height: pct(g.columnsStart - g.topStart, g.pageH) }}
          >
            {editing.layout.top.length ? null : <span>Top (full width)</span>}
          </div>
        ) : null}

        {g.boxes.map((b) => {
          const isSelected = selected === b.id;
          const resizing = drag && drag.kind !== 'move' && drag.kind !== 'split' && drag.id === b.id ? drag : null;
          const width = resizing?.kind === 'width' ? (resizing.value / 100) * resizing.areaW - GAP / 2 : b.w;
          const height = resizing?.kind === 'scale' ? (b.h * resizing.value) / resizing.start : b.h;
          return (
            <div
              key={b.id}
              role="button"
              tabIndex={0}
              aria-pressed={isSelected}
              aria-label={`${name(b.id)}. Drag to move. Arrow keys move it, T puts it at the top, Delete takes it out of the PDF.`}
              className={[
                styles.pdfBlock,
                isSelected ? styles.pdfBlockSelected : '',
                drag?.kind === 'move' && drag.moving && drag.id === b.id ? styles.pdfBlockDragging : '',
              ].join(' ')}
              style={{ left: pct(b.x, g.pageW), top: pct(b.y, g.pageH), width: pct(width, g.pageW), height: pct(height, g.pageH) }}
              onPointerDown={(event) => startMove(event, b.id)}
              onKeyDown={(event) => keyMove(event, b.id, b.zone)}
            >
              <span className={styles.pdfBlockLabel}>
                ⠿ {name(b.id)}
                {resizing?.kind === 'width' ? ` · ${Math.round(resizing.value)}%` : ''}
                {resizing?.kind === 'scale' ? ` · text ${Math.round(resizing.value * 100)}%` : ''}
              </span>
              {isSelected ? (
                <>
                  <span
                    className={styles.pdfHandleEdge}
                    title="Drag to change the width"
                    onPointerDown={(event) => startWidth(event, b)}
                  />
                  <span
                    className={styles.pdfHandleCorner}
                    title="Drag to change the text size"
                    onPointerDown={(event) => startScale(event, b)}
                  />
                </>
              ) : null}
            </div>
          );
        })}

        {drag?.kind === 'width' && drag.snapped ? (
          <div
            className={styles.pdfGuide}
            style={{ left: pct(drag.box.x + (drag.value / 100) * drag.areaW - GAP / 2, g.pageW), top: 0, height: '100%' }}
          />
        ) : null}

        <div
          className={`${styles.pdfSplit} ${drag?.kind === 'split' ? styles.pdfSplitActive : ''}`}
          style={{ left: pct(splitX, g.pageW), top: pct(g.columnsStart, g.pageH), height: pct(columnsBottom - g.columnsStart, g.pageH) }}
          title="Drag to change the column widths"
          onPointerDown={startSplit}
        >
          {drag?.kind === 'split' ? (
            <span className={`${styles.pdfSplitLabel} ${drag.snapped ? styles.pdfSplitSnapped : ''}`}>
              Left {drag.value} mm · Right {Math.round((g.full.w - drag.value - 2 * GAP) * 10) / 10} mm
            </span>
          ) : null}
        </div>

        {marker ? (
          <div
            className={styles.pdfDropLine}
            style={
              marker.h !== undefined
                ? { left: pct(marker.x, g.pageW), top: pct(marker.y, g.pageH), height: pct(marker.h, g.pageH), width: 3, marginLeft: -1.5, marginTop: 0 }
                : { left: pct(marker.x, g.pageW), top: pct(marker.y, g.pageH), width: pct(marker.w ?? 0, g.pageW) }
            }
          />
        ) : null}
      </>
    );
  }

  return (
    <div className={styles.preview}>
      <div className={styles.previewHead}>
        <span>
          PDF preview{state === 'working' ? ' · updating…' : pageInfo ? ` · ${pageInfo}` : ''}
        </span>
        <span className={styles.toolbarGroup}>
          {editing ? (
            <>
              <button type="button" className={styles.iconButton} onClick={editing.onUndo} disabled={!editing.canUndo} title="Undo (Ctrl+Z)" aria-label="Undo">
                ↶
              </button>
              <button type="button" className={styles.iconButton} onClick={editing.onRedo} disabled={!editing.canRedo} title="Redo (Ctrl+Y)" aria-label="Redo">
                ↷
              </button>
              <span className={styles.zoomGroup}>
                <button type="button" className={styles.iconButton} disabled={zoomIndex <= 0} onClick={() => setZoom(ZOOMS[zoomIndex - 1])} aria-label="Zoom out">
                  −
                </button>
                <button type="button" className={styles.zoomValue} onClick={() => setZoom(1)} title="Back to 100%">
                  {Math.round(zoom * 100)}%
                </button>
                <button
                  type="button"
                  className={styles.iconButton}
                  disabled={zoomIndex >= ZOOMS.length - 1}
                  onClick={() => setZoom(ZOOMS[zoomIndex + 1])}
                  aria-label="Zoom in"
                >
                  +
                </button>
              </span>
              {editing.isCustom ? (
                <button type="button" className={styles.small} onClick={editing.onReset} title="Put every table back as the PDF design has it">
                  Reset layout
                </button>
              ) : null}
            </>
          ) : null}
          <button type="button" className={styles.small} onClick={download}>
            Download test PDF
          </button>
        </span>
      </div>
      {editing ? (
        <p className={styles.hint}>
          Drag a table to move it. Click it to select, then drag its right edge for width or its corner for text size. Drag the line between the
          columns to resize them.
        </p>
      ) : null}
      {state === 'failed' ? <p className={`${styles.message} ${styles.error}`}>Could not draw the preview: {error}</p> : null}

      <div className={styles.previewViewport}>
        <div className={styles.previewStage} style={{ width: `${zoom * 100}%` }}>
          <div ref={holder} aria-label="PDF preview" style={{ opacity: state === 'working' ? 0.6 : 1, minHeight: 200 }} />
          {editing && ready ? (
            <div
              ref={overlay}
              className={`${styles.pdfOverlay} ${drag ? styles.pdfOverlayDragging : ''}`}
              onPointerDown={(event) => {
                if (event.target === event.currentTarget) editing.onSelect(null);
              }}
            >
              {overlayContent(geometry)}
            </div>
          ) : null}
        </div>
      </div>

      {editing ? (
        <div ref={tray} className={`${styles.pdfTray} ${drag?.kind === 'move' && drag.moving && target?.zone === 'hidden' ? styles.pdfTrayOver : ''}`}>
          <span className={styles.pdfTrayTitle}>Not in the PDF</span>
          {editing.layout.hidden.length ? (
            editing.layout.hidden.map((id) => (
              <button
                key={id}
                type="button"
                className={`${styles.pdfChip} ${selected === id ? styles.pdfChipSelected : ''}`}
                onPointerDown={(event) => startMove(event, id)}
                onKeyDown={(event) => keyMove(event, id, 'hidden')}
                title="Drag onto the page to add it back"
              >
                ⠿ {name(id)}
              </button>
            ))
          ) : (
            <span className={styles.hint}>Drop a table here to leave it out.</span>
          )}
        </div>
      ) : null}

      {drag?.kind === 'move' && drag.moving ? (
        <div className={styles.pdfGhost} style={{ left: drag.x + 12, top: drag.y + 12 }}>
          {name(drag.id)}
        </div>
      ) : null}
    </div>
  );
}

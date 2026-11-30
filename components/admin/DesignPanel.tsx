'use client';

import {
  blockHasContent,
  blockHasFill,
  blockHasTitle,
  DESIGN_LIMITS,
  LAYOUT_ZONE_NAMES,
  LAYOUT_ZONES,
  moveLayoutBlock,
  withBlockStyle,
  type BlockStyle,
  type LayoutZone,
  type PdfTemplate,
  type PriceListLayout,
  type PriceListProject,
} from '@/lib/priceListTypes';
import styles from './PriceLists.module.css';

type Props = {
  /** The list being edited, for names and whether a block has rows. */
  project: PriceListProject;
  template: PdfTemplate;
  layout: PriceListLayout;
  /** `mergeKey`: repeated changes with the same key (typing, sliding) make one undo step. */
  onChange: (next: PriceListLayout, mergeKey?: string) => void;
  selected: string | null;
  onSelect: (id: string | null) => void;
  blockName: (id: string) => string;
  /** Where a block goes when it is shown again. */
  defaultZone: (id: string) => LayoutZone;
};

const WIDTH_PRESETS = [
  { label: '¼', value: 25 },
  { label: '⅓', value: 100 / 3 },
  { label: '½', value: 50 },
  { label: '⅔', value: 200 / 3 },
  { label: '¾', value: 75 },
  { label: 'Full', value: 100 },
];

function zoneOf(layout: PriceListLayout, id: string): LayoutZone {
  return LAYOUT_ZONES.find((zone) => layout[zone].includes(id)) ?? 'hidden';
}

/** The heading a block shows when the panel leaves its title blank. */
function defaultTitle(project: PriceListProject, t: PdfTemplate, id: string) {
  const L = t.labels;
  const titles: Record<string, string> = {
    bungalows: L.bungalowTitle,
    flats: L.flatTitle,
    shops: L.shopTitle,
    parking: L.parkingTitle,
    specifications: L.specificationHeading,
    notes: L.notesHeading,
    shopSpecifications: L.shopSpecificationHeading,
  };
  if (id.startsWith('flatTable:')) return project.flatTables?.find((table) => `flatTable:${table.id}` === id)?.title || L.flatTitle;
  return titles[id] ?? '';
}

/** Properties of the selected table, and every block on the page as a layer list. */
export default function DesignPanel({ project, template, layout, onChange, selected, onSelect, blockName, defaultZone }: Props) {
  const style: BlockStyle = (selected && layout.blocks?.[selected]) || {};
  const setStyle = (patch: Partial<BlockStyle>, mergeKey?: string) => {
    if (selected) onChange(withBlockStyle(layout, selected, patch), mergeKey && `${selected}:${mergeKey}`);
  };
  const moveTo = (id: string, zone: LayoutZone) => onChange(moveLayoutBlock(layout, id, zone, layout[zone].length));
  const toggleShown = (id: string) => moveTo(id, zoneOf(layout, id) === 'hidden' ? (defaultZone(id) === 'hidden' ? 'left' : defaultZone(id)) : 'hidden');

  const width = style.width ?? 100;
  const scale = style.scale ?? 1;
  const selectedZone = selected ? zoneOf(layout, selected) : null;

  return (
    <div className={styles.designPanel}>
      <section className={styles.designCard}>
        <p className={styles.designHeading}>Selected table</p>
        {!selected ? (
          <p className={styles.hint}>Click a table on the PDF preview, or a layer below, to change it here.</p>
        ) : (
          <div className={styles.designFields}>
            <div className={styles.toolbar}>
              <strong className={styles.designName}>{blockName(selected)}</strong>
              <button type="button" className={styles.small} onClick={() => onSelect(null)}>
                Done
              </button>
            </div>
            {!blockHasContent(project, selected) ? (
              <p className={styles.hint}>This table has no rows yet, so it is not drawn. Its settings apply once it has rows.</p>
            ) : null}

            <label className={styles.field}>
              Place
              <select value={selectedZone ?? 'hidden'} onChange={(e) => moveTo(selected, e.target.value as LayoutZone)}>
                {LAYOUT_ZONES.map((zone) => (
                  <option key={zone} value={zone}>
                    {LAYOUT_ZONE_NAMES[zone]}
                  </option>
                ))}
              </select>
            </label>

            {blockHasTitle(selected) ? (
              <label className={styles.field}>
                Heading in the PDF
                <input
                  value={style.title ?? ''}
                  placeholder={defaultTitle(project, template, selected)}
                  maxLength={120}
                  onChange={(e) => setStyle({ title: e.target.value || undefined }, 'title')}
                />
              </label>
            ) : null}

            <div className={styles.field}>
              <span className={styles.fieldHead}>
                <span>Width</span>
                <span>{Math.round(width)}% of the {selectedZone === 'top' ? 'page' : 'column'}</span>
              </span>
              <input
                type="range"
                min={DESIGN_LIMITS.width.min}
                max={DESIGN_LIMITS.width.max}
                step={1}
                value={Math.round(width)}
                onChange={(e) => setStyle({ width: Number(e.target.value) >= 100 ? undefined : Number(e.target.value) }, 'width')}
              />
              <span className={styles.presetRow}>
                {WIDTH_PRESETS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    className={`${styles.small} ${Math.abs(width - preset.value) < 0.5 ? styles.presetOn : ''}`}
                    onClick={() => setStyle({ width: preset.value >= 100 ? undefined : Math.round(preset.value * 100) / 100 })}
                  >
                    {preset.label}
                  </button>
                ))}
              </span>
              <span className={styles.hint}>Tables narrower than full width sit side by side with the next one.</span>
            </div>

            <div className={styles.field}>
              <span className={styles.fieldHead}>
                <span>Text size</span>
                <span>{Math.round(scale * 100)}%</span>
              </span>
              <input
                type="range"
                min={DESIGN_LIMITS.scale.min * 100}
                max={DESIGN_LIMITS.scale.max * 100}
                step={5}
                value={Math.round(scale * 100)}
                onChange={(e) => setStyle({ scale: Number(e.target.value) === 100 ? undefined : Number(e.target.value) / 100 }, 'scale')}
              />
            </div>

            <div className={styles.grid2}>
              <div className={styles.field}>
                <span>Header colour</span>
                <span className={styles.colorRow}>
                  <input
                    type="color"
                    value={style.color ?? template.colors.primary}
                    onChange={(e) => setStyle({ color: e.target.value }, 'color')}
                    aria-label="Header colour"
                  />
                  {style.color ? (
                    <button type="button" className={styles.small} onClick={() => setStyle({ color: undefined })}>
                      Default
                    </button>
                  ) : null}
                </span>
              </div>
              {blockHasFill(selected) ? (
                <div className={styles.field}>
                  <span>Row colour</span>
                  <span className={styles.colorRow}>
                    <input
                      type="color"
                      value={style.fill ?? template.colors.tableFill}
                      onChange={(e) => setStyle({ fill: e.target.value }, 'fill')}
                      aria-label="Row colour"
                    />
                    {style.fill ? (
                      <button type="button" className={styles.small} onClick={() => setStyle({ fill: undefined })}>
                        Default
                      </button>
                    ) : null}
                  </span>
                </div>
              ) : null}
            </div>

            <div className={styles.toolbarGroup}>
              <button type="button" className={styles.small} onClick={() => toggleShown(selected)}>
                {selectedZone === 'hidden' ? 'Show in the PDF' : 'Leave out of the PDF'}
              </button>
              {Object.keys(style).length ? (
                <button
                  type="button"
                  className={styles.small}
                  onClick={() => setStyle({ width: undefined, scale: undefined, title: undefined, color: undefined, fill: undefined })}
                >
                  Reset this table&apos;s style
                </button>
              ) : null}
            </div>
          </div>
        )}
      </section>

      <section className={styles.designCard}>
        <p className={styles.designHeading}>Layers</p>
        {LAYOUT_ZONES.map((zone) => (
          <div key={zone} className={styles.layerGroup}>
            <p className={styles.layerZone}>{LAYOUT_ZONE_NAMES[zone]}</p>
            {layout[zone].length ? (
              <ul className={styles.layerList}>
                {layout[zone].map((id, index) => {
                  const empty = !blockHasContent(project, id);
                  const s = layout.blocks?.[id];
                  const tags = [
                    empty ? 'empty' : '',
                    s?.width ? `${Math.round(s.width)}%` : '',
                    s?.scale ? `text ${Math.round(s.scale * 100)}%` : '',
                  ].filter(Boolean);
                  return (
                    <li key={id} className={`${styles.layerItem} ${selected === id ? styles.layerSelected : ''} ${empty ? styles.layerEmpty : ''}`}>
                      <button type="button" className={styles.layerName} onClick={() => onSelect(selected === id ? null : id)}>
                        {blockName(id)}
                        {tags.length ? <span> · {tags.join(' · ')}</span> : null}
                      </button>
                      <span className={styles.rowButtons}>
                        <button
                          type="button"
                          className={styles.iconButton}
                          title={zone === 'hidden' ? 'Show in the PDF' : 'Leave out of the PDF'}
                          aria-label={zone === 'hidden' ? `Show ${blockName(id)}` : `Hide ${blockName(id)}`}
                          onClick={() => toggleShown(id)}
                        >
                          {zone === 'hidden' ? '◌' : '◉'}
                        </button>
                        <button
                          type="button"
                          className={styles.iconButton}
                          disabled={index === 0}
                          aria-label="Move up"
                          onClick={() => onChange(moveLayoutBlock(layout, id, zone, index - 1))}
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          className={styles.iconButton}
                          disabled={index === layout[zone].length - 1}
                          aria-label="Move down"
                          onClick={() => onChange(moveLayoutBlock(layout, id, zone, index + 1))}
                        >
                          ↓
                        </button>
                      </span>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className={styles.hint}>Nothing here.</p>
            )}
          </div>
        ))}
      </section>
    </div>
  );
}

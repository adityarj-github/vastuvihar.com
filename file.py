"""Run python3 phase_positions.py from the project root."""
from pathlib import Path
import tempfile, shutil
manager=Path('components/admin/PriceListsManager.tsx')
route=Path('app/api/admin/price-lists/route.ts')
if not all(p.is_file() for p in (manager,route)):
    raise SystemExit('Run from the full project root.')
s=manager.read_text()
r=route.read_text()
if 'function planPositions(' in s and 'body?.phaseCity' in r:
    raise SystemExit('Already installed.')
def change(a,b):
    global s
    if s.count(a)!=1: raise SystemExit('Unexpected editor version at '+a[:60]+'. No files changed.')
    s=s.replace(a,b,1)
hook='export default function PriceListsManager() {'
change(hook,"""// Explicit positions take priority. Unassigned phases fill gaps in their current order.
function planPositions(entries: Entry[], draft: Map<string, string>) {
  const slots = new Map<number, string>();
  const free: string[] = [];
  const original = entries.map(e => e.project.slug);
  for (const slug of original) {
    const raw = draft.get(slug);
    if (!raw) { free.push(slug); continue; }
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 1 || n > entries.length) {
      return { order: original, error: 'Enter a whole number from 1 to ' + entries.length + '.' };
    }
    if (slots.has(n)) return { order: original, error: 'Position ' + n + ' is assigned twice.' };
    slots.set(n, slug);
  }
  let j = 0;
  return { order: original.map((_, i) => slots.get(i + 1) ?? free[j++]), error: '' };
}

"""+hook+"""
  const [positions, setPositions] = useState<Map<string,string>>(() => new Map());
  function setPosition(slug: string, raw: string) {
    setPositions(prev => {
      const next = new Map(prev);
      if (raw) next.set(slug, raw);
      else next.delete(slug);
      return next;
    });
  }
  function clearPositions(entries: Entry[]) {
    setPositions(prev => {
      const next = new Map(prev);
      entries.forEach(e => next.delete(e.project.slug));
      return next;
    });
  }
""")
change('const canReorder = !anyFilter;', "const canReorder = !q && url.filter === 'all';")
change('Showing every match. Clear the filters to reorder phases.',"{canReorder ? 'Enter positions beside phases, then save each city.' : 'Clear search and select All to reorder phases.'}")
change('    const index = siblings.indexOf(entry);',"""    const index = siblings.indexOf(entry);
    const editingOrder = Boolean(entry.citySlug) && siblings.some(e => positions.has(e.project.slug));
    const position = editingOrder ? planPositions(siblings, positions).order.indexOf(p.slug) + 1 : index + 1;""")
change('            <span className={styles.order}>',"""            <span className={styles.order} style={{alignItems:'center'}}>
              {entry.citySlug && (
                <input type="number" min={1} max={siblings.length} step={1} inputMode="numeric"
                  style={{width:64, padding:'6px', borderRadius:6, border:'1px solid #94a3b8', color:'#172033',
                    background:positions.has(p.slug) ? '#e0f2fe' : '#fff'}}
                  aria-label={'Position for ' + p.projectName}
                  title={'Position 1 to ' + siblings.length + '. Clear to assign automatically.'}
                  disabled={busy || siblings.length < 2}
                  value={positions.get(p.slug) ?? ''} placeholder={String(position)}
                  onChange={event => setPosition(p.slug, event.target.value)}
                  onKeyDown={event => { if (event.key === 'Enter') event.preventDefault(); }}
                />
              )}""")
change('disabled={busy || index <= 0}', 'disabled={busy || editingOrder || index <= 0}')
change('disabled={busy || index < 0 || index === siblings.length - 1}', 'disabled={busy || editingOrder || index < 0 || index === siblings.length - 1}')
change('                          const cityOpen = isOpen(cityKey);',"""                          const cityOpen = isOpen(cityKey);
                          const pending = entries.some(e => positions.has(e.project.slug));
                          const plan = planPositions(entries, positions);""")
anchor='                                  </span>\n                                </td>\n                              </tr>\n                              {cityOpen ? entries.map(renderRow) : null}'
change(anchor,"""                                  </span>
                                  {canReorder && entries.length > 1 && (cityOpen || pending) && (
                                    <span style={{display:'inline-flex',flexWrap:'wrap',alignItems:'center',gap:8,marginLeft:12}}>
                                      <button type="button" className={styles.small}
                                        disabled={busy || !pending || Boolean(plan.error)}
                                        onClick={() => act(async () => {
                                          await api('/api/admin/price-lists', 'PATCH', {
                                            phaseCity: city.slug, order: plan.order,
                                            previous: entries.map(e => e.project.slug),
                                          });
                                          clearPositions(entries);
                                        }, city.name + ' phase order saved.')}>
                                        Save order
                                      </button>
                                      {pending && <button type="button" className={styles.small} disabled={busy}
                                        onClick={() => clearPositions(entries)}>Reset</button>}
                                      {plan.error ? <span role="alert" style={{color:'#b91c1c'}}>{plan.error}</span> :
                                        <small>1–{entries.length} · Blank positions fill automatically</small>}
                                    </span>
                                  )}
                                </td>
                              </tr>
                              {cityOpen ? entries.map(renderRow) : null}""")
anchor='    const order: unknown[] = Array.isArray(body?.order)'
if r.count(anchor)!=1:raise SystemExit('Unexpected API version. Nothing changed.')
r=r.replace(anchor,"""    if (body?.phaseCity !== undefined) {
      const city = body.phaseCity;
      if (typeof city !== 'string' || !city || !Array.isArray(body.order) || !Array.isArray(body.previous))
        return jsonError('Invalid city order.', 400);
      const all = await getAllPriceLists();
      const rows = all.filter(e => !e.isDeleted && e.citySlug === city);
      const before = rows.map(e => e.project.slug);
      const requested: string[] = body.order;
      if (before.length !== body.previous.length || before.some((slug, i) => slug !== body.previous[i]))
        return jsonError('The phase list changed. Refresh before reordering.', 409);
      if (!before.length || requested.length !== before.length || new Set(requested).size !== before.length ||
          requested.some(slug => !before.includes(slug))) return jsonError('Invalid phase order.', 400);

      // Reuse this city's slots. If old positions tie, normalize while preserving the other groups.
      const tied = new Set(rows.map(e => e.sortOrder)).size !== rows.length;
      const targets = new Map(before.map((slug, i) => [slug, requested[i]] as const));
      const oldRanks = new Map(all.map(e => [e.project.slug, e.sortOrder] as const));
      for (const [index, entry] of all.entries()) {
        const slug = targets.get(entry.project.slug) ?? entry.project.slug;
        const sortOrder = tied ? index : oldRanks.get(entry.project.slug)!;
        if (oldRanks.get(slug) === sortOrder) continue;
        await prisma.priceList.upsert({
          where: { slug },
          update: { sortOrder, updatedBy: admin.email },
          create: { slug, data: null, sortOrder, updatedBy: admin.email },
        });
      }
      revalidatePriceLists();
      await audit(admin, 'price_list.reordered', 'price_list', undefined, { city, count: requested.length });
      return NextResponse.json({ success: true });
    }
"""+anchor)
backup=Path(tempfile.mkdtemp(prefix='phase-order-backup-',dir=Path.cwd().parent))
for p in (manager,route):
    (backup/p).parent.mkdir(parents=True,exist_ok=True)
    shutil.copy2(p,backup/p)
try:
    manager.write_text(s)
    route.write_text(r)
except BaseException:
    for p in (manager,route):shutil.copy2(backup/p,p)
    raise
print('Installed. Restart Next.js. Backup:',backup)

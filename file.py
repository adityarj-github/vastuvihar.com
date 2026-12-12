"""Run python3 overwrite_batch.py from the project root."""
from pathlib import Path
import tempfile, shutil
editor=Path('components/admin/PriceListEditor.tsx')
api=Path('app/api/admin/price-lists/route.ts')
if not all(p.is_file() for p in [editor,api]):raise SystemExit('Run from the full project root.')
a=editor.read_text()
b=api.read_text()
def replace_between(src,start,end,body):
    if src.count(start)!=1:raise SystemExit('Unexpected source version at '+start+'. Nothing changed.')
    i=src.index(start)
    return src[:i]+body+src[src.index(end,i):]
if 'overwriteBatch: true' not in a:
    if 'if (response.status === 409)' not in a:raise SystemExit('Unknown batch importer. Nothing changed.')
    a=replace_between(a,'    let existing = 0;', '    try {',"""    let updated = 0;
    let restored = 0;
    const counts = () => created + ' created, ' + updated + ' updated, ' + restored + ' restored as inactive';
""")
    a=replace_between(a,'      for (const project of projects) {','    } finally {',"""      for (const project of projects) {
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
""")
    a=a.replace("'Will skip: ' + describe(match)","(match.citySlug !== city.slug ? 'Blocked: ' : match.isDeleted ? 'Restore inactive: ' : 'Overwrite: ') + describe(match)").replace('deleted — restore in Deleted','deleted')
    a=a.replace('Unchecked imports are inactive. Existing URLs, including deleted lists, are skipped. Check with or without JSON.','Unchecked new lists are inactive.')
    a=a.replace('<summary>Add in batch</summary>','''<summary>Add in batch</summary>
              <p className={styles.hint}>Matching URLs in this city replace the full list content. Existing visibility and schedules stay unchanged. Deleted matches return as inactive. Missing URLs create new lists.</p>''').replace('Create phase price lists','Create or overwrite price lists')
if 'body?.overwriteBatch === true' not in b:
    start='    if (isBuiltInSlug(project.slug) || (await prisma.priceList.findUnique({ where: { slug: project.slug } }))) {'
    if b.count(start)!=1:raise SystemExit('Unexpected API version. Nothing changed.')
    b=b.replace(start,start+"""
      if (body?.overwriteBatch === true) {
        const slug = project.slug;
        const prior = (await getAllPriceLists()).find(item => item.project.slug === slug);
        if (!prior || !city || prior.citySlug !== city.slug) {
          return jsonError('URL already belongs to another city or has no verified city. Check the existing list.', 409);
        }
        const data = JSON.stringify(project);
        const action = prior.isDeleted ? 'restored' : 'updated';
        const row = await prisma.priceList.upsert({
          where: { slug },
          update: {
            data, updatedBy: admin.email,
            ...(prior.isDeleted ? { isDeleted: false, isPublished: false } : {}),
          },
          create: {
            slug, data, updatedBy: admin.email, sortOrder: prior.sortOrder,
            isPublished: !prior.isDeleted && prior.isPublished,
            activeFrom: prior.activeFrom, activeUntil: prior.activeUntil,
          },
        });
        revalidatePriceLists();
        await audit(admin, 'price_list.updated', 'price_list', row.id, { slug, action, batch: true });
        return NextResponse.json({ success: true, slug, action });
      }""")
    b=b.replace('/** Adds a new list. Its slug must not be used by any list, including deleted ones. */','/** Create normally or explicitly replace a same-city batch match. */')
pending={p:t for p,t in [(editor,a),(api,b)] if p.read_text()!=t}
if not pending:raise SystemExit('Already installed.')
backup=Path(tempfile.mkdtemp(prefix='batch-originals-',dir=Path.cwd().parent))
for p in pending:
    (backup/p).parent.mkdir(parents=True,exist_ok=True)
    shutil.copy2(p,backup/p)
try:
    for p,t in pending.items():p.write_text(t)
except BaseException:
    for p in pending:shutil.copy2(backup/p,p)
    raise
print('Installed. Backups:',backup)

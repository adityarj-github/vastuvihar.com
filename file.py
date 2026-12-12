"""Run from the project root. Adds a read-only batch status check."""
from pathlib import Path
import shutil, tempfile
path=Path('components/admin/PriceListEditor.tsx')
s=path.read_text()
if 'async function checkBatchStatus()' in s:
    raise SystemExit('Already installed.')
def change(old,new):
    global s
    if s.count(old)!=1: raise SystemExit('Editor version differs. No changes made: '+old[:50])
    s=s.replace(old,new)
anchor='  async function createPhaseBatch() {'
change(anchor,r'''  async function checkBatchStatus() {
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
        (r.isDeleted ? 'deleted — restore in Deleted' : r.status) +
        (r.citySlug !== city.slug ? ' — assigned to ' + (r.citySlug || 'no city') : '');
      const lines = [city.name + (city.isActive ? '' : ' — city hidden on website')];
      if (batchText.trim()) {
        const entries: unknown = JSON.parse(batchText.trim());
        if (!Array.isArray(entries) || !entries.length) throw new Error('Paste a non-empty JSON array.');
        const seen = new Set<string>();
        entries.forEach((entry, index) => {
          try {
            const parsed = parseImport(JSON.stringify(entry));
            if ((parsed.city && parsed.city.trim().toLowerCase() !== city.name.trim().toLowerCase()) ||
                (parsed.state && parsed.state.trim().toLowerCase() !== city.state.trim().toLowerCase()))
              throw new Error('Location differs from selection.');
            const result = cleanPriceList({...parsed, citySlug: city.slug});
            if (!result.project) throw new Error(result.errors.join(' '));
            const slug = result.project.slug;
            if (seen.has(slug)) throw new Error('Repeated URL in batch: ' + slug);
            seen.add(slug);
            const match = rows.find(r => r.project.slug === slug);
            lines.push(match ? 'Will skip: ' + describe(match) : slug + ' — no existing URL found');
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

'''+anchor)
change('                <p role="status">{batchMessage}</p>', '''                <p role="status" style={{whiteSpace:'pre-wrap'}}>{batchMessage}</p>''')
anchor='                <button type="button" className={styles.secondary} disabled={!batchCity || !batchText.trim()}'
change(anchor,'''                <button type="button" className={styles.secondary} disabled={!batchCity} onClick={checkBatchStatus}>Check saved lists</button>
                <label><input type="checkbox" checked={isPublished} onChange={e => setIsPublished(e.target.checked)} /> Publish new lists (subject to schedule)</label>
                <p className={styles.hint}>Unchecked imports are inactive. Existing URLs, including deleted lists, are skipped. Check with or without JSON.</p>
'''+anchor)
change('    let existing = 0;', '    let existing = 0;\n    const skipped: string[] = [];')
change('if (response.status === 409) { existing++; continue; }','if (response.status === 409) { existing++; skipped.push(project.slug); continue; }')
change('        created++;',"""        const confirmation = await response.json().catch(() => null);
        if (response.status !== 201 || !confirmation?.success || confirmation.slug !== project.slug)
          throw new Error('Save unconfirmed for ' + project.slug + '. Check saved lists before retrying.');
        created++;""")
change("      onSaved(city.name + ': ' + created + ' created, ' + existing + ' existing URLs skipped.');","""      const summary = city.name + ': ' + created + (isPublished ? ' created (check schedule)' : ' created as inactive') +
        (existing ? '. Skipped existing URLs: ' + skipped.join(', ') : '');
      if (!created) setBatchMessage(summary + '. Use Check saved lists to see their status.');
      else onSaved(summary);""")
for old,new in [('setBatchState(e.target.value);', 'setBatchMessage(\'\'); setBatchState(e.target.value);'),('onChange={e => setBatchCity(e.target.value)}','onChange={e => { setBatchMessage(\'\'); setBatchCity(e.target.value); }}'),('onChange={e => setBatchText(e.target.value)}','onChange={e => { setBatchMessage(\'\'); setBatchText(e.target.value); }}')]:change(old,new)
backup=Path(tempfile.mkdtemp(prefix='batch-check-',dir=Path.cwd().parent))/path.name
shutil.copy2(path,backup)
try: path.write_text(s)
except BaseException:
    shutil.copy2(backup,path)
    raise
print('Installed. Backup:',backup)

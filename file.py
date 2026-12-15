"""Run python3 flat_luxury.py from the project root after economy_specs.py."""
from pathlib import Path
import json, re, shutil, tempfile
RULE='SPECIFICATIONS: Use one row per printed particular. Map headers in order Economy, Deluxe, Luxury, Flat Luxury to economy, deluxe, luxury, flatLuxury respectively, even when some headers are missing. For Flat Luxury or Luxury (Flat), use flatLuxury on the same row, never luxury, a separate Flat – row, prices or notes. Leave missing cells empty. Preserve printed None and N/A as text. Use deluxe for an unlabeled single specification. Keep shopSpecifications separate. Preserve other unsupported specification grades with their headings in specificationNote.'
EX='Example specification row: {"particular":"Structure","economy":"","deluxe":"R.C.C. Frame","luxury":"R.C.C. Frame","flatLuxury":"Frame"}. Use actual source values.'
helper=r"""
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

"""
def main():
    root=Path('src') if Path('src/lib/priceListTypes.ts').exists() else Path('.')
    changed={}
    def edit(file,pairs):
        path=root/file
        old=s=path.read_text(encoding='utf8')
        for a,b in pairs:
            if b in s: continue
            if s.count(a)!=1: raise SystemExit(f'Expected Economy version of {file}. Cannot match {a[:70]}. No changes written.')
            s=s.replace(a,b)
        if s!=old: changed[path]=s
    edit('lib/priceListTypes.ts',[
      ('deluxe?: string; luxury?: string };','deluxe?: string; luxury?: string; flatLuxury?: string };'),
      ('luxury: optional(s.luxury, LONG)','luxury: optional(s.luxury, LONG), flatLuxury: optional(s.flatLuxury, LONG)'),
      ('specifications: specs(input.specifications),','specifications: mergeFlatLuxury(specs(input.specifications)),'),
      ('export function specificationGrades',helper+'export function specificationGrades'),
      ("{key: 'luxury', label: 'Luxury', weight: 1.6},","{key: 'luxury', label: 'Luxury', weight: 1.6},\n    {key: 'flatLuxury', label: 'Flat Luxury', weight: 1.55},")])
    editor='components/admin/PriceListEditor.tsx'
    src=(root/editor).read_text(encoding='utf8')
    prompts=[]
    for prefix,value in [('SPECIFICATIONS:',RULE),('Example specification row:',EX)]:
        line=next((x for x in src.splitlines() if x.strip()[1:].startswith(prefix)),None)
        if not line: raise SystemExit('Missing Economy extraction prompt. No files changed.')
        prompts.append((line,'  '+json.dumps(value,ensure_ascii=False)+','))
    edit(editor,prompts+[
      ('  type PriceListSpec,','  mergeFlatLuxury, type PriceListSpec,'),
      ('specifications: p.specifications || [],','specifications: mergeFlatLuxury(p.specifications || []),'),
      ("economy: '', deluxe: '', luxury: '' };","economy: '', deluxe: '', luxury: '', flatLuxury: '' };"),
      ("{ key: 'luxury', label: 'Luxury', wide: true },","{ key: 'luxury', label: 'Luxury', wide: true },\n  { key: 'flatLuxury', label: 'Flat Luxury', wide: true },")])
    edit('lib/priceListPdf.ts',[
      ('  specificationGrades,','  mergeFlatLuxury, specificationGrades,'),
      ('const grades = specificationGrades(p.specifications);','const residentialSpecs = mergeFlatLuxury(p.specifications);\n        const grades = specificationGrades(residentialSpecs);'),
      ('...p.specifications.map(row','...residentialSpecs.map(row')])
    edit('app/price-list/[slug]/page.tsx',[
      ('specificationGrades, type PriceListProject','mergeFlatLuxury, specificationGrades, type PriceListProject'),
      ('const specs = project.specifications || [];','const specs = mergeFlatLuxury(project.specifications || []);')])
    if not changed: print('Already updated.'); return
    backup=Path(tempfile.mkdtemp(prefix='.flat-luxury-',dir='.'))
    print('Backup:',backup)
    for path in changed:
        dest=backup/(str(path)+'.bak')
        dest.parent.mkdir(parents=True,exist_ok=True)
        shutil.copy2(path,dest)
    try:
        for path,s in changed.items(): path.write_text(s,encoding='utf8')
    except BaseException:
        for path in changed: shutil.copy2(backup/(str(path)+'.bak'),path)
        raise
    print('Updated',len(changed),'files. Rebuild and restart your app.')
if __name__=='__main__': main()

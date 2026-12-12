"""Run python3 city_az.py from the project root."""
from pathlib import Path
import shutil, tempfile
admin=Path('components/admin')
manager=admin/'PriceListsManager.tsx'
cities=admin/'PriceListCities.tsx'
page=Path('app/price-list/page.tsx')
files=[manager,cities,page]
if not all(p.is_file() for p in files):
    raise SystemExit('Run from the project root containing app and components.')
src={p:p.read_text(encoding='utf-8') for p in files}
marker='// Price list cities A–Z'
if all(marker in text for text in src.values()):raise SystemExit('Already installed.')
def swap(p,old,new):
    if src[p].count(old)!=1:raise SystemExit('Unexpected version of '+str(p)+'. No files changed.')
    src[p]=src[p].replace(old,new)
def block(p,start,end,new):
    i=src[p].index(start)
    swap(p,src[p][i:src[p].index(end,i)],new)
compare="(a, b) => a.name.trim().localeCompare(b.name.trim(), 'en-IN', { sensitivity: 'base', numeric: true })"
swap(manager,'  const cities = useMemo(() => data?.cities || [], [data]);',"""  // Price list cities A–Z within each state, including the editor dropdowns.
  const cities = useMemo(() => {
    const rows = data?.cities || [];
    return statesInOrder(rows).flatMap(state =>
      rows.filter(city => city.state === state).sort("""+compare+""")
    );
  }, [data]);""")
swap(page,'  const shown = cities.filter((city) => city.isActive);',"""  // Price list cities A–Z within each state.
  const shown = cities.filter((city) => city.isActive).sort("""+compare+");")
swap(cities,'        const inState = cities.filter((c) => c.state === state);',"""        // Price list cities A–Z within each state.
        const inState = cities.filter((c) => c.state === state).sort("""+compare+");")
block(cities,'  function moveCity(', '  function moveState(', '')
block(cities,'                          <span className={styles.order}>','                        </td>', '                          {index + 1}\n')
swap(cities,'<th>Order</th>','<th>A–Z</th>')
swap(cities,'These are the cities on the public price list page, in this order.', 'Cities are automatically sorted A–Z within each state on the public price list page.')
if 'moveCity(' in src[cities]:raise SystemExit('Unexpected city controls. No files changed.')
backup=Path(tempfile.mkdtemp(prefix='city-az-backup-',dir=Path.cwd().parent))
for p in files:
    (backup/p).parent.mkdir(parents=True,exist_ok=True)
    shutil.copy2(p,backup/p)
try:
    for p in files:p.write_text(src[p],encoding='utf-8')
except BaseException:
    for p in files:shutil.copy2(backup/p,p)
    raise
print('City sorting installed. Restart Next.js. Backup:',backup)

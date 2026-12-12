"""Run python3 compact_price_states.py from the project root."""
from pathlib import Path
import re, shutil, tempfile
root = Path('app/price-list')
view = root / 'PriceListView.tsx'
css = root / 'price-list.module.css'
if not view.is_file() or not css.is_file():
    raise SystemExit('Run this script from the project root containing app/price-list.')
v = view.read_text(encoding='utf-8')
c = css.read_text(encoding='utf-8')
pill = r'(?m)^[ \t]*<span\s+className=\{styles\.kicker\}>\s*Region\s*</span>\s*\n'
if '/* Compact state headings */' in c and not re.search(pill,v):
    raise SystemExit('Already installed.')
v,count = re.subn(pill,'',v)
if count != 1:
    raise SystemExit('Expected one Region pill. No files changed.')
def edit(old,new):
    global c
    if c.count(old)!=1:
        raise SystemExit('Unexpected CSS near '+old[:35]+'. No files changed.')
    c=c.replace(old,new)
edit('.projects {\n    padding: 60px 0 90px;', '.projects {\n    padding: 0;')
edit('''.sectionHead {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    gap: 30px;
    padding-bottom: 24px;
    margin-bottom: 40px;
}''','''/* Compact state headings */
.sectionHead {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 30px;
    padding: 14px 0;
    margin: 0;
}

.sectionHead h2 {
    margin: 0;
}''')
edit('''/* Closed state section spacing */

.projectsClosed {
    padding-bottom: 30px;
}

.projectsClosed .sectionHead {
    margin-bottom: 0;
}

.projectsOpen .sectionHead {
    margin-bottom: 40px;
}''','''.projectsClosed {
    padding: 0;
}

.projectsOpen .accordionContent {
    padding: 4px 0 20px;
}''')
edit('''    .projects {
        padding: 40px 0 60px;
    }

    .projectsClosed {
        padding-bottom: 24px;
    }

    .sectionHead {
        gap: 12px;
    }''','''    .sectionHead {
        padding: 10px 0;
        gap: 12px;
    }

    .projectsOpen .accordionContent {
        padding: 2px 0 16px;
    }''')
backup=Path(tempfile.mkdtemp(prefix='price-states-backup-',dir=Path.cwd().parent))
for p in (view,css):shutil.copy2(p,backup/p.name)
try:
    view.write_text(v,encoding='utf-8')
    css.write_text(c,encoding='utf-8')
except BaseException:
    for p in (view,css):shutil.copy2(backup/p.name,p)
    raise
print('Updated public price list. Backup:',backup)

#!/usr/bin/env python3
"""Repair the previously generated MasterplanGuard without changing project data."""
from pathlib import Path
from datetime import datetime
import shutil

p = Path('app/cities/[slug]/MasterplanGuard.tsx')
if not p.is_file():
    raise SystemExit('MasterplanGuard.tsx not found. Run from project root.')
s = p.read_text(encoding='utf-8')
if 'const isReady = ' not in s or 'if (!ready) hidden.add(dedicated);' not in s:
    raise SystemExit('Guard differs from expected version (or already fixed). No changes made.')
s = s.replace("const isReady = (img: HTMLImageElement) => img.complete && img.naturalWidth > 0;", """const isReady = (img: HTMLImageElement) => img.complete && img.naturalWidth > 0;
      const isFailed = (img: HTMLImageElement) => img.complete && img.naturalWidth === 0;
      // Never collapse a pending image: lazy loading requires layout.
      images.forEach(img => { if (img.loading === 'lazy') img.loading = 'eager'; });""")
s = s.replace("const ready = Array.from(dedicated.querySelectorAll<HTMLImageElement>(selector)).some(isReady);\n          if (!ready) hidden.add(dedicated);", """const plans = Array.from(dedicated.querySelectorAll<HTMLImageElement>(selector));
          if (plans.length ? plans.every(isFailed) : fallback.test(dedicated.textContent || '')) {
            hidden.add(dedicated);
          }""")
s = s.replace('} else if (!images.some(isReady)) {', '} else if (!images.length || images.every(isFailed)) {')
# Avoid retaining a hidden section from the old implementation on refresh.
s = s.replace("img.dataset.vvPlanState = isReady(img) ? 'ready' : 'pending';", "img.dataset.vvPlanState = isReady(img) ? 'ready' : isFailed(img) ? 'failed' : 'pending';")
backup = Path('.masterplan-backups') / ('visibility-fix-' + datetime.now().strftime('%Y%m%d-%H%M%S-%f')) / p
backup.parent.mkdir(parents=True, exist_ok=True)
shutil.copy2(p, backup)
p.write_text(s, encoding='utf-8')
print('Fixed:', p)
print('Backup:', backup)
print('No JSON or masterplan image files changed.')

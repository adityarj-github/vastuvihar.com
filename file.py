"""Run python3 price_back_warning.py in the project root."""
from pathlib import Path
import tempfile, shutil
p=Path('components/admin/PriceListEditor.tsx')
if not p.is_file():raise SystemExit('Run from the project root containing components/admin.')
s=p.read_text(encoding='utf8')
if 'function guardPriceDraft(' in s:raise SystemExit('Already installed.')
def replace(old,new):
    global s
    if s.count(old)!=1:raise SystemExit('Editor version differs near '+old[:55]+'. No changes made.')
    s=s.replace(old,new)
start=s.index("  // Refreshing or closing the tab with unsaved changes asks first.")
end=s.index("  }, [dirty]);",start)+len("  }, [dirty]);")
s=s[:start]+s[end:]
anchor='export default function PriceListEditor('
replace(anchor,"""const leavePriceMessage = 'You have unsaved changes. Go back without saving?';

// The manager navigates via popstate. Handle a cancelled traversal before
// its listener can unmount the editor. A native prompt covers page unloads.
function guardPriceDraft() {
  const editorHref = window.location.href;
  const nav = (window as Window & { navigation?: { currentEntry?: { index: number } } }).navigation;
  const editorIndex = nav?.currentEntry?.index;
  let returning = false;
  const back = (event: PopStateEvent) => {
    if (returning && window.location.href === editorHref) {
      returning = false;
      event.stopImmediatePropagation();
      return;
    }
    const dest = new URL(window.location.href);
    const source = new URL(editorHref);
    if (dest.pathname === source.pathname && ['tab','view','list','from'].every(
      key => dest.searchParams.get(key) === source.searchParams.get(key)
    )) return;
    if (window.confirm(leavePriceMessage)) return;
    event.stopImmediatePropagation();
    // popstate runs after the address changes. Restore the original entry
    // where supported, preserving both Back and Forward history.
    const index = nav?.currentEntry?.index;
    if (editorIndex !== undefined && index !== undefined && editorIndex >= 0 && index >= 0 && index !== editorIndex) {
      returning = true;
      window.history.go(editorIndex - index);
    } else {
      window.history.pushState(null, '', editorHref);
    }
  };
  const unload = (event: BeforeUnloadEvent) => {
    event.preventDefault();
    event.returnValue = true;
  };
  window.addEventListener('popstate', back, true);
  window.addEventListener('beforeunload', unload);
  return () => {
    window.removeEventListener('popstate', back, true);
    window.removeEventListener('beforeunload', unload);
  };
}

"""+anchor)
a="  const [batchText, setBatchText] = useState('');"
replace(a,a+"""
  const hasDraft = dirty || Boolean(jsonText.trim() || batchText.trim()) || isPublished !== target.isPublished;
  useEffect(() => {
    if (hasDraft) return guardPriceDraft();
  }, [hasDraft]);
""")
replace("    if (dirty && !confirm('Discard your unsaved changes?')) return;","    if (hasDraft && !window.confirm(leavePriceMessage)) return;")
replace("{dirty ? 'Unsaved changes' : 'No unsaved changes'}","{hasDraft ? 'Unsaved changes' : 'No unsaved changes'}")
replace('className={styles.secondary} onClick={cancel}>','className={styles.secondary} onClick={cancel} disabled={saving}>')
backup=Path(tempfile.mkdtemp(prefix='price-navigation-backup-',dir=Path.cwd().parent))/p.name
shutil.copy2(p,backup)
try:p.write_text(s,encoding='utf8')
except BaseException:
    shutil.copy2(backup,p)
    raise
print('Installed. Restart Next.js. Backup:',backup)

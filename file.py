"""Run python3 pdf_design_footer.py from the project root."""
from pathlib import Path
import shutil,tempfile
pdf=Path('lib/priceListPdf.ts')
types=Path('lib/priceListTypes.ts')
editor=Path('components/admin/PriceListEditor.tsx')
city=Path('components/admin/CityDetailsForm.tsx')
files=[pdf,types,editor,city]
if not all(f.is_file() for f in files):raise SystemExit('Run from the full project root.')
src={f:f.read_text(encoding='utf8') for f in files}
if 'const message = L.defaultFooterMessage;' in src[pdf] and 'delete data.footerMessage;' in src[editor]:raise SystemExit('Already installed.')
def sub(f,a,b):
    if src[f].count(a)!=1:raise SystemExit('Unexpected version of '+str(f)+' near '+a[:50]+'. No files changed.')
    src[f]=src[f].replace(a,b)
sub(pdf,'const message = p.footerMessage || L.defaultFooterMessage;', 'const message = L.defaultFooterMessage;')
sub(types,"defaultFooterMessage: 'Footer message when a list has none'", "defaultFooterMessage: 'Footer message'")
for f in (types,editor,city):sub(f,", 'footerMessage'",'')
sub(types,"  footerMessage: 'Footer message',\n",'')
for v in ('input','b'):sub(types,'    footerMessage: optional('+v+'.footerMessage),\n','')
sub(city,'        footerMessage: effective.footerMessage || undefined,\n','')
sub(editor,", footerMessage: ''",'')
sub(editor,"              {shared('footerMessage', 'Footer message (blank uses the design default)', { placeholder: 'Thanks For Visit' })}\n",'')
sub(editor,"  checkImport(data, importShape, 'project');","""  // Older exports may still carry a footer. The PDF design owns this text.
  if (data && typeof data === 'object' && !Array.isArray(data)) delete data.footerMessage;
  checkImport(data, importShape, 'project');""")
sub(editor,'const extractionPrompt = [',"""const extractionPrompt = [
  'The PDF design supplies the footer. Omit footerMessage entirely. Do not copy footer greetings, slogans, helplines or website branding into notes or other fields. Keep actual legal terms and project contact details.',""")
backup=Path(tempfile.mkdtemp(prefix='pdf-footer-backup-',dir=Path.cwd().parent))
for f in files:
    (backup/f).parent.mkdir(parents=True,exist_ok=True)
    shutil.copy2(f,backup/f)
try:
    for f in files:f.write_text(src[f],encoding='utf8')
except BaseException:
    for f in files:shutil.copy2(backup/f,f)
    raise
print('Installed. Restart Next.js. Backup:',backup)

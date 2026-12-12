"""Run from your project root after installing sba_fields.py."""
from pathlib import Path
import json, shutil, tempfile
p=Path('components/admin/PriceListEditor.tsx')
if not p.exists(): raise SystemExit('Run from the project root.')
s=p.read_text()
if 'superBuiltUpArea:' not in s or 'fields: [{ name:' not in s:
    raise SystemExit('Install sba_fields.py first. No files changed.')
start='const extractionPrompt = ['
if s.count(start)!=1 or s.count('function checkImport(')!=1:raise SystemExit('Unrecognized editor version. No files changed.')
i=s.index(start)
j=s.index("].join('\\n');",i)+len("].join('\\n');")
prompt=r"""Transcribe the supplied Vastu Vihar price-list images into valid JSON. Return only JSON, without Markdown, comments or explanations. Use the template below as the allowed structure. Keep every scalar value a double-quoted string. Use [] for absent lists and "" for absent text. Never copy example amounts or invent missing facts.

OUTPUT
Return one object for a single list, including an overwrite. For multiple lists in one city return an array of complete objects, one per distinct phase or list. Merge pages of the same list in order. Keep different cities in separate imports. Omit city and state when using dropdowns. Never include slug, citySlug, IDs or publishing settings. Each overwrite replaces the full list, so include all visible sections.

PHASE
Use the printed phase or project identifier for both projectName and phaseLabel. For "Vastu Vihar Samastipur Phase 2 Extension 4" use "Phase 2 Extension 4". Preserve extension numbers, blocks and distinguishing list types. Never use the company, city or state as the project name. If there is no phase, use a distinct printed list title. If none is visible, leave the name blank for manual review.

UNITS AND AREAS
Keep the original row order, model names, BHK, floors and variants. Put the first flat table in flats and subsequent tables in flatTables with the printed title and units. Keep shops and parking separate. Use the following mappings for every unit.
Carpet area → carpetArea
B.U.A. or built-up area → builtUpArea
S.B.A. or super built-up area → superBuiltUpArea
Land or plot area → landArea
Use numeric strings for square feet. Keep measurements independent. If only S.B.A. is printed, fill superBuiltUpArea and leave builtUpArea empty. If both appear, preserve both. Never copy or calculate a missing measurement. Never put S.B.A. in model. Leave unavailable area values empty, including dash or N/A placeholders, so empty columns disappear.
Keep shop dimensions in model using feet and inches. Example JSON fragment "model":"11'6\" x 14'6\"". Never treat dimensions as square footage. Preserve any separate printed area.
Put other non-price columns in fields, preserving the heading and units. Example "fields":[{"name":"Balcony Area (sq.ft.)","value":"45"}]. Keep unfamiliar area types or units here without converting them. Use [] if absent.

PRICES
Read by column heading, even when the order differs between sheets. Display order is Economy, Deluxe, Luxury, O.O.E., then other charges. Use deluxePrice for Deluxe or a single generic Unit Cost or Price. Use luxuryPrice only for Luxury. For Economy, O.O.E., OOC, development charges and other named amounts use prices on the corresponding row. Keep O.O.E. and OOC distinct. Preserve exact printed labels, Indian digit grouping, percentages and per-area rates. Do not add charges into the unit price, duplicate them in notes or repeat a field name within a row. Omit empty named entries.
Example unit with S.B.A. only and additional charges
{"name":"Ganga 1st Floor","model":"2 BHK","superBuiltUpArea":"680","builtUpArea":"","deluxePrice":"20,00,000","luxuryPrice":"22,00,000","prices":[{"name":"Economy","value":"18,00,000"},{"name":"O.O.E. Charge","value":"50,000"}],"fields":[]}

OTHER SECTIONS
Preserve dates, addresses, phone numbers, email, booking details, schedules, specifications, parking and notes exactly as printed. Keep each payment schedule with its own ordered steps. Remove only list numbering from steps and notes. Use deluxe for a single specification grade. Preserve additional specification grades verbatim in specificationNote if the template has no dedicated key. Do not infer dates, fix contradictory amounts or silently discard unusual charges.

Before returning, check every row and column against the image. Verify each value belongs to its original heading, empty sections contain no dummy rows, and all quotation marks inside values are escaped.

ALLOWED JSON TEMPLATE"""
new=start+'\n'+''.join('  '+json.dumps(line,ensure_ascii=False)+',\n' for line in prompt.splitlines())+"  JSON.stringify(importShape, null, 2),\n].join('\\n');"
if new==s[i:j]:raise SystemExit('Already updated.')
backup=Path(tempfile.mkdtemp(prefix='prompt-backup-',dir=Path.cwd().parent))/p.name
shutil.copy2(p,backup)
try:p.write_text(s[:i]+new+s[j:])
except BaseException:
    shutil.copy2(backup,p)
    raise
print('Updated. Restart Next.js. Backup:',backup)

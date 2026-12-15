"""Run python3 website_credits.py from the Vastu Vihar project root."""
from pathlib import Path
import re, shutil, tempfile
from html import escape

credits = {
    "author": "Technoculture Building Centre Pvt. Ltd.",
    "developer": "Daya Shankar",
    "developer-linkedin": "https://in.linkedin.com/in/dayashanknar",
    "team-lead": "Anuj Kumar",
    "backend-developer": "Aditya",
}

def main():
    files = [p for folder in ("app", "src/app") for ext in ("jsx","tsx","js")
             if (p := Path(folder, "layout."+ext)).is_file()]
    if len(files)!=1:
        raise SystemExit("Run from the project root with one app/layout file.")
    path=files[0]
    raw=path.read_bytes()
    src=raw.decode("utf-8")
    nl="\r\n" if "\r\n" in src else "\n"
    heads=list(re.finditer(r"(?m)^([ \t]*)</head>",src))
    if len(heads)!=1:
        raise SystemExit("Expected the original root layout with a closing head tag. No changes made.")
    head=heads[0]
    indent=head[1]+"  "
    block="".join(f'{indent}<meta name="{k}" content="{escape(v)}" />{nl}' for k,v in credits.items())
    if block in src:
        print("Credits already installed.")
        return
    if any(re.search(r"""<meta\s+[^>]*?name\s*=\s*['"]"""+key+r"""['"]""",src,re.I) for key in credits) or re.search(r'\bauthors\s*:',src):
        raise SystemExit("Existing author or developer metadata found. No changes made.")
    updated=src[:head.start()]+block+src[head.start():]
    backup=Path(tempfile.mkdtemp(prefix=".credits-backup-",dir="."))/ (path.name+".bak")
    shutil.copy2(path,backup)
    print("Original saved at",backup)
    with tempfile.TemporaryDirectory(dir=path.parent) as folder:
        temp=Path(folder)/path.name
        temp.write_bytes(updated.encode("utf-8"))
        shutil.copymode(path,temp)
        temp.replace(path)
    print("Updated",path,"— rebuild and redeploy to publish the credits.")

if __name__=="__main__":
    main()

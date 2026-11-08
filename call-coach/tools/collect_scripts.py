#!/usr/bin/env python3
"""
Collect every call script / objection handler on your computer into ONE file
that Call Coach can import (Library -> Choose files -> my-scripts.json).

Runs on Mac or Windows with Python 3.8+. Nothing is uploaded anywhere — it only
reads files and writes my-scripts.json next to where you run it.

Usage:
    python3 collect_scripts.py                       # scan Documents, Desktop, Downloads, OneDrive, iCloud Drive
    python3 collect_scripts.py ~/Dropbox "D:\\Scripts" # scan specific folders
    python3 collect_scripts.py --all                 # import every readable doc in those folders, not just script-looking ones
    python3 collect_scripts.py --dry-run             # just list what would be included

Reads: .txt .md .docx .csv .json .rtf  (+ .pdf if `pip install pypdf` is available)
"""
import argparse
import json
import os
import re
import sys
import zipfile
from datetime import datetime
from pathlib import Path
from xml.etree import ElementTree

EXTS = {".txt", ".md", ".markdown", ".docx", ".csv", ".json", ".rtf", ".pdf"}
MAX_BYTES = 15 * 1024 * 1024
SKIP_DIRS = {"node_modules", ".git", "Library", "AppData", "$RECYCLE.BIN", ".Trash", "venv", ".venv", "__pycache__"}

# A file is included if its NAME or its TEXT looks like a script/objection doc.
NAME_HINTS = re.compile(
    r"script|objection|rebuttal|dialog|expired|fsbo|for sale by owner|cold ?call|prospect|"
    r"circle|door ?knock|listing ?presentation|buyer ?consult|seller|lead|pre.?foreclos|probate|"
    r"absentee|follow.?up|voicemail|isa|call ?guide|talk ?track|power ?hour|batch",
    re.I,
)
TEXT_HINTS = re.compile(
    r"objection|rebuttal|\bresponse\s*:|\bseller\s*:|\bhomeowner\s*:|i'?m not interested|"
    r"already have an agent|commission|expired listing|for sale by owner|appointment",
    re.I,
)


def default_roots():
    home = Path.home()
    cands = [
        home / "Documents", home / "Desktop", home / "Downloads",
        home / "OneDrive", home / "OneDrive - Personal", home / "Dropbox", home / "Google Drive",
        home / "Library" / "Mobile Documents" / "com~apple~CloudDocs",  # iCloud Drive on Mac
    ]
    cands += list(home.glob("OneDrive*"))
    seen, out = set(), []
    for c in cands:
        if c.exists() and c.resolve() not in seen:
            seen.add(c.resolve())
            out.append(c)
    return out


def read_docx(path):
    ns = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
    with zipfile.ZipFile(path) as z:
        xml = z.read("word/document.xml")
    root = ElementTree.fromstring(xml)
    paras = []
    for p in root.iter(ns + "p"):
        texts = [t.text or "" for t in p.iter(ns + "t")]
        paras.append("".join(texts))
    return "\n".join(paras)


def read_rtf(path):
    raw = path.read_text(errors="ignore")
    raw = re.sub(r"\\par[d]?", "\n", raw)
    raw = re.sub(r"\\'[0-9a-f]{2}", "", raw)
    raw = re.sub(r"\\[a-z]+-?\d* ?", "", raw)
    return re.sub(r"[{}]", "", raw)


def read_pdf(path):
    try:
        from pypdf import PdfReader  # optional dependency
    except ImportError:
        return None
    reader = PdfReader(str(path))
    return "\n".join((page.extract_text() or "") for page in reader.pages)


def read_any(path):
    ext = path.suffix.lower()
    if ext == ".docx":
        return read_docx(path)
    if ext == ".rtf":
        return read_rtf(path)
    if ext == ".pdf":
        return read_pdf(path)
    return path.read_text(encoding="utf-8", errors="ignore")


def walk(root):
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames if d not in SKIP_DIRS and not d.startswith(".")]
        for f in filenames:
            p = Path(dirpath) / f
            if p.suffix.lower() in EXTS and not f.startswith("~$"):
                yield p


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("folders", nargs="*", help="folders to scan (default: Documents, Desktop, Downloads, cloud drives)")
    ap.add_argument("--all", action="store_true", help="include every readable document, not just script-like ones")
    ap.add_argument("--dry-run", action="store_true", help="list matching files without writing output")
    ap.add_argument("-o", "--output", default="my-scripts.json", help="output file (default: my-scripts.json)")
    args = ap.parse_args()

    roots = [Path(os.path.expanduser(f)) for f in args.folders] or default_roots()
    if not roots:
        print("No folders found to scan. Pass one, e.g.: python3 collect_scripts.py ~/Documents")
        return 1
    print("Scanning:\n  " + "\n  ".join(str(r) for r in roots))

    docs, skipped_pdf = [], 0
    for root in roots:
        for path in walk(root):
            try:
                if path.stat().st_size > MAX_BYTES:
                    continue
                name_hit = bool(NAME_HINTS.search(path.name))
                if not (args.all or name_hit or path.suffix.lower() in {".txt", ".md", ".docx", ".rtf", ".pdf"}):
                    continue
                text = read_any(path)
                if text is None:
                    skipped_pdf += 1
                    continue
                text = text.strip()
                if not text:
                    continue
                if not args.all and not name_hit and len(TEXT_HINTS.findall(text[:200000])) < 2:
                    continue
                docs.append({"name": path.name, "path": str(path), "text": text})
                print(f"  + {path}")
            except Exception as e:  # unreadable/corrupt file — keep going
                print(f"  ! skipped {path}: {e}", file=sys.stderr)

    print(f"\nFound {len(docs)} script/objection document(s).")
    if skipped_pdf:
        print(f"Skipped {skipped_pdf} PDF(s) — run `pip install pypdf` and re-run to include them.")
    if args.dry_run or not docs:
        return 0

    out = {"type": "call-coach-import", "created": datetime.now().isoformat(timespec="seconds"), "documents": docs}
    Path(args.output).write_text(json.dumps(out, indent=1, ensure_ascii=False), encoding="utf-8")
    print(f"Wrote {Path(args.output).resolve()}")
    print("Next: open Call Coach -> 📚 Library -> Choose files… -> pick this file.")
    print("(AirDrop / email / iCloud it to your iPad if you call from there.)")
    return 0


if __name__ == "__main__":
    sys.exit(main())

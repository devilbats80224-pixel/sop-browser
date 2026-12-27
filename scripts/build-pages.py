"""Build a static discovery UI. The explicit allowlist excludes all document data."""
from hashlib import sha256
from pathlib import Path
import argparse
import json
import os
import re
import subprocess
import runpy

ROOT = Path(__file__).resolve().parent.parent
ASSETS = ("index.html", "style.css", "app.js", "local-reader.js")
PDF_ASSETS = ("mobile-pdf.mjs", "pdf.min.mjs", "pdf.worker.min.mjs", "pdfjs-LICENSE.txt")
CSP = "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'none'; worker-src 'self'; frame-src 'self' blob:; img-src 'self' data: blob:; form-action 'none'; base-uri 'none'; object-src 'none'"

def build(dst, commit):
    if dst.is_symlink() or (dst.exists() and (not dst.is_dir() or any(dst.iterdir()))):
        raise ValueError("Pages build requires a clean new output directory")
    if not re.fullmatch("[0-9a-f]{40}",commit):
        raise ValueError("Invalid checked-out commit")
    dst.mkdir(parents=True,exist_ok=True)
    contents={}
    for name in ASSETS + PDF_ASSETS:
        path=ROOT/"web"/name
        if not path.is_file() or path.is_symlink():
            raise ValueError("Missing verified static UI asset: "+name)
        data=path.read_bytes()
        if name=="index.html":
            html=data.decode()
            assert html.count('<html lang="zh-Hant-TW">')==1 and html.count("<head>")==1
            html=html.replace('<html lang="zh-Hant-TW">','<html lang="zh-Hant-TW" data-static-pages="true">')
            html=html.replace("<head>",f'<head><meta http-equiv="Content-Security-Policy" content="{CSP}">')
            for asset in ASSETS[1:]:
                old='"/'+asset+'"'
                assert html.count(old)==1
                html=html.replace(old,'"./'+asset+'"')
            assert html.count('href="/"')==1
            html=html.replace('href="/"','href="./"').replace('目前顯示內建試點資料夾。','請選擇本機資料夾；這個網頁不會上傳文件。')
            data=html.encode()
        contents[name]=sha256(data).hexdigest()
        (dst/name).write_bytes(data)
    guides=runpy.run_path(str(ROOT/"scripts/illustrated-sop.py"))["guide_assets"](ROOT/"illustrated-sop",dict(contents))
    for name,data in guides.items():
        target=dst/name
        target.parent.mkdir(parents=True,exist_ok=True)
        target.write_bytes(data)
        contents[name]=sha256(data).hexdigest()
    (dst/".nojekyll").touch(exist_ok=False)
    (dst/"build.json").write_text(json.dumps({"commit":commit,"sha256":contents},indent=2)+"\n",encoding="utf-8")

if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("output",type=Path)
    p.add_argument("--commit")
    a=p.parse_args()
    commit=a.commit or subprocess.check_output(["git","rev-parse","HEAD"],cwd=ROOT,text=True).strip()
    build(a.output,commit)

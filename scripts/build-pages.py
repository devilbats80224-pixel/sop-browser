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
OFFICE_MANIFEST=ROOT/"web/office-runtime/vendor-manifest.json"
OFFICE_VENDOR=json.loads(OFFICE_MANIFEST.read_text())["files"]
OFFICE_ASSETS=("office-runtime/engine.html","office-runtime/engine.mjs","office-runtime/engine.css","office-runtime/sw.js","office-runtime/book-reader.mjs","office-runtime/iwork-reader-worker.mjs","office-runtime/iwork-source.mjs","office-runtime/verified-iwork-source.mjs","office-runtime/logical-grid.mjs","office-runtime/vendor-manifest.json",*OFFICE_VENDOR)
DIGEST_MANIFEST=ROOT/"web/local-digest-runtime/vendor-manifest.json"
DIGEST_VENDOR=json.loads(DIGEST_MANIFEST.read_text())["files"]
INFLATE_MANIFEST=ROOT/"web/local-inflate-runtime/vendor-manifest.json"
INFLATE_VENDOR=json.loads(INFLATE_MANIFEST.read_text())["files"]
DIGEST_ASSETS=("local-zip.mjs","local-digest.mjs","local-digest-runtime/vendor-manifest.json","local-inflate-runtime/vendor-manifest.json",*DIGEST_VENDOR,*INFLATE_VENDOR)
PDF_ASSETS = ("mobile-pdf.mjs", "local-pdf-range.mjs", "pdf.min.mjs", "pdf.worker.min.mjs", "pdfjs-LICENSE.txt")
ICON_ASSETS = {'icon-180.png': '19532d350dda36118a93b967e8a2b6aa347867cdebd3e745741c6e760b1e3837', 'icon-192.png': '510865af57a66a6e543a1cdf3b11c563dfdf5434ef284d41d6c9eef67c396acc', 'icon-512.png': '24c44c22d08366e4d5025f189a6f43d9baba9725682f52b9dbe4a1ae169a1fd4', 'manifest.webmanifest': '539019ad73b5254884e18e1925c2551bb01b8357b8521e466aef2a2e05f52c1e'}
ICON_META = '<meta name="apple-mobile-web-app-title" content="SOP 檔案庫"><link rel="apple-touch-icon" sizes="180x180" href="./icon-180.png"><link rel="icon" type="image/png" sizes="192x192" href="./icon-192.png"><link rel="manifest" href="./manifest.webmanifest">'
CSP = "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'none'; worker-src 'self'; frame-src 'self' blob:; img-src 'self' data: blob:; form-action 'none'; base-uri 'none'; object-src 'none'"

def render_static_index(data):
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
    return html.encode()

def build(dst, commit):
    if dst.is_symlink() or (dst.exists() and (not dst.is_dir() or any(dst.iterdir()))):
        raise ValueError("Pages build requires a clean new output directory")
    if not re.fullmatch("[0-9a-f]{40}",commit):
        raise ValueError("Invalid checked-out commit")
    dst.mkdir(parents=True,exist_ok=True)
    contents={}
    for name in ASSETS + PDF_ASSETS + OFFICE_ASSETS + DIGEST_ASSETS:
        path=ROOT/"web"/name
        if not path.is_file() or path.is_symlink():
            raise ValueError("Missing verified static UI asset: "+name)
        data=path.read_bytes()
        if name=="index.html":
            data=render_static_index(data)
        contents[name]=sha256(data).hexdigest()
        if name in OFFICE_VENDOR and contents[name]!=OFFICE_VENDOR[name]: raise ValueError("Changed Office vendor asset: "+name)
        if name in (DIGEST_VENDOR|INFLATE_VENDOR) and contents[name]!=(DIGEST_VENDOR|INFLATE_VENDOR)[name]: raise ValueError("Changed source integrity vendor asset: "+name)
        (dst/name).parent.mkdir(parents=True,exist_ok=True)
        (dst/name).write_bytes(data)
    guides=runpy.run_path(str(ROOT/"scripts/illustrated-sop.py"))["guide_assets"](ROOT/"illustrated-sop",dict(contents))
    for name,data in guides.items():
        target=dst/name
        target.parent.mkdir(parents=True,exist_ok=True)
        target.write_bytes(data)
        contents[name]=sha256(data).hexdigest()
    # The guide retains independently pinned historical capture evidence.
    # Current app bytes and launch metadata are verified independently.
    index=(dst/"index.html").read_text(encoding="utf-8")
    assert index.count(CSP)==1 and index.count("</head>")==1
    data=index.replace(CSP,CSP+"; manifest-src 'self'",1).replace("</head>",ICON_META+"</head>",1).encode()
    (dst/"index.html").write_bytes(data)
    contents["index.html"]=sha256(data).hexdigest()
    for name,digest in ICON_ASSETS.items():
        path=ROOT/"web"/name
        if not path.is_file() or path.is_symlink():raise ValueError("Missing exact icon asset: "+name)
        data=path.read_bytes()
        if sha256(data).hexdigest()!=digest:raise ValueError("Changed icon asset: "+name)
        (dst/name).write_bytes(data);contents[name]=digest
    (dst/".nojekyll").touch(exist_ok=False)
    (dst/"build.json").write_text(json.dumps({"commit":commit,"sha256":contents},indent=2)+"\n",encoding="utf-8")

if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("output",type=Path)
    p.add_argument("--commit")
    a=p.parse_args()
    commit=a.commit or subprocess.check_output(["git","rev-parse","HEAD"],cwd=ROOT,text=True).strip()
    build(a.output,commit)

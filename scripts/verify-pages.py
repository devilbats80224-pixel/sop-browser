"""Validate same artifact integrity and the exact code-only output set."""
from hashlib import sha256
from pathlib import Path
import argparse
import json
import runpy

STATIC={"index.html","style.css","app.js","local-reader.js"}
BUILD=runpy.run_path(str(Path(__file__).with_name("build-pages.py")))
ICONS=set(BUILD["ICON_ASSETS"])

GUIDE=set(runpy.run_path(str(Path(__file__).with_name("illustrated-sop.py")))["GUIDE"])
ALLOWED=GUIDE|STATIC|ICONS|{"mobile-pdf.mjs","pdf.min.mjs","pdf.worker.min.mjs","pdfjs-LICENSE.txt"}

def verify(root, commit=None):
    items=list(root.rglob("*"))
    files={p.relative_to(root).as_posix() for p in items if p.is_file()}
    assert files==ALLOWED|{".nojekyll","build.json"}, ("unexpected Pages files", files^(ALLOWED|{".nojekyll","build.json"}))
    assert all(not p.is_symlink() and (p.is_file() or p.relative_to(root).as_posix() in {"sop","sop/images"}) for p in items)
    m=json.loads((root/"build.json").read_text())
    if commit: assert m["commit"]==commit
    assert set(m["sha256"])==ALLOWED
    for name in ALLOWED:
        assert sha256((root/name).read_bytes()).hexdigest()==m["sha256"][name], ("asset bytes changed",name)
    text=(root/"index.html").read_text(encoding="utf-8")
    assert 'data-static-pages="true"' in text and "connect-src 'none'" in text
    for name in STATIC-{"index.html"}: assert '"./'+name+'"' in text
    meta=BUILD["ICON_META"];policy=BUILD["CSP"]+"; manifest-src 'self'"
    assert text.count(meta)==1 and text.count(policy)==1
    visible=text.replace(meta,"",1).replace(policy,BUILD["CSP"],1)
    receipt=json.loads((Path(__file__).resolve().parents[1]/"illustrated-sop/capture.json").read_text())
    assert sha256(visible.encode()).hexdigest()==receipt["currentGuide"]["candidateAppSha256"]["index.html"], "icon-only head change must reproduce exact captured app"
    for name,digest in BUILD["ICON_ASSETS"].items(): assert m["sha256"][name]==digest
    manifest=json.loads((root/"manifest.webmanifest").read_text())
    assert (manifest["id"],manifest["start_url"],manifest["scope"],manifest["display"])==("./","./","./","browser")
    assert [i["src"] for i in manifest["icons"]]==["./icon-192.png","./icon-512.png"]
    print("Verified code-only Pages asset manifest",m["commit"])

if __name__=="__main__":
    p=argparse.ArgumentParser();p.add_argument("directory",type=Path);p.add_argument("--commit")
    a=p.parse_args();verify(a.directory,a.commit)

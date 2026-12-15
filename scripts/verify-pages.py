"""Validate same artifact integrity and the exact code-only output set."""
from hashlib import sha256
from pathlib import Path
import argparse
import json

STATIC={"index.html","style.css","app.js","local-reader.js"}

ALLOWED=STATIC|{"mobile-pdf.mjs","pdf.min.mjs","pdf.worker.min.mjs","pdfjs-LICENSE.txt"}

def verify(root, commit=None):
    files={p.name for p in root.iterdir()}
    assert files==ALLOWED|{".nojekyll","build.json"}, ("unexpected Pages files", files^(ALLOWED|{".nojekyll","build.json"}))
    assert all(p.is_file() and not p.is_symlink() for p in root.iterdir())
    m=json.loads((root/"build.json").read_text())
    if commit: assert m["commit"]==commit
    assert set(m["sha256"])==ALLOWED
    for name in ALLOWED:
        assert sha256((root/name).read_bytes()).hexdigest()==m["sha256"][name], ("asset bytes changed",name)
    text=(root/"index.html").read_text(encoding="utf-8")
    assert 'data-static-pages="true"' in text and "connect-src 'none'" in text
    for name in STATIC-{"index.html"}: assert '"./'+name+'"' in text
    print("Verified code-only Pages asset manifest",m["commit"])

if __name__=="__main__":
    p=argparse.ArgumentParser();p.add_argument("directory",type=Path);p.add_argument("--commit")
    a=p.parse_args();verify(a.directory,a.commit)

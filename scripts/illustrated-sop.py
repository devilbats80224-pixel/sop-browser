"""Exact synthetic illustrated guide bytes; no private files in Pages artifact."""
from hashlib import sha256
import json,struct,re
NAMES = ('01-select-desktop.png', '02-search-desktop.png', '03-preview-desktop.png', '04-favorite-desktop.png', '04-folder-support-desktop.png', '01-select-mobile.png', '01-fallback-mobile.png', '02-search-mobile.png', '03-preview-mobile.png', '04-favorite-mobile.png', '04-folder-support-mobile.png')
GUIDE = ("sop/index.html","sop/style.css",*("sop/images/"+n for n in NAMES))
def guide_assets(source, app_hashes):
    expected={"index.html","style.css","capture.json",*("images/"+n for n in NAMES)}
    items=list(source.rglob("*"))
    if source.is_symlink() or any(p.is_symlink() or (not p.is_file() and not p.is_dir()) for p in items):
        raise ValueError("Unexpected guide entry")
    if {p.relative_to(source).as_posix() for p in items if p.is_file()}!=expected:
        raise ValueError("Missing or unexpected illustrated guide assets")
    receipt=json.loads((source/"capture.json").read_text())
    if receipt.get("schema")!="sop-browser-dual-synthetic-screenshots-v1" or receipt.get("syntheticOnly") is not True or receipt.get("physicalPhone") is not False or receipt.get("externalRequests")!=0 or receipt["source"]["sha256"]!=app_hashes:
        raise ValueError("Illustrated guide source/capture mismatch")
    replacement=receipt.get("replacement") or {}
    if replacement.get("schema")!="sop-browser-dual-synthetic-screenshots-v1" or replacement.get("syntheticOnly") is not True or replacement.get("physicalPhone") is not False or replacement.get("externalRequests")!=0 or {k:v for k,v in replacement.get("source",{}).get("sha256",{}).items() if not k.startswith("sop/")}!=app_hashes or len(replacement.get("responsive",[]))!=9 or len(replacement.get("captures",[]))!=1 or replacement["captures"][0].get("name")!="03-preview-desktop.png":
        raise ValueError("Exact unobstructed desktop correction receipt missing")
    original={q["name"]:q for q in receipt["originalCaptures"]}
    if set(original)!=set(NAMES) or any(q!=original[q["name"]] for q in receipt["captures"] if q["name"]!="03-preview-desktop.png") or next(q for q in receipt["captures"] if q["name"]=="03-preview-desktop.png")!=replacement["captures"][0]:
        raise ValueError("Correction changed unrelated screenshot receipt")
    captures={q["name"]:q for q in receipt["captures"]}
    if len(receipt["captures"])!=len(NAMES) or set(captures)!=set(NAMES):
        raise ValueError("Illustrated screenshot receipt mismatch")
    html=(source/"index.html").read_text()
    if 'data-guide-state="verified-synthetic-screenshots"' not in html or sorted(re.findall(r'<img[^>]+src="images/([^"]+)"',html))!=sorted(NAMES):
        raise ValueError("Illustrated guide is incomplete")
    if html.count('class="focus ' )!=5 or html.count('<figcaption>手機操作：')!=6 or 'iPhone 操作' in html:
        raise ValueError('Readable desktop crop and mobile heading required')
    result={}
    for name in GUIDE:
        data=(source/name[4:]).read_bytes()
        if name.endswith(".png"):
            q=captures[name.split("/")[-1]]
            dimensions=(390,664) if "-mobile.png" in name else (1280,840)
            if len(data)!=q["bytes"] or sha256(data).hexdigest()!=q["sha256"] or data[:8]!=b"\x89PNG\r\n\x1a\n" or struct.unpack(">II",data[16:24])!=dimensions or q["dimensions"]!=list(dimensions):
                raise ValueError("Illustrated screenshot bytes mismatch: "+name)
        result[name]=data
    return result

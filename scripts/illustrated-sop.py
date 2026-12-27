"""Exact synthetic illustrated guide bytes; no private files in Pages artifact."""
from hashlib import sha256
import json,struct,re
NAMES = ('01-select-desktop.png', '02-search-desktop.png', '03-preview-desktop.png', '04-favorite-desktop.png', '04-folder-support-desktop.png', '01-select-mobile.png', '01-fallback-mobile.png', '02-search-mobile.png', '03-preview-mobile.png', '04-favorite-mobile.png', '04-folder-support-mobile.png')
WORKFLOW_CAPTURE_NAMES = ('desktop-01-translate.png', 'desktop-02-result.png', 'desktop-03-workspace.png', 'desktop-04-file.png', 'desktop-05-full-preview.png', 'desktop-06-return.png', 'desktop-07-restored.png', 'webkit-01-translate.png', 'webkit-02-result.png', 'webkit-03-workspace.png', 'webkit-04-file.png', 'webkit-05-full-preview.png', 'webkit-06-return.png', 'webkit-07-restored.png')
WORKFLOW_NAMES = tuple(n for n in WORKFLOW_CAPTURE_NAMES if n not in ('desktop-02-result.png', 'webkit-02-result.png'))
ALL_NAMES = NAMES + WORKFLOW_NAMES
GUIDE = ("sop/index.html","sop/style.css",*("sop/images/"+n for n in ALL_NAMES))
def guide_assets(source, app_hashes):
    expected={"index.html","style.css","capture.json",*("images/"+n for n in ALL_NAMES)}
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
    workflow=receipt.get("completeWorkflow") or {}
    if workflow.get("schema")!="sop-complete-workflow-hosted-v1" or workflow.get("producerCommit")!="74ee4325323c4c3ba08ad2e64ed08b153527f3a3" or workflow.get("artifactSHA")!="b749bcbe3965d43688ef6036d0cde79efa8212121c8efeb58683f7ee95711b8f" or workflow.get("peerCommit")!="58e5d4a32ffdad385015d7143e3fc9f6ec4f54c1" or workflow.get("sourceSha256")!=app_hashes:
        raise ValueError("Exact hosted complete workflow receipt missing")
    devices=workflow.get("devices",[])
    if len(devices)!=2 or any(q.get("schema")!="sop-actual-complete-workflow-v1" or q.get("syntheticOnly") is not True or q.get("physicalPhone") is not False or q.get("fullWorkspace") is not True or q.get("outward")!=0 or q.get("originalPage")!=2 or q.get("returnedPage")!=2 or len(q.get("evidence",[]))!=7 for q in devices):
        raise ValueError("Actual complete workflow device evidence mismatch")
    extra={q["file"]:q for d in devices for q in d["evidence"]}
    if set(extra)!=set(WORKFLOW_CAPTURE_NAMES): raise ValueError("Workflow screenshot receipt mismatch")
    captures.update(extra)
    correction=receipt.get("visualCorrection")
    if not isinstance(correction,dict) or sha256(json.dumps(correction,ensure_ascii=False,sort_keys=True,separators=(',',':')).encode()).hexdigest()!="c56b4762495126b918db91b9e58555e698c85103a2e0be585aaaade5ca004978" or correction["sourceSha256"]!=app_hashes:
        raise ValueError("Exact actual visual correction receipt mismatch")
    revised={q.get("file",q.get("name")):q for device in correction["receipts"] for q in device.get("evidence",device.get("captures",[]))}
    if len(revised)!=14 or not set(revised)<=set(ALL_NAMES):
        raise ValueError("Actual visual correction scope mismatch")
    captures.update(revised)
    current=receipt.get("publicTemplate")
    if not isinstance(current,dict) or sha256(json.dumps(current,ensure_ascii=False,sort_keys=True,separators=(',',':')).encode()).hexdigest()!="8feed90bd0fa7559b64c31f6712f45afc013b3680e1698a204f6d317e08bef06" or current.get("sourceSha256")!=app_hashes:
        raise ValueError("Exact public publisher guide receipt mismatch")
    devices=current.get("devices",[])
    if len(devices)!=2 or any(q.get("schema")!="sop-actual-public-publisher-guide-v1" or q.get("sourceSHA")!=current["publicOriginal"]["sourceSHA"] or q.get("sourceBytes")!=2892117 or q.get("originalPage")!=1 or q.get("returnedPage")!=1 or q.get("workspacePagesObserved")!=8 or q.get("completeTranslationClaim") is not False or q.get("actualSelectedPageChangedPixels") is not True or q.get("outward")!=0 or q.get("physicalPhone") is not False for q in devices):
        raise ValueError("Actual public source and returned page evidence mismatch")
    active={q["file"]:q for d in devices for q in d["evidence"]}
    if set(active)!=set(ALL_NAMES) or sum(len(d["evidence"]) for d in devices)!=len(ALL_NAMES):
        raise ValueError("Public guide screenshot scope mismatch")
    captures=active
    html=(source/"index.html").read_text()
    if 'data-guide-state="verified-public-publisher-screenshots"' not in html or sorted(re.findall(r'<img[^>]+src="images/([^"]+)"',html))!=sorted(ALL_NAMES):
        raise ValueError("Illustrated guide is incomplete")
    if html.count('class="operation-context')!=23 or html.count('<figcaption>手機操作：')!=12 or 'iPhone 操作' in html or re.search(r'<a[^>]+href="images/',html) or html.count('data-mark=')!=5 or html.count('class="operation-pair"')!=11 or html.count('class="single-mobile"')!=1:
        raise ValueError('Readable desktop crop and mobile heading required')
    workflow_start=html.index('data-guide-section="workflow"'); appendix=html.index('data-guide-section="appendix"')
    if not workflow_start<html.index('id="01-select"')<html.index('id="04-translation"')<html.index('id="05-workspace"')<appendix<html.index('id="04-remember"'):
        raise ValueError("Complete workflow must precede function detail")
    result={}
    for name in GUIDE:
        data=(source/name[4:]).read_bytes()
        if name.endswith(".png"):
            q=captures[name.split("/")[-1]]
            dimensions=(390,664) if "-mobile.png" in name or name.split("/")[-1].startswith("webkit-") else (1250,650) if name.split("/")[-1].startswith("desktop-") else (1280,840)
            if len(data)!=q["bytes"] or sha256(data).hexdigest()!=q["sha256"] or data[:8]!=b"\x89PNG\r\n\x1a\n" or struct.unpack(">II",data[16:24])!=dimensions or q["dimensions"]!=list(dimensions):
                raise ValueError("Illustrated screenshot bytes mismatch: "+name)
        result[name]=data
    return result

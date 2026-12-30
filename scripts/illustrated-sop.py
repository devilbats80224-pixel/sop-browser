"""Exact synthetic illustrated guide bytes; no private files in Pages artifact."""
from hashlib import sha256
import json,struct,re
NAMES = ('01-select-desktop.png', '02-search-desktop.png', '03-preview-desktop.png', '04-favorite-desktop.png', '04-folder-support-desktop.png', '01-select-mobile.png', '01-fallback-mobile.png', '02-search-mobile.png', '03-preview-mobile.png', '04-favorite-mobile.png', '04-folder-support-mobile.png')
WORKFLOW_CAPTURE_NAMES = ('desktop-01-translate.png', 'desktop-02-result.png', 'desktop-03-workspace.png', 'desktop-04-file.png', 'desktop-05-full-preview.png', 'desktop-06-return.png', 'desktop-07-restored.png', 'webkit-01-translate.png', 'webkit-02-result.png', 'webkit-03-workspace.png', 'webkit-04-file.png', 'webkit-05-full-preview.png', 'webkit-06-return.png', 'webkit-07-restored.png')
WORKFLOW_NAMES = tuple(n for n in WORKFLOW_CAPTURE_NAMES if n not in ('desktop-02-result.png', 'webkit-02-result.png'))
ALL_NAMES = NAMES + WORKFLOW_NAMES
LEGACY_ALL_NAMES = ALL_NAMES
GUIDE = ('sop/index.html', 'sop/style.css', 'sop/images/01-select-desktop.png', 'sop/images/01-select-mobile.png', 'sop/images/native-desktop-remember-reopen.png', 'sop/images/native-desktop-path-settings.png', 'sop/images/webkit-remember-name.png', 'sop/images/webkit-reselect-name.png', 'sop/images/native-desktop-tree-memory.png', 'sop/images/webkit-classified.png', 'sop/images/02-search-desktop.png', 'sop/images/02-search-mobile.png', 'sop/images/03-preview-desktop.png', 'sop/images/03-preview-mobile.png', 'sop/images/desktop-minimize.png', 'sop/images/webkit-minimize.png', 'sop/images/native-desktop-multiple-preview.png', 'sop/images/webkit-dock.png', 'sop/images/desktop-01-translate.png', 'sop/images/webkit-01-translate.png', 'sop/images/desktop-slider-original.png', 'sop/images/webkit-slider-original.png', 'sop/images/desktop-slider-split.png', 'sop/images/webkit-slider-split.png', 'sop/images/desktop-slider-chinese.png', 'sop/images/webkit-slider-chinese.png', 'sop/images/desktop-region-control.png', 'sop/images/webkit-region-control.png', 'sop/images/desktop-region-selection.png', 'sop/images/webkit-region-selection.png', 'sop/images/desktop-region-result.png', 'sop/images/webkit-region-result.png', 'sop/images/desktop-03-workspace.png', 'sop/images/webkit-03-workspace.png', 'sop/images/desktop-04-file.png', 'sop/images/webkit-04-file.png', 'sop/images/desktop-05-full-preview.png', 'sop/images/webkit-05-full-preview.png', 'sop/images/desktop-06-return.png', 'sop/images/webkit-06-return.png', 'sop/images/desktop-07-restored.png', 'sop/images/webkit-07-restored.png', 'sop/images/04-favorite-desktop.png', 'sop/images/04-favorite-mobile.png')
GUIDE += ('sop/images/sop-native-file.png',)
RETIRED_PATH=('native-desktop-path-settings.png','native-desktop-remember-reopen.png','02-search-desktop.png','02-search-mobile.png')
REAL_PATH_NAMES=tuple(('sop-real-path-entry-desktop.png', 'sop-real-path-saved-desktop.png', 'sop-real-path-reselect-desktop.png', 'sop-real-path-reselected-desktop.png', 'sop-real-search-desktop.png', 'sop-real-search-mobile.png'))
GUIDE=tuple(n for n in GUIDE if n.rsplit('/',1)[-1] not in RETIRED_PATH)+tuple('sop/images/'+n for n in REAL_PATH_NAMES)
DESKTOP_TOPIC_RETIRED=('01-select-desktop.png','native-desktop-tree-memory.png')
DESKTOP_TOPIC_NAMES=('topic-root-open.png','topic-root-native.png','topic-root-permission.png','topic-tree-loaded.png','topic-dropdown-open.png','topic-folder-filtered.png')
GUIDE=tuple(n for n in GUIDE if n.rsplit('/',1)[-1] not in DESKTOP_TOPIC_RETIRED)+tuple('sop/images/'+n for n in DESKTOP_TOPIC_NAMES)

LEGACY_NAMES=("legacy-office-desktop.png","legacy-office-mobile.png")
BOOK_NAMES=("local-epub-desktop.png","local-epub-mobile.png")
NUMBERS_NAMES=("local-numbers-desktop.png","local-numbers-mobile.png")
GUIDE=GUIDE+tuple("sop/images/"+n for n in LEGACY_NAMES+BOOK_NAMES+NUMBERS_NAMES)

def guide_assets(source, app_hashes):
    receipt=json.loads((source/"capture.json").read_text())
    current_guide=receipt.get("currentGuide")
    if not isinstance(current_guide,dict) or sha256(json.dumps(current_guide,ensure_ascii=False,sort_keys=True,separators=(",",":")).encode()).hexdigest()!='0ca8a858c07e40d8a83a216dddd5a7048d5c4996e40147aa048a8add73ffa852': raise ValueError("Historical exact guide capture evidence mismatch")
    historical_app={'index.html': 'cdd11a0b3319c4f286895e4abc8e2618055114c20e02db7ab3c0b6b98b25e100', 'style.css': 'e102c8d7edea27f689d7e864bf4e33be63c253186956eb9b7b5991737c612173', 'app.js': '8279d9faab3e10c2fb9de04eb2bfa7f39d3f8004333600339a98b435e612a93f', 'local-reader.js': 'dca46b5bbfc2dbfb8a1c34fd04d32ab60bf94e2cc3fa4d855d474bc2f29774b9', 'mobile-pdf.mjs': '19543dac23ea76e8eb8b738c9e5728d0ae4b1d40dd815626f0393e520336461f', 'pdf.min.mjs': '246b088f414359637e6403753a1e815caa4bd20e9c645be4b5ef4c89f405aafa', 'pdf.worker.min.mjs': '88b29a656ecf0b104c2ef1b620be099c523be2a57f27fbb8a42bdac6b8c9a4c0', 'pdfjs-LICENSE.txt': '0d542e0c8804e39aa7f37eb00da5a762149dc682d7829451287e11b938e94594'}
    update=receipt.get("folderUiUpdate")
    if not isinstance(update,dict) or sha256(json.dumps(update,ensure_ascii=False,sort_keys=True,separators=(",",":")).encode()).hexdigest()!="f74a7d9909cb57f0317800dbdc98062867a7302e777020eb7de43d38f37e7478": raise ValueError("Exact current folder guide evidence mismatch")
    replacements={q["file"]:q for q in update["active"]}
    expected_replacements={"01-select-desktop.png","01-select-mobile.png","native-desktop-path-settings.png","native-desktop-remember-reopen.png","webkit-remember-name.png","webkit-reselect-name.png"}
    if set(replacements)!=expected_replacements or len(update["active"])!=6 or update["pairs"]!=current_guide["pairs"]+1 or update["singleMobile"]!=current_guide["singleMobile"]-1: raise ValueError("Unexpected folder screenshot scope")
    active_names=tuple(q["file"] for q in current_guide["active"])+("native-desktop-path-settings.png","sop-native-file.png")
    expected={"index.html","style.css","capture.json","images/sop-native-folder.png",*("images/"+n for n in active_names),*("images/"+n for n in REAL_PATH_NAMES),*("images/"+n for n in DESKTOP_TOPIC_NAMES),"legacy-office-capture.json",*("images/"+n for n in LEGACY_NAMES),"book-preview-capture.json",*("images/"+n for n in BOOK_NAMES),"legacy-numbers-capture.json",*("images/"+n for n in NUMBERS_NAMES)}
    items=list(source.rglob("*"))
    if source.is_symlink() or any(p.is_symlink() or (not p.is_file() and not p.is_dir()) for p in items):
        raise ValueError("Unexpected guide entry")
    if {p.relative_to(source).as_posix() for p in items if p.is_file()}!=expected:
        raise ValueError("Missing or unexpected illustrated guide assets")
    receipt=json.loads((source/"capture.json").read_text())
    if receipt.get("schema")!="sop-browser-dual-synthetic-screenshots-v1" or receipt.get("syntheticOnly") is not True or receipt.get("physicalPhone") is not False or receipt.get("externalRequests")!=0 or receipt["source"]["sha256"]!=historical_app:
        raise ValueError("Illustrated guide source/capture mismatch")
    replacement=receipt.get("replacement") or {}
    if replacement.get("schema")!="sop-browser-dual-synthetic-screenshots-v1" or replacement.get("syntheticOnly") is not True or replacement.get("physicalPhone") is not False or replacement.get("externalRequests")!=0 or {k:v for k,v in replacement.get("source",{}).get("sha256",{}).items() if not k.startswith("sop/")}!=historical_app or len(replacement.get("responsive",[]))!=9 or len(replacement.get("captures",[]))!=1 or replacement["captures"][0].get("name")!="03-preview-desktop.png":
        raise ValueError("Exact unobstructed desktop correction receipt missing")
    original={q["name"]:q for q in receipt["originalCaptures"]}
    if set(original)!=set(NAMES) or any(q!=original[q["name"]] for q in receipt["captures"] if q["name"]!="03-preview-desktop.png") or next(q for q in receipt["captures"] if q["name"]=="03-preview-desktop.png")!=replacement["captures"][0]:
        raise ValueError("Correction changed unrelated screenshot receipt")
    captures={q["name"]:q for q in receipt["captures"]}
    if len(receipt["captures"])!=len(NAMES) or set(captures)!=set(NAMES):
        raise ValueError("Illustrated screenshot receipt mismatch")
    workflow=receipt.get("completeWorkflow") or {}
    if workflow.get("schema")!="sop-complete-workflow-hosted-v1" or workflow.get("producerCommit")!="74ee4325323c4c3ba08ad2e64ed08b153527f3a3" or workflow.get("artifactSHA")!="b749bcbe3965d43688ef6036d0cde79efa8212121c8efeb58683f7ee95711b8f" or workflow.get("peerCommit")!="58e5d4a32ffdad385015d7143e3fc9f6ec4f54c1" or workflow.get("sourceSha256")!=historical_app:
        raise ValueError("Exact hosted complete workflow receipt missing")
    devices=workflow.get("devices",[])
    if len(devices)!=2 or any(q.get("schema")!="sop-actual-complete-workflow-v1" or q.get("syntheticOnly") is not True or q.get("physicalPhone") is not False or q.get("fullWorkspace") is not True or q.get("outward")!=0 or q.get("originalPage")!=2 or q.get("returnedPage")!=2 or len(q.get("evidence",[]))!=7 for q in devices):
        raise ValueError("Actual complete workflow device evidence mismatch")
    extra={q["file"]:q for d in devices for q in d["evidence"]}
    if set(extra)!=set(WORKFLOW_CAPTURE_NAMES): raise ValueError("Workflow screenshot receipt mismatch")
    captures.update(extra)
    correction=receipt.get("visualCorrection")
    if not isinstance(correction,dict) or sha256(json.dumps(correction,ensure_ascii=False,sort_keys=True,separators=(',',':')).encode()).hexdigest()!="c56b4762495126b918db91b9e58555e698c85103a2e0be585aaaade5ca004978" or correction["sourceSha256"]!=historical_app:
        raise ValueError("Exact actual visual correction receipt mismatch")
    revised={q.get("file",q.get("name")):q for device in correction["receipts"] for q in device.get("evidence",device.get("captures",[]))}
    if len(revised)!=14 or not set(revised)<=set(ALL_NAMES):
        raise ValueError("Actual visual correction scope mismatch")
    captures.update(revised)
    current=receipt.get("publicTemplate")
    if not isinstance(current,dict) or sha256(json.dumps(current,ensure_ascii=False,sort_keys=True,separators=(',',':')).encode()).hexdigest()!="8feed90bd0fa7559b64c31f6712f45afc013b3680e1698a204f6d317e08bef06" or current.get("sourceSha256")!=historical_app:
        raise ValueError("Exact public publisher guide receipt mismatch")
    devices=current.get("devices",[])
    if len(devices)!=2 or any(q.get("schema")!="sop-actual-public-publisher-guide-v1" or q.get("sourceSHA")!=current["publicOriginal"]["sourceSHA"] or q.get("sourceBytes")!=2892117 or q.get("originalPage")!=1 or q.get("returnedPage")!=1 or q.get("workspacePagesObserved")!=8 or q.get("completeTranslationClaim") is not False or q.get("actualSelectedPageChangedPixels") is not True or q.get("outward")!=0 or q.get("physicalPhone") is not False for q in devices):
        raise ValueError("Actual public source and returned page evidence mismatch")
    active={q["file"]:q for d in devices for q in d["evidence"]}
    if set(active)!=set(ALL_NAMES) or sum(len(d["evidence"]) for d in devices)!=len(ALL_NAMES):
        raise ValueError("Public guide screenshot scope mismatch")
    current=current_guide
    current_captures={q["file"]:q for q in current["active"]}
    if len(current_captures)!=len(current["active"]) or not all(current["actualNativeChrome"][k] is True for k in ("sameFolderReopened","sameFolderReadPermission","closedReopenedTab","nativePickerOpenedRememberedFolder")): raise ValueError("Current actual library evidence mismatch")
    current_captures.update(replacements)
    # Retain the independently pinned historical six folder captures above.
    # Replace only the two now-obsolete iPhone manual-path illustrations with
    # the actual native WebKit logical-location interaction captured afterwards.
    mobile=receipt.get("mobileFilesLocationUpdate")
    if not isinstance(mobile,dict) or sha256(json.dumps(mobile,ensure_ascii=False,sort_keys=True,separators=(",",":")).encode()).hexdigest()!="4d84d7d34ea2edf3b7801cb73c1d1e6164f570d8a18c665944ca14d432b7e617":raise ValueError("Exact current Files app location evidence mismatch")
    mobile_replacements={q["file"]:q for q in mobile["active"]}
    if set(mobile_replacements)!={"webkit-remember-name.png","webkit-reselect-name.png"} or len(mobile["active"])!=2:raise ValueError("Unexpected mobile Files location screenshot scope")
    current_captures.update(mobile_replacements)
    confirmed=receipt.get("confirmedMobilePathUpdate")
    if not isinstance(confirmed,dict) or sha256(json.dumps(confirmed,ensure_ascii=False,sort_keys=True,separators=(",",":")).encode()).hexdigest()!="9b76c2fb2fb64c0045d0846a5b95e2770e34d7f74b047c87e9c66c8edf5942f4":raise ValueError("Exact confirmed-only mobile path capture evidence mismatch")
    confirmed_replacements={q["file"]:q for q in confirmed["active"]}
    if set(confirmed_replacements)!={"webkit-remember-name.png","webkit-reselect-name.png"} or len(confirmed["active"])!=2:raise ValueError("Unexpected confirmed-only screenshot scope")
    current_captures.update(confirmed_replacements)
    simplified=receipt.get("simplifiedLibraryUpdate")
    if not isinstance(simplified,dict) or sha256(json.dumps(simplified,ensure_ascii=False,sort_keys=True,separators=(",",":")).encode()).hexdigest()!="9bd39f45ac0737320e766ddb4afcc847b4c6c83d36dece38e1f0573875ec7854":raise ValueError("Exact simplified library screenshot evidence mismatch")
    simplified_replacements={q["file"]:q for q in simplified["active"]}
    if set(simplified_replacements)!=expected_replacements or len(simplified["active"])!=6:raise ValueError("Unexpected simplified library screenshot scope")
    current_captures.update(simplified_replacements)
    stepwise=receipt.get("stepwiseGuideUpdate")
    if not isinstance(stepwise,dict) or sha256(json.dumps(stepwise,ensure_ascii=False,sort_keys=True,separators=(",",":")).encode()).hexdigest()!="12f41955c5a6d9588dec51fcc15885f91a974c576a1d5012a232a67b55a6fb13":raise ValueError("Exact numbered guide/current native screenshot receipt mismatch")
    fresh=stepwise["currentLibrary"]
    fresh_replacements={q["file"]:q for q in fresh["captures"]}
    if set(fresh_replacements)!={"native-desktop-tree-memory.png","webkit-classified.png","02-search-desktop.png","02-search-mobile.png","04-favorite-desktop.png","04-favorite-mobile.png"} or fresh["sourceSHA"]!="bff1e8332c9d8b8d0adb7d3edeb743a56c362498d70a094d9d7c8c846f9b6b67" or fresh["physicalPhone"] or fresh["externalRequests"]!=0:raise ValueError("Unexpected current actual library evidence")
    current_captures.update(fresh_replacements)
    native=stepwise["nativePicker"]
    if not native["realNativeChooser"] or not native["isolatedHome"] or not native["noPrivateFiles"] or native["captures"][0]["file"]!="sop-native-folder.png":raise ValueError("Unexpected original native folder selector evidence")
    # Keep the genuine folder capture as historical source evidence, but do not
    # display or publish a second near-identical system picker demonstration.
    archived=next(q for q in native["captures"] if q["file"]=="sop-native-folder.png")
    archived_bytes=(source/"images/sop-native-folder.png").read_bytes()
    if len(archived_bytes)!=archived["bytes"] or sha256(archived_bytes).hexdigest()!=archived["sha256"] or list(struct.unpack(">II",archived_bytes[16:24]))!=archived["dimensions"]: raise ValueError("Archived exact folder picker evidence mismatch")
    file_picker=stepwise["nativeFilePicker"]
    if not file_picker["realNativeChooser"] or not file_picker["isolatedHome"] or not file_picker["noPrivateFiles"] or file_picker["fileSelected"] is not True or len(file_picker["captures"])!=1 or file_picker["captures"][0]["file"]!="sop-native-file.png":raise ValueError("Native real PDF picker confirmation missing")
    current_captures.update({q["file"]:q for q in file_picker["captures"]})
    peer=stepwise["peerWorkspace"]
    if peer["formalTrackedCommit"]!="7735b6bbf49f2532a873618bc376fa68ea3c55d2" or peer["formalShellSHA"]!="aae8f9d7c5420d098020b0b35a7fb2f2209bd061141bb126bbd3eff20f5804ac" or peer["exactFormalRuntimeClaim"] is not False or peer["standalone"] is not True or peer["sourceOriginalSHA"]!="4431086f75505db82509604209c2d959cff6cc6fc897aa3b67170e91cb85fc61" or {q["file"] for q in peer["active"]}!={"desktop-04-file.png","webkit-04-file.png","desktop-05-full-preview.png","webkit-05-full-preview.png"}:raise ValueError("Exact same-shell historical standalone guide proof mismatch")
    current_captures.update({q["file"]:q for q in peer["active"]})
    correction=receipt.get("realPathSearchCorrection")
    if not isinstance(correction,dict) or sha256(json.dumps(correction,ensure_ascii=False,sort_keys=True,separators=(",",":")).encode()).hexdigest()!="7b8d63de4514e84f9b2a02c67bea5671d1055fed4fd3f5476d06522c4356e30d":raise ValueError("Exact real saved path/search receipt mismatch")
    if correction.get("sourceSHA")!="bff1e8332c9d8b8d0adb7d3edeb743a56c362498d70a094d9d7c8c846f9b6b67" or correction.get("complete") is not True or correction.get("actualBrowserFileChooser") is not True or correction.get("sameRealFolderReselected") is not True or correction.get("fallbackManualReconfirmed") is not True or correction.get("copyButtonEnabled") is not True or correction.get("noPrivateFiles") is not True or correction.get("externalRequests")!=0:raise ValueError("Real selected public directory and saved path proof missing")
    if any(fresh["app"]["sha256"].get(k)!=v for k,v in correction["sourceApp"].items()):raise ValueError("Captured app differs from exact verified current app")
    if tuple(correction["retired"])!=RETIRED_PATH or {q["file"] for q in correction["captures"]}!=set(REAL_PATH_NAMES):raise ValueError("Unexpected path/search correction scope")
    # Historical pixels remain pinned and preserved, but misleading panels no
    # longer ship. Only the six corrected actual captures are newly active.
    for name in RETIRED_PATH:
        q=current_captures[name];raw=(source/"images"/name).read_bytes()
        if len(raw)!=q["bytes"] or sha256(raw).hexdigest()!=q["sha256"]:raise ValueError("Retired exact capture evidence changed: "+name)
    current_captures.update({q["file"]:q for q in correction["captures"]})
    active_names=tuple(n for n in active_names if n not in RETIRED_PATH)+REAL_PATH_NAMES
    topic=receipt.get("desktopTopicUpdate")
    if not isinstance(topic,dict) or sha256(json.dumps(topic,ensure_ascii=False,sort_keys=True,separators=(",",":")).encode()).hexdigest()!="4d20f2e6ce30a32b49fba72b5d029ed841eb836c659a66716c9b462e484ff780":raise ValueError("Exact native desktop topic receipt mismatch")
    if topic["formalShellSHA"]!="b03e80036aba339d84de48b5fb8928105415dd3229ff0812c8561043dbc3d6fd" or not all(topic[k] is True for k in ("realNative","isolatedHome","noPrivateFiles")) or tuple(topic["retired"])!=DESKTOP_TOPIC_RETIRED:raise ValueError("No genuine scoped current formal folder proof")
    new={q["file"]:q for q in topic["captures"]}
    if set(new)!=set(DESKTOP_TOPIC_NAMES) or new["topic-dropdown-open.png"]["options"]!=["全部資料夾","01-Guide","02-License"] or new["topic-folder-filtered.png"]["selected"]!="01-Guide" or new["topic-folder-filtered.png"]["visibleGuide"] is not True:raise ValueError("Actual expanded and selected folder result missing")
    for name in DESKTOP_TOPIC_RETIRED:
        q=current_captures[name];raw=(source/"images"/name).read_bytes()
        if len(raw)!=q["bytes"] or sha256(raw).hexdigest()!=q["sha256"]:raise ValueError("Retired exact desktop topic evidence changed: "+name)
    current_captures.update(new)
    active_names=tuple(n for n in active_names if n not in DESKTOP_TOPIC_RETIRED)+DESKTOP_TOPIC_NAMES
    legacy_raw=(source/"legacy-office-capture.json").read_bytes()
    if sha256(legacy_raw).hexdigest()!="6d2e67158d4fde3b0a30a3559e0abc5dbbf9da30df633b3fb612726eb9f5ac88": raise ValueError("Exact local Office guide receipt mismatch")
    legacy=json.loads(legacy_raw)
    if legacy["schema"]!="actual-browser-native-office-preview-guide-v1" or legacy["capturedActual"] is not True or legacy["physicalPhone"] is not False or legacy["publicFixtureCommit"]!="44218810613e9d1bced56e6184d812bc58083b33" or {q["file"] for q in legacy["records"]}!=set(LEGACY_NAMES) or any(q["fixtureSHA"]!="20ae63044d0f5edbbdd522cc710a4ef0333e9391cc33aafed875287b91452d4c" or q["actualCell"]!="42" or q["readOnly"] is not True or q["documentRequests"]!=0 for q in legacy["records"]): raise ValueError("Actual local Office guide proof missing")
    current_captures.update({q["file"]:q for q in legacy["records"]})
    active_names+=LEGACY_NAMES
    book_raw=(source/"book-preview-capture.json").read_bytes()
    if sha256(book_raw).hexdigest()!="a237fc3da8c2097beff7c7a312b5d147554676d18dfbf5e96e0412f0755113fb": raise ValueError("Exact local EPUB guide receipt mismatch")
    book=json.loads(book_raw)
    if book["schema"]!="actual-browser-local-epub-reading-guide-v1" or book["capturedActual"] is not True or book["physicalPhone"] is not False or book["publicFixtureCommit"]!="547ce4af36acac6006c4112351d575ead0a45595" or {q["file"] for q in book["records"]}!=set(BOOK_NAMES) or any(q["fixtureSHA"]!="a4cc54d0311911edab12911168ce9277d8a20d45f3445f93eac61d0e5fd88d2e" or q["actualChapter"]!=4 or q["actualTable"] is not True or q["documentRequests"]!=0 for q in book["records"]): raise ValueError("Actual local EPUB guide proof missing")
    current_captures.update({q["file"]:q for q in book["records"]})
    active_names+=BOOK_NAMES
    numbers_raw=(source/"legacy-numbers-capture.json").read_bytes()
    if sha256(numbers_raw).hexdigest()!="b37e4afe4cbd31ca5df42faebd0fa7cf3795abde1dadbe5bb7dfba0cba307498": raise ValueError("Exact legacy Numbers guide receipt mismatch")
    numbers=json.loads(numbers_raw)
    if numbers["schema"]!="actual-browser-legacy-numbers-reading-guide-v1" or numbers["capturedActual"] is not True or numbers["physicalPhone"] is not False or numbers["publicFixtureCommit"]!="547ce4af36acac6006c4112351d575ead0a45595" or {q["file"] for q in numbers["records"]}!=set(NUMBERS_NAMES) or any(q["fixtureSHA"]!="6fb57a2fc3cfc532713ac3e58d2b7e9de93342f7d84cf76599901281a26d56cc" or q["actualCellRow"]!="Food-226" or q["documentRequests"]!=0 for q in numbers["records"]): raise ValueError("Actual legacy Numbers guide proof missing")
    current_captures.update({q["file"]:q for q in numbers["records"]})
    active_names+=NUMBERS_NAMES
    html=(source/"index.html").read_text()
    if 'data-guide-state="verified-public-publisher-screenshots"' not in html or sorted(re.findall(r'<img[^>]+src="images/([^"]+)"',html))!=sorted(active_names): raise ValueError("Current illustrated guide incomplete")
    desktop=html.split('id="guide-desktop"',1)[1].split('id="guide-mobile"',1)[0]
    mobile=html.split('id="guide-mobile"',1)[1]
    if 'class="guide-mode-switch"' not in html or 'class="panel toc"' not in desktop or 'class="panel toc"' not in mobile or 'class="mobile"' in desktop or 'class="desktop"' in mobile or 'class="native-picker"' in mobile or re.search(r'<a[^>]+href="images/',html): raise ValueError("Independent guide mode proof mismatch")
    if desktop.count('class="topic-actions"')<8 or mobile.count('<figcaption>手機操作：')!=update["pairs"]+update["singleMobile"]+3: raise ValueError("Complete topic and mobile guide coverage required")
    ids=['01-select','02-search','03-preview','04-multiple','05-translation','06-region','07-workspace','04-remember']
    order=[html.index('id="'+i+'"') for i in ids]
    if order!=sorted(order): raise ValueError("Library-first workflow order required")
    result={}
    for name in ("sop/index.html","sop/style.css",*("sop/images/"+n for n in active_names)):
        data=(source/name[4:]).read_bytes()
        if name.endswith(".png"):
            q=current_captures[name.split("/")[-1]]
            if len(data)!=q["bytes"] or sha256(data).hexdigest()!=q["sha256"] or data[:8]!=b"\x89PNG\r\n\x1a\n" or list(struct.unpack(">II",data[16:24]))!=q["dimensions"]: raise ValueError("Current exact screenshot mismatch: "+name)
        result[name]=data
    return result

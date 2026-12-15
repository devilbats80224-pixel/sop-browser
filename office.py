"""Read-only lightweight OOXML previews. No macros, formulas or remote relationships execute."""
import re
from zipfile import ZipFile
from xml.etree import ElementTree as X

XML_LIMIT = 24 * 1024 * 1024
CELL_LIMIT = 32
ROW_LIMIT = 200

def xml(z, name):
    i = z.getinfo(name)
    if i.file_size > XML_LIMIT or i.flag_bits & 1: raise ValueError("XML 太大或已加密")
    data = z.read(i)
    if b"<!DOCTYPE" in data.upper() or b"<!ENTITY" in data.upper():
        raise ValueError("不接受含外部宣告的文件")
    return X.fromstring(data)

def text(n, sep=""):
    return sep.join(x.text or "" for x in n.iter() if x.tag.split("}")[-1] in {"t", "instrText"})

def number(s):
    m = re.search(r"(\d+)\.xml$", s)
    return int(m.group(1)) if m else 0

def word(z):
    root = xml(z, "word/document.xml")
    body = root.find("{*}body")
    if body is None: raise ValueError("找不到文件正文")
    blocks = []
    for n in list(body)[:300]:
        tag = n.tag.split("}")[-1]
        if tag == "p":
            content = text(n).strip()
            if content: blocks.append({"type":"p","text":content})
        if tag == "tbl":
            blocks.append({"type":"table","rows":[[text(c," ") for c in r.findall("{*}tc")[:CELL_LIMIT]]
                                                   for r in n.findall("{*}tr")[:ROW_LIMIT]]})
    return {"blocks":blocks,"limited":len(body)>300 or root.find(".//{*}drawing") is not None}

def slides(z):
    names = sorted((s for s in set(z.namelist()) if re.fullmatch(r"ppt/slides/slide\d+\.xml", s)), key=number)
    output = []
    for name in names[:80]:
        doc = xml(z, name)
        txt = []
        for para in doc.iter():
            if para.tag.split("}")[-1] == "p":
                t = text(para).strip()
                if t: txt.append(t[:3000])
                if len(txt) >= 80: break
        output.append({"number":number(name),"lines":txt})
    return {"slides":output,"limited":len(names)>80}

def col(ref):
    m=re.match(r"[A-Z]{1,3}",ref.upper())
    if not m: return 0
    value=0
    for ch in m[0]: value=value*26+ord(ch)-64
    return value-1

def sheets(z):
    names = sorted((s for s in set(z.namelist()) if re.fullmatch(r"xl/worksheets/sheet\d+\.xml",s)), key=number)
    book = xml(z, "xl/workbook.xml")
    tabs=book.findall(".//{*}sheet")
    rel={}
    if "xl/_rels/workbook.xml.rels" in z.namelist():
        for x in xml(z,"xl/_rels/workbook.xml.rels"):
            target=x.attrib.get("Target","")
            if x.attrib.get("TargetMode")!="External":
                if target.startswith("/xl/"): target=target[1:]
                elif target.startswith("worksheets/"): target="xl/"+target
                if target in names: rel[x.attrib.get("Id")]=target
    labels={}
    ordered=[]
    for t in tabs:
        rid=next((v for k,v in t.attrib.items() if k.endswith("}id")), None)
        if rid in rel:
            labels[rel[rid]]=t.attrib.get("name","")
            ordered.append(rel[rid])
    names=list(dict.fromkeys([*ordered,*names]))
    shared=[text(n) for n in xml(z,"xl/sharedStrings.xml")][:25000] if "xl/sharedStrings.xml" in z.namelist() else []
    out=[]
    for name in names[:20]:
        root=xml(z,name)
        cells=[]; trimmed=False
        for row in root.findall(".//{*}sheetData/{*}row")[:ROW_LIMIT]:
            line=[]
            for offset,c in enumerate(row.findall("{*}c")[:120]):
                j=col(c.attrib["r"]) if "r" in c.attrib else offset
                if j>=CELL_LIMIT:
                    trimmed=True
                    continue
                while len(line)<=j: line.append("")
                v=c.find("{*}v"); value=v.text or "" if v is not None else ""
                if c.attrib.get("t")=="s":
                    try: value=shared[int(value)] if int(value)>=0 else ""
                    except (ValueError, IndexError): value=""
                elif c.attrib.get("t")=="inlineStr": value=text(c)
                elif c.find("{*}f") is not None and not value: value="（未儲存計算結果）"
                line[j]=value[:3000]
            cells.append(line)
        if len(root.findall(".//{*}sheetData/{*}row"))>ROW_LIMIT: trimmed=True
        out.append({"name":labels.get(name) or ("工作表 "+str(number(name))),"rows":cells,"limited":trimmed})
    return {"sheets":out,"limited":len(names)>20 or any(t["limited"] for t in out)}

def preview(path, suffix=None):
    with ZipFile(path) as z:
        return {".docx":word,".pptx":slides,".xlsx":sheets}[suffix or path.suffix.lower()](z)

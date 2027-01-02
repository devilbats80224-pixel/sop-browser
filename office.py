"""Read-only lightweight OOXML previews. No macros, formulas or remote relationships execute."""
import re
from zipfile import ZipFile
from xml.etree import ElementTree as X

XML_LIMIT = 24 * 1024 * 1024
class Coverage:
    """Report genuine unreadable/unsupported content, never truncate visible text."""
    def __init__(self):
        self.flags = set()

    def done(self, **data):
        return {**data, "coverage":sorted(self.flags), "limited":bool(self.flags)}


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
    c = Coverage()
    if any(root.find(".//{*}"+name) is not None for name in ("drawing","pict","altChunk")):
        c.flags.add("word-graphics")
    blocks = []
    for n in list(body):
        tag = n.tag.split("}")[-1]
        if tag == "p":
            content = text(n)
            if content.strip():
                value = content
                runs = []
                for run in n.findall("{*}r"):
                    bold = run.find("{*}rPr/{*}b")
                    enabled = bold is not None and not any(k.split("}")[-1] == "val" and v.lower() in {"false","0","off"} for k,v in bold.attrib.items())
                    runs.append({"text":text(run),"bold":enabled})
                block = {"type":"p","text":value}
                if any(r["bold"] for r in runs) and "".join(r["text"] for r in runs) == value:
                    block["runs"] = runs
                blocks.append(block)
        if tag == "tbl":
            rows=n.findall("{*}tr")
            selected=[]
            for row in rows:
                cells=row.findall("{*}tc")
                selected.append([text(cell," ") for cell in cells])
            blocks.append({"type":"table","rows":selected})
    return c.done(blocks=blocks)

def slides(z):
    names = sorted((s for s in set(z.namelist()) if re.fullmatch(r"ppt/slides/slide\d+\.xml", s)), key=number)
    c=Coverage()
    output = []
    for name in names:
        doc = xml(z, name)
        if doc.find(".//{*}pic") is not None or doc.find(".//{*}graphicFrame") is not None:
            c.flags.add("slide-graphics")
        lines=[]
        for para in doc.iter():
            if para.tag.split("}")[-1] != "p": continue
            t=text(para)
            if not t.strip(): continue
            lines.append(t)
        output.append({"number":number(name),"lines":lines})
    return c.done(slides=output)

def col(ref):
    m=re.fullmatch(r"([A-Z]{1,3})([1-9][0-9]*)",ref)
    if not m: return None
    value=0
    for ch in m[1]: value=value*26+ord(ch)-64
    # Exact native XLSX grid, not a preview cap.
    row=m[2]
    if value>16384 or len(row)>7 or int(row)>1048576: return None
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
    coverage=Coverage()
    shared=[text(n) for n in xml(z,"xl/sharedStrings.xml")] if "xl/sharedStrings.xml" in z.namelist() else []
    out=[]
    for name in names:
        root=xml(z,name)
        cells=[]; sheet_flags=set()
        rows=root.findall(".//{*}sheetData/{*}row")
        for row in rows:
            line=[]; occupied=set()
            allcells=row.findall("{*}c")
            for offset,cell in enumerate(allcells):
                j=col(cell.attrib["r"]) if "r" in cell.attrib else offset
                if j is None or j>=16384 or j in occupied:
                    sheet_flags.add("invalid-cell")
                    continue
                occupied.add(j)
                while len(line)<=j: line.append("")
                v=cell.find("{*}v"); value=v.text or "" if v is not None else ""
                if cell.attrib.get("t")=="s":
                    try:
                        raw=value.strip()
                        if not re.fullmatch(r"\+?[0-9]+",raw): raise ValueError("invalid shared index")
                        value=shared[int(raw)]
                    except (ValueError, IndexError): value="";sheet_flags.add("shared-string")
                elif cell.attrib.get("t")=="inlineStr": value=text(cell)
                elif cell.find("{*}f") is not None and not value: value="（未儲存計算結果）"
                line[j]=value
            cells.append(line)
        coverage.flags.update(sheet_flags)
        out.append({"name":labels.get(name) or ("工作表 "+str(number(name))),"rows":cells,"limited":bool(sheet_flags),"coverage":sorted(sheet_flags)})
    return coverage.done(sheets=out)

def preview(path, suffix=None):
    with ZipFile(path) as z:
        return {".docx":word,".pptx":slides,".xlsx":sheets}[suffix or path.suffix.lower()](z)

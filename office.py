"""Read-only lightweight OOXML previews. No macros, formulas or remote relationships execute."""
import re
from zipfile import ZipFile
from xml.etree import ElementTree as X

XML_LIMIT = 24 * 1024 * 1024
CELL_LIMIT = 32
ROW_LIMIT = 240
SHEET_LIMIT = 24
SLIDE_LINE_LIMIT = 100
CHAR_LIMIT = 3000

class Coverage:
    """Bound output across an entire file, not just one worksheet."""
    def __init__(self):
        self.flags = set()
        self.items = 0
        self.characters = 0

    def reached(self):
        if self.items >= 16000 or self.characters >= 1000000:
            self.flags.add("document-budget")
            return True
        return False

    def value(self, s):
        if self.reached(): return ""
        self.items += 1
        limit = min(CHAR_LIMIT, 1000000-self.characters)
        if len(s) > limit:
            self.flags.add("document-budget" if limit < CHAR_LIMIT else "text-length")
        value = s[:limit]
        self.characters += len(value)
        return value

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
    if len(body)>300: c.flags.add("word-blocks")
    if any(root.find(".//{*}"+name) is not None for name in ("drawing","pict","altChunk")):
        c.flags.add("word-graphics")
    blocks = []
    for n in list(body)[:300]:
        if c.reached(): break
        tag = n.tag.split("}")[-1]
        if tag == "p":
            content = text(n).strip()
            if content:
                value = c.value(content)
                runs = []
                for run in n.findall("{*}r")[:100]:
                    bold = run.find("{*}rPr/{*}b")
                    enabled = bold is not None and not any(k.split("}")[-1] == "val" and v.lower() in {"false","0","off"} for k,v in bold.attrib.items())
                    runs.append({"text":text(run),"bold":enabled})
                block = {"type":"p","text":value}
                if any(r["bold"] for r in runs) and "".join(r["text"] for r in runs) == value:
                    block["runs"] = runs
                blocks.append(block)
        if tag == "tbl":
            rows=n.findall("{*}tr")
            if len(rows)>ROW_LIMIT: c.flags.add("table-rows")
            selected=[]
            for row in rows[:ROW_LIMIT]:
                if c.reached(): break
                cells=row.findall("{*}tc")
                if len(cells)>CELL_LIMIT: c.flags.add("table-columns")
                selected.append([c.value(text(cell," ")) for cell in cells[:CELL_LIMIT]])
            blocks.append({"type":"table","rows":selected})
    return c.done(blocks=blocks)

def slides(z):
    names = sorted((s for s in set(z.namelist()) if re.fullmatch(r"ppt/slides/slide\d+\.xml", s)), key=number)
    c=Coverage()
    if len(names)>80: c.flags.add("slide-count")
    output = []
    for name in names[:80]:
        if c.reached(): break
        doc = xml(z, name)
        if doc.find(".//{*}pic") is not None or doc.find(".//{*}graphicFrame") is not None:
            c.flags.add("slide-graphics")
        lines=[]
        for para in doc.iter():
            if para.tag.split("}")[-1] != "p": continue
            t=text(para).strip()
            if not t: continue
            if len(lines)>=SLIDE_LINE_LIMIT: c.flags.add("slide-lines");break
            if c.reached(): break
            lines.append(c.value(t))
        output.append({"number":number(name),"lines":lines})
    return c.done(slides=output)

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
    coverage=Coverage()
    if len(names)>SHEET_LIMIT: coverage.flags.add("sheet-count")
    shared=[text(n) for n in xml(z,"xl/sharedStrings.xml")][:25000] if "xl/sharedStrings.xml" in z.namelist() else []
    out=[]
    for name in names[:SHEET_LIMIT]:
        if coverage.reached(): break
        root=xml(z,name)
        cells=[]; sheet_flags=set()
        rows=root.findall(".//{*}sheetData/{*}row")
        if len(rows)>ROW_LIMIT: sheet_flags.add("sheet-rows")
        for row in rows[:ROW_LIMIT]:
            if coverage.reached(): break
            line=[]
            allcells=row.findall("{*}c")
            if len(allcells)>120: sheet_flags.add("sheet-columns")
            for offset,cell in enumerate(allcells[:120]):
                j=col(cell.attrib["r"]) if "r" in cell.attrib else offset
                if j>=CELL_LIMIT:
                    sheet_flags.add("sheet-columns")
                    continue
                while len(line)<=j: line.append("")
                v=cell.find("{*}v"); value=v.text or "" if v is not None else ""
                if cell.attrib.get("t")=="s":
                    try: value=shared[int(value)] if int(value)>=0 else ""
                    except (ValueError, IndexError): value="";sheet_flags.add("shared-string")
                elif cell.attrib.get("t")=="inlineStr": value=text(cell)
                elif cell.find("{*}f") is not None and not value: value="（未儲存計算結果）"
                if len(value)>CHAR_LIMIT: sheet_flags.add("text-length")
                line[j]=coverage.value(value)
            cells.append(line)
        coverage.flags.update(sheet_flags)
        out.append({"name":labels.get(name) or ("工作表 "+str(number(name))),"rows":cells,"limited":bool(sheet_flags),"coverage":sorted(sheet_flags)})
    return coverage.done(sheets=out)

def preview(path, suffix=None):
    with ZipFile(path) as z:
        return {".docx":word,".pptx":slides,".xlsx":sheets}[suffix or path.suffix.lower()](z)

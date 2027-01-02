"""Read-only lightweight OOXML previews. No macros, formulas or remote relationships execute."""
import re, struct, zlib
from zipfile import ZipFile, ZIP_STORED, ZIP_DEFLATED
from xml.etree import ElementTree as X

class Coverage:
    """Report genuine unreadable/unsupported content, never truncate visible text."""
    def __init__(self):
        self.flags = set()

    def done(self, **data):
        return {**data, "coverage":sorted(self.flags), "limited":bool(self.flags)}


class SafeTree(X.TreeBuilder):
    def doctype(self, name, pubid, system):
        # The XML parser reports actual DOCTYPE even for UTF-16 documents.
        # Reject declarations before entity expansion, not just byte search.
        raise ValueError("不接受含外部宣告的文件")

def exact_read(f, n):
    data=f.read(n)
    if len(data)!=n: raise ValueError("壓縮資料長度不符")
    return data

def safe_archive(z):
    names=set()
    offsets=set()
    for i in z.infolist():
        name=i.filename
        parts=name.rstrip("/").split("/")
        if (not name or i.orig_filename!=name or name.startswith("/") or re.match(r"^[A-Za-z]:",name)
                or re.search(r"[\\\x00-\x1f\x7f]",name)
                or any(p in {"", ".", ".."} for p in parts) or name in names
                or i.header_offset in offsets or i.header_offset<0 or i.header_offset+30>z.start_dir):
            raise ValueError("壓縮檔路徑或索引不符")
        names.add(name);offsets.add(i.header_offset)
    ordered=sorted(offsets)
    return {off:ordered[n+1] if n+1<len(ordered) else z.start_dir for n,off in enumerate(ordered)}

def local_sizes(extra, size, packed):
    pos=0;found=False
    while pos<len(extra):
        if pos+4>len(extra):raise ValueError("壓縮附加資料不完整")
        kind,n=struct.unpack_from("<HH",extra,pos);pos+=4
        if pos+n>len(extra):raise ValueError("壓縮附加資料不完整")
        if kind==1:
            if found:raise ValueError("重複 ZIP64 附加資料")
            found=True;at=pos
            if size==0xffffffff:
                if at+8>pos+n:raise ValueError("ZIP64 大小不完整")
                size=struct.unpack_from("<Q",extra,at)[0];at+=8
            if packed==0xffffffff:
                if at+8>pos+n:raise ValueError("ZIP64 大小不完整")
                packed=struct.unpack_from("<Q",extra,at)[0]
        pos+=n
    if not found and (size==0xffffffff or packed==0xffffffff):raise ValueError("ZIP64 大小不完整")
    return size,packed

def xml(z, name):
    i=z.getinfo(name)
    if i.is_dir() or i.flag_bits&1 or i.compress_type not in (ZIP_STORED,ZIP_DEFLATED):
        raise ValueError("XML 已加密或不支援壓縮格式")
    # Native Zoom/preview owns the already-open confined stream. ZipFile
    # validates local filename and overlap. No member payload is read twice.
    with z.open(i): pass
    f=z.fp
    f.seek(i.header_offset)
    sig,version,flags,method,mtime,mdate,crc,packed,size,n,x=struct.unpack("<4s5H3L2H",exact_read(f,30))
    if sig!=b"PK\x03\x04" or flags!=i.flag_bits or method!=i.compress_type:
        raise ValueError("壓縮檔內外索引不符")
    exact_read(f,n)
    extra=exact_read(f,x);uses_zip64=size==0xffffffff or packed==0xffffffff or i.file_size>0xffffffff or i.compress_size>0xffffffff
    size,packed=local_sizes(extra,size,packed)
    descriptor=bool(flags&8)
    if (not descriptor and (crc,packed,size)!=(i.CRC,i.compress_size,i.file_size)
            or descriptor and (crc not in (0,i.CRC) or packed not in (0,i.compress_size) or size not in (0,i.file_size))):
        raise ValueError("壓縮檔內外大小不符")
    begin=f.tell();end=begin+i.compress_size;limit=z._sop_member_ends[i.header_offset]
    if end>limit or method==ZIP_STORED and i.compress_size!=i.file_size:raise ValueError("壓縮資料超出來源")
    if descriptor:
        width=8 if uses_zip64 else 4;length=4+width*2
        f.seek(end);raw=exact_read(f,min(length+4,limit-end))
        fmt="<IQQ" if uses_zip64 else "<III"
        def agrees(at):
            return at+length<=len(raw) and struct.unpack_from(fmt,raw,at)==(i.CRC,i.compress_size,i.file_size)
        if not agrees(0) and not (raw[:4]==b"PK\x07\x08" and agrees(4)):
            raise ValueError("壓縮資料描述不符")
    f.seek(begin)
    parser=X.XMLParser(target=SafeTree())
    count=0;actual_crc=0;remaining=i.compress_size
    inflater=zlib.decompressobj(-15) if method==ZIP_DEFLATED else None
    def consume(data):
        nonlocal count,actual_crc
        count+=len(data)
        if count>i.file_size:raise ValueError("XML 解壓長度不符")
        actual_crc=zlib.crc32(data,actual_crc)
        parser.feed(data)
    while remaining:
        raw=exact_read(f,min(remaining,1024*1024));remaining-=len(raw)
        if inflater is None:consume(raw);continue
        # Bounded processing chunks are not file limits. The inflater's real
        # end marker and exact encoded consumption must agree with ZIP fields.
        while raw:
            consume(inflater.decompress(raw,1024*1024))
            if inflater.unused_data or inflater.eof and (inflater.unconsumed_tail or remaining):
                raise ValueError("壓縮資料尾端不符")
            raw=inflater.unconsumed_tail
    if inflater is not None:
        if not inflater.eof or inflater.unused_data:raise ValueError("壓縮資料尾端不符")
        consume(inflater.flush())
    if count!=i.file_size or actual_crc!=i.CRC:raise ValueError("XML 長度或 CRC 不符")
    return parser.close()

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
        z._sop_member_ends=safe_archive(z)
        return {".docx":word,".pptx":slides,".xlsx":sheets}[suffix or path.suffix.lower()](z)

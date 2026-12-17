"""Synthetic high-water marks for supported local / LAN reader coverage."""
from pathlib import Path
import sys
from zipfile import ZipFile

W='http://schemas.openxmlformats.org/wordprocessingml/2006/main'
P='http://schemas.openxmlformats.org/presentationml/2006/main'
A='http://schemas.openxmlformats.org/drawingml/2006/main'
S='http://schemas.openxmlformats.org/spreadsheetml/2006/main'
R='http://schemas.openxmlformats.org/officeDocument/2006/relationships'
RELS='http://schemas.openxmlformats.org/package/2006/relationships'

def write(root):
    root=Path(root); root.mkdir(parents=True,exist_ok=True)
    def pack(name,entries):
        with ZipFile(root/name,'w') as z:
            for path,text in entries.items(): z.writestr(path,text)
    for over in (False,True):
        case='limit' if over else 'complete'
        rows=241 if over else 205
        ncols=33 if over else 2
        table=''.join('<w:tr>'+''.join(f'<w:tc><w:p><w:r><w:t>W{r}-{c}</w:t></w:r></w:p></w:tc>' for c in range(1,ncols+1 if r==1 else 3))+'</w:tr>' for r in range(1,rows+1))
        pack('word-'+case+'.docx',{'word/document.xml':f'<w:document xmlns:w="{W}"><w:body><w:tbl>{table}</w:tbl><w:p><w:r><w:t>Word end</w:t></w:r></w:p></w:body></w:document>'})
        n=101 if over else 85
        slide=''.join(f'<a:p><a:r><a:t>P{i}</a:t></a:r></a:p>' for i in range(1,n+1))
        missing='<a:p><a:r><a:t>'+'X'*3001+'</a:t></a:r></a:p>' if over else ''
        pack('slides-'+case+'.pptx',{'ppt/presentation.xml':f'<p:presentation xmlns:p="{P}" xmlns:r="{R}"><p:sldIdLst><p:sldId id="256" r:id="rId1"/></p:sldIdLst></p:presentation>',
              'ppt/_rels/presentation.xml.rels':f'<Relationships xmlns="{RELS}"><Relationship Id="rId1" Type="{R}/slide" Target="slides/slide1.xml"/></Relationships>',
              'ppt/slides/slide1.xml':f'<p:sld xmlns:p="{P}" xmlns:a="{A}"><p:cSld>{missing}{slide}</p:cSld></p:sld>'})
        sheets=25 if over else 21
        book=''.join(f'<sheet name="Sheet{i}" sheetId="{i}" r:id="rId{i}"/>' for i in range(1,sheets+1))
        rels=''.join(f'<Relationship Id="rId{i}" Type="{R}/worksheet" Target="worksheets/sheet{i}.xml"/>' for i in range(1,sheets+1))
        files={'xl/workbook.xml':f'<workbook xmlns="{S}" xmlns:r="{R}"><sheets>{book}</sheets></workbook>',
               'xl/_rels/workbook.xml.rels':f'<Relationships xmlns="{RELS}">{rels}</Relationships>'}
        for i in range(1,sheets+1):
            rs=range(1,rows+1) if i==1 else range(1,2)
            data=''.join(f'<row r="{r}"><c r="A{r}" t="inlineStr"><is><t>X{i}-{r}</t></is></c></row>' for r in rs)
            files[f'xl/worksheets/sheet{i}.xml']=f'<worksheet xmlns="{S}"><sheetData>{data}</sheetData></worksheet>'
        pack('workbook-'+case+'.xlsx',files)
    (root/'text-complete.txt').write_text('first\n'+'text line\n'*300+'TEXT END',encoding='utf8')
    (root/'text-limit.txt').write_bytes(b'A'*(2*1024*1024+1))

if __name__=='__main__':
    write(sys.argv[1])

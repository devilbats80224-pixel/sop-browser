"""Generate synthetic QA documents: python3 tests/make_demo.py OUTPUT_DIR."""
import argparse
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

PART = 'http://schemas.openxmlformats.org/'
REL = PART + 'officeDocument/2006/relationships'
MIME = 'application/vnd.openxmlformats-officedocument.'
PML = PART + 'presentationml/2006/main'
DRAW = PART + 'drawingml/2006/main'


def relationships(entries):
    body = ''.join(f'<Relationship Id="rId{i}" Type="{REL}/{kind}" Target="{path}"/>'
                   for i, (kind, path) in enumerate(entries, 1))
    return f'<Relationships xmlns="{PART}package/2006/relationships">{body}</Relationships>'


def office(out, parts, main, extra=()):
    types = ''.join(f'<Override PartName="/{path}" ContentType="{MIME}{kind}+xml"/>'
                    for path, kind in (main, *extra))
    with ZipFile(out, 'x', compression=ZIP_DEFLATED) as z:
        for path, xml in {
            '[Content_Types].xml': f'<Types xmlns="{PART}package/2006/content-types">'
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            f'<Default Extension="xml" ContentType="application/xml"/>{types}</Types>',
            '_rels/.rels': relationships([('officeDocument', main[0])]), **parts
        }.items():
            z.writestr(path, '<?xml version="1.0" encoding="UTF-8"?>' + xml)


def docx(out):
    rows = ''.join(f'<w:p><w:r><w:t>{s}</w:t></w:r></w:p>' for s in
                   ('設備保養 SOP', '步驟一：確認腔室已冷卻。', '步驟二：使用無塵布擦拭。', 'Text Recovery Time remains.',
                    *(f'作業紀錄第 {i} 項' for i in range(1, 33)), '文件末尾：復歸點檢已完成。'))
    rows += '<w:p><w:r><w:t xml:space="preserve">Before </w:t></w:r><w:r><w:rPr><w:b/></w:rPr><w:t>Cotton</w:t></w:r><w:r><w:t xml:space="preserve"> swab after.</w:t></w:r></w:p>'
    office(out, {'word/document.xml':
                 f'<w:document xmlns:w="{PART}wordprocessingml/2006/main"><w:body>{rows}'
                 '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/></w:sectPr></w:body></w:document>'},
           ('word/document.xml', 'wordprocessingml.document.main'))


def pptx(out):
    slide = ('<p:slide><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/>'
             '<p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/><p:sp><p:nvSpPr>'
             '<p:cNvPr id="2" name="SOP"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>'
             '<a:xfrm><a:off x="400000" y="400000"/><a:ext cx="7000000" cy="900000"/></a:xfrm>'
             '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody>'
             '<a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>腔室保養：確認安全狀態</a:t></a:r></a:p>'
             '<a:p><a:r><a:t>Text Recovery Time remains.</a:t></a:r></a:p>'
             '</p:txBody></p:sp></p:spTree></p:cSld></p:slide>')
    slide = slide.replace('<p:slide>', f'<p:slide xmlns:p="{PML}" xmlns:a="{DRAW}">', 1)
    titles = ['腔室保養：確認安全狀態', '拆卸前的準備', '第三張：復歸前確認']
    slide_refs = ''.join(f'<p:sldId id="{255+i}" r:id="rId{i}"/>' for i in range(1, 4))
    slides = {f'ppt/slides/slide{i}.xml': slide.replace(titles[0], title) for i, title in enumerate(titles, 1)}
    office(out, {
        'ppt/presentation.xml': f'<p:presentation xmlns:p="{PML}" xmlns:r="{REL}">'
        f'<p:sldIdLst>{slide_refs}</p:sldIdLst>'
        '<p:sldSz cx="9144000" cy="5143500"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>',
        'ppt/_rels/presentation.xml.rels': relationships([('slide', f'slides/slide{i}.xml') for i in range(1, 4)]),
        **slides,
    }, ('ppt/presentation.xml', 'presentationml.presentation.main'),
        tuple((name, 'presentationml.slide') for name in slides))


def xlsx(out):
    ns = PART + 'spreadsheetml/2006/main'
    office(out, {
        'xl/workbook.xml': f'<workbook xmlns="{ns}" xmlns:r="{REL}"><sheets>'
        '<sheet name="點檢表" sheetId="1" r:id="rId1"/><sheet name="換件記錄" sheetId="2" r:id="rId2"/></sheets></workbook>',
        'xl/_rels/workbook.xml.rels': relationships([('worksheet', f'worksheets/sheet{i}.xml') for i in (1, 2)]),
        'xl/worksheets/sheet1.xml': f'<worksheet xmlns="{ns}"><dimension ref="A1:B2"/>'
        '<sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>點檢項目</t></is></c>'
        '<c r="B1" t="inlineStr"><is><t>合格數量</t></is></c></row>'
        '<row r="2"><c r="A2" t="inlineStr"><is><t>Text Recovery Time remains.</t></is></c>'
        '<c r="B2"><v>3</v></c></row></sheetData></worksheet>',
        'xl/worksheets/sheet2.xml': f'<worksheet xmlns="{ns}"><dimension ref="A1:B36"/>'
        '<sheetData>' + ''.join(
            f'<row r="{i}"><c r="A{i}" t="inlineStr"><is><t>換件記錄第 {i} 筆</t></is></c><c r="B{i}"><v>{i}</v></c></row>'
            for i in range(1, 37)) + '</sheetData></worksheet>',
    }, ('xl/workbook.xml', 'spreadsheetml.sheet.main'),
        tuple((f'xl/worksheets/sheet{i}.xml', 'spreadsheetml.worksheet') for i in (1, 2)))


def pdf(out, pages=3, bridge=False, mixed=False):
    content = b'BT /F1 20 Tf 42 780 Td (Chamber Maintenance SOP) Tj 0 -30 Td (1. Verify the chamber has cooled.) Tj ET\n'
    items = [
        b'<< /Type /Catalog /Pages 2 0 R >>',
        b'',
        b'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
        b'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
        f'<< /Length {len(content)} >>\nstream\n'.encode() + content + b'endstream',
    ]
    ids = [3]
    for number in range(2, pages+1):
        line = ('Close the valve.' if number == 2 else 'Wait 5 s.') if bridge else f'Page {number}: Continued procedure'
        content = f'BT /F1 20 Tf 42 780 Td ({line}) Tj ET\n'.encode()
        page_id = len(items)+1
        ids.append(page_id)
        items += [items[2].replace(b'/Contents 5 0 R',f'/Contents {page_id+1} 0 R'.encode()),
                  f'<< /Length {len(content)} >>\nstream\n'.encode() + content + b'endstream']
    if mixed:
        for n in ids[::2]:
            items[n-1] = items[n-1].replace(b'595 842', b'842 595')
            detail = b'BT /F1 6 Tf 42 530 Td (Detail A: inspect the small type.) Tj ET\n'
            items[n] = f'<< /Length {len(detail)} >>\nstream\n'.encode() + detail + b'endstream'
    items[1] = ('<< /Type /Pages /Kids ['+' '.join(f'{i} 0 R' for i in ids)+f'] /Count {pages} >>').encode()
    data = bytearray(b'%PDF-1.4\n')
    offsets = []
    for i, item in enumerate(items, 1):
        offsets.append(len(data))
        data += f'{i} 0 obj\n'.encode() + item + b'\nendobj\n'
    xref = len(data)
    data += f'xref\n0 {len(items)+1}\n0000000000 65535 f \n'.encode()
    data += ''.join(f'{p:010d} 00000 n \n' for p in offsets).encode()
    data += f'trailer\n<< /Size {len(items)+1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n'.encode()
    with out.open('xb') as stream:
        stream.write(data)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path)
    parser.add_argument('--bridge-smoke', action='store_true')
    args = parser.parse_args()
    out = args.output
    files = [(writer, out / f'demo-sop.{writer.__name__}') for writer in (docx, pptx, xlsx, pdf)]
    for _, path in files:
        if path.exists() or path.is_symlink():
            parser.error(f'won\'t overwrite {path}')
    out.mkdir(parents=True, exist_ok=True)
    for writer, path in files:
        if writer is pdf and args.bridge_smoke:
            pdf(path, bridge=True)
        else:
            writer(path)


if __name__ == '__main__':
    main()

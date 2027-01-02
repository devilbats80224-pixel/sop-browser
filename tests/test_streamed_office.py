import unittest,struct,zlib
from pathlib import Path
from zipfile import ZipFile,ZIP_DEFLATED,ZIP_STORED
from office import preview
from sop_test_scratch import TemporaryDirectory
def source(text):
    return ('<w:document xmlns:w="urn:word"><w:body><w:p><w:r><w:t>'+text+'</w:t></w:r></w:p></w:body></w:document>').encode()
class StreamedOfficeTests(unittest.TestCase):
    def test_large_valid_native_xml_never_truncates_last_actual_text(self):
        with TemporaryDirectory() as t:
            path=Path(t)/'real.docx';text='A'*(25*1024*1024)+'最後一段'
            for method in (ZIP_DEFLATED,ZIP_STORED):
                with ZipFile(path,'w',compression=method) as z:z.writestr('word/document.xml',source(text))
                data=preview(path);self.assertEqual(data['blocks'][0]['text'],text)
    def test_invalid_crc_duplicate_path_and_declared_length_are_still_rejected(self):
        with TemporaryDirectory() as t:
            path=Path(t)/'invalid.docx'
            with ZipFile(path,'w',compression=ZIP_DEFLATED) as z:z.writestr('word/document.xml',source('真實內容'))
            original=path.read_bytes();central=original.index(b'PK\x01\x02')
            for off,field,value in [(14,'I',0),(22,'I',1),(central+16,'I',0),(central+24,'I',1)]:
                broken=bytearray(original);struct.pack_into('<'+field,broken,off,value);path.write_bytes(broken)
                with self.assertRaises(Exception):preview(path)
            with ZipFile(path,'w') as z:z.writestr('word/document.xml',source('原文'));z.writestr('word/document.xml',source('重複'))
            with self.assertRaises(Exception):preview(path)
            with ZipFile(path,'w') as z:z.writestr('word/document.xml',source('原文'));z.writestr('../other.xml','foreign')
            with self.assertRaises(Exception):preview(path)
    def test_external_declaration_is_rejected_even_if_utf16(self):
        with TemporaryDirectory() as t:
            path=Path(t)/'real.docx'
            raw=('<?xml version="1.0" encoding="UTF-16"?><!DOCTYPE x [<!ENTITY x "wrong">]><w:document xmlns:w="urn:word"><w:body><w:p><w:r><w:t>&x;</w:t></w:r></w:p></w:body></w:document>').encode('utf-16')
            with ZipFile(path,'w') as z:z.writestr('word/document.xml',raw)
            with self.assertRaisesRegex(ValueError,'外部宣告'):preview(path)

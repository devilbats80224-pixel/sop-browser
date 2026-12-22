from sop_test_scratch import TemporaryDirectory
import tempfile
import unittest
from pathlib import Path
from office import preview
from office_coverage_fixtures import write

class OfficeCoverage(unittest.TestCase):
    def test_extended_reader_ranges_and_explicit_partial_metadata(self):
        with TemporaryDirectory() as tmp:
            root=Path(tmp);write(root)
            word=preview(root/'word-complete.docx')
            self.assertEqual(word['blocks'][0]['rows'][-1][-1],'W205-2')
            self.assertFalse(word['limited'])
            word=preview(root/'word-limit.docx')
            self.assertEqual(word['blocks'][0]['rows'][-1][-1],'W240-2')
            self.assertEqual(set(word['coverage']),{'table-rows','table-columns'})
            slides=preview(root/'slides-complete.pptx')
            self.assertEqual(slides['slides'][0]['lines'][-1],'P85')
            self.assertFalse(slides['limited'])
            slides=preview(root/'slides-limit.pptx')
            self.assertEqual(set(slides['coverage']),{'slide-lines','text-length'})
            book=preview(root/'workbook-complete.xlsx')
            self.assertEqual(book['sheets'][0]['rows'][-1],['X1-205'])
            self.assertEqual(book['sheets'][-1]['name'],'Sheet21')
            self.assertFalse(book['limited'])
            book=preview(root/'workbook-limit.xlsx')
            self.assertEqual(book['sheets'][0]['rows'][-1],['X1-240'])
            self.assertEqual(book['sheets'][-1]['name'],'Sheet24')
            self.assertEqual(set(book['coverage']),{'sheet-rows','sheet-count'})

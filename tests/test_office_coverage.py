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
            self.assertEqual(word['blocks'][0]['rows'][-1][-1],'W241-2')
            self.assertEqual(word['blocks'][0]['rows'][0][-1],'W1-33')
            self.assertFalse(word['limited'])
            self.assertEqual(word['blocks'][-3]['text'],'Word block 301')
            self.assertEqual(len(word['blocks'][-2]['runs']),101)
            self.assertEqual(word['blocks'][-2]['runs'][-1]['text'],'R101;')
            self.assertEqual(word['blocks'][-1]['text'],'Word end')
            slides=preview(root/'slides-complete.pptx')
            self.assertEqual(slides['slides'][0]['lines'][-1],'P85')
            self.assertFalse(slides['limited'])
            slides=preview(root/'slides-limit.pptx')
            self.assertEqual(slides['slides'][0]['lines'][0],'X'*3001)
            self.assertEqual(slides['slides'][0]['lines'][-1],'P101')
            self.assertFalse(slides['limited'])
            self.assertEqual(slides['slides'][-1],{'number':81,'lines':['Slide 81 END']})
            book=preview(root/'workbook-complete.xlsx')
            self.assertEqual(book['sheets'][0]['rows'][-1],['X1-205'])
            self.assertEqual(book['sheets'][-1]['name'],'Sheet21')
            self.assertFalse(book['limited'])
            book=preview(root/'workbook-limit.xlsx')
            self.assertEqual(book['sheets'][0]['rows'][-1],['X1-241'])
            self.assertEqual(book['sheets'][-1]['name'],'Sheet25')
            self.assertEqual(book['sheets'][-1]['rows'][0][0],'Shared 25000')
            self.assertEqual(book['sheets'][-1]['rows'][0][16383],'Native last column')
            self.assertFalse(book['limited'])

    def test_invalid_native_coordinates_and_shared_indices_are_explicit(self):
        with TemporaryDirectory() as tmp:
            root=Path(tmp);write(root)
            result=preview(root/'workbook-invalid-cell.xlsx')
            self.assertEqual(result['sheets'][0]['rows'][0],['','valid following'])
            self.assertEqual(set(result['coverage']),{'invalid-cell','shared-string'})
            self.assertTrue(result['limited'])

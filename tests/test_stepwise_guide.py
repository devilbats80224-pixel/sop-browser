"""Each actual operating screenshot must have matching visible numbered instructions."""
import re, unittest
from pathlib import Path
class StepwiseGuide(unittest.TestCase):
    def test_numbered_actions_are_adjacent(self):
        html=(Path(__file__).resolve().parents[1]/'illustrated-sop/index.html').read_text()
        figures=re.findall(r'<figure[^>]*>(.*?)</figure>',html,re.S)
        self.assertGreaterEqual(len(figures),44)
        for figure in figures:
            with self.subTest(image=re.search(r'images/([^"]+)',figure).group(1)):
                marks=re.findall(r'data-mark="(\d+)"',figure)
                actions=re.findall(r'data-action-number="(\d+)"',figure)
                self.assertTrue(marks)
                self.assertEqual(sorted(marks,key=int),actions)
                self.assertEqual(actions,[str(i+1) for i in range(len(actions))])
                callouts=re.findall(r'data-callout="(\d+) ([^"]+)"',figure)
                self.assertEqual(sorted((q[0] for q in callouts),key=int),actions)
                self.assertTrue(all(re.search(r'[\u4e00-\u9fff]',q[1]) for q in callouts))
                self.assertRegex(figure,r'<figcaption>[^<]*<ol class="figure-actions">')

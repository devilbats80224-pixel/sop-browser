"""Each actual operating screenshot must have matching visible numbered instructions."""
import json, re, unittest
from pathlib import Path
class StepwiseGuide(unittest.TestCase):
    def test_numbered_actions_are_adjacent(self):
        html=(Path(__file__).resolve().parents[1]/'illustrated-sop/index.html').read_text()
        figures=re.findall(r'<figure[^>]*>(.*?)</figure>',html,re.S)
        self.assertEqual(len(figures),43)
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

    def test_one_real_system_picker_for_both_choices(self):
        base=Path(__file__).resolve().parents[1]/'illustrated-sop'
        html=(base/'index.html').read_text()
        figures=re.findall(r'<figure class="native-picker">.*?</figure>',html,re.S)
        self.assertEqual(len(figures),1,"The identical system chooser interaction must not be taught twice")
        self.assertIn('sop-native-file.png',figures[0])
        self.assertIn('選擇本機資料夾',figures[0]); self.assertIn('改選檔案',figures[0])
        self.assertIn('Open／開啟',figures[0])
        self.assertNotIn('sop-native-folder.png',html)
        self.assertTrue((base/'images/sop-native-folder.png').is_file(),"Preserve original capture evidence")
    def test_peer_workspace_uses_actual_same_shell_without_formal_runtime_claim(self):
        base=Path(__file__).resolve().parents[1]/'illustrated-sop'
        receipt=json.loads((base/'capture.json').read_text())['stepwiseGuideUpdate']['peerWorkspace']
        self.assertIs(receipt['standalone'],True)
        self.assertIs(receipt['exactFormalRuntimeClaim'],False)
        self.assertEqual(receipt['formalShellSHA'],'aae8f9d7c5420d098020b0b35a7fb2f2209bd061141bb126bbd3eff20f5804ac')
        html=(base/'index.html').read_text()
        names={'desktop-04-file.png','webkit-04-file.png','desktop-05-full-preview.png','webkit-05-full-preview.png'}
        self.assertEqual({q['file'] for q in receipt['active']},names)
        for figure in re.findall(r'<figure[^>]*>(.*?)</figure>',html,re.S):
            name=re.search(r'images/([^"]+)',figure).group(1)
            if name in names:self.assertIn('工具本身畫面',figure)

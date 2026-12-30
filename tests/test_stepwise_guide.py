"""Each actual operating screenshot must have matching visible numbered instructions."""
import json, re, unittest
from pathlib import Path
class StepwiseGuide(unittest.TestCase):
    def test_numbered_actions_are_adjacent(self):
        html=(Path(__file__).resolve().parents[1]/'illustrated-sop/index.html').read_text()
        figures=re.findall(r'<figure[^>]*>(.*?)</figure>',html,re.S)
        self.assertEqual(len(figures),55)
        for name in ("legacy-office-desktop.png", "legacy-office-mobile.png", "local-epub-desktop.png", "local-epub-mobile.png", "local-numbers-desktop.png", "local-numbers-mobile.png"):
            self.assertEqual(sum("images/" + name in f for f in figures),1)
        for figure in figures:
            with self.subTest(image=re.search(r'images/([^"]+)',figure).group(1)):
                marks=re.findall(r'data-mark="(\d+)"',figure)
                actions=re.findall(r'data-action-number="(\d+)"',figure)
                self.assertTrue(marks)
                self.assertEqual(sorted(marks,key=int),actions)
                self.assertEqual(actions,[str(i+int(actions[0])) for i in range(len(actions))])
                callouts=re.findall(r'data-callout="(\d+) ([^"]+)"',figure)
                self.assertEqual(sorted((q[0] for q in callouts),key=int),actions)
                self.assertTrue(all(re.search(r'[\u4e00-\u9fff]',q[1]) for q in callouts))
                self.assertRegex(figure,r'<figcaption>[^<]*<ol class="figure-actions"(?: aria-label="[^"]+")?>')

    def test_topic_mode_independent_navigation_and_numbering(self):
        html=(Path(__file__).resolve().parents[1]/'illustrated-sop/index.html').read_text()
        desktop=html.split('id="guide-desktop"',1)[1].split('id="guide-mobile"',1)[0]
        mobile=html.split('id="guide-mobile"',1)[1]
        self.assertNotIn('class="mobile"',desktop)
        self.assertNotIn('class="desktop"',mobile)
        for panel,prefix in ((desktop,''),(mobile,'m-')):
            hrefs=re.findall(r'href="#([^"]+)"',panel)
            self.assertEqual(len(hrefs),8)
            self.assertTrue(all(f'id="{h}"' in panel and h.startswith(prefix) for h in hrefs))
        for t in re.findall(r'<section class="topic".*?</section>',desktop,re.S):
            steps=re.search(r'<ol class="topic-actions">(.*?)</ol>',t,re.S).group(1)
            count=steps.count('<li>')
            marknums=[int(x) for x in re.findall(r'data-mark="(\d+)"',t)]
            self.assertEqual(sorted(marknums),list(range(1,count+1)))
            self.assertLessEqual(t.count('<figure'),3,"Dense topics require readable continuation")

    def test_distinct_real_folder_and_file_chooser(self):
        base=Path(__file__).resolve().parents[1]/'illustrated-sop'
        html=(base/'index.html').read_text()
        figures=re.findall(r'<figure class="native-picker">.*?</figure>',html,re.S)
        self.assertEqual(len(figures),1,"The identical system chooser interaction must not be taught twice")
        self.assertIn('sop-native-file.png',figures[0])
        self.assertNotIn('選擇本機資料夾',figures[0]); self.assertIn('改選檔案',figures[0])
        self.assertIn('Open／開啟',figures[0])
        self.assertNotIn('sop-native-folder.png',html)
        self.assertIn('topic-root-native.png',html)
        self.assertIn('topic-dropdown-open.png',html)
        self.assertIn('topic-folder-filtered.png',html)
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

    def test_real_path_and_full_search(self):
        base=Path(__file__).resolve().parents[1]/'illustrated-sop'
        html=(base/'index.html').read_text()
        r=json.loads((base/'capture.json').read_text())['realPathSearchCorrection']
        self.assertTrue(r['actualBrowserFileChooser'] and r['sameRealFolderReselected'] and r['copyButtonEnabled'] and r['fallbackManualReconfirmed'])
        self.assertIn('/SOP-Public',r['actualCompletePath'])
        self.assertEqual(r['externalRequests'],0)
        self.assertNotIn('選機型／腔室',html)
        self.assertNotIn('選擇腔室',html)
        shots={q['file']:q for q in r['captures']}
        self.assertEqual(shots['sop-real-path-entry-desktop.png']['inputValue'],r['actualCompletePath'])
        self.assertIn(r['actualCompletePath'],shots['sop-real-path-saved-desktop.png']['savedText'])
        self.assertEqual(shots['sop-real-path-saved-desktop.png']['savedResult'],'已儲存路徑。')
        self.assertIn(r['actualCompletePath'],shots['sop-real-path-reselected-desktop.png']['pathText'])
        self.assertIn('foamtec-08',shots['sop-real-path-reselected-desktop.png']['filename'])
        for mode in ['desktop','mobile']:
            c=shots['sop-real-search-'+mode+'.png']['controls'][0]
            self.assertEqual(c['selector'],'.search')
            self.assertGreaterEqual(c['height'],45)
            self.assertGreaterEqual(c['width'],350)
        for name in r['retired']:
            self.assertTrue((base/'images'/name).is_file())
            self.assertNotIn('images/'+name+'"',html)

    def test_red_actions_explain_translation_and_navigation(self):
        html=(Path(__file__).resolve().parents[1]/'illustrated-sop/index.html').read_text()
        self.assertEqual(len(re.findall(r'data-callout="\d+ 選擇要翻譯的文件"',html)),2)
        self.assertEqual(len(re.findall(r'data-callout="\d+ 查詢已內建的關聯詞庫"',html)),2)
        self.assertEqual(len(re.findall(r'data-callout="\d+ 開啟設定"',html)),2)
        for stale in ('data-callout="1 選文件"','data-callout="2 詞庫"','data-callout="3 設定"','data-callout="2 非路徑"'):
            self.assertNotIn(stale,html)

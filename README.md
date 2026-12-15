# SOP 檔案庫
本機唯讀設備文件索引與預覽。文件不必上傳，也不會寫入原件。

## 開啟
需要 Python 3.12，不需安裝額外 Python 套件。建議用 Chrome。進入後按「選擇本機資料夾」，即使不在既定目錄也能掃子資料夾和在瀏覽器本機預覽，不會把所選文件傳給伺服器。Chromium 允許資料夾存取時會自動重掃；備用選檔模式有變更時可重選。也可以將文件分放 `sop-library/設備商/機型/腔室或類別/`，或者以 `--library` 選一個已有的可讀資料夾。

- Mac：雙擊「開啟 SOP 檔案庫.command」，或執行 `python3 app.py --open`。
- Windows：用 Python Launcher 開 `open-sop-browser.cmd`，或執行 `py -3 app.py --open`。
- 本機位址：<http://127.0.0.1:8765>。關閉啟動終端會停止服務。這不是公司部署或手機上的遠端連結。

同檔內容指向同一個收藏／開啟入口，搬到掃描範圍內仍可用；內容不同的版本分列，不猜最新版。同內容的多份副本只顯示一份。開任一檔案後可按「縮小」回到原搜尋，用底部已開啟分頁切回。掃描在頁面可見時約每三秒重新讀取，首次讀大檔受磁碟速度影響。

左欄按資料夾實際名稱與層級顯示，可逐層展開；選取一層會列出該層及以下的文件。手機可用「瀏覽資料夾」下拉欄。Chrome 資料夾授權模式會顯示空資料夾；備用檔案選取只知道有檔案的路徑。

PDF 由瀏覽器原生預覽，可另開。DOCX 顯示正文及表格；PPTX 顯示逐頁文字；XLSX 顯示工作表的已儲存資料，非完整 Office 版面，不執行公式或巨集。舊式 DOC、PPT、XLS 及原始 HTML 不直接預覽。瀏覽器不支援內嵌 PDF 時，使用「另開 PDF」。目前僅作本機試點，未接企業登入、分權、共享碟或公司正式主機。

空資料夾可用 `python3 tests/make_demo.py sop-library/demo/demo-sop/preview` 建四種純測試樣本。有公開來源的在地文件可另置 `local-corpus.json`（以 SHA-256 連到標題與 HTTPS 公開來源）；原始文件和實際索引預設不納入 Git。部署記錄：本機 Mac 試點使用外接資料碟；GitHub Pages 只發布靜態網頁與程式碼（不包含手冊、索引或伺服器），公司內網部署尚未指定。Pages 從空清單開始，須用 Chrome 選擇本機資料夾。

測試：`python3 -m unittest discover -s tests -p 'test_*.py'`、`npm ci`、`npx playwright install chromium`、`npm run test:browser -- desktop`、`node tests/chrome-folder.mjs`。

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

## 私有內網模式（選用，不是 GitHub Pages）

內網模式使用相同搜尋、資料夾樹及 PDF／DOCX／PPTX／XLSX 預覽。文件放在
主機上**專用、唯讀**的目錄；若由 SMB 提供，先由 IT 以唯讀服務帳號掛載已授權的
分享，再指定掛載後的實際資料夾。程式不登入 SMB、不需要手機知道 SMB 密碼，也
不把文件或目錄上傳網路。請勿指定整顆磁碟、家目錄、可供其他人寫入的共享目錄，
或用一個庫混放權限不同的公司文件。

部署前由有權管理該內網的人確認：
1. 一台可保持運行的 macOS/Linux 主機、指定的內網 IPv4 和可從手機解析的主機名稱。
2. 專用文件目錄的實際絕對路徑（如經核准的唯讀 SMB 掛載點）及主機服務帳號權限。
3. 相符主機名稱、已受 iPhone 信任的 HTTPS 服務憑證，以及只允許獲准手機連入的網段或 VPN。
4. 使用此單一文件庫的授權名單。此簡易模式僅有一組瀏覽認證，不提供個人帳號權限、
   多人稽核或細粒度 ACL；若公司要求 SSO、個人稽核或禁止 HTML 預覽，先由 IT 配置，
   不要以共用登入替代公司管制。

範例參數是占位符，不是實際部署。密碼用獲准的安全方式建立並傳遞；密碼檔僅可由
服務帳號讀取（0600），24–128 個無空白可見 ASCII 字元。金鑰和密碼檔不要放進文件庫或 Git。

```sh
python3 app.py --private-lan --library /path/to/approved-readonly-sop   --bind 192.168.50.20 --lan-name sop.example.internal --port 8765   --certificate /path/to/server-chain.pem --private-key /path/to/server-key.pem   --password-file /path/to/sop-password
```

手機看到「目前瀏覽：電腦已分享的資料夾」時，直接點清單內的文件即可。
「選這台裝置的資料夾」只會讀取手機或當前裝置；切換後可按「回到電腦分享」。
更換分享資料夾仍由主機管理者處理，手機不會替主機授權。Mac 可作為服務主機；
Windows 目前可當本機瀏覽器，或由 IT 提供經核准的唯讀 SMB 來源，尚不是內網服務主機。

在核准的同一內網或 VPN，手機開啟 `https://sop.example.internal:8765`，帳號 `sop`。
不提供 HTTP 降級、公網綁定、預設密碼、上傳、刪除、表單寫入或免登入預覽。
換掛載來源或修改憑證／授權後，停止服務並重新驗證，不應用假憑證繞過 iPhone 驗證。
如使用 SMB，啟動時**另外加** `--smb-mount-root /path/to/actual-mountpoint`
（指定分享本身的掛載點，不是 `--library` 的任意子目錄）。未掛載時程式拒絕啟動；
運行中卸載、被替換或掛載身分改變，資料庫/API 回覆 503，不會用下方同名本機空目錄
或其中的其他檔案代替分享。主機只讀指定根目錄，檔案符號連結、硬連結和跨磁碟
子掛載不會列入或開啟；它不會搜尋其他根目錄或讀取手機上的檔案。
若 SMB 已掛載但網路失聯，實際是否立即回報錯誤由作業系統/SMB 決定：可能在 OS
逾時前暫停，或 OS 仍提供可讀快取。空但已掛載的資料夾也不單獨表示 SMB 失聯。
重新掛載前先停服務，確認掛載身分、路徑與讀取權限，再重啟；不要切換至其他路徑。

原本同一台電腦的 `python3 app.py` 仍只監聽 `127.0.0.1`。自動回歸用合成檔與
HTTPS loopback，不會連公司網路、掛載分享或改防火牆。

### iPhone PDF 網頁預覽

選取 PDF 後可在頁面內上一頁、下一頁，也可以輸入頁碼；切換分頁再回來會保留頁碼。Android／桌面仍使用瀏覽器預覽。iPhone 按需載入隨站點封裝的 PDF.js 5.4.624（Apache-2.0，官方 `pdfjs-dist` legacy build），不向 CDN 傳送文件或下載模型。

純文字格式 TXT、Markdown（MD）、CSV、TSV、LOG、JSON、XML、YAML 支援 UTF-8（含／不含 BOM）與有 BOM 的 UTF-16，每檔最多 2 MiB。原文做純文字顯示，不執行 HTML、不解析 Markdown 或表格公式。舊版 Office、含巨集的 Office、RTF、ODF、Pages、Numbers、EPUB，及超過預覽上限的已知文件，會列出檔名和類型，但不讀取文件內容、不開放下載。未列入清單的格式不會出現在網頁中。私人 LAN 模式仍只讀取設定的資料夾，建議該資料夾只放已獲准共享的文件。

台灣 Windows 舊文字檔若不是有效 UTF-8／UTF-16，可按「以 Big5／CP950 重新讀取」嘗試原始位元組；不自動猜編碼，不修改原檔。含明顯二進制控制字元的檔案仍不提供切換。

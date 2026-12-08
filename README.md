# 九州5日手機互動旅遊手冊

- 正式網站：<https://cval0922.github.io/kyushu-5day-mobile/>
- 照片重選檢視頁：<https://cval0922.github.io/kyushu-5day-mobile/photo-review.html>
- Repository：<https://github.com/cval0922/kyushu-5day-mobile>

## 網站手工改版

### 專案目錄與主要檔案

| 檔案／資料夾 | 用途 |
|---|---|
| `index.html` | 10 頁手機旅遊手冊主頁結構與行程內容 |
| `assets/css/styles.css` | 行動端版面樣式、日式配色系統、字體縮放與表單／相簿視覺 |
| `assets/js/sync.js` | Google Apps Script 雲端同步引擎（行前檢核表、共用筆記、旅遊記帳單） |
| `assets/js/app.js` | 頁面切換、滑動手勢、AEON 樓層切換、照片燈箱與 PWA 離線工具 |
| `assets/photos/` | 景點本地 WebP 圖片 |
| `gas/Code.gs`、`gas/DEPLOY.md` | Google Apps Script 後端程式碼與部署指南 |
| `photo-review.html` | 照片重選清單，不會直接修改正式網站 |
| `manifest.webmanifest` | 手機安裝名稱、圖示、顯示方式 |
| `service-worker.js` | 離線快取與版本更新（目前為 `kyushu-travel-v6`） |
| `scripts/localize_photos.py` | 把 Commons 外部照片轉成本地 WebP |
| `backups/` | 每次改版前的歷史備份 |

### 用 GitHub 網頁直接編輯

1. 開啟 <https://github.com/cval0922/kyushu-5day-mobile>。
2. 點選 `index.html`。
3. 點鉛筆圖示（Edit this file）。
4. 用 Ctrl+F 搜尋要修改的文字或 CSS 區塊。
5. 編輯完成後按右上方 **Commit changes**。
6. 到 <https://github.com/cval0922/kyushu-5day-mobile/actions> 確認部署成功。
7. 手機重新開啟正式網站；若仍顯示舊版，關閉已安裝的 PWA 後重新開啟，或清除該網站快取。

### 字體大小與畫面排版

目前首頁已加入右下角「離線」小按鈕，點開可調整閱讀字體 A− / A＋。調整值會保存在目前手機瀏覽器。

若要改預設字體或版面，打開 `index.html`，搜尋：

- `v3 readability`：內文、標題、表格字體大小。
- `--reader-scale: 1`：預設文字倍率。
- `clamp(16px,4.15vw,18px)`：手機內文大小範圍。
- `#kyushu-tools-toggle`：右下角離線浮動按鈕位置與大小。
- `#kyushu-pwa-tools`：點開後的離線設定面板。
- `.photo-gallery`：照片網格、間距與卡片高度。

建議每次只改一個區塊，提交後先用手機測試。避免直接刪除 Service Worker 或 PWA 控制程式。

### 更換照片（保留原本版位最簡單）

1. 先開啟照片重選檢視頁，勾選要換掉的景點照片。
2. 按「複製更換清單」，把清單貼給協作者。
3. 新照片請先確認景點正確、授權可用、畫面清晰。
4. 將新照片轉成 WebP，上傳到 `assets/photos/`。
5. 在 `index.html` 搜尋該照片卡片的 `alt="景點名稱"`，只修改該張 `img src="assets/photos/檔名.webp"`。
6. 提交後等 Actions 部署成功，再檢查手機線上及離線畫面。

若想完全手工換圖、但不想改 HTML：可以把新圖上傳後，使用原本檔名覆蓋同一張 WebP；不過建議先備份原圖，避免日後無法復原。

### 備份與版本回復

每次大改版前，先把 `index.html` 複製到 `backups/`，檔名加上日期。GitHub 每次 Commit 也會保留版本紀錄；可從檔案的 **History** 查看或還原舊版。

## 手機離線使用

首次連線時打開右下角「離線」→「下載全部行程與照片」，等待完成後即可在瀏覽器快取可用範圍內離線瀏覽。瀏覽器清除網站資料時，快取可能被清除，因此出發前請再次下載並測試飛航模式。

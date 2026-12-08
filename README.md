# 尾牙幸運抽獎（year-end-lucky-draw）

專為尾牙／春酒現場大螢幕設計的不重複號碼抽獎系統，基於 Next.js 16、React 19、Cloudflare Workers（`vinext`）、Cloudflare D1（Drizzle ORM）與 Cloudflare R2 建置。

## 功能特色

- **迎賓 ↔ 抽獎雙模式滿版舞台**：預設顯示 Logo 與活動主題，按 `Space`（或手機觸控）即時切換抽獎畫面，固定滿版不跳動。
- **跨裝置雲端同步（Cloudflare D1）**：活動設定、圖片素材（R2）與即時中獎紀錄（`draw_state`）皆持久化至資料庫，舞台主控端與工作人員後台可跨裝置同步檢核與匯出。
- **密碼學安全隨機抽獎**：採用 Web Crypto `crypto.getRandomValues()` 搭配 rejection sampling 的無偏 Fisher-Yates 洗牌。
- **智慧開獎節奏**：1～3 名採逐一滾動揭曉製造懸念；4 名以上自動切換同步滾動＋依序定格（亦可在現場工具列手動切換為逐一開獎）。
- **未出席重抽與多輪防卡死**：點選得獎號碼即可標記未出席並重抽，未出席者整場維持排除；當剩餘號碼不足以抽出下一獎項時自動提示進入下一輪。
- **零外連依賴音效**：內建 Web Audio 合成滾動、定格與歡呼音效；若需自訂音效，可將檔案放置於 `public/sfx/roll.mp3` 與 `public/sfx/fanfare.mp3`。
- **安全後台管理（`/admin`）**：PBKDF2-SHA256（210,000 iterations）密碼驗證、防 Timing Attack、速率限制、圖片 Magic Bytes 驗證、密碼變更功能，以及支援 Excel 直接開啟且防公式注入的 UTF-8 BOM CSV 匯出。

## 現場快捷鍵

| 按鍵 | 功能 |
| --- | --- |
| `Space` | 切換迎賓畫面 ↔ 抽獎畫面（抽獎滾動中鎖定） |
| `Enter` | 抽獎畫面中觸發開始抽獎／未到重抽／進入下一輪 |
| `M` | 切換靜音／音效 |
| `F` | 切換全螢幕 |

## 開發與測試指令

```bash
npm run dev          # 啟動本機 Vite / Vinext 開發伺服器
npm run test:unit    # 執行核心抽獎邏輯、CSV 匯出與資安單元測試
npm run lint         # 執行 ESLint 檢查
npm run build        # 建置並驗證 Cloudflare Worker 產物
npm run db:generate  # 產生 Drizzle SQLite migration
```

## 安全性與部署說明

- `.openai/hosting.json` 宣告 D1（`DB`）與 R2（`BUCKET`）綁定。
- 首次部署後請立即登入 `/admin` 並於「04 帳號安全」更新管理員密碼，避免長期使用預設密碼。

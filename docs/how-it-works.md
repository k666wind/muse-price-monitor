# 運作方式

## 資料流

```
data/products.json   (輸入：你改，或者經 PWA 加 tag / 刪除商店後同步)
        ↓  每日檢查三次（09:00 / 15:00 / 21:00 Europe/London）
產品頁：價錢 / 存貨 / promotion
        ↓
data/latest.json     (輸出：最新狀態，覆蓋，保留 product_group 同 tags)
data/history.json    (輸出：每日一筆，append)
        ↓
index.html / app.js  (PWA 讀三個 JSON；同一 product_group 合併成一個 tile，逐間商店一行)

所有 JSON 都用 pretty print（indent 2、中文直接顯示），方便直接打開睇同修改。
```

## Alert 規則

只有 `reminder_flag: true` 的產品會通知，價錢一律用**單位價**比較，符合以下任何一項：

1. 單位價 ≤ `target_price`（如果有設）
2. 單位價 ≤ `baseline_price`
3. 存貨由 `out_of_stock` / `limited` 變成 `in_stock`
4. 出現新的 promotion（`promo` 由 false 變 true，或 `promo_text` 變了）

通知用簡潔表格形式，一行一款產品：產品、單位價、標價、baseline、平幾多、存貨、promotion（包括要買幾多件先有嗰個單位價）。

## 單位價點計

- 冇 promotion：單位價 = 標價。
- **Buy 2 for £35**：單位價 = £35 ÷ 2 = £17.50，要買 2 件。
- **買 3 送 1**（單件 £24.99）：畀 3 件錢拎 4 件，單位價 = 3 × £24.99 ÷ 4 = £18.74。
- 每次檢查同時記低 `listed_price`（標價）、`unit_price`（單位價）、`promo_text`、`promo_quantity`、`promo_total_price`，PWA 會兩個價一齊顯示，唔會淨係得個平價數字。

## 檢查不到怎麼辦

- 價錢讀不到：`price` 記 `null`，`stock_status` 記 `unknown`，不當作冇貨，也不當作跌價。
- 頁面被 block / 要登入 / 要揀 variant：記 `unknown`，並在通知 / 紀錄註明原因，下次再試。
- 同一日重複檢查：`history.json` 以 `date + product_id` 為準，同一日只留最新一筆，避免重複。

## 之後可以升級的方向

- 產品多咗之後，改用 GitHub Actions 每日自動跑檢查 script，唔使經 Muse。
- 每間店寫專屬的價錢 selector，減少 `unknown`。
- PWA 加推播通知（需要另外的推播服務，GitHub Pages 本身做唔到）。

## Tag 同刪除商店

- `tags` 寫喺 `data/products.json` 每個產品入面，同一 `product_group` 嘅各商店共用同一組 tags。
- PWA 可以加 / 刪 tag、用 tag 篩選，亦可以逐間商店刪除監察數據（三次確認：兩次確認加輸入商店名）。
- PWA 係靜態頁，預設將 tag / 刪除儲喺裝置 localStorage，並可匯出 `products.json` 或本地備份。
- 喺 PWA 設定只限呢個 repo 嘅 GitHub token 後，tag / 刪除會自動同步去 `products.json`（刪除同時更新 `latest.json` / `history.json`）；token 只儲喺裝置瀏覽器，唔入 repo。
- 每日檢查以 GitHub 上嘅 `products.json` 為準，唔會加返已刪除嘅商店，亦唔會改 tags。

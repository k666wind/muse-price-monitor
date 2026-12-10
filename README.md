# Muse Price Monitor — 產品價錢監察 + PWA

每日監察產品價錢、存貨同 promotion，結果寫入 JSON，呢個 repo 入面嘅 PWA 直接讀嗰啲 JSON 嚟顯示。

## 檔案結構

```
.
├── index.html # PWA 主頁（GitHub Pages 用）
├── app.js # PWA 邏輯：讀 latest.json / history.json、畫走勢圖
├── manifest.json # PWA manifest（可安裝到主畫面）
├── sw.js # Service worker（離線睇上次紀錄）
├── icon.svg # PWA 圖示
├── data/
│ ├── products.json # 要監察嘅產品清單 — 改呢個檔就得
│ ├── products.example.json # 格式例子（唔會被監察）
│ ├── latest.json # 每款產品最新狀態（每日更新）
│ ├── history.json # 每日紀錄（只 append，唔覆蓋）
│ └── history.example.json # 歷史紀錄格式例子
└── docs/
└── how-it-works.md # 運作方式、alert 規則
```

## 點加產品

改 `data/products.json`，喺 `products` 入面加一個：

```json
{
"id": "sony-wh1000xm6-black",
"name": "Sony WH-1000XM6 黑色",
"url": "https://example.com/product-page",
"store": "Amazon UK",
"currency": "GBP",
"baseline_price": 349.00,
"target_price": 299.00,
"reminder_flag": true,
"variant": "黑色",
"notes": ""
}
```

欄位說明：

| 欄位 | 意思 |
| --- | --- |
| `id` | 唯一識別碼，用英文、數字同 `-`，唔好有空格 |
| `name` | 產品名（PWA 顯示用） |
| `url` | 產品頁連結，一定要係商店本身嘅產品頁 |
| `store` | 商店名，例如 Amazon UK、Currys |
| `currency` | 貨幣，`GBP` / `HKD` / `USD` 等 |
| `baseline_price` | 比較基準價（**單位價，每件**），低過呢個價就係「平過 baseline」 |
| `target_price` | 目標價（**單位價，每件**，可空，`null`），低過呢個價先通知 |
| `reminder_flag` | `true` 先會通知，`false` 淨係記錄，唔通知 |
| `variant` | 顏色 / 容量 / 尺寸等（可空） |
| `notes` | 備註（可空） |

`data/products.example.json` 有兩個完整例子，照住抄就得。

## 價錢用單位價比較

`baseline_price` 同 `target_price` 都係**每件單位價**，檢查嗰陣會用 promotion 計返嘅單位價嚟比較，唔係單件標價。每次檢查會同時記低三樣：

- `listed_price`：單件標價（冇 promotion 嗰個價）
- `unit_price`：promotion 計返嘅每件價，即係 `current_price`
- `promo_text` / `promo_quantity` / `promo_total_price`：promotion 原文、要買幾多件、總共幾錢

例子：

- **Buy 2 for £35**：單位價 = £35 ÷ 2 = **£17.50**，要買 2 件先有呢個價
- **買 3 送 1**（單件 £24.99）：畀 3 件錢拎 4 件，單位價 = 3 × £24.99 ÷ 4 = **£18.74**
- **冇 promotion**：單位價 = 標價

PWA 會同時顯示標價同單位價，promotion 嗰格會寫明要買幾多件先有嗰個單位價，唔會淨係得個平價數字。

## 每日監察

1. 讀 `data/products.json`。
2. 逐款去產品頁 check：現價、存貨（`in_stock` / `out_of_stock` / `limited` / `unknown`）、有冇 promotion，並計返單位價。
3. 更新 `data/latest.json`（最新狀態），並喺 `data/history.json` append 當日一筆，同時記低標價、單位價同 promotion 詳情。
4. `reminder_flag` 係 `true` 而又符合以下任何一項，就通知（價錢全部用**單位價**比較）：
   - 單位價 ≤ `target_price`（有設嘅話），或單位價 ≤ `baseline_price`
- 由冇貨變有貨
- 出現新 promotion
5. Check 唔到價錢會記做 `unknown`，唔會當係冇貨。

現階段由 Muse 每日定時做上面呢啲步驟（同機票監察一樣），唔使另外開 server。

## PWA 網頁

開 GitHub Pages（Settings → Pages → Branch 揀 `main`，folder 揀 `/ (root)`），就可以喺手機開呢個網頁，Add to Home Screen 當 app 用。

PWA 會顯示：

- 每款產品：現價、baseline、平幾多、存貨狀態、promotion、去商店連結
- 價錢走勢圖：history 入面嘅價錢，baseline 畫一條參考線
- 存貨歷史：每日有貨 / 冇貨 / 唔肯定
- 篩選：全部 / 只睇跌穿 baseline / 有貨 / 冇貨，仲可以搜尋產品名

PWA 唔需要 backend，純粹讀 `data/latest.json` 同 `data/history.json`。

> 注意：呢個 repo 係 private，但 GitHub Pages 出嚟嘅網頁本身係公開連結，任何人有連結都開到。如果唔想公開產品清單，唔好開 Pages，或者改用 public repo 之前先諗清楚。

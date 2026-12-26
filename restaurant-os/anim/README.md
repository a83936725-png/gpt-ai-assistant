# 動畫範本（Manim）

數字、流程和知識內容很難用一張表講清楚。這裡用 [Manim](https://www.manim.community/)（MIT 授權）做**固定的動畫範本**：版面和動態先做好、不再改，每次只把**已核准的文字與數字**代入，產生可以傳到 LINE 群組、放進教育訓練的短影片。

```
系統引擎（js/live.js、live-why.js）
   │  export.cjs：算出要放進動畫的文字和數字，對帳（加減要剛好）
   ▼
data/日期.json  ──▶  approve.cjs：列出每一段文字、每一個數字給人看 → 核准（綁定檔案的 SHA-256）
   │                                                   │
   ▼                                                   ▼
render.py：沒核准 → 拒絕（--draft 可以先看有「草稿・未核准」浮水印的版本）
           核准後被改過一個字 → 拒絕
           數字加不起來 → 連草稿都不產生
   ▼
templates.py（固定範本，裡面沒有任何店家的文字和數字）→ out/final/日期-段落.mp4
```

## 三種範本

| 範本 | 用在 | 這次的範例 |
|---|---|---|
| **Waterfall**（數字） | 金額一段段扣下來 | 12 月損益：營收 → 扣食材、人力、抽成、其他 → 扣掉變動成本後 → 扣固定成本 → 淨利，金額從 0 數上去 |
| **Flow**（流程） | 一件事走過幾個步驟 | 一件客訴從登記到結案：登記 → 指派負責人 → 處理中 → 結案 → 補償記到支出 → 寫下預防做法，每一步亮起來顯示件數 |
| **Why**（知識） | 一個數字從哪些數字來、怎麼算、代表什麼 | 主要成本率、月底預估淨利（直接用系統每個數字的「怎麼算」說明） |

每段影片右下角都標出資料來源（哪家店、哪天幾點、試用資料或備份檔）和核准人。

## 怎麼用

在專案根目錄：

```bash
pip install -r restaurant-os/anim/requirements.txt
```

```bash
node restaurant-os/anim/export.cjs --date 2026-12-05 --time 22:00
```

```bash
python3 restaurant-os/anim/render.py restaurant-os/anim/data/2026-12-05.json --draft
```

```bash
node restaurant-os/anim/approve.cjs restaurant-os/anim/data/2026-12-05.json --by 你的名字
```

```bash
python3 restaurant-os/anim/render.py restaurant-os/anim/data/2026-12-05.json
```

- 正式資料：在系統「設定 → 匯出備份」下載備份檔，用 `--state 備份檔.json` 匯出。
- 想解釋別的數字：`--why prime,plProj,contrib`（系統裡數字說明的代號）。算式超過 5 行、來源超過 5 個的說明放不下，匯出會直接說不做，不會偷偷刪掉結果那一行；金額的加減請用瀑布圖。
- 畫質：`--quality l|m|h`（480p／720p／1080p，預設 720p）。只做其中幾段：`--only waterfall,why-prime`。

## 規則

1. **範本固定**：`templates.py` 只有版面、顏色、動態；所有字和數字都從資料檔來（測試會檢查範本裡去掉註解後沒有任何中文）。
2. **只用核准過的內容**：核准紀錄記下誰、什麼時候、核准的那份檔案的 SHA-256；資料檔改了一個字，舊的核准就不算數。核准要由人看過核准單再做。
3. **兩次對帳**：匯出時（Node）和產生影片前（Python）各對一次：瀑布圖加減剛好等於淨利、淨利跟系統「財務」頁顯示的一樣、每個金額照系統格式寫出來和資料裡的字一樣、客訴「處理中＋結案＝登記」、補償金額等於支出裡記的客訴補償。
4. 這個資料夾不上線（`.vercelignore`），影片在 `out/`（不進版本控制）。

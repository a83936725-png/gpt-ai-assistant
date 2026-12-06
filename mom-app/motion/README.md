# 易家做媽媽 動畫範本（Manim）

數字、流程和知識內容不好用文字說清楚，所以用 [Manim](https://www.manim.community/)（MIT 授權）做成短動畫。做法：**範本先固定，再代入已核准的文字與數字。**

- **範本**（`templates.py`）：版面、配色（跟 App 同一組品牌色）、字型、動畫節奏都寫死，所以每支動畫看起來一致。
- **內容**（`content/*.json`）：只放文字、數字、來源和核准紀錄。改內容不用碰程式。
- **輸出**（`render.py`）：先檢查內容，通過才代入範本，輸出 1080×1920 直式 MP4 和一張封面 PNG，可以直接放 IG／FB 限時動態或傳 LINE。

## 三種範本

| `template` | 適合 | 內容欄位 |
|---|---|---|
| `number` | 一個重要數字 | `title`、`number`、`unit`、`caption` |
| `steps` | 流程、時程 | `title`、`steps`（3–6 個，每個有 `when`、`what`，重點步驟加 `"highlight": true`） |
| `facts` | 知識重點 | `title`、`subtitle`（可省略）、`facts`（2–4 個，每個有 `head`、`body`） |

每個內容檔都要有 `source`（資料來源），可加一行 `note`（例如「實際時程依醫師安排」）。範例在 `content/`。

## 核准流程

1. 寫好或修改內容檔，`approved` 先留空。
2. 用草稿模式輸出，給負責的人（品牌、法務或醫護顧問）看。畫面右上角會有「草稿・未核准」標籤，中間有淡淡的斜字浮水印。
3. 核准後，在內容檔填上核准人和日期：
   ```json
   "approved": { "by": "王小明（品牌部）", "date": "2026-12-06" }
   ```
4. 再輸出一次，就是沒有浮水印的正式版。之後內容只要改了任何一個字，就把 `approved` 清空，重新核准。

## 自動擋下來的情況

- 沒有核准人或日期（草稿模式除外）、沒有資料來源。
- 字數超過上限：範本版面是固定的，超過就請改短。上限內字比較長的那一格會自動縮小，不會超出畫面。

  | 欄位 | 上限 | 欄位 | 上限 |
  |---|---|---|---|
  | `title` | 12 | `subtitle` | 16 |
  | `caption` | 16 | `unit` | 3 |
  | `source` | 24 | `note` | 24 |
  | `when` | 8 | `what` | 13 |
  | `head` | 10 | `body` | 16 |

  中文和全形字算 1，英文和數字算 0.5。
- 數字不是數字，或步驟、重點的個數不對。
- 出現療效或保證類字眼（食品安全衛生管理法第 28 條）：療效、治癒、根治、治療、藥效、保證、神效、百分之百、改善體質、增強免疫。

`examples/bad-example.json` 是一個故意寫錯的檔案，可以看看它會被怎麼擋下來。

## 怎麼輸出

第一次先裝好需要的東西：

```bash
sudo apt-get install -y libpango1.0-dev pkg-config ffmpeg fonts-noto-cjk
```

```bash
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
```

然後：

```bash
.venv/bin/python render.py content/*.json --check
```

```bash
.venv/bin/python render.py content/*.json --draft
```

```bash
.venv/bin/python render.py content/prenatal-14.json
```

第一行只檢查不輸出，第二行輸出草稿，第三行輸出已核准的正式版。檔案都在 `out/`，不會進版本控制。加 `--quality l` 可以更快地輸出低解析度預覽。

這個資料夾不會部署到正式網站（`.vercelignore` 排除，伺服器也會對 `/mom-app/motion/` 回 404）。

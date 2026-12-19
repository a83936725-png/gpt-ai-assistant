# 進出口小三通管理系統（Mini Trade OS）

給兩位業務使用的小型進出口管理系統：詢價、廠商比價（范范／小小）、報價、成交、出貨、客戶請款、廠商結帳、收付款、行事曆提醒、報表，全部在同一個系統裡完成，資料存在雲端資料庫，換電腦、換手機都看得到。

- 介面：繁體中文、深藍側邊欄、手機可直接拍照上傳
- 操作：大部分欄位都是「按一下就選好」的按鈕（幣別、計價方式、狀態、日期 +3／+7 天、常用客戶、常用地點…）
- 金額：全部用精確小數計算，不同幣別不直接相加（依當時記錄的匯率換算台幣，或分幣別顯示）
- 時區：Asia/Taipei

## 功能一覽

| 模組 | 重點 |
| --- | --- |
| 快速報價表 | 仿照原本的 Excel 報價表：一列一筆貨，欄位「客戶、品名、詢價時間、提貨時間、貨重／材積、進／出口、范范、小小、ETA、賣價」；**范范、小小的價格並排填在同一列**（各自可選台幣／人民幣／美元，外幣另外顯示約合台幣），換算台幣後用綠色打勾標出比較便宜的那家——只是標示，不會自動選廠商；改價格另存新版本、清空價格移到資源回收筒；沒有成本權限的人只看得到「✓ 已報價」；依月份切換、可下載同樣格式的 Excel（便宜的那格綠底）；點一列就能上傳貨物照片（手機可以直接拍照，新增時可以先選照片、儲存後自動上傳），表上直接看到縮圖；上方與首頁的「新增一列」直接打開空白列。報價單打開時，每一列可以預覽、做報價單；上方篩選按鈕：全部、還缺廠商價格、哪家比較便宜、還沒填賣價（只是篩選，不會選廠商）；新增時可按「儲存，再新增一筆」，同一個客戶連續記好幾筆貨；手機的「儲存」固定在畫面下方 |
| 首頁儀表板 | 本月快速報價表（本月筆數、還缺廠商價格、哪家比較便宜、還沒填賣價，點了直接打開篩選好的報價表；最近 5 筆點了直接打開那一列）；只記成本、還沒成交時，成交／出貨／請款的數字先收起來；有成交後顯示今日待辦、本月詢價／成交、待出貨／已出貨、待請款／已請款未收／逾期、范范／小小待結帳、本月營收／成本／毛利、近期結帳請款日、月曆；每張卡片都可點進明細 |
| 手機 | 下方快捷列：首頁、報價表、＋新增（直接打開空白列）、行事曆、選單；打字時快捷列自動藏起來，不擋鍵盤 |
| 詢價管理 | 自動編號、多張照片、來源（LINE／Teams／電話／其他）、進出口、運輸方式（可自訂）、多筆不同尺寸貨物，材積 CBM＝長×寬×高÷1,000,000 自動試算；預估尺寸與實際尺寸分開保存 |
| 廠商成本比價 | 同一筆詢價可記錄多家廠商成本、保留歷史版本，並排比較；由您自行決定合作廠商（系統不會自動選、不會自動寄出） |
| 報價管理 | 左邊填寫、右邊即時預覽（客戶版／內部版，手機按「預覽」）；一鍵套用「常用組合」或這位客戶上次的報價；額外收費點一下加入並帶入上次金額；付款方式、稅別、折扣（95 折、9 折、抹零）、成本加成都用按鈕；從快速報價表做報價單會帶入賣價；從詢價帶入資料、自動算預估成本／毛利／毛利率；內部版與客戶版分開（客戶版不顯示廠商、成本、毛利）；列印／PDF、Excel、複製文字；改版另存新版本，不覆蓋舊版；一鍵轉成交；報價清單點一下就在右邊預覽，直接列印、複製文字、標記已發送、轉成交；報價單樣式（標題：報價單／估價單／報價確認單、主色、要不要顯示貨物明細、條款、匯款資訊、簽章欄），樣式只改外觀、不動已存的報價內容 |
| 成交／出貨 | 鎖定採用的報價版本與廠商；出貨資料、實際尺寸重量、實際運費；填入「實際出貨日」才產生應收與應付 |
| 客戶請款 | 待請款／已請款／部分收款／已收款／逾期；依客戶請款週期與付款期限；出貨**不會**自動標記已請款或已收款 |
| 廠商結帳 | 范范、小小完全分開；每月結帳單（明細、合計、歷史保存、Excel／PDF）；對帳與差額、金額調整（只能新增）、分次付款；同一筆出貨不會被結兩次；鎖定後不能修改（管理者可解除並留下紀錄） |
| 行事曆 | 月／週／日檢視；請款、收款、出貨、到貨、報價到期、結帳、付款自動出現；自訂事件可重複、可設提前 0／1／3／7 天提醒 |
| Email 提醒 | 每天早上 9 點（台灣時間）檢查並寄出；記錄寄送時間、收件人、結果，不會重複寄 |
| 報表中心 | 月報、成交率、客戶、應收帳齡、出貨、廠商、結帳；可選日期區間並匯出 Excel |
| 系統設定 | 示範資料（正式網站第一次由管理者打開首頁或快速報價表時，會自動放入一次，首頁會顯示提示；清除後不會再自動放回。也可以在這裡一鍵放入 5 筆範例：范范／小小價格、人民幣／美元、示範照片；編號「示範-」開頭、客戶名稱有「（示範）」，不會用掉正式編號；看完一鍵清除，只清示範資料）、功能開關（詢價管理、報價單可以先藏起來，預設只記成本；隱藏不會刪資料，成交要從報價單轉，所以要成交時請打開報價單）、帳號與權限（是否可看成本）、計費規則（材積算法、最低計費、進位）、結帳規則（每月幾號提醒、截止日）、報價預設值（有效天數、條款、抬頭下方公司資訊、匯款資訊）與預設樣式、提醒、編號、操作紀錄、資源回收筒、備份與還原 |

> 范范／小小的實際材積公式、最低計費與「每月 25 號是否就是結帳截止日」尚待確認，目前都是**可在系統設定修改**的暫定值，沒有寫死在程式裡。

## 部署到 Vercel ＋ Supabase（建議）

### 1. 建立 Supabase 資料庫
1. 到 <https://supabase.com> 建立專案，區域建議選 **Northeast Asia (Tokyo)**。
2. 進入 **Project Settings → Database → Connection string**，複製 **Transaction pooler** 的連線字串（port 6543），把 `[YOUR-PASSWORD]` 換成建立專案時設定的資料庫密碼。這就是 `DATABASE_URL`。
3. （選填）照片改存 Supabase Storage：在 **Project Settings → API** 複製 Project URL（`SUPABASE_URL`）與 `service_role` key（`SUPABASE_SERVICE_ROLE_KEY`）。系統會自動建立私人的 `trade-os` bucket。不設定的話照片會存在資料庫裡，一樣永久保存。

### 2. 建立 Vercel 專案
1. 在 Vercel 匯入這個 GitHub repository。
2. **Root Directory 設為 `trade-os`**（很重要）。Framework 會自動偵測為 Next.js。
3. 在 **Settings → Environment Variables** 填入（完整說明見 `.env.example`）：

| 變數 | 必填 | 說明 |
| --- | --- | --- |
| `DATABASE_URL` | ✅ | Supabase 連線字串 |
| `CRON_SECRET` | ✅ | 一串長亂碼，每日提醒排程驗證用 |
| `APP_URL` | 建議 | 系統網址，例如 `https://xxx.vercel.app`（Email 連結用） |
| `SETUP_KEY` | 建議 | 第一次開通時要輸入的開通碼，防止別人搶先開通 |
| `APP_SECRET` | ✅ | 一串長亂碼，用來加密保存在系統裡的寄信密碼（設定後不要更換，換了要重填寄信帳號） |
| `BLOB_READ_WRITE_TOKEN` | 建議 | 連結 Vercel Blob 後自動產生；照片存 Vercel Blob 私人空間 |
| `RESEND_API_KEY`、`MAIL_FROM` | 選填 | 改用 Resend 寄信（需驗證寄件網域）。一般直接在系統裡設定 Gmail 即可 |
| `NOTIFY_EMAIL` | 選填 | 提醒收件人（也可在系統設定修改） |
| `APP_NAME` | 選填 | 系統名稱（也可在開通畫面或系統設定修改） |
| `SUPABASE_URL`、`SUPABASE_SERVICE_ROLE_KEY` | 選填 | 照片存 Supabase Storage |
| `SMTP_HOST`、`SMTP_PORT`、`SMTP_USER`、`SMTP_PASS` | 選填 | 用環境變數指定 SMTP（會優先於系統裡填的寄信帳號） |

4. 按 Deploy。建置時會自動建立／更新資料表（`npm run vercel-build` 會先執行資料庫 migration）。
5. `vercel.json` 已設定每天 01:00 UTC（台灣 09:00）執行提醒排程。

### 3. 第一次開通
1. 打開網站，會自動進入「開通系統」畫面。
2. 填入系統名稱、管理者帳號、密碼、提醒通知 Email（以及 `SETUP_KEY` 開通碼，如果有設定）。
3. 登入後到 **系統設定 → 帳號與權限** 新增另一位業務的帳號，並決定是否可以看成本與廠商結帳。
4. 到 **系統設定 → 計費規則**、**結帳規則** 確認范范／小小的實際規則。
5. 到 **系統設定 → Email 提醒**：
   1. 「寄信帳號」選 Gmail，填 Gmail 地址與 16 個字母的**應用程式密碼**（Google 帳戶 → 兩步驟驗證開啟 → 應用程式密碼），按「儲存並測試」。系統會先登入確認，成功才保存；密碼加密保存，畫面不會再顯示。
   2. 「通知 Email」填要收提醒的信箱。
   3. 按「寄測試信」確認收得到。

> 個人 Email、密碼、API Key 都只輸入在系統畫面或 Vercel 環境變數，不會寫進程式碼或 GitHub。

## 本機開發

需要 Node.js 20 以上與 PostgreSQL（或直接連 Supabase）。

```bash
cd trade-os
npm install
cp .env.example .env.local   # 填入 DATABASE_URL，APP_URL=http://localhost:3000
npm run migrate
npm run dev
```

## 測試

```bash
npm run typecheck   # TypeScript 型別檢查
npm test            # 單元測試：材積、計費重量、進位、報價、毛利、結帳期間、分次付款分配、重複事件
```

端對端完整流程測試（Playwright，真實資料庫與伺服器）：詢價 → 比價 → 報價（改版）→ 成交 → 出貨 → 請款 → 部分／全額收款 → 廠商結帳（對帳、鎖定、分次付款）→ 結案，並檢查未成交不進帳務、客戶版不含成本、權限、Excel、備份還原、所有頁面可正常開啟。

```bash
# 只能對「本機」資料庫執行，會清空資料
DATABASE_URL=postgres://postgres@localhost:5432/tradeos node scripts/reset-local-db.mjs --yes
npm run dev                                   # 另一個終端機
BASE_URL=http://localhost:3000 npm run e2e
```

快速報價表、左側選單、報價單預覽、貨物照片與示範資料測試（先重設本機資料庫；會另存截圖與範例 Excel，依序接著跑）：

```bash
BASE_URL=http://localhost:3000 DATABASE_URL=postgres://postgres@localhost:5432/tradeos node tests/e2e/quick-sheet.mjs
BASE_URL=http://localhost:3000 DATABASE_URL=postgres://postgres@localhost:5432/tradeos node tests/e2e/quote-form.mjs
BASE_URL=http://localhost:3000 DATABASE_URL=postgres://postgres@localhost:5432/tradeos node tests/e2e/demo-photos.mjs
```

自動放入示範資料測試（正式網站預設開啟；本機要另外重設資料庫，並用 `DEMO_AUTOSEED=1 npx next dev` 啟動伺服器，其他測試則不要帶這個設定。想在正式網站關掉，可以在 Vercel 設 `DEMO_AUTOSEED=0`）：

```bash
BASE_URL=http://localhost:3000 DATABASE_URL=postgres://postgres@localhost:5432/tradeos node tests/e2e/demo-auto.mjs
```

Email 設定測試（用本機假的寄信伺服器，不會真的寄信）：

```bash
python3 -m pip install aiosmtpd && python3 tests/e2e/fake_smtp.py /tmp/mail.jsonl   # 另一個終端機，使用 587 埠
BASE_URL=http://localhost:3000 MAIL_LOG=/tmp/mail.jsonl DATABASE_URL=postgres://postgres@localhost:5432/tradeos node tests/e2e/mail-flow.mjs
```

## 資料安全

- 密碼以 bcrypt 雜湊保存；登入失敗多次會暫時鎖定；登入 Cookie 為 HttpOnly。
- 資料庫連線字串、API Key 只在伺服器端使用，不會送到瀏覽器。
- 在系統裡填的寄信密碼用 AES-256-GCM 加密（金鑰是 `APP_SECRET`），畫面不會再顯示，也不會出現在資料備份檔。
- 沒有成本權限的帳號看不到廠商成本、毛利與廠商結帳，也不能匯出相關 Excel。
- 所有新增、修改、刪除、匯出都有操作紀錄；報價版本、結帳調整、操作紀錄由資料庫強制不可修改。
- 刪除採「軟刪除」，可在資源回收筒復原。
- 系統設定 → 備份與還原：可下載完整 JSON 備份（可含照片），也可從備份還原。Supabase 本身也有每日備份。

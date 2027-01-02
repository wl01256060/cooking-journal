# 料理人之路 — 工作流程

個人料理學習紀錄網站（純靜態，GitHub Pages）。使用者用繁體中文溝通。
網站：https://wl01256060.github.io/cooking-journal/（repo `wl01256060/cooking-journal` 必須是 **public**；GitHub 免費方案的私人 repo 不能用 Pages，改成 private 網站會變 404。2026-10 曾發生過，已改回 public 並重開 Pages）
**commit 後一律直接 push 到 `main`**（網站從 main 發佈；雲端工作階段被指定其他分支時也一樣推 main，使用者 2026-12 指示）。
所有成就都在 `js/app.js` 的 `compute()` 由資料即時計算，不存檔。

## 資料
- `data/recipes.json`：食譜陣列（唯一資料來源）。欄位參考現有的食譜（例如 `one-pan-lemon-cream-pasta`）。
  - `techniques` 只能用：煎 炒 煮 燉 烤 蒸 炸 拌 滷 烘焙（技能樹）
  - `seasons`：只有真的是當季料理才填（春/夏/秋/冬），用於四季徽章；不分季節就給 `[]`
  - `difficulty`：1 簡單 / 2 中等 / 3 挑戰
  - 不要寫調理時間（沒有 `time` 欄位，使用者不需要）
  - `steps` 裡用到食材時要寫出份量，例如「放入義大利麵（120 g）」，讓使用者不用對照食材表；份量是「適量」的就不寫
  - 不要寫「待確認」（沒有 `pending` 欄位）；影片沒給份量就寫「適量」，不用另外說明
  - 同一道菜的不同做法：每個做法各自一筆食譜，填相同的 `dish`（道名，例如「義大利肉醬麵」）和短的 `version`（作者，例如「克里斯」）。列表一道菜一張卡片，詳細頁可切換做法；熟練度星星、圖鑑、拿手菜徽章都以整道菜計算。完成照片記在實際做的那個版本（不確定就問使用者）
  - 使用者說「新增一種做法」或新食譜跟現有的菜明顯是同一道時，用 `dish` 歸在一起（後者先問使用者）
- `data/config.json`：起算日、休假券、稱號、獎勵、`claims`（已兌現的獎勵）

## 1. 使用者給 YouTube 網址 → 新增食譜
使用者可能一次給很多個：全部整理完再一起 commit + push。一支影片有多道料理要**分開成多筆**；使用者說只要其中某道就只記那道。
1. `tools/fetch_video.sh <url> --frames`（會自動去掉 `list=` 參數）
   → `.work/<id>/` 內有 meta.txt、description.txt、transcript.txt（字幕或 Whisper 轉錄）、frames/（每 8 秒一張）
2. 找份量的地方（依序）：說明欄 → 畫面上的文字 → 片尾的材料表 → Shorts 的置頂留言
   - 畫面：`tools/contact_sheets.sh <id>` 產生 `.work/<id>/sheets/s_XX.jpg` 再讀圖；字太小就用 ffmpeg crop 放大單張
   - 詹姆士的影片：片頭約 12～22 秒有材料表，只出現幾秒，每 8 秒一張會漏掉，要用 `fps=1` 重新擷取這一段
   - Shorts 留言：`yt-dlp --skip-download --write-comments --extractor-args "youtube:max_comments=20;comment_sort=top" -o c <url>`，看 `c.info.json` 裡 `author_is_uploader` 的留言
   - Shorts 太短，畫面用 `fps=1/2` 重新擷取
3. 整理成 recipe（外語翻成繁體中文），寫成 JSON 陣列檔後 `python3 tools/add_recipes.py <file>`。id 用英文 kebab-case，`addedAt` 填今天。Whisper 會有錯字，要依常識校正。
4. commit + push

## 2. 使用者給完成照片 → 標記完成
`python3 tools/complete.py <recipe_id> <照片> [--date YYYY-MM-DD] [--note ..] [--improve ..] [--variation ..] [--rating 1-5]`
（自動壓縮、支援 HEIC）。完成後告訴使用者：累計次數、熟練度、有沒有解鎖新獎勵／徽章／稱號、離下一個獎勵還差幾道。
然後 commit + push。

### 沒有食譜的料理（自由料理）
使用者做了沒有食譜的菜也可以上傳。recipe_id 不存在時加 `--name` 會自動建立 `freestyle: true` 的食譜再標記完成：
`python3 tools/complete.py <新id> <照片> --name 料理名 --emoji 🍳 --category 家常菜 --techniques 炒 [--ingredients 白飯,雞蛋] [--seasons 秋] [--difficulty 1] [--description 一句話]`
- 看照片和使用者描述推測 emoji、分類、技法、食材；不確定的就不填
- 同一道自由料理再做一次，用同一個 id 呼叫（不用再加 --name）
- 自由料理一樣算完成次數、圖鑑、技能樹、徽章；網頁上有「自由料理」標籤（標籤裡不放 emoji），沒有影片/步驟的區塊會自動隱藏

## 本週計劃 / 購物清單（網頁功能）
- 計劃與購物清單打勾都存在使用者瀏覽器的 localStorage（`plan:v1`、`need:v1`；勾選 = 這次要買，複製時只複製勾選的），不在 repo 裡，Claude 讀不到也不用改
- 使用者主要用手機操作；不自動清空；不跟成就系統連動
- 自由料理（沒有食材表）不能加入計劃
- 購物清單：同名食材合併、單位相同且是整數/小數才加總；調味料（`PANTRY` 正則）另列；水類不列

## 3. 兌現獎勵
在 `config.json` 的 `claims` 加上 `"<reward key>": { "date": "YYYY-MM-DD" }`。
key：累計型用 id（如 `c26`），每年型用 `attendance-2027`、`seasons-2027`。

## 預覽
`python3 -m http.server 8765` 後開 http://localhost:8765（加 `?demo` 看假資料）。
改了 css/js 要把 index.html 裡的 `?v=` 版本號加一，避免快取。

## 設計稿（Figma）
https://www.figma.com/design/Cbe3q3KlHBUpzl3Z12pMJ6/cooking-journal
- 用 Figma 帳號 selena.na@titansoft.com.sg 連線才有編輯權限
- 只有一頁「Screens」：左邊是 4 個頁面 × 3 個斷點（1280 / 768 / 375），右邊「🧩 Components」區是所有元件（使用者要求元件和畫面放同一頁）；另有 Variables（Color、Radius）與 Text/Paint/Effect Styles
- 使用者改完設計後：用 get_design_context / get_screenshot / get_variable_defs 讀取差異，對應改 `css/style.css`（變數名稱與 CSS `:root` 對應）和 `js/app.js` 的版面，記得調 `index.html` 的 `?v=`

# 籃球球隊架構模擬 — 階段 1

狀態：資料層完成，網頁建置中（artifact：籃球球隊架構模擬）。

## 檔案
- `src/types.ts` — 完整資料模型（League／Team／Player／Contract／DraftPick／DraftProspect／Staff／Game／Season／Transaction／Award／HistoryRecord／GameEvent）
- `src/config.ts` — 平衡設定檔（2026-27 薪資帽 $164,961,000、奢侈稅線 $200,428,000、最低薪資線 $148,465,000）
- `src/lib/ratings.ts` — 能力值換算公式＋Overall 校準
- `src/lib/validate.ts` — 匯入驗證器＋薪資檢查
- `src/lib/`、`tests/validate.test.ts` — 單元測試 13 項（`node --test tests/validate.test.ts`），全過
- `scripts/assemble.ts` — 東西區 raw 名單 → 驗證 → 換算 → 輸出（`node scripts/assemble.ts`）
- `data/roster-2026-27.json`／`.csv` — 最終名單 586 人（30 隊 528 人：標準 434＋雙向 94；自由球員池 36 人；G League 池 22 人）
- `data/IMPORT_FORMAT.md` — JSON／CSV 匯入格式
- `data/QUALITY_REPORT.md` — 每隊薪資與品質報告
- `data/roster-east-raw.json`、`roster-west-raw.json`、`roster-*-notes.md`、`east-part*.json` — 研究原始檔與筆記

## 名單快照
- 基準：2026-12-07 當日名單（季中），非開季日。
- Overall 分布（2026-12-07 第二次校準後）：中位數 75、最高 97、最低 55；≥90 共 20 人（Cade／Jokic／Luka／SGA 97、Wemby 96、Maxey 95）。
- 已知限制：26 人無 2025-26 出賽數據（能力值以位置先驗估算，可能低估）；Giannis（36 場）、Curry（43 場）因樣本小被往下拉；wingspan 全部未知；13 名雙向球員年薪以 $636,000 估算；灰熊總薪資 $119.8M 低於最低薪資線（重建期原貌）。
- 重磅交易皆經 Reuters／ESPN／AP 交叉確認：Giannis→熱火、Jaylen Brown＋LeBron→76 人、Trae Young＋AD→巫師、Kawhi→暴龍、Harden→騎士、Morant→拓荒者、LaMelo→灰狼。

## 待做（下一階段前）
- 網頁建好後親自開頁驗證：選隊、匯入、陣容頁、球員詳情雷達圖、薪資橫條、IndexedDB 存檔讀檔。
- 階段 2 以後才做：賽程、比賽模擬、交易、選秀等。

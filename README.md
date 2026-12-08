# 籃球球隊架構模擬 — 階段 2（賽程＋比賽模擬＋排名）

狀態：階段 1 已確認，階段 2 邏輯層完成（測試 57/57 通過），未做 UI／artifact。階段 3 以後（季後賽、獎項、交易、選秀、成長、傷病）尚未開始。

## 檔案
- `src/types.ts` — 完整資料模型（League／Team／Player／Contract／DraftPick／DraftProspect／Staff／Game／Season／Transaction／Award／HistoryRecord／GameEvent）；階段 2 新增 Game.quarterScores／possessions、PlayerBoxScore.offReb／defReb／plusMinus
- `src/config.ts` — 平衡設定檔（2026-27 薪資帽 $164,961,000、奢侈稅線 $200,428,000、最低薪資線 $148,465,000；BALANCE.schedule 賽程日期、BALANCE.sim 全部模擬係數）
- `src/lib/ratings.ts` — 能力值換算公式＋Overall 校準
- `src/lib/validate.ts` — 匯入驗證器＋薪資檢查
- `src/lib/rng.ts` — 可設種子亂數（mulberry32；模擬全程只用它，不用 Math.random）
- `src/lib/schedule.ts` — 82 場賽程產生（對手分配、主客各 41、無連三天、背靠背 12–16、明星賽週空檔）＋validateSchedule
- `src/lib/rotation.ts` — 預設輪替（Overall＋位置排先發與 10 人輪替、目標分鐘總和 240）＋validateTargetMinutes
- `src/lib/sim.ts` — 回合制比賽模擬（96–102 回合、四節＋延長賽、32 項細項能力值、疲勞、主場優勢、完整 box score、簡易文字轉播）
- `src/lib/standings.ts` — 排名＋NBA Tiebreaker＋季後賽種子（1–6 直接晉級、7–10 附加賽只顯示）
- `src/lib/seasonStats.ts` — 球員賽季數據彙總、排行榜、聯盟平均
- `src/lib/season.ts` — 推進（simulateDay／simulateUntil，可中途停止）
- `tests/` — 單元測試 57 項全過（`node --test tests/validate.test.ts tests/schedule.test.ts tests/rotation.test.ts tests/sim.test.ts tests/standings.test.ts`；注意：直接傳 `tests/` 目錄會失敗，是 Node CLI 問題，須明確列出檔案）
- `scripts/assemble.ts` — 東西區 raw 名單 → 驗證 → 換算 → 輸出（`node scripts/assemble.ts`）
- `scripts/calibrate-phase2.ts` — 10 季校準（`node scripts/calibrate-phase2.ts [種子...]`，預設種子 1–10；結果見 scripts/calibration-results.json）
- `data/roster-2026-27.json`／`.csv` — 最終名單 585 人（30 隊 528 人：標準 434＋雙向 94；自由球員池 36 人；G League 池 21 人）
- `data/IMPORT_FORMAT.md` — JSON／CSV 匯入格式
- `data/QUALITY_REPORT.md` — 每隊薪資與品質報告
- `data/roster-east-raw.json`、`roster-west-raw.json`、`roster-*-notes.md`、`east-part*.json` — 研究原始檔與筆記

## 階段 2 校準結果（10 季，種子 1–10，Node 實測）
整季模擬平均 3.1 秒（1230 場）。聯盟平均 15 項指標全部落在目標範圍內：得分 112.0（110–118）、回合 101.1（96–102）、FG% 47.6%（45–48%）、三分出手 35.3（33–40）、三分命中率 35.1%（34–37%）、罰球命中率 77.8%（76–80%）、籃板 44.5（42–46）、助攻 28.8（24–29）、失誤 13.4（12–15）、抄截 7.4（7–9）、阻攻 4.9（4–6）；得分王 31.2（30–35）、20+ 分球員 25.3 人（25–40）、籃板王 11.6（11–14）、助攻王 9.0（9–11）。完整表格與前 10 名見 `~/workspace/research_notes/basketball-sim-phase1/phase2-design.md`。
薄弱處：助攻 28.8 貼近上限（assistRate 0.69 高於真實 NBA 約 0.62，是為拉助攻王而刻意調高）；助攻王 9.0 與 20+ 球員 25.3 恰在下限；弱隊頭號得分手偏低（絕對 Overall 加權所致，正確修法是隊內相對 usage，屬模擬邏輯改動，留待以後）。

## 名單快照
- 基準：2026-12-07 當日名單（季中），非開季日。
- Overall 分布（2026-12-07 第二次校準後）：中位數 75、最高 97、最低 55；≥90 共 20 人（Cade／Jokic／Luka／SGA 97、Wemby 96、Maxey 95）。
- 已知限制：26 人無 2025-26 出賽數據（能力值以位置先驗估算，可能低估）；Giannis（36 場）、Curry（43 場）因樣本小被往下拉；wingspan 全部未知；13 名雙向球員年薪以 $636,000 估算；灰熊總薪資 $119.8M 低於最低薪資線（重建期原貌）。
- 重磅交易皆經 Reuters／ESPN／AP 交叉確認：Giannis→熱火、Jaylen Brown＋LeBron→76 人、Trae Young＋AD→巫師、Kawhi→暴龍、Harden→騎士、Morant→拓荒者、LaMelo→灰狼。

## 待做（下一階段前）
- 網頁建好後親自開頁驗證：選隊、匯入、陣容頁、球員詳情雷達圖、薪資橫條、IndexedDB 存檔讀檔。
- 階段 2 以後才做：賽程、比賽模擬、交易、選秀等。

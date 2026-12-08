# 籃球球隊架構模擬 — 階段 2（賽程＋比賽模擬＋排名）

狀態：階段 1 已確認，階段 2 邏輯層完成（測試 65/65 通過），未做 UI／artifact。階段 3 以後（季後賽、獎項、交易、選秀、成長、傷病）尚未開始。2026-12-08 階段 2 修正（第 1 步）：出手傾向（usage＋五種出手比例，見下）與輪替硬性把關（目標分鐘總和 ≠ 240 拒絕執行）已上線。

## 檔案
- `src/types.ts` — 完整資料模型（League／Team／Player／Contract／DraftPick／DraftProspect／Staff／Game／Season／Transaction／Award／HistoryRecord／GameEvent）；階段 2 新增 Game.quarterScores／possessions、PlayerBoxScore.offReb／defReb／plusMinus
- `src/config.ts` — 平衡設定檔（2026-27 薪資帽 $164,961,000、奢侈稅線 $200,428,000、最低薪資線 $148,465,000；BALANCE.schedule 賽程日期、BALANCE.sim 全部模擬係數）
- `src/lib/ratings.ts` — 能力值換算公式＋Overall 校準＋出手傾向推算（computeTendencies／estimateTeamPpg／enrichPlayer 補算 tendencies）
- `src/lib/validate.ts` — 匯入驗證器＋薪資檢查
- `src/lib/rng.ts` — 可設種子亂數（mulberry32；模擬全程只用它，不用 Math.random）
- `src/lib/schedule.ts` — 82 場賽程產生（對手分配、主客各 41、無連三天、背靠背 12–16、明星賽週空檔）＋validateSchedule
- `src/lib/rotation.ts` — 預設輪替（Overall＋位置排先發與 10 人輪替、目標分鐘總和 240）＋validateTargetMinutes
- `src/lib/sim.ts` — 回合制比賽模擬（96–102 回合、四節＋延長賽、32 項細項能力值、疲勞、主場優勢、完整 box score、簡易文字轉播）；持球／出手以 usage 為主加權、出手方式以球員傾向比例為主抽（能力值只作輕微調節）；輪替硬性把關 canSimulate(plan)（總和 ≠ 240 拒絕執行，UI 按鈕 disabled 用 ok、提示用 issues）
- `src/lib/standings.ts` — 排名＋NBA Tiebreaker＋季後賽種子（1–6 直接晉級、7–10 附加賽只顯示）
- `src/lib/seasonStats.ts` — 球員賽季數據彙總、排行榜、聯盟平均
- `src/lib/season.ts` — 推進（simulateDay／simulateUntil，可中途停止）
- `tests/` — 單元測試 65 項全過（`node --test tests/validate.test.ts tests/schedule.test.ts tests/rotation.test.ts tests/sim.test.ts tests/standings.test.ts tests/tendencies.test.ts`；注意：直接傳 `tests/` 目錄會失敗，是 Node CLI 問題，須明確列出檔案）
- `scripts/assemble.ts` — 東西區 raw 名單 → 驗證 → 換算 → 輸出（`node scripts/assemble.ts`）
- `scripts/calibrate-phase2.ts` — 10 季校準（`node scripts/calibrate-phase2.ts [種子...]`，預設種子 1–10；結果見 scripts/calibration-results.json）
- `data/roster-2026-27.json`／`.csv` — 最終名單 585 人（30 隊 528 人：標準 434＋雙向 94；自由球員池 36 人；G League 池 21 人）
- `data/IMPORT_FORMAT.md` — JSON／CSV 匯入格式
- `data/QUALITY_REPORT.md` — 每隊薪資與品質報告
- `data/roster-east-raw.json`、`roster-west-raw.json`、`roster-*-notes.md`、`east-part*.json` — 研究原始檔與筆記

## 階段 2 校準結果（10 季，種子 1–10，Node 實測，2026-12-08 修正第 2 步重跑）
整季模擬平均 3.9 秒（1230 場）。聯盟平均 15 項指標全部落在目標範圍內：得分 112.5（110–118）、回合 101.2（96–102）、FG% 47.2%（45–48%）、三分出手 36.9（33–40）、三分命中率 36.0%（34–37%）、罰球命中率 78.0%（76–80%）、籃板 44.9（42–46）、助攻 28.7（24–29）、失誤 13.3（12–15）、抄截 7.3（7–9）、阻攻 4.9（4–6）；得分王 30.9（30–35）、20+ 分球員 30.3 人（25–40）、籃板王 11.9（11–14）、助攻王 9.3（9–11）。完整表格、三分榜、逐季表、分差分布見 `~/workspace/research_notes/basketball-sim-phase1/phase2-design.md` §9，數字見 `scripts/calibration-results.json`。
薄弱處：助攻 28.7 與 FG% 47.2% 距上限不到 1 個單位（assistRate 0.69 高於真實 NBA 約 0.62，是為拉助攻王而刻意調高）；修正後助攻王 9.3、20+ 球員 30.3 人已脫離下限邊緣。

## 階段 2 修正第 2 步：分差分布與主場勝率（2026-12-08）
- 分差分布（12,300 場）：1–5 分 24.7%、6–10 分 22.1%、11–20 分 34.7%、21–30 分 15.3%、30+ 分 3.2%（目標 3–5%）、40+ 分 0.5%、最大分差 64 分、平均勝分差 12.6 分。主場勝率合計 55.5%（目標 54–58%），逐季 52.6–58.1%。
- 平衡調整：調前 30+ 8.7%、40+ 2.3%、最大 65 分。(1) `shotSkillSlope` 0.004→0.0028、`defenseSlope` 0.003→0.0021（效果有限，分差尾部主因是逐回合二項變異）；(2) 新增垃圾時間機制（第三節起領先 ≥20 分的進攻方命中率 ×0.78）；(3) `homeFgBoost` 0.012→0.015；(4) `usageSlope` 0.047→0.052（助攻王 8.8→9.3）。`strengthSlope` 未被程式讀取，是死設定。
- 三分榜（10 季平均）：出手 Doncic 990.9、SGA 962.0、Cade 956.2 顆／季；命中率 Kennard 42.6%、Tyson 41.1%、Hachimura 40.6%（門檻每季平均 ≥200 次出手）。長人三分：Kessler 7.1、Gobert 2.7、Allen 3.3、Towns 257.0、Jokic 378.4 顆／季。已知偏差：Lopez 嚴重低估（6.5 vs 真實約 300 顆／季）、榜頂 Doncic 12.1 顆／場偏高，見設計文件 §9.7。
- 測試 65/65 通過。平衡調整改判後一場測試賽打進延長賽，`tendencies.test.ts` 的寫死 240 分鐘斷言改為 240＋25×延長賽節數（sim 本身早已正確處理）。

## 出手傾向（2026-12-08，階段 2 修正第 1 步）
- 每位球員有 `tendencies`：usage（使用率 8–35）＋五種出手比例（三分／中距離／切入／低位／擋拆，加總為 1），全部標 `tendencySource: 'estimated'`，推算公式見 `src/lib/ratings.ts` computeTendencies，係數見 `BALANCE.tendencies`。
- usage＝6＋85×（ppg／同隊輪替預期總得分）；出手比例以位置先驗為底、細項能力值輕微調節。2025-26 數據沒有 FGA／3PA 等原始次數，全部是估算，不假裝實測。
- 關鍵約束：命中率絕不能當出手量。C 且 ppg＜15 者三分佔比上限 0.01（Kessler：三分命中率 75% 小樣本、threePoint 能力值 99，傾向三分僅 0.009，整季實測約 7 顆三分，舊版為 420 顆）；只有高得分長人（ppg≥18 且 threePoint 高，如 Towns 類型，傾向三分 0.19）才放寬到約 0.25–0.30。
- 舊資料相容：無 tendencies 的舊存檔／舊匯入，`enrichPlayer` 與模擬端開場（`resolveTeamTendencies`）都會以 computeTendencies 即時補算，不壞檔。
- 輪替硬性把關：任一隊目標分鐘總和 ≠ 240 時 `simulateGame` 拒絕執行（丟錯）；`canSimulate(plan)` 回傳 `{ ok, issues }` 供 UI 接按鈕 disabled＋提示文字。

## 名單快照
- 基準：2026-12-07 當日名單（季中），非開季日。
- Overall 分布（2026-12-07 第二次校準後）：中位數 75、最高 97、最低 55；≥90 共 20 人（Cade／Jokic／Luka／SGA 97、Wemby 96、Maxey 95）。
- 已知限制：26 人無 2025-26 出賽數據（能力值以位置先驗估算，可能低估）；Giannis（36 場）、Curry（43 場）因樣本小被往下拉；wingspan 全部未知；13 名雙向球員年薪以 $636,000 估算；灰熊總薪資 $119.8M 低於最低薪資線（重建期原貌）。
- 重磅交易皆經 Reuters／ESPN／AP 交叉確認：Giannis→熱火、Jaylen Brown＋LeBron→76 人、Trae Young＋AD→巫師、Kawhi→暴龍、Harden→騎士、Morant→拓荒者、LaMelo→灰狼。

## 待做（下一階段前）
- 網頁建好後親自開頁驗證：選隊、匯入、陣容頁、球員詳情雷達圖、薪資橫條、IndexedDB 存檔讀檔。
- 階段 2 以後才做：賽程、比賽模擬、交易、選秀等。

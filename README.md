# 籃球球隊架構模擬 — 階段 2（賽程＋比賽模擬＋排名）

狀態：階段 1 已確認，階段 2 邏輯層完成（測試 67/67 通過），未做 UI／artifact。階段 3 以後（季後賽、獎項、交易、選秀、成長、傷病）尚未開始。2026-12-08 階段 2 修正第 3 步：出手傾向改以 BRef 2025-26 真實出手數據為主（measured 464 人／estimated 121 人，見下），同步兩版的基礎數據已統一。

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
- `tests/` — 單元測試 67 項全過（`node --test tests/validate.test.ts tests/schedule.test.ts tests/rotation.test.ts tests/sim.test.ts tests/standings.test.ts tests/tendencies.test.ts`；注意：直接傳 `tests/` 目錄會失敗，是 Node CLI 問題，須明確列出檔案）
- `scripts/assemble.ts` — 東西區 raw 名單 → 驗證 → 換算 → 輸出（`node scripts/assemble.ts`）
- `scripts/calibrate-phase2.ts` — 10 季校準（`node scripts/calibrate-phase2.ts [種子...]`，預設種子 1–10；結果見 scripts/calibration-results.json）
- `data/roster-2026-27.json`／`.csv` — 最終名單 585 人（30 隊 528 人：標準 434＋雙向 94；自由球員池 36 人；G League 池 21 人）
- `data/IMPORT_FORMAT.md` — JSON／CSV 匯入格式
- `data/QUALITY_REPORT.md` — 每隊薪資與品質報告
- `data/roster-east-raw.json`、`roster-west-raw.json`、`roster-*-notes.md`、`east-part*.json` — 研究原始檔與筆記

## 階段 2 校準結果（10 季，種子 1–10，Node 實測，2026-12-08 修正第 3 步重跑）
整季模擬平均 3.9 秒（1230 場）。聯盟平均 15 項指標全部落在目標範圍內：得分 112.6（110–118）、回合 101.1（96–102）、FG% 47.4%（45–48%）、三分出手 36.6（33–40）、三分命中率 36.0%（34–37%）、罰球命中率 78.1%（76–80%）、籃板 44.8（42–46）、助攻 28.8（24–29）、失誤 13.3（12–15）、抄截 7.3（7–9）、阻攻 4.8（4–6）；得分王 32.8（30–35）、20+ 分球員 30.4 人（25–40）、籃板王 11.7（11–14）、助攻王 9.3（9–11）。完整表格、三分榜、逐季表、分差分布見 `~/workspace/research_notes/basketball-sim-phase1/phase2-design.md` §9，數字見 `scripts/calibration-results.json`。
薄弱處：助攻 28.8 與 FG% 47.4% 距上限不到 1 個單位（assistRate 0.69 高於真實 NBA 約 0.62，是為拉助攻王而刻意調高）；修正後助攻王 9.3、20+ 球員 30.4 人已脫離下限邊緣。

## 階段 2 修正第 3 步：傾向改以真實出手數據為主（2026-12-08）
- 研究：Basketball-Reference 2025-26 每場表（FGA／3PA／FTA）＋進階表（USG%），見 `~/workspace/research_notes/basketball-sim-phase1/shooting-attempts-2025-26.json`。覆蓋率 493／585 人（84.3%）；查不到的 8 人標 null，絕不編造。
- 重算：三分佔比＝`w × 實測(3PA/FGA) + (1−w) × 先驗`（`w = 總 FGA／(總 FGA＋200)`，先驗 threePoint 上限 75）；usage 以真實 USG% 為主（夾 [8, 40]）；其餘四項維持位置先驗 × 能力值微調。`tendencySource` 分 measured（464 人）／estimated（121 人：無數據 92 人＋G League 來源 29 人）。長人 ppg 硬上限只留給估算路徑。
- 同步調整：`pickAndRollMinThreeTendency` 0.05→0.10、`playTypeSkillAdjSlope` 0.2→0.1。
- 分差分布（12,300 場）：1–5 分 24.2%、6–10 分 21.9%、11–20 分 35.0%、21–30 分 15.1%、30+ 分 3.7%（目標 3–5%）、40+ 分 0.5%、最大分差 63 分、平均勝分差 12.8 分。主場勝率合計 55.9%（目標 54–58%），逐季 54.0–57.9%，10 季全部落在範圍內。
- 三分榜（10 季平均）：出手 Doncic 1089.1、Curry 1071.0、LaMelo 916.1 顆／季；命中率 Tyson 42.7%、Kennard 41.9%、Spencer 41.5%（門檻每季平均 ≥200 次出手）。長人三分：Kessler 42.9、Gobert 7.1、Allen 12.7、Towns 360.3、Jokic 466.2、Lopez 328.1、Duren 5.5 顆／季。Lopez／Duren 修正完成；殘留偏差：榜頂 Doncic 13.3 顆／場仍高於真實 10.8，主因是模擬罰球量僅真實一半致 FGA 膨脹，屬模擬層問題，不硬壓傾向，見設計文件 §9.7 第 5 項與 §9.8。
- 測試 67/67 通過（tendencies 新增 2 項：實測路徑關鍵球員、大小樣本縮估）。

## 出手傾向（2026-12-08，階段 2 修正第 3 步）
- 每位球員有 `tendencies`：usage（使用率）＋五種出手比例（三分／中距離／切入／低位／擋拆，加總為 1），分 `tendencySource: 'measured'`（464 人）／`'estimated'`（121 人），公式見 `src/lib/ratings.ts` computeTendencies，係數見 `BALANCE.tendencies`。
- measured：三分佔比以 BRef 2025-26 真實 3PA／FGA 為主、向位置先驗縮估（`w = 總 FGA／(總 FGA＋200)`，先驗 threePoint 上限 75）；usage 以真實 USG% 為主（夾 [8, 40]）。estimated（無數據者＋G League 來源）：usage＝6＋85×（ppg／同隊輪替預期總得分），夾 [8, 35]；C 另有長人三分 ppg 硬上限。中距離／切入／低位／擋拆四項 BRef 無拆分，一律位置先驗 × 能力值微調。
- 關鍵約束：命中率絕不能當出手量。Kessler：三分命中率 75%（5 場小樣本）、threePoint 能力值 99，傾向三分 0.068（縮估後），整季模擬約 43 顆三分（舊版 420 顆、硬上限版 7 顆）；仍高於生涯水準約 16 顆／季，原因是 5 場小樣本，如實註明，不硬湊。Lopez 傾向三分 0.434（舊版 0.011，整季約 328 顆，接近真實 315 顆）；Duren 0.006（舊版 0.130，整季約 5 顆）。
- 舊資料相容：無 tendencies 的舊存檔／舊匯入，`enrichPlayer` 與模擬端開場（`resolveTeamTendencies`）都會以 computeTendencies 即時補算（走估算路徑），不壞檔。
- 輪替硬性把關：任一隊目標分鐘總和 ≠ 240 時 `simulateGame` 拒絕執行（丟錯）；`canSimulate(plan)` 回傳 `{ ok, issues }` 供 UI 接按鈕 disabled＋提示文字。

## 名單快照
- 基準：2026-12-07 當日名單（季中），非開季日。
- Overall 分布（2026-12-07 第二次校準後）：中位數 75、最高 97、最低 55；≥90 共 20 人（Cade／Jokic／Luka／SGA 97、Wemby 96、Maxey 95）。
- 已知限制：26 人無 2025-26 出賽數據（能力值以位置先驗估算，可能低估）；Giannis（36 場）、Curry（43 場）因樣本小被往下拉；wingspan 全部未知；13 名雙向球員年薪以 $636,000 估算；灰熊總薪資 $119.8M 低於最低薪資線（重建期原貌）。
- 重磅交易皆經 Reuters／ESPN／AP 交叉確認：Giannis→熱火、Jaylen Brown＋LeBron→76 人、Trae Young＋AD→巫師、Kawhi→暴龍、Harden→騎士、Morant→拓荒者、LaMelo→灰狼。

## 待做（下一階段前）
- 網頁建好後親自開頁驗證：選隊、匯入、陣容頁、球員詳情雷達圖、薪資橫條、IndexedDB 存檔讀檔。
- 階段 2 以後才做：賽程、比賽模擬、交易、選秀等。

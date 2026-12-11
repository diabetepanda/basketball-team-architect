# 籃球球隊架構模擬 — 階段 9 修正回合

階段文字的唯一來源是 `src/config.ts` 的 `VERSION`（`VERSION.label`＝「階段 9 修正回合」，`phaseLabel()` 供介面端呼叫），首頁／說明頁／校準頁一律讀它，不要在任何地方寫死階段文字（舊版首頁仍寫「階段 4 第二輪修正」即是寫死所致）。

狀態：階段 1 已確認，階段 2 邏輯層完成（測試 72/72 通過），階段 3 邏輯層完成（測試 191/191 通過），階段 4 邏輯層完成（測試 279/279 通過），階段 4 修正回合完成（測試 316/316 通過：通縮修復＋選項稽核＋三項整合裁決＋完整流程實跑驗證），階段 4 第二輪修正完成（測試 337/337 通過：期望薪資薪資帽比例校準＋底線溢價、合約年份標錯／結束市場／Bird 邏輯層／AI 認領讓渡／生成球員中文名＋整合者補上 `proposeOffer` Bird 漏傳），**階段 5 邏輯層完成（測試 454/454 通過：交易＋AI 估價＋反作弊＋選秀權真實歸屬套用＋讓渡認領修正，10 季連跑交易 179 筆、截止日後交易 0 筆、違規 0 項、讓渡認領 18 人次）**，**階段 5 修正回合完成（測試 479/479 通過：休賽期交易後自動裁員＋開季強制裁員修掉名單溢出、選秀權 source 標示與顯示函式接線、逐日檢查 1703 天違規 0 天、完整流程重跑通過、10 季重跑交易 164 筆、違規 0 項、讓渡認領 25 人次）**，**階段 6 邏輯層完成（測試 581/581 通過：第一波新秀生成＋球探評估，第二波樂透＋選秀大會＋選後簽約＋流程整合，10 季連跑違規 0 項、明星留人 157/185、存檔壓縮後 5.71 MB，另含休賽期名單上限回歸修正）**，**階段 6 修正回合完成（測試 581/581：樂透 RNG 串流耦合修正、保護條款子句解析、資訊隱藏改整數區間、AI 選秀權重收斂＋選秀日交易估價修正、最低薪資線四項修正使補發歸零、存檔壓縮 10.25 → 5.71 MB、新秀合約保障日修正，10 季重跑見 `scripts/phase6b-ten-season-results.json`）**，**階段 7 邏輯層完成（測試 692/692 通過：成長／老化／傷病／訓練頁／退休＋階段 6 五項遺留修復，10 季連跑違規 0 項、明星留人 135/158、超稅平均 5.3 隊、存檔 5.75 MB，見 `scripts/phase7-ten-season-results.json`）**，**階段 7 修正回合（7b）完成（測試 704/704 通過：上場時間同步＋到頂不下漂＋單一能力上限 ±4＋永久下降錨定＋退休年輕保護 30 歲／70 分＋訓練主因覆核＋巔峰期成長加碼，10 季連跑均值 76.7→76.6、85+ 終點 43 人、90+ 每季都有、補發 $2.4M、超稅平均 7.4 隊、存檔 5.72 MB，見 `scripts/phase7b-ten-season-results.json`、十張表 `scripts/phase7b-ten-season-tables.md`、設計文件 `phase7-design.md` §11）**，**階段 7 第二輪修正（7c）完成（測試 720/720 通過：trade.ts 保護順延／轉輪合併後選秀權恢復可交易、長期無合約離開聯盟（海外）使人口 10 季 528→546 人、20 季 576 人、bust 前 5 順位 10 季 18.2%／20 季 19.4%、AI 雙向名額補滿、季後賽系列賽中傷癒歸隊、選秀天花板前四帶各 +3、100 季季後賽模擬首輪 1v8 有傷病 82.5%／無傷病 76.0%；20 季後段 85+ 23 人、90+ 2 人、超稅均值 4.2 隊未達目標，見 `scripts/phase7c-ten-season-results.json`、`scripts/phase7c-twenty-season-results.json`、`scripts/phase7c-playoff-100-results.json`、十張表 `scripts/phase7c-ten-season-tables.md`／二十張表 `scripts/phase7c-twenty-season-tables.md`、設計文件 `phase7-design.md` §11.11）**，**階段 7 第三輪修正（7d）邏輯層完成（測試 736/736 通過：假說探針判定 panda 的推測正確——開局真實球員均值 76.7、85+ 58 人，第 15–20 季生成球員均值 74.4、85+ 僅 3.9%，每屆 5 年後僅 1.6 人站上 85+；新秀天花板中後段再加碼＋即戰力全帶 +1＋巔峰期成長回調，20 季連跑均值 77.9→77.0、85+ 後 10 季 52–63 人、90+ 後 3 季 7–9 人、超稅平均 8.8 隊、補發 $0、bust 18.9%、違規 0 項；30 季連跑無緩慢漂移（後 10 季均值 77.2–77.5、85+ 48–56 人、90+ 8–16 人，終點 77.2／54／14，超稅平均 7.7 隊、bust 13.7%、落選 5 年後 ≥75 為 1/255）；雙向合約移除（在隊 528→453 人、75 人轉自由球員）；舊季比賽摘要壓縮後存檔 10 季 5.23 MB、20 季 7.58 MB、30 季 9.97 MB、50 季估算約 14.8 MB，見 `scripts/phase7d-twenty-season-results.json`、`scripts/phase7d-thirty-season-results.json`、四張表 `scripts/phase7d-twenty-season-tables.md`／`scripts/phase7d-thirty-season-tables.md`、設計文件 `phase7-design.md` §11.12）**，UI／artifact 已同步（完整版 artifact，見 `~/workspace/ts-spaces/lan-qiu-qiu-dui-jia-gou-mo-ni/DATA-PLAN.md` 2026-12-10 階段 7 第二輪修正回合（7c）條目）。階段 8（教練與職員、戰術、化學反應和士氣）與修正回合完成；階段 9（AI 球隊行為優化、事件通知、介面美化）邏輯層完成，見下。**階段 9 修正回合邏輯層完成（核心保留：自由離隊 11/86＝12.8%、提前續約成功 41 人次；定位遲滯加大＋切換窗口＋最短維持一季，20 季切換共 123 次；重建平均薪資佔帽 108.2% 明顯低於爭冠 121.3%；決策事件每日即時觸發暫停、資訊事件每日同步、球隊篩選含交易雙方；20 季連跑均值 76.7–78.3、85+ 55–76、90+ 8–31、超稅平均 9.4 隊、補發 $0、存檔 8.2 MB，見 `scripts/phase9b-twenty-season-tables.md` 與設計文件 §10；重建賣出核心校準成交 0 次，如實列於設計文件未達標項）**。2026-12-08 階段 4 整合：六項裁決、合約資料套用（BRef 435 人）、數字對齊（底薪表／雙向／新秀表）、10 季連跑（含休賽期，違規 0 項）、文件合併（`src/lib/salary.md` 併入 phase4-design.md §2 後刪除），見 `~/workspace/research_notes/basketball-sim-phase1/phase4-design.md`。修正回合見同文件 §12.4／§14 與 `phase4b-diagnosis.md`、`options-audit-2026-12-08.md`。第二輪修正見同文件 §12.5／§15（最新 10 季結果為 `scripts/phase4c-ten-season-results.json`）。階段 5 見同目錄 `phase5-design.md`（10 季結果為 `scripts/phase5-ten-season-results.json`、兩張表為 `scripts/phase5-ten-season-tables.md`；修正回合見同文件 §12，最新 10 季結果為 `scripts/phase5b-ten-season-results.json`、兩張表為 `scripts/phase5b-ten-season-tables.md`，表 A／表 B 資料結構亦在 `scripts/calibration-results.json` 的 `phase5bTenSeasonTables`）。階段 6 見同目錄 `phase6-design.md`（10 季結果為 `scripts/phase6-ten-season-results.json`、七張表為 `scripts/phase6-ten-season-tables.md`；完整流程實跑為 `scripts/phase6-verify-flow.ts`）。階段 7 見同目錄 `phase7-design.md`（10 季結果為 `scripts/phase7-ten-season-results.json`、八張表為 `scripts/phase7-ten-season-tables.md`；完整流程實跑為 `scripts/phase7-verify-flow.ts`）。

## 檔案
- `src/types.ts` — 完整資料模型（League／Team／Player／Contract／DraftPick／DraftProspect／Staff／Game／Season／Transaction／Award／HistoryRecord／GameEvent）；階段 2 新增 Game.quarterScores／possessions、PlayerBoxScore.offReb／defReb／plusMinus
- `src/config.ts` — 平衡設定檔（2026-27 薪資帽 $164,961,000、奢侈稅線 $200,428,000、最低薪資線 $148,465,000；BALANCE.schedule 賽程日期、BALANCE.sim 全部模擬係數）
- `src/lib/ratings.ts` — 能力值換算公式＋Overall 校準＋出手傾向推算（computeTendencies／estimateTeamPpg／enrichPlayer 補算 tendencies）
- `src/lib/salary.ts` — 薪資規則（階段 4）：軟帽制（薪資帽／稅線／最低薪資線、頂薪、加薪上限、例外、cap hold、名單人數、stretch／死錢、重複納稅、舊存檔相容）
- `src/lib/freeAgency.ts` — 自由球員市場（階段 4）：市場分段、期望薪資與偏好、RFA／QO／配對、生成補位自由球員
- `src/lib/negotiation.ts` — 續約談判（階段 4）：出價、續約、7 天冷卻期、10 天合約；7d 已移除雙向合約簽約函式
- `src/lib/waivers.ts` — 裁員／買斷／讓渡（階段 4）
- `src/lib/offseason.ts` — 休賽期流程（階段 4）：選項→QO→自由球員→補滿名單→開季前裁員→開季檢查、`runOffseasonAuto`；7d 已移除 `fillTwoWayRosters`（不做雙向合約）
- `src/lib/validate.ts` — 匯入驗證器＋薪資檢查
- `src/lib/rng.ts` — 可設種子亂數（mulberry32；模擬全程只用它，不用 Math.random）
- `src/lib/schedule.ts` — 82 場賽程產生（對手分配、主客各 41、無連三天、背靠背 12–16、明星賽週空檔）＋validateSchedule
- `src/lib/rotation.ts` — 預設輪替（Overall＋位置排先發與 10 人輪替、目標分鐘總和 240）＋validateTargetMinutes；階段 7：受傷者不進輪替、`rotationWithoutInjured`（主力缺陣自動遞補、分鐘重分配）＋`applyMinutesCap`（帶傷上陣限分鐘）
- `src/lib/injuries.ts` — 傷病模組（階段 7）：受傷機率（耐久／分鐘／疲勞／背靠背／年齡／傷病傾向／傷病史／訓練強度，見 `BALANCE.injury`）、嚴重程度（輕傷 1–7 天／中傷 2–6 週／重傷 180–330 天，15 項目錄）、復出與復發、重傷永久下降（十字韌帶／阿基里斯腱速度彈跳最明顯）、傷病風險因子（估價／期望薪資）、帶傷上陣決策（`decidePlayThroughInjury`，玩家隊預設不硬上）、傷病特例 DPE（金額＝min(年薪 50%，全額中產)，每筆只能用一次）；比賽中受傷由 `sim.ts` 以 gameId＋日期派生獨立亂數流預抽，受傷者該場退場、之後缺席；1 季探針見 `scripts/phase7-injury-probe-results.json`（3 季平均 6.8 人次／隊、重傷 1.1 人／隊）
- `src/lib/sim.ts` — 回合制比賽模擬（96–102 回合、四節＋延長賽、32 項細項能力值、疲勞、主場優勢、完整 box score、簡易文字轉播）；持球者以 USG% usage 加權、出手者以 FGA 佔比 fgaRate 加權（見下）、出手方式直接以球員傾向為權重抽（`drawPlayType`；能力值不調節出手選擇，只決定命中率）；投籃犯規率 × 造犯規能力 foulDraw；進攻籃板 60% 踢出重組（75% 回到原持球者）；輪替硬性把關 canSimulate(plan)（總和 ≠ 240 拒絕執行，UI 按鈕 disabled 用 ok、提示用 issues）
- `src/lib/standings.ts` — 排名＋NBA Tiebreaker＋季後賽種子（1–6 直接晉級、7–10 附加賽只顯示）
- `src/lib/seasonStats.ts` — 球員賽季數據彙總、排行榜、聯盟平均
- `src/lib/season.ts` — 推進（simulateDay／simulateUntil，可中途停止：`shouldStop` 回呼、回傳 `lastDate` 為最後實際模擬的日期，停在當天結束、可繼續推進）
- `src/lib/playoffs.ts` — 附加賽＋季後賽（七戰四勝、主場 2-2-1-1-1、FMVP、季後賽輪替縮到 8 人）；7c：系列賽中傷癒歸隊（預計復出日落在系列賽中者按比賽日回到輪替）；階段 3 新增逐輪介面 createBracket／runBracketRound（simulatePlayoffs 改用兩者實作、簽名不變），flattenBracketGames 攤平 games
- `src/lib/seasonFlow.ts` — 賽季流程狀態機（11 階段、日期推進、自動暫停點：交易截止日前一天預設自動暫停 `pauseReason='tradeDeadlineReminder'`，`stopOnTradeDeadlineReminder=false` 可改回只提醒；附加賽／季後賽輪次開打前暫停）；階段 3 接線 PlayoffRunner：runPostseasonStage 逐輪執行（每呼叫一次打一輪，輪間暫停 pauseReason='playoffRound'，rotationOverrides 傳入），runner 未提供逐輪介面時退回整包執行；賽季日期隨年份平移（scheduleDatesForYear）；賽季標籤 `seasonIdForYear`（2026→2026-27）
- `src/lib/allstar.ts` — 明星賽週末（選拔／正賽／三分大賽／灌籃大賽／新秀挑戰賽；正賽 2027-02-14，isAllStar=true，不計入例行賽）
- `src/lib/awards.ts` — 13 張獎項票選單（MVP／ROY／DPOY／第六人／MIP／最佳教練／All-NBA 1–3／防守隊 1–2／新秀隊 1–2，每張前 5 名＋100 票）；無合格新秀時 ROY／新秀隊票選單帶 `note: '無符合資格新秀（選秀於階段 6 開放）'`
- `src/lib/history.ts` — 單季歷史紀錄（recordSeason／appendSeasonHistory／getPlayerCareer）
- `src/lib/rollover.ts` — 換季（年份＋1、年齡＋1、新賽程、合約−1、到期列入 expiredContracts）＋歸檔（archiveSeasonGames）＋存檔序列化（serializeLeague／deserializeLeague）；7d：超過 3 季以前的逐場比賽只留摘要（archivedGamesSummary），舊存檔雙向合約遷移（normalizeLegacyTwoWay）
- `src/lib/runSeason.ts` — 完整賽季驅動 runFullSeason（例行賽→明星賽→附加賽→季後賽逐輪→頒獎→換季；`opts.shouldStop` 可在例行賽段中途停止，回傳 `stoppedEarly=true` 的部分摘要，再次呼叫可繼續跑完，明星賽只打一次；`opts.skipRollover` 可在季末停在休賽期不換季，供 UI 流程先跑休賽期再以 `completeOffseasonAndRollover` 換季——第二輪修正新增）＋playoffsRunner adapter＋toPlayoffBracketResult 轉接器＋buildLeagueFromRoster（`season.id` 由 `seasonIdForYear` 動態產生）
- `src/lib/growth.ts` — 成長／老化（階段 7）：休賽期結算（19–24 成長、25–29 巔峰、30+ 衰退；速度／彈跳衰退最快、投籃／罰球／球商最慢；潛力上限硬封頂；早熟／晚熟／穩定曲線；工作態度；上場時間；訓練重點只改方向不改總量；傷病史；bust 8%／breakout 10% 隨機波動；全體錨定 Overall＋二分搜尋細項倍率）；7b：結算前同步上場時間（輪替分鐘寫回球員）、到頂者單季變化為 0、單一能力單季上限 ±4、成長側單季下限 −2、25–29 歲基準加碼（1.2／0.8／0.6／0.4／0.3）、接近上限減速分母 `headroomFullScale` 3；7c：bust 當季永久下修隱藏潛力上限（舊上限 −6 與現值 ＋1 取較小值，顯示用的 potential 不動），下修只對前 5 順位生效；7d：落選秀 gem 尾巴（落選轉球員時 12% 機率真實上限 ＋10）＋落選 breakout（獨立一輪 10% 成長加倍）、25–29 歲基準回調至（1.4／1.0／0.7／0.5／0.3）
- `src/lib/training.ts` — 訓練設定（階段 7）：訓練重點（投籃／組織／防守／籃板／體能／內線／全面）與強度（輕／正常／高；成長 ×0.8／1／1.25、受傷 ×0.8／1／1.4）、AI 自動設定、職員加成已接階段 8（助理教練成長、訓練員受傷乘數，見 src/lib/staff.ts）
- `src/lib/retirement.ts` — 退休判定（階段 7）：年齡／能力／傷病史／有無球隊要；40+ 球星年齡下限；退休寫入 history（kind 'retirement'）；7b：30 歲以下 OVR ≥70 者不退休（唯一例外為生涯重傷 ≥2 次）、退休原因寫入異動紀錄與歷史紀錄；7c：長期無合約離開聯盟（海外）——連續 1 季無約且 OVR<75 者 75% 離開、2 季 95% 上限、連續 3 季無約且 OVR<72 者強制離開（簽約權持有者不計），`Player.unsignedSeasons` 計數
- `tests/` — 單元測試 736 項全過（`node --test tests/*.test.ts`；階段 6 修正回合基線 581＋階段 7 新增 111：成長 22、訓練 11、退休 9、傷病 40、遺留修復 12、漏洞 6、經濟／存檔／輪替／計數修復 11＋階段 7 修正回合 7b 新增 12：7b 修正 9、重置 1、聯盟穩定性 2＋階段 7 第二輪修正 7c 新增 16：7c 修正 10、選秀權保護結算 1、人口／bust 穩定性 5＋階段 7 第三輪修正 7d 新增 19：無雙向合約 5、落選翻身 4、存檔摘要 3、穩定性 7）
- `src/lib/lottery.ts` — 樂透與順位（階段 6）：14 隊樂透抽前 4（現行 NBA 機率表、並列平分組合數、揭曉順序 14→1）、選秀順位（首輪樂透＋戰績、分區決賽隊列最後、次輪按戰績）、順位持有方查詢、選秀權結算接線
- `src/lib/draft.ts` — 選秀大會（階段 6）：狀態機（目前順位／快轉／選完整場）、AI 選人（只用自家球探估計＋需求＋定位＋個性）、選秀日交易、簽約權交易、流程編排 `runDraftPhase`（樂透→選秀→簽約→夏季聯賽→落選進市場）
- `src/lib/rookieContracts.ts` — 選後簽約與發展（階段 6）：首輪 4 年新秀級距（2 年保證＋2 年球隊選項）、次輪底薪／保留簽約權（3 年到期）、第 3／4 年選項處理、夏季聯賽（每隊 5 場、誤差半寬 ×0.8）、G League 旗標
- `src/lib/draftProspects.ts` — 新秀生成（階段 6 第一波）：`generateDraftClass`（2027 真實 60 人＋10 隨機落選者）、`prospectToPlayer`
- `src/lib/scouting.ts` — 球探評估（階段 6 第一波）：`publicProspectView`／`teamProspectView`（只含估計值）、誤差半寬、重點觀察 10 人
- `scripts/phase6-ten-season-run.ts` — 階段 6 的 10 季連跑（含選秀，`node scripts/phase6-ten-season-run.ts [種子...]`，結果見 scripts/phase6b-ten-season-results.json——**最新 10 季結果**：違規 0 項、明星留人 157/185、新秀能力梯度單調、球探誤差 2.4、AI 順位差 7.5（前 5 順位 7.3）、補發 0 隊次 $0、存檔 2.29 → 5.71 MB（壓縮後）；七張表見 scripts/phase6b-ten-season-tables.md；修正前結果見 scripts/phase6-ten-season-results.json）
- `scripts/phase6-verify-flow.ts` — 完整流程實跑驗證（`node scripts/phase6-verify-flow.ts`，約 13 秒：2026-27 賽季停在休賽期未換季 → 樂透 → 選秀 → 首輪簽約 → 夏季聯賽 → 休賽期第一段 → 市場推進 5 天 → 「結束市場」按一次即完成 → 休賽期 AI 交易 → 換季進 2027-28 賽季並打完一整季 → 存檔 → 重新讀檔，結果見 scripts/phase6-verify-flow-results.json；驗證選秀結果／新秀合約／選秀權讀檔後皆一致）
- `scripts/phase4-ten-season-run.ts` — 階段 4 的 10 季連跑（含休賽期，`node scripts/phase4-ten-season-run.ts [種子...]`，結果見 scripts/phase4-ten-season-results.json——修復前通縮版，僅供對照）
- `scripts/phase4b-ten-season-run.ts` — 階段 4 修正回合（通縮修復後）的 10 季連跑（`node scripts/phase4b-ten-season-run.ts [種子...]`，結果見 scripts/phase4b-ten-season-results.json——4b 結果，僅供對照；診斷見 `~/workspace/research_notes/basketball-sim-phase1/phase4b-diagnosis.md`）
- `scripts/phase4c-ten-season-run.ts` — 階段 4 第二輪修正（階段 4c）的 10 季連跑（`node scripts/phase4c-ten-season-run.ts [種子...]`，結果見 scripts/phase4c-ten-season-results.json——**最新 10 季結果**：違規 0 項、薪資中位 $198.6M→$306.3M、明星留人 156/185、前 10 自由球員 100/100 第一波簽約、補發 45 隊次 $2.45B、超稅隊平均 5.4 隊／季；整合後重跑逐值相同，見 phase4-design.md §12.5／§15）
- `scripts/phase4-verify-flow.ts` — 完整流程實跑驗證（`node scripts/phase4-verify-flow.ts`，約 19 秒：2026-27 賽季停在休賽期未換季 → 休賽期第一段 → 市場推進 5 天 → 「結束市場」按一次即完成 → 換季進 2027-28 賽季並打完一整季 → 存檔 → 重新讀檔，結果見 scripts/phase4-verify-flow-results.json；驗證休賽期新簽 124 張合約換季後錯位 0 張、合約／死錢／補發／異動／歷史讀檔後皆一致）
- `scripts/apply-contracts.ts` — 合約資料套用（`contracts-2025-26.json` → `data/roster-2026-27.json`／`.csv`，冪等；重跑 assemble 後必須再跑一次本腳本）
- `scripts/run-ten-seasons.ts` — 10 季連跑（`node scripts/run-ten-seasons.ts [種子...]`，結果見 scripts/ten-season-results.json）
- `scripts/run-twenty-seasons.ts` — 20 季連跑（強隊季後賽修正驗收；`node scripts/run-twenty-seasons.ts [種子...]`，預設種子 1–20，結果見 scripts/twenty-season-results.json，含各種子奪冠次數、依種子對戰的系列賽勝率表、第 1 種子例行賽勝場與淨勝分）
- `scripts/measure-save.ts` — 存檔大小量測（`node scripts/measure-save.ts`，結果見 scripts/save-measure.json）
- `scripts/assemble.ts` — 東西區 raw 名單 → 驗證 → 換算 → 輸出（`node scripts/assemble.ts`）
- `scripts/calibrate-phase2.ts` — 10 季校準（`node scripts/calibrate-phase2.ts [種子...]`，預設種子 1–10；結果見 scripts/calibration-results.json）
- `data/roster-2026-27.json`／`.csv` — 最終名單 585 人（30 隊 528 人：標準 434＋雙向 94；自由球員池 36 人；G League 池 21 人）
- `data/IMPORT_FORMAT.md` — JSON／CSV 匯入格式
- `data/QUALITY_REPORT.md` — 每隊薪資與品質報告
- `data/roster-east-raw.json`、`roster-west-raw.json`、`roster-*-notes.md`、`east-part*.json` — 研究原始檔與筆記

## 階段 2 校準結果（10 季，種子 1–10，Node 實測，2026-12-08 修正第 5 步重跑）
整季模擬平均 4.0 秒（1230 場）。聯盟平均 15 項指標 13 項落在目標範圍內：得分 112.6（110–118）、回合 101.0（96–102）、FG% 47.7%（45–48%）、三分出手 32.7（33–40，**差 0.3 未達**）、三分命中率 35.9%（34–37%）、罰球命中率 77.9%（76–80%）、籃板 44.3（42–46）、助攻 28.2（24–29）、失誤 13.3（12–15）、抄截 7.3（7–9）、阻攻 4.9（4–6）；得分王 33.4（30–35）、20+ 分球員 31.0 人（25–40）、籃板王 11.3（11–14）、助攻王 8.7（9–11，**差 0.3 未達**）。聯盟 FTA 22.6 次／隊／場（真實 NBA 約 22–23）。完整表格、三分榜、逐季表、分差分布見 `~/workspace/research_notes/basketball-sim-phase1/phase2-design.md` §9，數字見 `scripts/calibration-results.json`。
薄弱處：FG% 47.7% 與助攻 28.2 距上限不到 1 個單位（assistRate 0.69 高於真實 NBA 約 0.62，是為拉助攻王而刻意調高）；三分出手與球星三分上限互相 binding，取捨已定不再調（見設計文件 §9.7 第 7 項）。

## 階段 2 修正第 3 步：傾向改以真實出手數據為主（2026-12-08）
- 研究：Basketball-Reference 2025-26 每場表（FGA／3PA／FTA）＋進階表（USG%），見 `~/workspace/research_notes/basketball-sim-phase1/shooting-attempts-2025-26.json`。覆蓋率 493／585 人（84.3%）；查不到的 8 人標 null，絕不編造。
- 重算：三分佔比＝`w × 實測(3PA/FGA) + (1−w) × 先驗`（`w = 總 FGA／(總 FGA＋200)`，先驗 threePoint 上限 75）；usage 以真實 USG% 為主（夾 [8, 40]）；其餘四項維持位置先驗 × 能力值微調。`tendencySource` 分 measured（464 人）／estimated（121 人：無數據 92 人＋G League 來源 29 人）。長人 ppg 硬上限只留給估算路徑。
- 同步調整：`pickAndRollMinThreeTendency` 0.05→0.10、`playTypeSkillAdjSlope` 0.2→0.1。
- 分差分布（12,300 場）：1–5 分 24.2%、6–10 分 21.9%、11–20 分 35.0%、21–30 分 15.1%、30+ 分 3.7%（目標 3–5%）、40+ 分 0.5%、最大分差 63 分、平均勝分差 12.8 分。主場勝率合計 55.9%（目標 54–58%），逐季 54.0–57.9%，10 季全部落在範圍內。
- 三分榜（10 季平均）：出手 Doncic 1089.1、Curry 1071.0、LaMelo 916.1 顆／季；命中率 Tyson 42.7%、Kennard 41.9%、Spencer 41.5%（門檻每季平均 ≥200 次出手）。長人三分：Kessler 42.9、Gobert 7.1、Allen 12.7、Towns 360.3、Jokic 466.2、Lopez 328.1、Duren 5.5 顆／季。Lopez／Duren 修正完成；殘留偏差：榜頂 Doncic 13.3 顆／場仍高於真實 10.8，主因是模擬罰球量僅真實一半致 FGA 膨脹，屬模擬層問題，不硬壓傾向，見設計文件 §9.7 第 5 項與 §9.8。
- 測試 67/67 通過（tendencies 新增 2 項：實測路徑關鍵球員、大小樣本縮估）。

## 階段 2 修正第 4 步：模擬端三分放大修正（2026-12-08）
- 動機：第 3 步結束時傾向數值已對齊真實，但模擬榜頂仍偏高（Doncic 13.3 vs 真實 10.8、Curry 13.1 vs 11.3、SGA 7.1 vs 4.4），且模擬罰球量僅真實一半（Doncic FTA 5.4 vs 10.1）。本步只修模擬機制與平衡係數，**傾向數據零改動**（585 人五項傾向＋usage 與上一輪逐值比對無差異，僅新增 `foulDraw`／`fgaRate` 兩欄）。
- 修正：(1) `drawPlayType` 取代 `pickPlayType`——出手方式直接以傾向為權重抽，能力值不再調節出手選擇（`playTypeSkillAdjSlope` 0.1→0，停用）；擋拆分流不再重正規化（外彈三分機率上限即三分傾向），`pickAndRollMinThreeTendency` 鍵刪除；(2) 新增 `Player.foulDraw`（實測 FTA／FGA ÷ 聯盟平均 0.2659，夾 [0.3, 2.5]；Doncic 1.67、SGA 1.74、Lopez 0.52），投籃犯規率 × foulDraw，`shootingFoulRateByType` 各 ＋10%、`nonShootingFoulRate` 0.12→0.10；(3) 進攻籃板踢出重組 `orebKickoutRate` 0.6（75% 回到原持球者）；(4) 出手挑選權重改以 FGA 佔比 `fgaRate`（`(FGA／MP)／0.37 × 20`，僅實測路徑 424 人；持球者仍以 USG% usage 挑），數學上 FGA 佔比 ∝ FGA／MP，不必另補失誤數據；(5) 附帶修復 `sim.ts` 模組層 `clamp` 上限失效的 bug。
- 前後對照（10 季平均；傾向／模擬／真實）：Doncic 0.477、13.3→11.1、真實 10.8；Curry 0.586、13.1→11.9、真實 11.3；SGA 0.263、7.1→5.4、真實 4.4；Kessler 0.068、0.52→0.51、真實 0.2（整季 41.9 顆）；Lopez 0.434、4.00→3.88、真實 4.2（整季 318.3 顆）；Duren 0.006、0.07→0.05、真實 0.0；Jokic 0.225、5.7→4.2、真實 4.5。模擬有效三分佔比與傾向誤差皆 ≤0.011。罰球：聯盟 FTA 18.9→22.6、Doncic 5.4→9.6（真實 10.1）。
- 分差分布（12,300 場）：1–5 分 24.6%、6–10 分 22.5%、11–20 分 35.1%、21–30 分 14.5%、30+ 分 3.4%（目標 3–5%）、40+ 分 0.4%、最大分差 54 分、平均勝分差 12.5 分。主場勝率合計 54.7%（目標 54–58%），逐季 52.5–56.4%（4 季低於 54%，合計仍在範圍內；較第 3 步 55.9% 下降 1.6 個百分點，經查是隨機流改變的季間波動，非機制效應）。
- 三分榜（10 季平均）：出手 Curry 976.5、Doncic 906.6、LaMelo 875.2 顆／季；命中率 Murray 41.3%、Spencer 41.3%、Hardaway 40.1%（門檻每季平均 ≥200 次出手）。長人三分：Kessler 41.9、Gobert 5.7、Allen 13.1、Towns 286.7、Jokic 345.5、Lopez 318.3、Duren 4.1 顆／季。Jokic 修正完成（第 3 步 466.2 偏高）；殘留偏差：驗收 6 項中 3 項乾淨達標（Curry、SGA、Duren），Doncic 邊界（11.1，超上限 0.06），Kessler 41.9（≤20 在數學上不可達）、Lopez 318.3（超 18，主因模擬上場時間高於真實 21.8 分鐘），見設計文件 §9.7 第 7 項與 §9.8 續。延長賽率 1.5%（真實約 5–6%，缺終場犯規戰術，舊有限制）。
- 測試 70/70 通過（新增 3 項：drawPlayType 邊際分布、shootingFoulProbability、fgaRate；OT 測試搜尋範圍放寬為 500 個種子）。

## 階段 2 修正第 5 步：小樣本傾向量測修正（2026-12-08）
- 動機：第 3 步的傾向已對齊真實出手數據，但小樣本球員的單季測得值仍不可信——Kessler 只有 5 場（3PA／FGA 0.216），縮估後仍為 0.068，整季模擬 41.9 顆三分，遠高於生涯水準；JJJ 只有 3 場、Trae Young 5 場、Tatum 16 場、Garland 19 場，單季比率皆是噪音。同一批球員的生涯樣本大得多（Kessler 223 場、Tatum 622 場），生涯三分佔比才是穩定的量測。本步只動三分佔比的量測來源，**其餘全部不動**。
- 研究：BRef 球員頁生涯每場表 `<tfoot>` 生涯列，取 `csk` 精確值，總數表交叉驗算，見 `~/workspace/research_notes/basketball-sim-phase1/career-attempts-2026-12-08.json`（226 人，2026-12-08 查核，含進行中 2026-27 賽季）。需要生涯數據者 240 人，覆蓋 226 人；未覆蓋 14 人無 BRef 生涯列，維持估算；另 6 人生涯 0 出手視同無數據。Jr./Sr. 父子撞名已更正：Harper Jr. harpero02（本人 0.7024）、Nance Jr. nancela02（本人 0.2326）、JJJ jacksja02（本人 0.3492）。
- 修正：小樣本定義為該季 gp<20 或總 FGA<150；有該季數據但小樣本者，三分佔比改以生涯值為主（`three = wCareer×生涯佔比＋(1−wCareer)×先驗`，`wCareer = 生涯總 FGA／(生涯總 FGA＋200)`，與實測路徑共用 shrinkK=200）；無 2025-26 數據者只有生涯總出手 ≥150 才套用（usage 維持公式估算，tendencySource 改為 measured）；G League 來源者一律不採用生涯數據。usage、foulDraw、Overall、32 項能力值、薪資、合約全部零更動（逐值比對驗證）。
- 受影響人數：生涯取代小樣本 **121 人**、無數據轉生涯 **19 人**（Haliburton、Lillard、Irving 等）、維持估算 65 人＋G League 來源 37 人；tendencySource：measured 464→**483 人**、estimated 121→**102 人**；tendencies 變動 135 人、usage 變動 **0 人**、foulDraw 變動 **0 人**。
- 前後對照（10 季平均；傾向／模擬／真實生涯速率）：Kessler 0.068→0.046、41.9→26.1 顆／季、生涯 0.296 顆／場；Tatum 0.469→0.404、Garland 0.494→0.408、Trae Young 0.480→0.412、JJJ 0.321→0.348、Harper Jr. 0.531→0.548、Nance Jr. 0.376→0.236、Bamba 0.027→0.366；Doncic／Curry／SGA／Lopez／Duren 零更動。
- 分差分布（12,300 場）：1–5 分 25.1%、6–10 分 21.9%、11–20 分 34.8%、21–30 分 14.8%、30+ 分 3.3%（目標 3–5%）、40+ 分 0.6%、最大分差 68 分、平均勝分差 12.6 分。主場勝率合計 56.5%（目標 54–58%），逐季 9/10 在範圍（seed 4 為 59.8% 超出，屬季間波動）。
- 三分榜（10 季平均）：出手 Curry 986.1、Doncic 906.2、LaMelo 872.7 顆／季；命中率 Spencer 40.7%、Dosunmu 40.6%、Murray 40.4%（門檻每季平均 ≥200 次出手）。長人三分：Kessler 26.1、Gobert 7.0、Allen 14.1、Towns 278.8、Jokic 343.6、Lopez 311.9、Duren 5.7 顆／季。殘留偏差：驗收 6 項中 2 項乾淨達標（SGA、Duren），Doncic 邊界（11.05，超 0.05）、Curry 邊界（12.03，超 0.03），Kessler 26.1（≤20 在數據上不可達：生涯僅 0.296 顆／場，82 場按生涯速率也有約 24 顆，絕不壓傾向去湊）、Lopez 311.9（超 11.9，主因模擬上場時間高於真實 21.8 分鐘，屬輪替模型範疇），見設計文件 §9.7 第 7 項與 §9.8 續續。
- 測試 72/72 通過（新增 2 項：生涯取代小樣本單元測試、名單關鍵球員前後對照）。

## 出手傾向（2026-12-08，階段 2 修正第 3 步；第 4 步新增 foulDraw／fgaRate，第 5 步小樣本生涯修正，見下）
- 每位球員有 `tendencies`：usage（使用率）＋五種出手比例（三分／中距離／切入／低位／擋拆，加總為 1），分 `tendencySource: 'measured'`（483 人）／`'estimated'`（102 人），公式見 `src/lib/ratings.ts` computeTendencies，係數見 `BALANCE.tendencies`。
- measured：三分佔比以 BRef 2025-26 真實 3PA／FGA 為主、向位置先驗縮估（`w = 總 FGA／(總 FGA＋200)`，先驗 threePoint 上限 75）；usage 以真實 USG% 為主（夾 [8, 40]）。第 5 步起：該季小樣本（gp<20 或總 FGA<150）者 121 人改以生涯三分佔比為主（`wCareer = 生涯總 FGA／(生涯總 FGA＋200)`）；無 2025-26 數據且生涯總出手 ≥150 者 19 人轉用生涯三分佔比（tendencySource 改為 measured）。estimated（無數據且生涯不足者 65 人＋G League 來源 37 人）：usage＝6＋85×（ppg／同隊輪替預期總得分），夾 [8, 35]；C 另有長人三分 ppg 硬上限。中距離／切入／低位／擋拆四項 BRef 無拆分，一律位置先驗 × 能力值微調。
- 第 4 步新增兩欄（皆非傾向改動，五項傾向值未變）：`Player.foulDraw`＝實測 FTA／FGA ÷ 聯盟平均 0.2659，夾 [0.3, 2.5]，585 人皆有（Doncic 1.67、Curry 1.03、SGA 1.74、Kessler 2.03、Lopez 0.52、Duren 1.99、Jokic 1.60），投籃犯規率 × 此值；`tendencies.fgaRate`＝(FGA／MP)／0.37 × 20（僅實測路徑 424 人，Doncic 34.4、Curry 32.5、SGA 31.6），出手挑選以此加權（持球者仍以 usage 加權），估算路徑無值時 fallback 用 usage。
- 關鍵約束：命中率絕不能當出手量。Kessler：三分命中率 75%（5 場小樣本）、threePoint 能力值 99，傾向三分 0.046（第 5 步生涯修正後，原 0.068），整季模擬約 26 顆三分（舊版 420 顆、硬上限版 7 顆、第 4 步 42 顆）；生涯僅 0.296 顆／場，82 場按生涯速率也有約 24 顆，≤20 在數據上不可達，如實註明，不硬湊。Lopez 傾向三分 0.434（舊版 0.011，整季約 312 顆，超驗收上限 300，主因模擬上場時間高於真實 21.8 分鐘）；Duren 0.006（舊版 0.130，整季約 6 顆）。
- 舊資料相容：無 tendencies 的舊存檔／舊匯入，`enrichPlayer` 與模擬端開場（`resolveTeamTendencies`）都會以 computeTendencies 即時補算（走估算路徑），不壞檔。
- 輪替硬性把關：任一隊目標分鐘總和 ≠ 240 時 `simulateGame` 拒絕執行（丟錯）；`canSimulate(plan)` 回傳 `{ ok, issues }` 供 UI 接按鈕 disabled＋提示文字。

## 名單快照
- 基準：2026-12-07 當日名單（季中），非開季日。
- Overall 分布（2026-12-07 第二次校準後）：中位數 75、最高 97、最低 55；≥90 共 20 人（Cade／Jokic／Luka／SGA 97、Wemby 96、Maxey 95）。
- 已知限制：26 人無 2025-26 出賽數據（能力值以位置先驗估算，可能低估）；Giannis（36 場）、Curry（43 場）因樣本小被往下拉；wingspan 全部未知；13 名雙向球員年薪以 $636,000 估算；灰熊總薪資 $119.8M 低於最低薪資線（重建期原貌）。
- 重磅交易皆經 Reuters／ESPN／AP 交叉確認：Giannis→熱火、Jaylen Brown＋LeBron→76 人、Trae Young＋AD→巫師、Kawhi→暴龍、Harden→騎士、Morant→拓荒者、LaMelo→灰狼。

## 階段 3（2026-12-08，邏輯層完成，未做 UI）

- 完整賽季驅動 `runFullSeason`：例行賽 1230 場 → 明星賽（2027-02-14）→ 附加賽 6 場 → 季後賽逐輪 → 頒獎（13 張票選單）→ 換季；每季約 5 秒。
- 10 季連跑（種子 1–10，`node scripts/run-ten-seasons.ts`）：總冠軍 CLE(5)／PHI(2)／BOS(2)／NYK(4)／CHA(5)／NYK(8)／GSW(8)／DET(3)／PHI(6)／ORL(3)；10 季平均例行賽 112.6 分／100.9 回合／FG% 48.0%／三分 31.5 次，季後賽 114.0 分／100.9 回合／FG% 48.5%／三分 31.0 次。
- 未達標（見 phase3-design.md §9；其中兩項已於同日修正，見下）：(1) 第 1 種子 10 季奪冠 0 次，列為異常——20 隊次中首輪出局 9 次（45%，真實約 5%），原因為階段 2 校準壓縮強弱差距，留待以後以「系列賽勝率」為目標重校準；(2) 季後賽得分高於例行賽（114.0 vs 112.6）、回合未變慢（皆 100.9），模擬無季後賽防守加成機制，留待以後。
- 強隊季後賽修正（2026-12-08，見 phase3-design.md §12）：診斷確認主因是沒有球隊級強度機制（`strengthSlope` 是死設定）；修正為球隊強度＝輪替前 8 人平均綜合能力（投籃六項＋防守兩項均值）／2，每次出手命中率加（我方強度 − 對方強度）× `strengthSlope` 0.0025（雙向對稱，例行賽與季後賽同一套物理），最強 PHI 對最弱 BKN 1000 場勝率 76.3%／分差 +9.79；季後賽新增 `BALANCE.playoffs.pace` 0.98／`defense` 0.02（只在季後賽／附加賽生效）；刪除死設定 `homeAdvantagePts`／`foulRate`／`playoffs.homeAdvantage`。20 季驗收（種子 1–20）：各種子奪冠 1 種子 8 次（40%，最多）、2 種子 6 次、3 種子 3 次、4 種子 1 次、6 種子 1 次、7 種子 1 次；首輪系列賽勝率 1v8 72.5%、2v7 70.0%、3v6 57.5%、4v5 55.0%（目標 90–95%／85–90%／70–80%／50–60%，僅 4v5 達標——名單強度跨度太窄，1v8 只差 2.05 點，結構性限制，見 §12.5）；第 1 種子例行賽平均 56.3 勝／淨勝分 +6.12（目標 ≥58 勝／+8，未達）；季後賽 110.0 分 vs 例行賽 112.6 分（低 2.6 分，目標 2–5 分達標）。例行賽 15 項指標重跑仍為 13/15 在範圍（與修正前相同兩項未達，無回歸）。
- 首輪勝率第二輪修正（2026-12-08，見 phase3-design.md §13、診斷見 playoff-strength-diagnosis.md §8–§9）：兩隊共用同一回合數（分差 SD 15.24→15.02、30+ 大勝 4.5%→3.5%）、`strengthSlope` 0.0025→0.004（PHI–BKN 單場勝率 77.6%→80.8%、1v8 理論系列賽勝率 75.8%→79.5%；0.005 邊際收益只剩約 +1.2pp，代價是 PHI–BKN 83.6% 與東區 4v5 理論 42.5%，故不取）。200 次重複季後賽驗收：首輪 1v8 **82.0%（328/400，Wilson 77.9–85.5%）**、2v7 74.8%、3v6 43.8%、4v5 72.5%，奪冠 1 種子 98 次（49%），季後賽 110.5 分 vs 例行賽 112.6 分（低 2.1 分）；3v6／4v5 失真是單一凍結例行賽的種子－強度倒掛（兩組 3v6 皆倒掛），不是斜率效應，日後 repeat-200 驗收應以 `--regular-seed` 鎖定同一凍結例行賽。20 季驗收：首輪 1v8 67.5%、2v7 75.0%、3v6 60.0%、4v5 47.5%（n=40 噪音大）；第 1 種子平均 57.3 勝／淨勝分 +6.74（目標 ≥58 勝／+8，未達）；奪冠 1 種子 7 次（35%，最多）。例行賽 15 項指標仍 13/15（三分出手 31.6、助攻王 8.9 未達，無回歸）、30+ 大勝 3.5%、主場勝率 55.7%。Doncic 單季最高三分 11.22 顆（目標 9–11，未達，修正前 11.5）、Curry 10.51、Lopez 3.78／Towns 3.36（往 5 顆調做不到，不硬湊）。
- 存檔：3 季後 2.73 MB、讀檔 19.7 ms，每季成長約 470 KB（歸檔後；不歸檔一季＋6.1 MB）。
- 測試 191/191 通過（基線 140＋新增 28：allstar 8、rollover 8、playoffs 4、seasonFlow 4、determinism 4；再加 8：推進控制＋小修正，見 phase3-design.md §11；再加 5：強隊季後賽修正，見 phase3-design.md §12；再加 8：`seriesWinProbability` 模組與測試（另一位同事／診斷工作）；再加 2：首輪勝率第二輪修正，見 phase3-design.md §13）。
- 推進控制（2026-12-08 追加）：長時間推進可隨時以 `shouldStop` 中斷，停在當天結束、狀態一致可存檔、之後可繼續推進（`simulateUntil`／`advanceToDate`／`runFullSeason` 皆支援）；交易截止日前一天預設自動暫停（`pauseReason='tradeDeadlineReminder'`，之後賽季隨年份平移），`stopOnTradeDeadlineReminder=false` 可改回只提醒不暫停。

## 階段 4（2026-12-08，邏輯層完成，未做 UI）

- 薪資規則＋自由球員／談判／裁員／休賽期流程（見上；完整設計見 phase4-design.md）。
- 合約資料套用：435 人以 BRef 每年薪資陣列為準（`contractSource='real'`），重點修正 Harden $42,317,307→$30,647,619×3 年、Isaac 誤植底薪→$10,449,421、Klay 死錢誤當現役年薪→MIA $5,600,000、Nance／Miller 雙向改判標準；92 名雙向 $678,882；死錢 16 筆共 $49,701,705；全聯盟薪資總額 $5,836,170,532。
- 10 季連跑（含休賽期，種子 1–10）：**名單／薪資違規 0 項**；但薪資經濟逐季通縮——超稅隊 12→0 隊、低於最低薪資線隊 1→30 隊（第 6 季起全聯盟低於底線）、薪資中位 $198.6M→$89.3M；頂級自由球員 10 季僅 12/90 簽約；明星留人 100/315（31.7%）。原因：AI 不願以高薪續約／簽下老將、補滿只簽底薪、無選秀補充年輕人——薪資經濟再平衡留待以後（規則本身正確，AI 出價行為須再調）。
- 存檔：10 季後 7.74 MB，每季成長約 0.63 MB（對照階段 3 的 3 季 2.73 MB）。
- 測試 279/279 通過。

## 階段 4 修正回合（2026-12-08，邏輯層完成，未做 UI）

- 通縮的真正原因（五個機制疊加，規則本身無問題；見 `phase4b-diagnosis.md`）：(1) `scoreOffer` 對所有真實球員算出 NaN（名單無 `targetMinutes`／`satisfaction`），市場永遠不成交；(2) 續約只認 `yearsRemaining === 1`，真正到期者續約必敗；(3) AI 出價階梯錯（有空間但不夠要價時開底薪、重建隊拒簽 25 歲以上）；(4) 有報價者要價永不下降；(5) 補滿守線一人就停、生成球員每年僅 12 人。修復：預設值補 NaN、續約認 `expired` 標記、出價階梯重寫、要價下降到底線 60%、補滿簽到線上＋補發差額、放棄者 Bird 權利一併放棄、期望薪資隨薪資帽成長、生成球員每年 60 人、報價佔用額度與加價升級、重試間隔 2 天、每天出價上限 5 張。
- 修復後 10 季連跑（種子 1–10，`scripts/phase4b-ten-season-results.json` 為最新結果）：**違規 0 項**；超稅隊平均 3.4 隊、低於最低薪資線隊開季前 0 隊、薪資中位 $198.6M→$303.6M、明星留人 148/185（80%）、前 10 自由球員 100/100 第一波簽約；分級年薪 10 季平均：93+ $50.5M、85–89 $35.9M、80–84 $20.5M、76–79 $10.6M、72–75 $6.3M、68–71 $3.6M。殘留：補發後期大（2035 年 10 隊 $1,453.6M）、超稅隊後期 0–1 隊、頂薪帶成長慢於薪資帽——期望薪資刻度偏低（約真實 0.82）未調。
- 選項稽核（見 `options-audit-2026-12-08.md`）：PO 64→**76** 人、TO 129→**131** 人、無選項 **378** 人；Curry 確實有 2028-29 球員選項 $60,156,000；全聯盟總薪資 $5,841,321,449。
- 三項整合裁決（見 phase4-design.md §14）：(1) 被拒選項年陣列**截斷**（Holmes／AJ Johnson／Salaun／Collier／Cody Williams／Dadiet 六人 2027-28 年移除，合約變 1 年）；(2) `DayDecision.bestScore` **移除**（無呼叫端讀取、防數字外洩）；(3) 讓渡球員 cap hold **清除**（被裁者登記不帶前東家，前東家只剩死錢）。
- 完整流程實跑（`node scripts/phase4-verify-flow.ts`）：2026-27 賽季（冠軍 LAL）→2027 休賽期（市場成交 160 人、補滿 38 人）→2027-28 賽季（冠軍 POR）→存檔→重新讀檔；合約／死錢／異動／歷史讀檔後皆一致（首次 round-trip 逐字不一致為 normalize 補齊所致，第二次起穩定）。
- 測試 316/316 通過。

## 待做（下一階段前）
- 網頁建好後親自開頁驗證：選隊、匯入、陣容頁、球員詳情雷達圖、薪資橫條、IndexedDB 存檔讀檔。
- 階段 7 邏輯層完成（測試 692/692；10 季結果見 `scripts/phase7-ten-season-results.json`、八張表見 `scripts/phase7-ten-season-tables.md`、完整流程實跑見 `scripts/phase7-verify-flow.ts`）；階段 7 修正回合（7b）完成（測試 704/704；10 季結果見 `scripts/phase7b-ten-season-results.json`、十張表見 `scripts/phase7b-ten-season-tables.md`、設計文件見 `phase7-design.md` §11）；階段 8（教練與職員、戰術、化學反應和士氣）邏輯層完成（測試 772/772；10 季連跑均值 77.7–78.2、85+ 58–75、90+ 最低 21、超稅均 12.2 隊、補發 $0、換帥 43 人次、要求交易 176 人次；20 季連跑均值 76.8–78.2、終點 77.4／85+ 44／90+ 11、超稅均 8.6 隊、補發 $3.9M、換帥 84 人次、要求交易 350 人次、存檔 7.99 MB；對照實驗 MIL 全 A+ 比全 F 多 15 勝、戰術配合比不配合多 48 勝（各 300 場）；10 季／20 季結果見 `scripts/phase8-ten-season-results.json`／`scripts/phase8-twenty-season-results.json`、對照實驗見 `scripts/phase8-experiments-results.json`、設計文件見 `phase8-design.md`）；階段 8 修正回合完成（測試 779/779；士氣／化學合計上限 ±0.007 命中率，600 場極端最好 vs 最壞勝率差 3.66pp、場均差 1.97 分，修正前 24.7pp／10.1 分；戰術配合 vs 不配合 600 場勝率差 6.67pp、極端錯誤差 7.16pp，修正前 16pp；職員 8 種子平均全 A+ 39.13 勝 vs 全 F 31.88 勝差 7.25、總教練單獨 +7.50、訓練員 +1.00、其餘四職單季 0 但長期量化見校準檔；職員上限 $20M→$17M，20 季超上限 0 隊季；20 季連跑士氣平均 55.5–58.3（中性 60）、化學 60.7–68.7（中性 65）、要求交易每季 0–9 人（僅 2039 年 9 人）、均值 76.8–78.0、終點 77.2／85+ 47／90+ 11、超稅均 7.5 隊、補發 $0、存檔 7.96 MB；A/B 關閉比賽效應終點 77.1／51／10、補發 $0，證明原版下滑為 RNG 路徑分歧；結果見 `scripts/phase8b-experiments-results.json`、`scripts/phase8b-ten-season-results.json`、`scripts/phase8b-twenty-season-results.json`、`scripts/phase8b-ab-off-twenty-season-results.json`、表 `scripts/phase8b-ten-season-tables.md`／`scripts/phase8b-twenty-season-tables.md`、設計文件 `phase8-design.md` §10）；階段 9 邏輯層完成（測試 801/801：定位動態化綜合戰績／陣容強度／年齡／核心合約／選秀權＋遲滯、個性參數、行為差異接估價／出價／稅線續約／重建輪替、核心提前續約、防爛合約上限、名單結構 PG／C 覆蓋、AI 提案每季最多 4 次入決策佇列不重抽、決策事件五型＋暫停設定、資訊事件同步篩選、聯盟紀錄簿、儀表板摘要、新秀誤差拆解 halfWidthBreakdown；10 季連跑定位切換 99 次、AI 交易 145 筆、AI 提案 29 次、核心放走 13/26、結構違規 0、均值 76.4–78.0、85+ 58–71、90+ 最低 22、超稅均 11.1 隊、補發 $51,361、要求交易 27 人次、存檔 5.67 MB、違規 0 項；結果見 `scripts/phase9-ten-season-results.json`、表 `scripts/phase9-ten-season-tables.md`、校準鍵 `phase9TenSeason`、設計文件 `phase9-design.md`）。

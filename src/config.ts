/**
 * 平衡數值集中設定檔（階段 1）
 * 所有後續階段的平衡數字都放這裡，不要散在程式各處。
 * 薪資數字來源：NBA 2026-27 官方公布（經 Hoops Rumors / Hoopswire 等多家報導交叉確認）。
 * 本遊戲不做 apron（依使用者規格），apron 數字只留作參考，不進規則檢查。
 */

/**
 * 版本設定（階段 5 修正回合，唯一來源）：
 * 首頁／說明頁／校準頁顯示的階段文字一律讀 VERSION.label（或 phaseLabel()），
 * 不得在介面端寫死「階段 4 第二輪修正」等字串——舊版首頁仍寫階段 4 即是
 * 寫死所致。baseCommit 為本修正回合所基於的 commit；整合提交時由整合代理
 * 更新為該次提交的 commit。
 */
export const VERSION = {
  phase: '階段 10',
  phaseNumber: 10,
  round: '',
  /** 介面顯示用的完整階段文字，例：「階段 5 修正回合」。 */
  label: '階段 10：存檔、平衡與測試',
  baseCommit: '16eede6',
  updated: '2026-12-12',
} as const;

/** 階段名稱（VERSION.phase 的別名，供介面端簡寫引用）。 */
export const PHASE = VERSION.phase;

/** 介面顯示用的完整階段文字（＝ VERSION.label）。 */
export function phaseLabel(): string {
  return VERSION.label;
}

export const BALANCE = {
  season: {
    startYear: 2026,
    regularSeasonGames: 82,
    rosterMax: 15,
    activeMax: 13,
    minRoster: 14, // 賽季中名單下限（規則檢查用，階段 4/5；任務書定 14 人，與 salary.rosterMinRegular 一致）
  },
  salary: {
    // 2026-27 官方數字（USD）——增長模型的錨點年（經 Hoops Rumors / Hoopswire 等多家報導交叉確認）
    baseSeasonYear: 2026,
    cap: 164_961_000,
    luxuryTaxLine: 200_428_000,
    minTeamSalary: 148_465_000, // = cap × 90%
    // 參考用，不進本遊戲規則：
    firstApron: 209_015_000,
    secondApron: 221_686_000,
    // ---- 增長模型（階段 4，見 src/lib/salary.ts）----
    // 2025-26 實際數字（任務書提供；研究員平行查核中，若回報不同以研究數字為準）：
    cap2025: 154_647_000,
    luxuryTaxLine2025: 187_895_000,
    // 每年預設成長 +7%（2025→2026 實際約 +6.7%），上限 +10%；
    // 2027 年以後以 2026 錨點年 × (1+成長率)^n 複利計算，取整到千位。
    // 註：階段 7 曾試 +4%（2026-12-09，探針 v1）：補發僅由 \$1,575M 降至
    // \$1,345M（63→64 隊次，幾乎不變），且薪資中位數 10 年只 ＋6%（原 ＋37%）；
    // 探針證實短缺是人才通縮（期望薪資總量佔帽比由 33 倍跌至 18 倍），不是錨錯，
    // 故錨改回 +7%，改修人才管線（選秀上限＋2／新秀均值＋1／年輕成長加速）。
    capGrowth: 0.075, // 階段 10b：0.07→0.075（第二輪 0.08 實測中段超稅跌至 1–5 隊、過度稀釋後段薪資，回收一半）（估算；CBA 平滑上限 10%。既有合約名目固定、加薪上限 5%，帽速提高使前期真實合約佔帽比逐年稀釋；新約以佔帽比定價不受名目影響）
    capGrowthMax: 0.10,
    // 最低薪資線 = 薪資帽 × 90%
    minTeamSalaryPct: 0.90,
    // ---- 例外（中產類；數字來源見 phase4-design.md §2.2）----
    // 2025-26 實際值（聯盟 2025-06-30 公告，經 Hoops Rumors／Daily Breeze 交叉確認）：
    fullMLE2025: 14_104_000, // 全額中產（Non-Taxpayer MLE）
    taxpayerMLE2025: 5_685_000, // 縮水中產（Taxpayer MLE）
    roomMLE2025: 8_781_000, // 空間中產（Room MLE；任務書初值 8,802,000 經查核為誤值，已更正）
    // 2026-27 實際值（Hoops Rumors 2026/27 追蹤器、SalarySwish、VAVEL 一致）：
    // 全額 $15,044,000、縮水 $6,064,000、空間 $9,366,000。
    // CBA 公式：全額中產＝薪資帽 ×9.12%、空間中產＝薪資帽 ×5.678%、
    // 縮水中產與薪資帽同速成長；midLevelAmount 依此公式計算（2026-27 與實際值一致）。
    fullMLEPct: 0.0912,
    roomMLEPct: 0.05678,
    taxpayerMLE2026: 6_064_000,
    // 2026-27 官方數字（自由球員／休賽期模組的等級門檻與首年上限直接引用此三鍵；
    // 精確額度請用 salary.ts 的 midLevelAmount，兩者一致）。
    nonTaxpayerMidLevel: 15_044_000,
    taxpayerMidLevel: 6_064_000,
    roomMidLevel: 9_366_000,
    // 底薪：依年資 0–10 年（10+ 用最後一項），2026-27 官方精確值
    // （salary-numbers-2025-26.json，Legion Report／PayGradeCareers 交叉核對）：
    // 2025-26 表取整到千位者已改為精確值（0 年 $1,357,763 非 $1,270,000）。
    minimumSalaryRookie: 1_357_763,
    minimumSalaryByService: [
      1_357_763, // 0 年
      2_185_116, // 1 年
      2_449_421, // 2 年
      2_537_526, // 3 年
      2_625_627, // 4 年
      2_845_883, // 5 年
      3_066_143, // 6 年
      3_286_399, // 7 年
      3_506_659, // 8 年
      3_524_115, // 9 年
      3_876_529, // 10 年以上
    ],
    // 新秀薪資表（2026-27 首年年薪，順位 1–30，120% 值）：
    // 2026 梯薪資表未單獨列表（見研究檔 caveat），本表由 2025 梯 120% 表
    // × 薪資帽成長率（164,961,000／154,647,000 ≈ 1.0667）推算、取整到千位，
    // 標「推算」；2025 梯逐人年薪見 contracts-2025-26.json（BRef 驗證）。
    rookieScaleByPick: [
      14_748_000, 13_195_000, 11_850_000, 10_684_000, 9_675_000,
      8_787_000, 8_022_000, 7_349_000, 6_755_000, 6_417_000,
      6_096_000, 5_792_000, 5_502_000, 5_227_000, 4_966_000,
      4_717_000, 4_481_000, 4_258_000, 4_066_000, 3_903_000,
      3_747_000, 3_597_000, 3_453_000, 3_315_000, 3_182_000,
      3_077_000, 2_988_000, 2_970_000, 2_948_000, 2_927_000,
    ],
    // ---- 薪資規則常數（階段 4，見 src/lib/salary.ts）----
    // 頂薪佔薪資帽比例：年資 0–6 年 25%、7–9 年 30%、10 年以上 35%
    maxSalaryPct: { first: 0.25, second: 0.30, third: 0.35 },
    // 加薪上限：Bird 續約 8%、其他 5%（以首年年薪為基準）
    maxRaiseBird: 0.08,
    maxRaiseNonBird: 0.05,
    // Cap hold 佔上一季薪資比例：Full Bird 150%、Early Bird 130%、Non-Bird 120%
    // （皆取與該年資底薪較大者；無 Bird 權利者無 cap hold）
    capHoldPct: { full: 1.5, early: 1.3, nonBird: 1.2 },
    // 合約年限上限：一般 4 年、Bird 續約 5 年
    maxContractYears: 4,
    maxContractYearsBird: 5,
    // 名單人數：休賽期標準名單最多 21 人；例行賽 14–15 人標準
    // （階段 7 第三輪修正 7d：雙向合約已移除，不再有雙向名額）
    rosterMaxOffseason: 21,
    rosterMinRegular: 14,
    rosterMaxRegular: 15,
    // 重複奢侈稅：連續 3 季以上超過稅線即為重複納稅隊
    repeaterThresholdYears: 3,
    // Stretch 攤提：剩餘年數 ×2＋1 年
    stretchMultiplier: 2,
    stretchExtraYears: 1,
    // 談判破裂冷卻期（天）：7 天內不得再與同一球員談判（見 negotiation.ts）
    negotiationCooldownDays: 7,
    // ---- 自由球員市場經濟（階段 4b，見 src/lib/freeAgency.ts／offseason.ts）----
    // 要價下降底線：球員要價不會降到原要價的此比例以下（除非真的沒人要，
    // 最後由補滿流程以底薪簽下）；底線以「價值」為錨（原要價＝期望薪資），
    // 不是無下限砍到只剩底薪。
    askingFloorPct: 0.6,
    // 要價下降速度：市場第 3 天起，未簽約者每天要價 −3%（有報價但低於要價者亦降，
    // 向「最佳報價與底線取高者」靠攏；只有零報價者才降是舊版 bug——有中產報價
    // 卡住的球星要價永遠不動，最後只能領底薪）。
    askingDropPerDay: 0.03,
    // 市場尾段（第 20 天起）要價下降加速到每天 −5%，讓球員在市場結束前找到球隊。
    askingLateDropPerDay: 0.05,
    askingLateMarketDay: 20,
    // 每年生成的補位自由球員人數（約等於一屆選秀 60 人；階段 6 選秀開放前
    // 的暫代來源，見 freeAgency.generateReplacementFreeAgents）。
    replacementFreeAgentsPerSeason: 60,
    // ---- 期望薪資校準（階段 4c，見 src/lib/freeAgency.ts expectedSalary）----
    // Overall 分層基礎年薪，以「佔當季薪資帽比例」表示（不再是固定名目數字）：
    // 2026-27 真實中位校準（data/roster-2026-27.json 標準合約 2026-27 年薪中位
    // ／薪資帽 $164,961,000；93+ $50,105,628、90–92 $49,515,126、
    // 87–89 $41,370,125、84–86 $30,647,619、81–83 $20,089,287、
    // 78–80 $9,523,080、75–77 $5,445,517、72–74 $3,132,360、
    // 69–71 $2,743,310、66–68 $2,150,917；63–65／60–62 無真實樣本，取底薪上緣）。
    // 舊版固定數字（93+ $48M、78–80 $14M、75–77 $10M、72–74 $7M）對真實
    // 的比值是頂薪帶 0.82、中段帶 1.5–2.2 倍——頂薪追不上薪資帽、中段貴一倍，
    // 是 4b 殘留的兩個紅旗（見 phase4-design.md §12.4）。基礎 × 年齡係數後
    // 再夾在 [賽季底薪，頂薪] 之間；年輕球星的頂薪夾取由 maxSalary 處理。
    expectedSalaryCapPctByOverall: [
      { minOverall: 93, pct: 0.29 }, // 階段 10b：0.304→0.29（前期 90+ 人數約後段兩倍，頂帶定價前期加權）
      { minOverall: 90, pct: 0.275 }, // 階段 10：0.30→0.29；階段 10b：0.29→0.275
      { minOverall: 87, pct: 0.218 }, // 階段 10：0.251→0.24；階段 10b：0.24→0.218（前期超稅小修，見 phase10-design.md §六）
      { minOverall: 84, pct: 0.161 }, // 階段 10：0.186→0.178；階段 10b：0.178→0.161
      { minOverall: 81, pct: 0.11 }, // 階段 10b：0.122→0.11
      { minOverall: 78, pct: 0.0655 }, // 階段 10：0.058→0.068（後段薪資中位僅約 100% 帽）；階段 10b：0.068→0.0655（半回退；全回退 0.063 使中段超稅過低、全回復使前期過高，實測見設計文件）
      { minOverall: 75, pct: 0.0395 }, // 階段 10：0.033→0.041；階段 10b：0.041→0.0395（半回退）
      { minOverall: 72, pct: 0.025 }, // 階段 10：0.019→0.023
      { minOverall: 69, pct: 0.017 },
      { minOverall: 66, pct: 0.013 },
      { minOverall: 63, pct: 0.012 },
      { minOverall: 60, pct: 0.011 },
    ],
    // 年齡係數：年輕段（≤30 歲）各級相同：≤24 歲 1.1、25–27 歲 1.05、28–30 歲 1.0。
    // 31 歲以上依 Overall 級別遞減（[31–32, 33–34, 35+]）：球星幾乎不降薪——
    // 真實 93+ 球員 33 歲以上中位 $56.4M、28–32 歲 $57.8M，幾乎持平；
    // 舊版全級 35+ 一律 0.65，是老將球星要價僅真實 0.5 的主因。
    // 角色球員才明顯縮水（75–77 帶 33 歲以上中位僅為 28–32 歲的 0.39）。
    ageFactorYoung: [1.1, 1.05, 1.0], // ≤24／25–27／28–30
    ageFactorOld: {
      star90: [0.96, 0.94, 0.9], // OVR ≥90（階段 10b：老將球星幾乎不降薪使真實 cohort 巔峰期續約價居高，[0.98,0.97,0.95]→此）
      star85: [0.92, 0.86, 0.8], // OVR 85–89（階段 10b：[0.95,0.9,0.85]→此）
      mid80: [0.89, 0.81, 0.7], // OVR 80–84（階段 10b：[0.92,0.85,0.75]→此）
      role: [0.9, 0.78, 0.65], // OVR <80（沿用舊版）
    },
    // 自由球員市場「底線溢價」（見 offseason.aiTeamsMakeOffers，階段 4c，階段 6b
    // 加碼）：低於最低薪資線且有空間的球隊，對自由球員可開到要價 × 本係數
    // （以底線缺口、可用空間、頂薪為上限）。只按要價開價時薪水項與爭冠隊
    // 打平、爭冠權重決勝，重建隊永遠搶不到中段球員，實質薪資逐年崩跌、
    // 缺口全靠補發（4b：10 季補發 $5.69B）。溢價讓重建隊能以真實薪資
    // 留住中段球員，而非賽後領帳面補發。
    // 階段 6b 加碼（見 offseason.aiTeamsMakeOffers）：要價 ×1.3 對低要價
    // 的中段／老將球員仍低於全額中產（例：要價 $5.1M 的 OVR 77 球員，
    // 1.3 倍僅 $6.6M，中產隊開 $21M 輕鬆搶走；2030 休賽期追蹤：PHX
    // 109 張溢價報價中 108 張輸給別隊），故底線溢價再加「底線缺口分攤」
    // ——底線缺口除以待補名額（15 人 − 現有人數），加在 1.3 倍之上。
    // 缺口越大、待補名額越少，加碼越多；簽下人後缺口與名額同步縮小，
    // 加碼自然遞減。仍以可用空間與頂薪為上限。
    // 階段 9B 修正回合：1.3→1.5（guided 後段多隊低於底線、補發單季
    // 尖峰 $65.3M；底線溢價 1 年約加碼使低薪隊在市場內把錢花出去）。
    floorPremiumPct: 1.5,
    // 補滿溢價單張上限倍數（階段 7 收尾，2026-12-09，見 offseason.aiFillRosters）：
    // 補滿階段空間例外簽約的首年＝min(缺口均攤額，max(期望薪資 × 本倍數，全額中產））。
    // 舊版無上限，缺口大、名額少時底薪球員可拿到 $42.5M／張（2035 年 14 張共 $594.8M）；
    // 超過上限的部分不硬簽，留給最低薪資線補發（真實 NBA 規則本來就是差額發給隊上球員）。
    fillPremiumCapExpectedMultiplier: 1.5,
    // 底線溢價合約年限（階段 7，見 offseason.aiTeamsMakeOffers）：
    // 溢價報價（首年高於要價 ×1.3，即含底線缺口分攤者）只簽 1 年。
    // 階段 7 探針（scripts/phase7-tax-probe-results.json）：2027 休賽期
    // 市場簽約超要價總額 $192.5M，最高 3.08 倍（Javonte Green 要價
    // $4.5M、實簽 $14M），且多為 2–3 年約——溢價鎖進多年合約、逐年複利，
    // 是薪資中位數一季 ＋$11M（$198.7M→$209.8M）的主因。1 年約仍能
    // 當季補到最低薪資線（補發維持 0），到期後球員重回市場按正常要價
    // 簽約，不再把溢價帶進下一年；做法與真實 NBA 的 1 年底線填充約一致。
    floorPremiumDealYears: 1,
    // 超稅隊續約門檻（階段 7，見 offseason.processExpiringContracts／
    // aiTeamsMakeOffers 的 Bird 分支）：球隊薪資已超稅線時，AI 只以 Bird
    // 權利續留 Overall ≥ 本值的球星；78–84 的中段球員放走（進市場由有
    // 空間的球隊按要價簽走，薪資由超稅隊向有空間隊轉移、而非憑空消失）。
    // 階段 7 探針：2028 休賽期超稅隊 Bird 續約 31 張、首年合計 $909.9M
    // （Jarrett Allen $35.1M、Markkanen $32.3M 等皆為要價 1.0 倍——要價
    // 本身合理，問題是超稅隊無差別全留），且聯盟從無避稅機制（真實 NBA
    // 2025-26：季中 14 隊超稅，交易截止日避稅後只剩 7 隊完稅，見
    // Hoops Rumors／Bobby Marks）。明星留人指標只計 Overall ≥85 者，
    // 本門檻不影響該指標。玩家隊不受限（由玩家自己決定）。
    taxAwareRenewalMinOverall: 85,
    // 重建隊球星留人年齡上限（階段 7 收尾，見 offseason.processExpiringContracts）：
    // 重建隊一般只留 28 歲以下的核心（年長者放走）；但 Overall ≥
    // taxAwareRenewalMinOverall 的球星留到年齡 < 本值（30 歲）——28–29 歲
    // 正值巔峰（成長模型 25–29 為巔峰期），放走等於白白流失當打球星，
    // 且留人後仍可交易（非鎖死）。診斷探針（scripts/phase7-star-retention-
    // probe-results.json）：10 季離隊明星 46 人中 38 人是重建隊 28 歲以上
    // 球星，其中 9 人為 28–29 歲當打球星；30 歲以上仍放走。
    // 階段 9B 修正回合：guided 全交 AI 20 季核心自由離隊 26.1%（10 季
    // 36.4%），離隊核心多為重建隊 32–35 歲球星被年齡線擋下後白白流失；
    // 現行邏輯季末 85+ 核心一律嘗試續約（見 offseason.ts），本值保留
    // 供舊存檔／文件對照，不再作為續約門檻。
    rebuildingStarRenewalMaxAge: 32,
    // 綜合滿意度（freeAgency.scoreOffer）薪水項上限：報價高於要價時薪水項
    // 可超過 100（舊版封頂 100，溢價報價與要價報價同分、搶人無效），
    // 上限 500（要價 5 倍封頂）。階段 6b：150 的上限在低要價球員身上仍會
    // 封頂——全額中產（約 $21M）對要價 $5M 的輪替球員已是 4 倍，中產隊與
    // 底線溢價隊的薪水項同為 150、只能比爭冠，重建隊永遠搶不到中段球員；
    // 5 倍封頂讓中產（約 2–4 倍）與底線加碼（3–5 倍）的差距能反映在分數上，
    // 球星要價高、報價很少超過要價 1.5 倍，不受影響。
    salaryScoreCap: 500,
  },
  // ---- 自由球員市場 AI（階段 4b，見 src/lib/offseason.ts）----
  freeAgency: {
    // AI 每隊每天最多開出的「新」報價張數（升級舊報價不計，見 offseason）。
    // 階段 4b 第三輪：2 張／天 → 5 張／天。2 張時一隊一個月只接觸 60 人，
    // 池子約 500 人，OVR 77 左右的中段球員 30 天 0 張報價、只能等補滿底薪；
    // 5 張時約覆蓋前 150 人（約等於市場須成交的名額），中段球員才有機會
    // 拿到中產／空間報價。這是市場吞吐量參數，不是薪資金額。
    maxOffersPerTeamPerDay: 5,
  },
  // 能力值換算（見 src/lib/ratings.ts）：各項的權重與上下限
  ratings: {
    min: 25, // 換算下限（避免底薪球員出現個位數能力）
    max: 99,
    // Overall 位置加權（階段 1 先用，階段 7 成長時沿用）
    overallWeights: {
      PG: { scoring: 0.28, playmaking: 0.32, defense: 0.15, rebounding: 0.05, physical: 0.12, mental: 0.08 },
      SG: { scoring: 0.36, playmaking: 0.16, defense: 0.18, rebounding: 0.06, physical: 0.14, mental: 0.10 },
      SF: { scoring: 0.32, playmaking: 0.14, defense: 0.20, rebounding: 0.10, physical: 0.14, mental: 0.10 },
      PF: { scoring: 0.28, playmaking: 0.08, defense: 0.20, rebounding: 0.18, physical: 0.16, mental: 0.10 },
      C:  { scoring: 0.26, playmaking: 0.06, defense: 0.22, rebounding: 0.22, physical: 0.14, mental: 0.10 },
    } as Record<string, Record<'scoring' | 'playmaking' | 'defense' | 'rebounding' | 'physical' | 'mental', number>>,
  },
  // 出手傾向（階段 2 修正，2026-12-08 改以真實出手數據為主，見 src/lib/ratings.ts computeTendencies）
  // 有 2025-26 真實出手數據者（BRef FGA／3PA／USG%，見 shooting-attempts-2025-26.json）：
  // 三分佔比與使用率以實測為主（標 measured）；無數據者（新秀／整季報銷／G League 來源）
  // 維持推算（標 estimated）。中距離／切入／低位／擋拆四項 BRef 無拆分，一律推算。
  tendencies: {
    defaultTeamPpg: 112, // 無同隊上下文時 usage 的分母（聯盟平均每隊每場得分）
    // usage 公式（估算路徑）：usage = clamp(usageBase + usagePerShare × (ppg / teamPpg), usageMin, usageMax)。
    // 30 分得分手約 6＋85×30/112 ≈ 29；15 分約 17；8 分約 12；0 分取下限 8。
    // 係數 85（而非 100）是因為高命中率的終結型長人（如 Kessler）得分效率高、
    // 實際持球比重低於得分佔比，ppg 直接換算會高估他們的 usage。
    usageBase: 6,
    usagePerShare: 85,
    usageMin: 8,
    usageMax: 35,
    // 實測路徑：usage 以真實 USG% 為主，夾在 [usageMeasuredMin, usageMeasuredMax]。
    // 上限放寬到 40（Doncic 真實 USG% 38.1）；小樣本以總出手次數向公式估算值縮估。
    usageMeasuredMin: 8,
    usageMeasuredMax: 40,
    // 縮估：w = 總出手次數 / (總出手次數 + shrinkK)，總出手次數 = FGA × 出賽場次（BRef 場次）。
    // 例：Doncic 1459 次 → w 0.88（實測主導）；Kessler 37 次 → w 0.16（先驗主導）；
    // Duren 805 次 0 顆三分 → w 0.80，實測 0 佔比可信。K = 200。
    shrinkK: 200,
    // 先驗三分佔比用的 threePoint 能力值上限：小樣本高命中率會把 threePoint 灌到 99
    // （Kessler 5 場 75% → 99），絕不能讓它推高先驗；超過 75 一律以 75 計算 skillAdj。
    threeRatingCap: 75,
    // 無出賽數據者：usage 以 Overall 估算（usage = clamp(8 + (overall−60) × 0.35, 8, 28)），
    // 75 分球員約 13、90 分約 19。
    usageNoStatsPerOverall: 0.35,
    usageNoStatsMax: 28,
    // FGA 佔比歸一化常數（2026-12-08 模擬端修正第 4 步，見 types.ts PlayerTendencies.fgaRate）：
    // 聯盟平均每隊每場 FGA 約 88.8、每隊每場 240 球員分鐘 → 0.37 FGA／分鐘；
    // fgaRate ＝ (FGA／MP)／0.37 × 20，平均 20，與 usage 同尺度。
    fgaPerMinLeagueAvg: 0.37,
    // 位置先驗：五種出手方式佔比（加總為 1）。C 的三分估算路徑改用同類型實測球員平均
    // （peerThreeShare，見 computeTendencies），無同類型數據時退回此先驗；舊版命中率訊號＋ppg 硬上限已刪除。
    // 2026-12-08 校準：初版先驗（PG 三分 0.43）實測整季三分出手僅 32.0（目標 33–40）、
    // FG% 49.1%（目標 45–48%）——三分太少、兩分太多；兩輪提高外線先驗
    // （第二輪：PG／SG／SF／PF 三分再各 ＋0.02，改從切入扣）後 10 季平均回到全部目標內。
    prior: {
      PG: { three: 0.50, midRange: 0.11, drive: 0.23, post: 0.02, pickAndRoll: 0.14 },
      SG: { three: 0.51, midRange: 0.12, drive: 0.21, post: 0.03, pickAndRoll: 0.13 },
      SF: { three: 0.45, midRange: 0.13, drive: 0.24, post: 0.05, pickAndRoll: 0.13 },
      PF: { three: 0.35, midRange: 0.13, drive: 0.18, post: 0.17, pickAndRoll: 0.17 },
      C: { three: 0.04, midRange: 0.08, drive: 0.20, post: 0.45, pickAndRoll: 0.23 },
    },
    // 細項能力值微調：factor = clamp(0.7 + 0.6 × (skill−50)/50, 0.7, 1.3)。
    // 能力值只作輕微調節，不可主導出手比例（舊 bug 就是拿 threePct 換算的能力值直接決定出手量）。
    skillAdjLow: 0.7,
    skillAdjHigh: 1.3,
    // 長人三分（只用於 C 的「估算」路徑，無真實出手數據者，步驟 0 改以同類型實測球員平均推算，
    // 見 src/lib/ratings.ts peerThreeShare）：無同類型數據時退回位置先驗（C 先驗 0.04 × 能力微調）。
    // 舊版的 ppg 硬上限（bigThreeCapLow／Mid／High）已刪除——用得分水準猜出手率是錯的：
    // 低得分長人被硬壓到 0.01、高得分長人才放寬到 0.30，與球員真實三分出手率無關。
    // 命中率是「準不準」，不是「投多少」——Kessler 三分命中率 75%（5 場小樣本）絕不能推出高三分佔比。
    // （2026-12-08 步驟 0 刪除 threeBase／threePerRating／threeRatingFloor／bigThreeCap* 六鍵。）
  },
  // 排行榜命中率門檻（2026-12-08 步驟 0，見 src/lib/seasonStats.ts sortLeaders）：
  // 三分命中率門檻改為整季至少 200 次出手（舊 50 次太低，57 投 32 中的小樣本也能霸榜）；
  // 投籃／罰球命中率沿用現有 gp≥20 的精神：投籃整季至少 100 次、罰球整季至少 50 次。
  // 門檻依已賽場數等比縮放：minAtt = round(minAttFullSeason × 已賽場數／82)，
  // 例：打完 41 場時三分門檻 100 次、投籃 50 次、罰球 25 次；minGp 20 不縮放
  // （出賽不足 20 場者一律不進命中率榜，沿用舊規則）。
  leaderThresholds: {
    fgPct: { minGp: 20, minAttFullSeason: 100, attKey: 'fgAtt' },
    threePct: { minGp: 20, minAttFullSeason: 200, attKey: 'threeAtt' },
    ftPct: { minGp: 20, minAttFullSeason: 50, attKey: 'ftAtt' },
  },
  schedule: {
    seasonStart: '2026-10-21', // 2026-27 開幕日（週三）
    seasonEnd: '2027-04-11', // 例行賽最後一天（週日）
    // 交易截止日（階段 3）：開幕日後第 110 天（2026-10-21＋110 天＝2027-02-08，週一），
    // 明星賽週（02-12）前 4 天。真實 NBA 交易截止日約在開幕後 110 天、明星賽前一週，
    // 取整到 02-08；換季時改此值即可，流程以此日期為準，不另算偏移。
    // 截止日前一天（02-07）推進時自動暫停（預設 stopOnTradeDeadlineReminder=true，見 seasonFlow.ts），
    // 提醒玩家交易截止日將至；設為 false 可改回只提醒不暫停。
    tradeDeadline: '2027-02-08',
    allStarBreakStart: '2027-02-12', // 明星賽週空檔開始（週五，無比賽）
    allStarBreakEnd: '2027-02-17', // 明星賽週空檔結束（週三恢復比賽）
    backToBackTargetMin: 12, // 每隊每季背靠背目標下限
    backToBackTargetMax: 16, // 每隊每季背靠背目標上限
    maxGamesPerWeek: 4, // 單週上限（避免賽程過密，實務上自然滿足）
  },
  // 比賽模擬（階段 2）：所有目標數值與調整係數放這裡，方便使用者之後調。
  // 目標（聯盟平均每隊每場）：得分 110–118、回合 96–102、FG% 45–48%、
  // 三分出手 33–40 次、三分命中率 34–37%、罰球命中率 76–80%、籃板 42–46、
  // 助攻 24–29、失誤 12–15、抄截 7–9、阻攻 4–6。
  sim: {
    possessionsBase: 101, // 每隊每場基準回合數（再依兩隊節奏微調）
    possessionsPaceRange: 3, // 節奏造成的回合數浮動 ±N
    // （2026-12-08 刪除死設定 homeAdvantagePts：從未被讀取；主場優勢實際由
    //  下面的 homeFgBoost 實現，約 +2.5 分／場，見診斷報告 §3。）
    // （2026-12-08 移除 playTypeWeights：各進攻方式佔比不再用全聯盟統一先驗，
    //  改以每位球員的 tendencies（見 BALANCE.tendencies）為主抽，見 sim.ts pickPlayType。）
    // 命中率基準（再依出手者能力、防守者能力、疲勞調整）
    baseFgPct: { three: 0.37, midRange: 0.46, drive: 0.635, post: 0.575 },
    // 罰球對照：ratings.ts 換算為 freeThrow = 45 + ftPct × 55，
    // 直接反推（斜率 1/55 ≈ 0.018、截距 −45/55）會讓聯盟平均只剩約 74%，
    // 因為罰球出手集中於低位／切入球員（罰球能力低於名單平均 86.9），
    // 且疲勞還會再扣能力值；故斜率壓平、截距錨定在出手加權平均能力附近，
    // 使聯盟平均回到約 78%，個人區間仍落在真實 NBA 範圍（約 55–92%）。
    // 名單數據不動。
    ftSlope: 0.012,
    ftIntercept: -0.252,
    ftMin: 0.55,
    ftMax: 0.92,
    // 出手權重集中度：持球／出手／助攻的挑人權重 = exp(usageSlope × (驅動能力 − 75))。
    // 線性權重（Overall 直接當權重）下球星只比角色球員多拿約 3 成出手，
    // 得分王僅約 21 分、助攻王僅約 4.6 次；usageSlope 0.05 時，
    // Overall 97 的球星權重約為 78 的角色球員的 2.6 倍。
    // 0.05 實測 20+ 分球員僅 24.9 人（目標 25–40），放平到 0.047 讓二當家多拿一點出手。
    // 2026-12-08 階段 2 修正第 2 步：0.047 時助攻王 10 季平均 8.8 跌破下限 9，
    // 調回 0.052（傾向改版後 20+ 已有 28.6 人餘裕）；10 季實測助攻王 9.3、
    // 20+ 30.3 人、得分王 30.9 分，全在範圍內。
    usageSlope: 0.052,
    // 能力值對命中率的影響：每 1 點能力差 ≈ N 個百分點
    // 2026-12-08 階段 2 修正第 2 步：由 0.004／0.003 各 ×0.7 壓到 0.0028／0.0021，
    // 壓縮強弱隊命中率差距以收窄分差（種子 1–2 實測：30+ 由 9.1%→8.1%，
    // 最大分差 65→58 分；聯盟 FG% 47.8%→47.5% 仍在目標內）。分差尾部主要仍是
    // 逐回合二項變異，單靠斜率壓不下來，另見下面的 garbageTime。
    shotSkillSlope: 0.0028, // 出手者相關能力每差 1 點，命中率 ±0.28%
    defenseSlope: 0.0021, // 防守者相關能力每差 1 點，命中率 ∓0.21%
    // 失誤與犯規（每回合基準機率）
    turnoverRate: 0.135, // 每回合失誤機率（目標失誤 12–15 次／場）
    // （2026-12-08 刪除死設定 foulRate 0.19：從未被讀取；實際犯規來自
    //  shootingFoulRateByType（投籃犯規）＋ nonShootingFoulRate（一般犯規），
    //  兩者合計約 0.19 是巧合，見診斷報告 §6.1。）
    andOneRate: 0.07, // 投籃犯規中加罰（and-one）的機率
    // 籃板：進攻籃板率（進攻籃板／可搶籃板總數）
    offensiveReboundRate: 0.25,
    // 助攻率：進球中有助攻的比例
    assistRate: 0.69,
    // 籃板集中度：搶籃板權重 = exp(reboundSlope × (籃板能力 − 75))。
    // 線性權重下籃板王僅約 10.3 個（目標 11–14）；籃板能力差距拉開後，
    // 頂級長人能拿到更多防守／進攻籃板，聯盟總籃板不變（只改變分配）。
    // 注意：斜率太小反而比線性權重更扁平（0.012 實測籃板王僅 9.6 個，低於線性的 10.3），
    // 0.025 又會衝到 13.9（目標上限邊緣）；取 0.02 讓頂級長人回到約 12 個。
    reboundSlope: 0.02,
    // 抄截／阻攻：失誤中被抄截的比例、出手被蓋的機率
    stealShareOfTurnovers: 0.55,
    blockRate: 0.05, // 每次出手被蓋的機率
    // 疲勞：每打滿 10 分鐘，能力值等效下降 N 點；背靠背第二場全隊額外下降
    fatiguePer10Min: 1.2,
    backToBackPenalty: 2.0, // 背靠背第二場全隊能力等效 -N 點
    fatigueMaxPenalty: 6, // 單場疲勞扣減上限（點）
    // 強弱差距（2026-12-08 季後賽強度修正，終於接上——舊版 strengthSlope 0.045
    // 從未被任何程式讀取，所稱「單場得分差模型」不存在，見診斷報告 §6.1）：
    // 球隊強度 = 輪替前 8 人平均綜合能力（投籃六項均值＋防守兩項均值）／2，
    // 見 sim.ts teamStrength／playerStrengthComposite。
    // 每 1 點強度差，強隊每次出手命中率 ＋strengthSlope、弱隊 −strengthSlope
    // （雙向對稱，聯盟平均 FG% 不變，只拉開強弱隊分差與勝率）。
    // 校準（2026-12-08，受控對決 PHI 對 BKN 各 1000 場，主客各半；另 5 季例行賽）：
    // 0.002 時最強對最弱單場勝率 74.8%、期望分差 +9.28 分；
    // 0.0025 時 76.3%／+9.79 分（目標 75–80%，取此值）；
    // 0.003 時 77.4%／+10.52 分。20 季驗收（種子 1–20，見 §12.3）：
    // 第 1 種子例行賽平均 56.3 勝／淨勝分 +6.12（目標 ≥58 勝／+8，未達，
    // 差 1.7 勝／1.88 分——見 §12.5 說明：名單強度跨度只有 5.32 點、
    // 第 1 種子只比聯盟平均高約 2.1 點，線性斜率再拉高會先把最強對最弱推過 80%、
    // 把 30+ 大勝推出 5% 上限，故不硬湊）。
    // 10 季校準重跑（見 §12.4）：30+ 大勝 3.7%（目標 3–5%）、FG% 47.9%（目標 ≤48%）。
    // 例行賽與季後賽同一套物理，不另加季後賽強隊加成。
    // ---
    // 第二輪修正（2026-12-08，見診斷報告 §9／phase3-design.md §13）：
    // 0.0025→0.004。理由：第一輪驗收 1v8 系列賽勝率僅 72.5%（20 季）／78.0%
    // （200 次重複），距使用者直覺目標 85% 仍遠；探測（/tmp/probe-margin.json，
    // 凍結例行賽 8 組對戰 × 4 檔斜率，各 1000 場；/tmp/probe-seasons.json，
    // 每檔 5 季）顯示 0.004 時 PHI–BKN 單場勝率 80.8%（目標 75–80% 上緣，
    // 勉強可接受）、1v8 理論系列賽勝率東西區平均 79.5%（0.0025 時 75.8%）、
    // 30+ 大勝 3.84%（0.0025 時 3.56%）、第 1 種子 20 季平均 57.3 勝
    // （0.0025 新碼對照組 55.3 勝，舊碼 56.3 勝），聯盟 15 項指標不動
    // （得分／FG%／三分出手皆與 0.0025 版相同，見 §13.3）。
    // 0.005 雖把 1v8 理論值再推高約 1.2 個百分點，但 PHI–BKN 衝到 83.6%
    // （明顯超過 75–80% 上限）、東區 4v5 理論值跌到 42.5%（TOR 強度高於 NYK
    // 1.96 點的倒掛被斜率放大，見 §9.3），取捨較差，故不取。
    // 斜率再往上（0.006／0.008）1v8 理論值僅再 ＋4／＋6 個百分點，
    // PHI–BKN 卻到 86.4%／90.6%，邊際收益遞減、代價遞增，不取。
    // 同批另改：兩隊共用同一回合數（見 sim.ts），分差 SD 15.24→15.02、
    // 30+ 大勝 4.5%→3.5%（2000 場隨機對戰），抵銷斜率調高推升的大勝尾部。
    strengthSlope: 0.004,
    // 垃圾時間（第三節起）：領先方收手（替補上場、磨時間），投籃命中率打折，壓縮分差尾部。
    // 真實 NBA：30+ 大勝約 3–5%、40+ 極少、單季最大分差約 50 分；
    // 無此機制時模擬 30+ 達 8.7%、40+ 2.3%、最大 65 分（2026-12-08，10 季 12,300 場）。
    // 只壓領先方、不抬落後方（不憑空加分）；罰球與犯規路徑不受影響。
    // 2026-12-08 階段 2 修正第 2 步調參路徑（種子 1–2 速測）：Q4 起 ×0.15 → 30+ 5.7%；
    // Q3 起 ×0.20 → 30+ 4.2%、40+ 0.7%、最大 50 分；Q3 起 ×0.25 → 30+ 3.1%、40+ 0.3%；
    // 最終取 ×0.22：10 季實測 30+ 3.2%、40+ 0.5%、最大 64 分、平均勝分差 12.6 分。
    garbageTime: { minQuarter: 3, leadThreshold: 20, leadShotPenalty: 0.22 },
    // 延長賽：每節 5 分鐘，平手繼續
    overtimeMinutes: 5,
    // 換人：目標分鐘誤差容忍（實際上場與目標分鐘差 ±N 分鐘內算達標）
    rotationMinutesTolerance: 3,
    // ---- 以下為原先散在 sim.ts 的係數，2026-12-08 統一移入 BALANCE.sim ----
    // 每次出手造成投籃犯規的機率（依進攻方式：禁區出手較易被犯規）
    // 2026-12-08 模擬端修正第 4 步：各 ＋10%（0.065→0.072、0.07→0.077、0.13→0.143、
    // 0.12→0.132），配合球員造犯規能力 foulDraw（見下）把聯盟 FTA 從 18.9 拉回真實約 22–23；
    // 投籃犯規不計 FGA，故同時把球星 FGA 拉回真實水準（Doncic 24.8→約 22.5）。
    shootingFoulRateByType: { three: 0.072, midRange: 0.077, drive: 0.143, post: 0.132 },
    // 球員造犯規能力 foulDraw 的夾取範圍（真實 FTA／FGA 除以聯盟平均，見 types.ts）：
    // 分布 p5 0.24、p95 1.97、最高 4.09；下限 0.3 避免零罰球球員永遠要不到犯規，
    // 上限 2.5 避免極端小樣本（如 5 場的 Kessler 2.03 仍在範圍內）把犯規率撐爆。
    foulDrawMin: 0.3,
    foulDrawMax: 2.5,
    // 每回合一般犯規（非投籃犯規）的機率；與投籃犯規合計約 0.19
    // 2026-12-08：0.12→0.10，抵銷投籃犯規增加的犯規總數（全隊犯規維持約 21 次／場，真實約 19–20）。
    nonShootingFoulRate: 0.10,
    // 主場命中率加成：主場優勢以此實現（約 +2.5 分／場，見診斷報告 §3 數量級核對）
    homeFgBoost: 0.015, // 2026-12-08 階段 2 修正第 2 步：由 0.012 調到 0.015，補回垃圾時間機制壓低的主場勝率（10 季合計由 55.3%→54.7%，3 季跌破 54%）
    // 持球者傳球改換出手者的機率（一次傳球）
    passBeforeShotRate: 0.50,
    // 換人節奏門檻：場上球員超前與板凳球員落後的分鐘差合計超過此值就換人
    subPaceThreshold: 3,
    // 單一回合最多因進攻籃板延續的次數（防呆上限，實務上極少觸及）
    maxOffRebChain: 3,
    // 進攻籃板後踢出重組的機率（2026-12-08 模擬端修正第 4 步）：
    // 舊版進攻籃板後一律由搶板者補籃（切入／低位），補籃佔 FGA 約 12% 且三分率為 0，
    // 把聯盟三分佔比從傾向加權的約 0.40 稀釋到 0.35（三分出手僅 30.7 次，目標 33–40；
    // FG% 也被推高到 48.3%，目標 ≤48%）。真實 NBA 的進攻籃板約一半會踢出重組
    // （搶板者傳出、重新跑一次正常進攻），重組後的出手分佈與一般進攻相同；
    // 本係數取 0.6（略高於真實約 0.5，因模擬的補籃佔比略高於真實），踢出時重新跑一次
    // 正常進攻選擇（持球者→可能傳球→出手者），助攻歸屬與一般進攻相同，不直接把助攻
    // 算給搶板者（否則助攻會從主控流向長人，助攻王掉出目標）；其餘 0.4 仍由搶板者補籃。
    // 注意：此機制不動任何傾向值，只修正「補籃三分率為 0」這個不寫實的假設。
    orebKickoutRate: 0.6,
    // 進攻籃板踢出重組時，球回到本回合原持球者重新組織的機率（2026-12-08 修正第 5 步）：
    // 真實籃球裡踢出後多半由原主控重新組織；若每次重抽持球者（usage 加權），重組的助攻
    // 會在場上五人之間攤平，助攻王從 9.3 被壓到 8.7（目標 9–11）。0.75 回到原持球者、
    // 其餘重抽，既保留變化、又讓助攻集中回主控。原持球者整回合都在場上（回合中不換人）。
    orebKickoutReturnToHandler: 0.75,
    // 錯失投籃後球出界、無人搶到籃板的機率（NBA 另計團隊籃板，不進球員數據）
    deadBallRate: 0.12,
    // 阻攻率換算基準：防守者 block 能力為此值時，阻攻率等於 blockRate
    blockRatingBase: 40,
    // 各進攻方式被阻攻的相對機率（切入／低位較易被蓋，三分較難）
    blockTypeMult: { three: 0.4, midRange: 0.7, drive: 1.3, post: 1.2 },
    // 出手傾向 → 實際出手：能力值只作輕微調節（見 sim.ts pickPlayType）。
    // 2026-12-08 模擬端修正第 4 步：斜率改為 0＝停用。傾向本身已含能力微調
    // （computeTendencies 的 skillAdj，0.7–1.3），模擬端再調一次是重複計算；
    // 更關鍵的是能力微調會扭曲邊際佔比（三分能力 99 的球員三分權重 ×1.1，
    // 擋拆分流再重正規化一次，Doncic 有效三分佔比 0.538 vs 傾向 0.477）。
    // 能力值只決定命中率，不決定出手選擇（見 sim.ts drawPlayType）。
    // 鍵位保留供日後實驗；非零值會重新引入佔比扭曲，調回前須以 drawPlayType 邊際測試驗證。
    playTypeSkillAdjSlope: 0,
    playTypeSkillAdjLow: 0.8,
    playTypeSkillAdjHigh: 1.2,
    // 三分出手飽和（2026-12-08 步驟 0，見 sim.ts saturatedThreeShare／drawPlayType）：
    // 單一球員場均三分出手上限約 9–11 顆；傾向本身不動（Curry 0.586／Doncic 0.477 皆為實測值），
    // 模擬端對高三分傾向作邊際遞減：three ≤ threshold 時不動，超過部分 × damp。
    // threshold 0.45：全聯盟 215 名球員三分傾向 > 0.45，但只有高傾向＋高出手量者會衝破 11 顆／場
    // （Curry 0.586×20.4 FGA、Doncic 0.477×22.6 FGA），角色射手三分傾向再高、出手量小也不超標，
    // 故門檻取 0.45、超過部分打對折：Curry 0.586→0.518、Doncic 0.477→0.464、LaMelo 0.582→0.516。
    // 代價：聯盟三分出手總量再降（步驟 0 校準見 calibration-results.json），
    // 與目標 33–40 的取捨見設計文件 §9.8 續續續；兩者無法同時達標時優先滿足 9–11 顆上限，
    // 聯盟總量列為已知偏差。three ≤ 0.45 者邊際仍精確等於傾向值（見 tests/sim.test.ts）。
    threeSaturation: { threshold: 0.45, damp: 0.5 },
    // 擋拆後分流（2026-12-08 模擬端修正第 4 步已移除本鍵，見 sim.ts drawPlayType）：
    // 舊機制以門檻攔住低三分傾向者在擋拆分流外彈，但分流本身會把三分佔比重正規化
    // （Kessler 的 0.068 在分流裡變成 21%）；新機制以外彈機率＝三分傾向直接抽、
    // 直接三分權重扣掉外彈質量，邊際佔比精確等於傾向值，不再需要門檻。
    // pickAndRollMinThreeTendency 已刪除（2026-12-08）。
  },
  // 獎項評選（階段 3，見 src/lib/awards.ts）：所有門檻、權重與公式係數集中於此。
  // - 出賽門檻：NBA 65 場規則（MVP／DPOY／All-NBA／All-Defense）；次要獎項（ROY／
  //   SixthMan／MIP）半季 41 場。
  // - MVP：score = 數據分 × 戰績因子，數據分 = ppg + 1.2·rpg + 1.8·apg + 2.5·spg + 2.5·bpg，
  //   戰績因子 = 0.5 + 球隊勝率（勝率 0.67 的 55 勝球隊因子 1.17；勝率 0.24 的 20 勝
  //   球隊因子 0.74）。30 分得分手在爛隊約 35×0.74 ≈ 26 分，27 分得分手在強隊約
  //   32×1.17 ≈ 37 分——爛隊球星原則上拿不到 MVP，但公式上非硬性排除。
  // - DPOY：score = (8·spg + 8·bpg + 0.3·防守能力均值) × (0.75 + 0.5·球隊勝率)；
  //   防守能力均值 = (interiorDefense + perimeterDefense + steal + block +
  //   helpDefenseIQ + lateralQuickness) / 6。球隊防守暫以戰績作代理
  //   （standings 無失分數據；賽季流程提供球隊防守評分後可替換）。
  // - SixthMan：先發場次 ≤ 10 或先發比例 ≤ 20% 才算替補（兩條件任一成立即可）；
  //   無先發場次資料時，以是否在 rotation.starters 判定。
  // - MIP：score = (本季 ppg − 上季 ppg) + 0.1·本季 ppg；須有上季數據（上季 ppg > 1），
  //   新秀（無上季數據）不具資格。
  // - CoachOfYear：score = 實際勝場 − 預期勝場，預期勝率 = clamp(0.5 + (球隊 Overall
  //   平均 − 75) × 0.02, 0.05, 0.95)，預期勝場 = 預期勝率 × 該隊已打場次。
  //   75 為聯盟平均 Overall 概數；每高 1 點 Overall，預期勝率 +2%（約 +1.6 勝）。
  //   上季戰績未納入（Team 無上季戰績欄位；階段 4 有上季戰績後可改以「勝場進步」
  //   為主、Overall 預期為輔）。
  // - 票數：每張票選單 100 張模擬媒體票，按 score 比例分配（最大餘數法，總和恆為 100），
  //   得主票數保證為最高（分配後若未滿足，強制由他人移票補足）。
  awards: {
    minGamesMajor: 65,
    minGamesSecondary: 41,
    mvp: { rpg: 1.2, apg: 1.8, spg: 2.5, bpg: 2.5, teamBase: 0.5, teamWinPct: 1.0 },
    roy: { ppg: 2.0, rpg: 1.0, apg: 1.5, spg: 2.0, bpg: 2.0 },
    dpoy: { spg: 8, bpg: 8, defRating: 0.3, teamBase: 0.75, teamWinPct: 0.5 },
    sixthMan: { maxStarts: 10, maxStartPct: 0.2, ppg: 1.0, rpg: 0.8, apg: 1.2 },
    mip: { minPrevPpg: 1.0, currentPpgWeight: 0.1 },
    coach: { expectedBaseOverall: 75, expectedPerOverall: 0.02 },
    ballotVotes: 100,
    leadersMinGames: 20,
  },
  // 季後賽與附加賽（階段 3，見 src/lib/playoffs.ts）
  // 所有季後賽相關係數集中在此，不散在程式各處。
  playoffs: {
    // 季後賽節奏與防守（2026-12-08 季後賽強度修正）：
    // pace：季後賽回合數乘數（<1 打慢，回合數＝基準 × pace）；defense：
    // 季後賽投籃命中率相對降幅（pMake × (1 − defense)，防守強度提升）。
    // 兩者只在季後賽／附加賽生效（playPostseasonGame 傳 postseason: true
    // 進 simulateGame），例行賽完全不動；罰球不受影響。
    // 目標：季後賽聯盟平均得分比例行賽低 2–5 分。修正前季後賽反而高 +1.4 分
    // （114.0 vs 112.6，見 phase3-design.md §9(2)）：選擇效應（季後賽球隊
    // 本來就是進攻較強的 16 隊）＋輪替縮短先發多打，拉高得分與命中率；
    // pace 0.98（約 −2 回合 ≈ −2.2 分）＋ defense 0.02（FG% 約 −1pp ≈ −2 分）
    // 合計約 −4 分，抵銷後季後賽約低例行賽 3 分，見 20 季驗收。
    // （2026-12-08 刪除死設定 homeAdvantage: 'sameAsRegularSeason'：字串從未被
    //  讀取；季後賽主場優勢與例行賽相同是事實——季後賽走同一支 simulateGame，
    //  直接沿用 BALANCE.sim.homeFgBoost，不另設季後賽主場係數；若日後想讓
    //  季後賽主場優勢不同，在此加 playoffHomeFgBoost 並於 playPostseasonGame 覆寫。）
    pace: 0.98,
    defense: 0.02,
    // 季後賽強度差放大（階段 10）：30 季基線首輪 1v8 勝率 44/58＝75.9%
    // （現實約 85–90%），2v7 40/58＝69.0%。例行賽 strengthSlope 不動
    // （不扭曲例行賽 parity／分差分布），季後賽因輪替縮短至 8 人、
    // 對位針對性提高，強度差效應放大此倍數（有效斜率 0.004×1.75
    // ＝0.0084，僅季後賽／附加賽）。
    strengthSlopeMult: 2.1, // 第二輪 1.75 實測 1v8 82.8%，再放大
    series: {
      gamesToWin: 4, // 七戰四勝：先拿 4 勝者晉級
      maxGames: 7,
      // 主場順序 2-2-1-1-1：true = 高種子主場（第 1、2、5、7 場），
      // false = 低種子主場（第 3、4、6 場）。
      homePattern: [true, true, false, false, true, false, true],
      gameGapDays: 2, // 系列賽內兩場比賽的間隔天數
      roundGapDays: 2, // 上一輪最晚結束後、下一輪開打的間隔天數
    },
    playIn: {
      deciderGapDays: 2, // 7-8／9-10 戰後、第 8 種子決定戰的間隔天數
    },
    rotation: {
      starterBoostMinutes: 3, // 先發每人目標分鐘 ＋N（見 playoffRotation）
      rotationSize: 8, // 季後賽輪替人數（含先發 5 人，即 3 名替補）
      starterMaxMinutes: 42, // 先發單人目標分鐘上限
      benchMinMinutes: 5,
      benchMaxMinutes: 25,
    },
    fmvp: {
      // FMVP 評分（總冠軍賽場均）：得分＋全能＋效率＋勝場貢獻
      // score = ppg×wPpg + rpg×wRpg + apg×wApg + (spg+bpg)×wStocks
      //       + tsPct×wTsPct + plusMinusPerGame×wPlusMinus
      // tsPct（真實命中率）= pts / (2×(fga + 0.44×fta))，約 0.5–0.65；
      // wTsPct 10 → 效率項約貢獻 5–6.5 分，與一場 5–6 分的得分權重相當。
      wPpg: 1,
      wRpg: 1.5,
      wApg: 1.5,
      wStocks: 2, // 抄截＋阻攻（每 1 次場均值 2 分）
      wTsPct: 10,
      wPlusMinus: 0.5,
      minGamesFraction: 0.5, // 候選人至少打滿總冠軍賽一半場次
    },
  },
  // 明星賽週末（階段 3，見 src/lib/allstar.ts）
  // - 正賽日：2026-27 賽季為 2027-02-14（週日），落在明星賽週
  //   allStarBreakStart（02-12）～allStarBreakEnd（02-17）內；
  //   之後賽季以 gameDayOffsetFromBreakStart 推算（明星賽週開始日＋2 天），
  //   見 allstar.ts 的 allStarGameDate(year)。
  // - 三分大賽參賽門檻：整季三分出手 ≥ threePointMinAtt（約每場 1 次）才有資格，
  //   取三分命中率前 contestSize 名；灌籃大賽取灌籃能力前 contestSize 名；
  //   新秀挑戰賽取新秀前 rookieChallengeSize 名，分兩隊打。
  allStar: {
    gameDate: '2027-02-14',
    gameDayOffsetFromBreakStart: 2,
    threePointMinAtt: 82,
    contestSize: 8,
    rookieChallengeSize: 10,
    // 明星賽選拔評分（見 src/lib/allstar.ts selectAllStars）：
    // score = ppg + 1.2·rpg + 1.8·apg + 2·spg + 2·bpg + 0.1·Overall；
    // 先發為各區評分最高的 2 後衛＋2 前鋒＋1 中鋒，替補為其餘評分最高的 7 人。
    // 無出賽紀錄者（gp=0）只有 Overall 項，幾乎不可能入選。
    selection: { ppg: 1, rpg: 1.2, apg: 1.8, spg: 2, bpg: 2, overall: 0.1 },
    // 明星賽 MVP 評分（見 allstar.ts）：得分＋全能＋正負值
    mvp: { ppg: 1, rpg: 1.2, apg: 1.5, stocks: 2, plusMinus: 0.5 },
  },
  // 交易 AI 防作弊（階段 5 用，階段 1 先定數字）
  trade: {
    aiRequiredSurplusPct: 0.12, // AI 要拿到比付出多 12% 的價值才接受（可調 10–15%）
    starPremium: 1.35, // Overall ≥ 90 的球星價值乘數
    repeatTradeFatigueDays: 30,
    recentSigningTradeBlockDays: 60,
    // ---- 交易規則（階段 5，見 src/lib/trade.ts；數字來源見
    // ~/workspace/research_notes/basketball-sim-phase1/trade-rules-2025-26.md）----
    // 薪資匹配分級（超帽球隊換入上限；換入／換出以當季年薪計）：
    // 換出 $0–$7.5M：200%＋$250,000；$7.5M–$29M：換出＋$7,500,000；
    // $29M 以上：125%＋$250,000；超稅球隊一律 125%＋$250,000。
    // 官方／簡化標示（研究檔 §1 查核結果）：
    // - 三級制（Tier 1–3）：官方（2023 CBA），三家以上來源一致。
    // - 超稅隊一律 125%＋$250,000：簡化、與真實 CBA 不同——真實 2023 CBA
    //   不以「是否超稅」區分，改以土豪線（apron）區分：第一土豪線以下
    //   （含超稅但未超線）仍適用三級制，第一土豪線以上 2024-25 起為 100%
    //   （不得多拿）。遊戲不實作 apron，故採此簡化。
    // - $7.5M 緩衝（Tier 2）：固定值、真實隨薪資帽成長——Hoops Rumors 註明
    //   緩衝與薪資帽同幅成長（2024-25 約 $7.75M）；Reign Creative 推算
    //   2026-27 約 $9.096M，該數字未經聯盟公布、標「估算」，遊戲採固定 $7.5M。
    // 已知未實作的 ＋$250,000 細節（研究檔 §1.1／§2.1，見 phase5-design.md
    // 已知限制）：有薪資空間隊伍換入上限實為「空間 ＋ $250,000」（遊戲只算到
    // 空間）；TPE 產生額度實為「換出薪資 ＋ $250,000」（遊戲只算換出減換入的差額）。
    salaryMatchTier1Max: 7_500_000,
    salaryMatchTier2Max: 29_000_000,
    salaryMatchTier1Pct: 2.0,
    salaryMatchTier1Plus: 250_000,
    salaryMatchTier2Plus: 7_500_000,
    salaryMatchTier3Pct: 1.25,
    salaryMatchTier3Plus: 250_000,
    salaryMatchOverTaxPct: 1.25,
    salaryMatchOverTaxPlus: 250_000,
    // 交易限制：
    // 剛簽約自由球員：簽約後 freeAgentTradeBlockMonths 個月或 12 月 15 日之前
    // 不能交易（取較晚者；12 月 15 日取簽約所屬賽季的該日）。
    freeAgentTradeBlockMonths: 3,
    freeAgentTradeBlockMonthDay: '12-15',
    // 剛交易來的球員：acquiredTradeBlockDays 天內不能與其他球員合併成一包換出（單獨換出可以）。
    acquiredTradeBlockDays: 60,
    // 剛續約且加薪 ≥ extensionTradeBlockRaisePct 的球員：續約後
    // extensionTradeBlockMonths 個月內不能交易。
    // 注意（研究檔 §3.3 查核）：真實 CBA 的續約限制分兩條——(a) Bird／Early Bird
    // 續約且加薪 ＞20% 者為「3 個月或當季 1 月 15 日孰晚」（BYC）；(b) 續約超出
    // 「先續約後交易」上限者才是 6 個月（Art. VII §8(f)(i)），且 (b) 須先有
    // 續約上限判定邏輯（階段 5 未做，見 phase5-design.md 已知限制）。
    // 遊戲現行做法為簡化：不分 (a)(b)，一律以 6 個月擋下 ≥20% 加薪的續約者。
    extensionTradeBlockMonths: 6,
    extensionTradeBlockRaisePct: 0.20,
    // 選秀權保護：最多順延年數（protection.rolloverYears 未指定時取此值）。
    protectionMaxRolloverYears: 2,
    // 交易特例（TPE）有效期：建立日起 365 天。
    tpeExpiryDays: 365,
    // 開局每隊未來選秀權年數（首輪＋次輪各 1 張／年，30 隊共 420 張）。
    draftPickFutureYears: 7,
  },
  // 交易 AI（階段 5，見 src/lib/tradeAi.ts）：接受門檻／核心保護／交易疲勞／
  // 反作弊護欄的全部數值。合法性一律先走 trade.ts 的 validateTrade，
  // 此處只做價值與意願判斷。
  tradeAi: {
    // AI 接受門檻：收到包裹價值須比送出包裹價值高出此比例才接受。
    // 玩家對 AI 的報價（evaluateOffer）與 AI 主動提案皆用此門檻（12%）。
    acceptSurplusPct: 0.12,
    // AI 對 AI 交易的接受門檻（階段 5 整合，見 tradeAi.ts）：
    // AI 之間的交易沒有人類可佔便宜的對象，門檻可比玩家面低——真實交易多為
    // 位置互補／時間線互換的近似等價交易，雙邊盈餘通常只有幾個百分點
    // （2026-12-09 實測：60 對樣本中互利 ≥0% 者僅 18 筆、≥2% 者 10 筆；
    // 12% 門檻下全聯盟掃描 0 筆機會）。中立價值護欄（neutralFloorPct −10%）
    // 仍對雙方生效，擋下明顯吃虧的交易；玩家面門檻維持 12% 不變。
    aiTradeAiAcceptSurplusPct: 0.02,
    // AI 對 AI 交易掃描（階段 5 整合，見 tradeAi.ts findAiTradeOpportunities）：
    // 每次掃描最多掃此數量的隊伍對（隨機抽樣、rng 決定，覆蓋率靠多次掃描累積；
    // 全對 406 對掃一次約 100 秒，抽樣是為了讓每 7 天一次的定期掃描可負擔）；
    // 每隊候選球員上限（交易區塊優先，不足時以非核心標準名單球員補齊）。
    aiTradeMaxPairsPerScan: 40,
    aiTradeCandidatesPerTeam: 10,
    // 核心球員放人門檻：只有重建隊、且報價盈餘 ≥ 此比例時才考慮交易核心球員。
    coreReleaseSurplusPct: 0.40,
    // 到期核心放人門檻（階段 10）：重建隊核心合約只剩 1 年時，不賣就
    // 到期白白離開，保留價值本就打折，40% 門檻使 20 季賣出 0 次
    // （中立價值比被護欄夾在 0.9–1.11，視角差撐不到 40%）。到期核心
    // 改以此門檻放人；玩家面 12% 盈餘門檻與中立價值護欄（−10%）不變，
    // 玩家仍不能低價偷核心，AI 對 AI 門檻 2% 亦不變。
    expiringCoreReleaseSurplusPct: 0.08,
    // 核心球員判定：Overall 前 2 名且年齡 < 此值（Team.cores 指定時以指定為準）。
    coreMaxAge: 33,
    // 交易限制折價（估價用）：剛簽約者價值 ×0.8（簽約後此天數內）、
    // 剛交易來者 ×0.9（交易後此天數內）、剛選入者 ×0.9（選秀當季）。
    recentlySignedDiscount: 0.8,
    recentlySignedDays: 180,
    recentlyTradedDiscount: 0.9,
    recentlyTradedDays: 60,
    recentlyDraftedDiscount: 0.9,
    // 交易疲勞：每提議一次，接受門檻 ＋此比例；連續被拒達此次數後，
    // 暫時拒絕所有提議此天數；每過此天數，累計提議次數 −1（衰減）。
    fatiguePerProposalPct: 0.03,
    fatigueBlockAfterRejections: 5,
    fatigueBlockDays: 7,
    fatigueDecayDaysPerProposal: 30,
    // 薪資垃圾：合約價值 ≤ 此點數（負值愈大愈毒）且剩餘年限 ≥ 此年數者為薪資垃圾；
    // 吃下時須拿到相當於毒藥合約絕對值 × 此比例的補償（選秀權或年輕球員）。
    dumpContractValueThreshold: -50,
    dumpMinYearsRemaining: 2,
    dumpCompensationRatio: 0.5,
    // 還價區間：盈餘高於此比例（負值表示還差一點）時 AI 還價，低於此值直接拒絕。
    counterCloseThresholdPct: -0.05,
    // 中立價值護欄（反作弊）：以 valuePlayerNeutral 計，AI 的盈餘不得低於此比例——
    // 即使某隊因位置需求／定位偏好很想要某球員，也不能接受中立價值上明顯吃虧的交易。
    neutralFloorPct: -0.10,
    // AI 主動提案頻率：每隊每季最多此次數；全聯盟每此天數最多 1 次（不要太煩）。
    aiProposalMaxPerTeamPerSeason: 2,
    aiProposalCooldownDays: 30,
    // AI 對 AI 交易頻率：每日每個機會的執行機率；交易截止日前此天數內提高到此機率。
    aiTradeBaseChance: 0.05,
    aiTradeDeadlineBoostDays: 14,
    aiTradeDeadlineChance: 0.25,
    aiTradeMaxPerRun: 3,
    // 定期掃描間隔（階段 5 整合，見 tradeFlow.ts runScheduledAiTrades）：
    // 賽季中每此天數掃一次，交易截止日前此天數內改為每此天數掃一次；
    // 休賽期亦每 aiTradeScanIntervalDays 天掃一次（由呼叫端按日呼叫，
    // 間隔由 WeakMap 記錄的上次掃描日控制）。
    aiTradeScanIntervalDays: 7,
    aiTradeDeadlineScanIntervalDays: 2,
    // AI 主動提案對玩家的公平上限：中立價值上玩家吃虧不得超過此比例。
    playerFairnessMaxPct: 0.25,
  },
  // 估價（階段 5，見 src/lib/valuation.ts）：球員／選秀權／交易包的抽象價值點。
  // 價值點與薪資的等價換算只供參考（見 valueToSalary），交易判斷一律用價值點比較。
  valuation: {
    // 1 價值點 ≈ $100,000（等價換算參考值）
    valuePointUsd: 100_000,
    // ---- 能力基礎值 ----
    // talent = talentScale × ((overall − talentFloor) / talentDivisor) ^ talentExponent
    // 75 分 ≈ 100 點、80 分 ≈ 144 點、93 分 ≈ 296 點（未計明星加成）。
    talentScale: 100,
    talentFloor: 50,
    talentDivisor: 25,
    talentExponent: 2,
    // 非線性明星加成（可疊加）：85+ ×1.9、90+ 再 ×1.6、93+ 再 ×1.5；
    // 93+ 總計 ×4.56，一個 93+ 明星（約 1350 點）遠高於三個 76–79 球員總和（約 380 點）。
    starBonus85: 1.9,
    starBonus90: 1.6,
    starBonus93: 1.5,
    // 關鍵細項調整：adj = 1 + keyRatingWeight × clamp((keyAvg − overall) / 10, −1, 1)，
    // 關鍵細項見 valuation.ts KEY_RATINGS_BY_POSITION（依位置取 3–4 項）。
    keyRatingWeight: 0.1,
    // ---- 年齡曲線 ----
    // 剩餘巔峰年數的價值：年輕有潛力加成、30 歲後遞減（查表，取第一個 maxAge ≥ age 者）。
    ageCurve: [
      { maxAge: 21, factor: 1.08 },
      { maxAge: 24, factor: 1.05 },
      { maxAge: 29, factor: 1.0 },
      { maxAge: 30, factor: 0.95 },
      { maxAge: 31, factor: 0.9 },
      { maxAge: 32, factor: 0.85 },
      { maxAge: 33, factor: 0.78 },
      { maxAge: 34, factor: 0.7 },
      { maxAge: 35, factor: 0.6 },
      { maxAge: 99, factor: 0.5 },
    ],
    // 36 歲以上每年再 × 此係數（下限見 ageFloor）
    ageDeclinePerYearOver35: 0.95,
    ageFloor: 0.3,
    // 潛力加成：每 1 點 potential − overall ＋3%，上限 ＋15%
    upsidePerPotentialPoint: 0.03,
    upsideMax: 0.15,
    // ---- 傷病風險（簡化版，階段 7 接真實傷病模型）----
    // 現階段只用 durability 能力值與上季出賽場次（stats2025_26.gp）作 proxy，
    // 加上當前受傷狀態；年齡造成的衰退已由年齡曲線處理，此處不再重複扣。
    injury: {
      durabilityHigh: 80, // ≥80 不扣
      durabilityMid: 70, // 70–79 ×0.97
      durabilityLow: 60, // 60–69 ×0.93，<60 ×0.88
      durabilityMidFactor: 0.97,
      durabilityLowFactor: 0.93,
      durabilityPoorFactor: 0.88,
      gamesPlayedLow: 41, // gp <41 ×0.95
      gamesPlayedMid: 65, // 41–64 ×0.98，≥65 不扣
      gamesPlayedLowFactor: 0.95,
      gamesPlayedMidFactor: 0.98,
      currentInjuryFactor: 0.85, // 當前受傷中
    },
    // ---- 合約價值 ----
    // contractValue = (expectedSalary − 當季年薪) / valuePointUsd × 年限因子，
    // 年限因子 = 1 + contractYearsPerYear × (yearsRemaining − 1)，上限 contractYearsFactorMax；
    // 到期約（剩 1 年）因子為 1，好壞合約的影響都最小。
    // 夾取：合約價值不超過能力價值的 [−6 倍，＋2 倍]（避免一紙合約把總價值撐爆；
    // 負向放寬到 6 倍是為了讓「多年毒藥約比到期毒藥約更負」的年限差異不被夾取吃掉）。
    contractYearsPerYear: 0.35,
    contractYearsFactorMax: 2.2,
    contractClampNegative: 6,
    contractClampPositive: 2,
    // ---- 位置需求（隊內該位置前二平均 Overall 查表；目標球員本人不計入）----
    needByTop2Avg: [
      { maxAvg: 0, factor: 1.2 }, // 該位置完全沒人
      { maxAvg: 69, factor: 1.18 },
      { maxAvg: 73, factor: 1.12 },
      { maxAvg: 77, factor: 1.05 },
      { maxAvg: 81, factor: 1.0 },
      { maxAvg: 84, factor: 0.95 },
      { maxAvg: 99, factor: 0.9 }, // 已經人滿為患
    ],
    // ---- 體系適配（簡化版，階段 8 接戰術適配）----
    // 位置先驗（現代 NBA 側翼略溢價、中鋒略折價）＋多位置適應性加成；
    // 中立價值不套用（見 valuePlayerNeutral）。
    positionPrior: { PG: 1.0, SG: 1.0, SF: 1.03, PF: 1.0, C: 0.97 } as Record<string, number>,
    versatilityPerSecondaryPosition: 0.02, // 每多一個副位置 ＋2%
    versatilityMax: 0.04,
    // ---- 球隊定位偏好（只改變「對該隊的價值」，不改變中立價值）----
    // 爭冠隊：即戰力加成（85+ ＋15%、80–84 ＋8%）；選秀權 ×0.85。
    // 重建隊：年輕加成（≤25 歲 ＋20%、26–27 歲 ＋10%）、老將折價（≥32 歲 −15%）；
    // 選秀權 ×1.25；到期約另有薪資空間彈性加成（見 capFlexExpiringBonus）。
    // 中段隊：78–84 分、25–30 歲 ＋5%。
    contenderStarBonus: 0.15,
    contenderStarterBonus: 0.08,
    rebuildingYoungBonus: 0.2,
    rebuildingPrimeBonus: 0.1,
    rebuildingVeteranPenalty: -0.15,
    competitiveSweetSpotBonus: 0.05,
    // 個性調整（與定位加成相加後一次夾取）：激進＋球星、保守＋選秀權、
    // 偏好年輕／偏好老將對應年齡段加減；balanced 不動。
    personalityStarBonus: 0.1, // aggressive：90+ 球星
    personalityStarPenalty: -0.05, // conservative：90+ 球星
    personalityPickBonus: 0.1, // conservative：選秀權
    personalityPickPenalty: -0.1, // aggressive：選秀權
    personalityYouthBonus: 0.15, // youthFirst：≤25 歲
    personalityYouthPenalty: -0.15, // youthFirst：≥32 歲
    personalityVeteranBonus: 0.1, // veteranFirst：≥30 歲
    personalityVeteranPenalty: -0.1, // veteranFirst：≤24 歲
    // 偏好乘數夾取範圍（talent 部分）
    preferenceMultMin: 0.5,
    preferenceMultMax: 1.6,
    // 選秀權的定位／個性乘數（與球員偏好分開算，一樣夾取）
    pickArchetypeMult: { contender: 0.85, competitive: 1.0, rebuilding: 1.25 } as Record<string, number>,
    pickPersonalityMult: {
      conservative: 1.1, aggressive: 0.9, youthFirst: 1.1, veteranFirst: 0.9, balanced: 1.0,
    } as Record<string, number>,
    // 重建隊對到期約的薪資空間彈性加成（價值點）
    capFlexExpiringBonus: 10,
    // ---- 選秀權價值 ----
    // 首輪：round1Top × slot ^ (−round1Decay)；次輪：round2Top × ((61 − slot) / 30) ^ round2Pow。
    // 狀元約 700 點（約等於一名 88–90 分球員）、首輪末約 170 點、次輪初約 95 點、次輪末約 5 點。
    pickRound1Top: 700,
    pickRound1Decay: 0.42,
    pickRound2Top: 95,
    pickRound2Pow: 1.0,
    pickRound2Min: 5,
    // 年份折現：每往後一年 ×0.85（當年選秀權不折現）
    pickYearDiscount: 0.85,
    // 保護折扣：top-N protected，factor = 1 − 0.25 × (15 − N) / 14（N 越小保護越強、折扣越大）；
    // 無法解析的保護字串一律 ×0.95；lottery protected 視為 top-14。
    pickProtectionBase: 0.25,
    pickProtectionUnknown: 0.95,
    // ---- 交易包 ----
    // TPE 額度價值：每 $1M 額度 2 點，上限 30 點（小額正價值：可吸收球員的選擇權）。
    tpePointsPerMillion: 2,
    tpeMaxPoints: 30,
  },
  // 成長（階段 7，見 src/lib/growth.ts／training.ts／retirement.ts）：
  // 每年休賽期結算一次（offseason.startOffseason 呼叫）；賽季中只做
  // applyInSeasonGrowthMicro 的極小變動。全部數值放這裡，不散在程式各處。
  // 單位：ageBaseDelta 為「該年齡的基準 Overall 變化」（正＝成長、負＝衰退），
  // 其餘乘數皆為無因次係數；細項能力變化由 growth.ts 按權重分配後重算 Overall。
  growth: {
    highGrowthAge: [19, 24],
    primeAge: [25, 29],
    declineStartAge: 30,
    // ---- 年齡基準變化（Overall 點數／季；取第一個 maxAge ≥ age 者）----
    // 19 歲新秀平均 ＋3，24 歲 ＋1，25–29 歲持平微升，30 歲起每年衰退遞增。
    // 校準錨點：狀元（74 分、上限 87）約 3–4 季到 82–84；30+ 球星每年約 −1～−2
    // （明星有 declineStarFactor 減幅）；角色球員 35 歲後每年約 −2.5～−3。
    // 階段 7 經濟調校 v2（2026-12-09）：19–29 歲成長加速約 20%——探針顯示
    // 人才管線補不上退休球星（85+ 由 58 跌至 28 人、期望薪資總量佔帽比由
    // 33 倍跌至 18 倍），新秀須更快兌現潛力，否則薪資總量永遠追不上底線。
    // 階段 7 修正回合 7b 第二輪微調（2026-12-10）：25–29 歲基準再加碼
    // （0.8/0.5/0.35/0.2/0.1 → 1.2/0.8/0.6/0.4/0.3，5 年合計 1.95 → 3.3）——
    // 第一輪 10 季連跑後 85+ 仍由 58 跌至 35 人（2036 開季）、90+ 由 26 降至 8 人；
    // 生涯探針（70 分新秀、上限 86）顯示 24 歲後幾乎停滯（79.9 → 81.8，5 年僅 +1.9，
    // 站上 85 機率僅 18.7%）：球員 25 歲就觸頂、30 歲開始衰退，兌現上限的時間
    // 只有 24 歲前 5 年，不夠。現實中球員 25–27 歲仍在進步、約 27–28 歲到頂，
    // 舊曲線把巔峰期壓得太平。加碼後同探針 29 歲均值 82.94、站上 85 機率 30.2%；
    // 再加 headroomFullScale 3 則為 83.10／35.3%。上限 82 者仍到不了 85
    // （上限仍是硬約束），5 年後 bust／steal 幾乎不受影響（量測時未滿 25 歲）。
    // 7d 第三輪修正（2026-12-11）：25–29 歲再加碼至 1.6/1.2/0.9/0.6/0.4
    // （5 年合計 3.3 → 4.7）——天花板拉高後須有成長預算把球員推近新上限，
    // 否則峰值與上限的落差會吃掉加肥的上尾。
    // 7d v2（2026-12-11）：回調至 1.4/1.0/0.7/0.5/0.3（合計 3.9）——v1
    // 20 季連跑 85+ 在 2027–2032 年衝到 66–74（目標上限 65），主因是
    // 真實球員在巔峰期被加碼推過 85；生成球員的流入改由天花板（只影響
    // 生成新秀）補，成長預算回調只壓真實球員的 early hump。
    // （生涯探針：回調使每屆峰值 85+ 由 10.83 降至 10.07，代價約 0.76 人／屆。）
    ageBaseDelta: [
      { maxAge: 19, delta: 3.6 },
      { maxAge: 20, delta: 3.1 },
      { maxAge: 21, delta: 2.6 },
      { maxAge: 22, delta: 2.2 },
      { maxAge: 23, delta: 1.7 },
      { maxAge: 24, delta: 1.2 },
      // 階段 10 微調：19–24 歲各 −0.05～−0.15、25–29 歲 1.4/1.0/0.7/0.5/0.3→1.2/0.9/0.6/0.45/0.3
      // （接手查核：更深下修 3.3/2.9/2.4/2.0/1.6/1.1＋1.0/0.8/0.5/0.4 使後段均值跌至 75.5–76.1、超稅 0–2 隊，回復一半）
      // （基線早期均值衝到 78.4、85+ 75 人，真實 cohort 巔峰加碼過頭；
      // 生成球員改由天花板加碼補，穩態均值不靠巔峰成長硬拉）。
      { maxAge: 25, delta: 1.3 },
      { maxAge: 26, delta: 0.95 },
      { maxAge: 27, delta: 0.6 },
      { maxAge: 28, delta: 0.45 },
      { maxAge: 29, delta: 0.3 },
      { maxAge: 30, delta: -0.4 },
      { maxAge: 31, delta: -0.8 },
      { maxAge: 32, delta: -1.2 },
      { maxAge: 33, delta: -1.7 },
      { maxAge: 34, delta: -2.2 },
      { maxAge: 35, delta: -2.7 },
      { maxAge: 36, delta: -3.2 },
      { maxAge: 37, delta: -3.7 },
      { maxAge: 38, delta: -4.2 },
      { maxAge: 39, delta: -4.7 },
      { maxAge: 99, delta: -5.2 },
    ],
    // ---- 明星衰退減幅（Overall 越高衰退越慢；取第一個 minOverall ≤ overall 者）----
    declineStarFactor: [
      { minOverall: 90, factor: 0.55 },
      { minOverall: 80, factor: 0.75 },
      { minOverall: 0, factor: 1.0 },
    ],
    // ---- 成長曲線特質（見 DraftProspect.hiddenTraits；無特質者為 steady）----
    // earlyBloomer：19–21 歲加速、24 歲後減速；lateBloomer：23 歲前減速、23–26 歲加速；
    // steady：全程 ×1。區間以 [minAge, maxAge] 表示，區間外為 outFactor。
    curveFactors: {
      earlyBloomer: { fastRange: [19, 21] as const, fastFactor: 1.35, slowRange: [24, 99] as const, slowFactor: 0.6 },
      lateBloomer: { slowRange: [19, 22] as const, slowFactor: 0.6, fastRange: [23, 26] as const, fastFactor: 1.35 },
    },
    // ---- 工作態度（hiddenTraits；無特質者 ×1）----
    workEthicFactor: { high: 1.25, low: 0.7 },
    // 低工作態度者衰退加速（僅衰退期）。
    lowWorkEthicDeclineFactor: 1.2,
    // ---- 上場時間（以 Player.targetMinutes 計；取第一個 minMinutes ≤ minutes 者）----
    // 打不上球長不起來；先發級（30+ 分鐘）小幅加成。衰退期不看上場時間（老將
    // 坐板凳一樣老），故 minutesFactor 只乘在成長側。
    minutesFactor: [
      { minMinutes: 30, factor: 1.15 },
      { minMinutes: 20, factor: 1.0 },
      { minMinutes: 10, factor: 0.8 },
      { minMinutes: 1, factor: 0.6 },
      { minMinutes: 0, factor: 0.5 },
    ],
    // 下放 G League 者上場時間因子（不論 targetMinutes，以發展聯盟強度計）。
    gLeagueMinutesFactor: 0.6,
    // ---- 傷病（見 Player.injuryHistoryCount／health／injury）----
    // 當前受傷：成長 ×0.6；傷病史：每 1 次成長 −0.02 Overall 點；
    // 當前受傷另使衰退多 −0.5 Overall 點；傷病史使衰退 ×(1＋0.01×次數)。
    // 階段 7 收尾（2026-12-09）：原本 0.15／0.05 是在 injuryHistoryCount
    // 從未遞增（恆為 0）的情況下寫下的死碼、從未以真實計數校準；計數修復後
    // 原值會讓生涯 5 傷者每季 −0.75 分、衰退 ×1.25，10 季退休由 380 暴增至
    // 463 人、補發 $1.5B，故收斂到微調量級（4 次傷病史約 −0.08 分／季）。
    currentInjuryGrowthFactor: 0.6,
    injuryHistoryPerCount: 0.02,
    currentInjuryExtraDecline: 0.5,
    injuryHistoryDeclinePerCount: 0.01,
    // injuryProne 特質：成長 ×0.9、衰退 ×1.15。
    injuryProneGrowthFactor: 0.9,
    injuryProneDeclineFactor: 1.15,
    // ---- 隨機波動（常態分布 sd，Overall 點數）----
    // 成長隨機性大：sd 0.9 意味約 16% 的年輕球員單季成長比基準少 1 分以上、
    // 約 2.5% 比基準少 2 分以上——高順位新秀要有一定比例沒長起來。
    growthRandomSd: 0.9,
    // bust：年輕＋高潛力差（上限 − 現值 ≥ bustHeadroom）者，每季有 bustChance
    // 機率幾乎不成長（成長 ×bustMultiplier，當季主因記為 bust）。
    // 階段 7 修正回合 7b：0.12 → 0.08——12% 時 5 年內至少 bust 一季的機率
    // 約 47%，前 5 順位 bust 率 43.5%（10 季實測）；8% 時約 34%，仍保留
    // 高順位水貨的現實感（見 phase7-design.md §11 現實比較）。
    // 階段 7 第二輪修正 7c：第一版回調至 0.15（機制改為下修潛力上限後單季
    // bust 不再累積疊加），生涯探針 14.3%（43/300）；但完整 10 季連跑
    // 前 5 順位 bust 衝到 37.5%（9/24）——探針給每人 30 分鐘，水掉者在
    // 連跑裡上場時間更少、更容易掉出 75，且 15 順位以後 steal 由 7.0%
    // 跌到 3.5%、聯盟均值 76.7→73.8、85+ 由 58 掉到 37（水貨機制打到
    // 了所有年輕球員，明星管線被截斷）。第二版：機率回調至 0.08，且
    // 永久下修只對前 5 順位生效（見 growth.ts），其餘順位只扣當季成長。
    bustChance: 0.08,
    bustHeadroom: 7,
    bustMultiplier: 0.15,
    // bust 永久下修（階段 7 第二輪修正 7c，見 growth.ts applyPlayerGrowth）：
    // bust 是「被高估」——只扣當季成長（×0.15）不夠：7b 實測前 5 順位
    // bust 0/23，單季少長約 2 分、5 年後均值仍有 81.1 分，沒人掉出 75 分
    // 門檻。生涯探針（scripts/phase7c-bust-probe.ts，40–60 屆、每人 30 分鐘）：
    // 單純下修 6–10 點仍只有 4–9%（上限 87→77 者 5 年後仍長到約 77 分；
    // 且第 2 年才水掉者已長到 73–74 分、上限 76 仍高於 75 門檻）。
    // 故 bust 當季取兩者較小值：舊上限 − bustCeilingCut，與現值 ＋
    // bustCeilingCapAboveOverall（提早水掉者天花板直接壓到現值附近、
    // 5 年後真的掉出 75；第 4–5 年才水掉者已長成、下修幅度自然較小）。
    // 顯示用的 potential 不動（被高估的「期望」還在，球員只是達不到——
    // 這正是水貨的樣子）。下修後 headroom 縮小，同一球員再觸發 bust 的
    // 門檻（headroom ≥ bustHeadroom）更難達到，自然不會無限疊加。
    // 探針校準：bustChance 0.15、cut 6、cap 1 時前 5 順位 bust 14.3%
    // （43/300）；但完整連跑（水掉者上場時間更少）衝到 37.5%（9/24），
    // 且 steal 與 85+ 同步下滑——見上方 bustChance 註解，第二版機率
    // 回調至 0.08、且下修只對前 5 順位生效。
    // 現實參考見 phase7-design.md §11.5（2015–2019 年前 5 順位粗估約
    // 25–35% 水掉——不確定、未經逐人數據驗算）。
    bustCeilingCut: 6,
    bustCeilingCapAboveOverall: 1,
    // breakout：低順位／落選＋年輕＋高工作態度者，每季有 breakoutChance 機率
    // 成長加倍（成長 ×breakoutMultiplier，當季主因記為 breakout）。
    // 階段 7 修正回合 7b：0.06 → 0.10、×1.8 → ×2.0——舊值下 15 順位以後
    // steal 率僅 1.7%、落選 0/53，遠低於現實約 9–13%／2–4%（見 §11）。
    breakoutChance: 0.12, // 階段 10：0.10→0.12（低順位 ≥78 基線 3.9%，目標 5–15%）
    breakoutMultiplier: 2.0,
    // 落選翻身 breakout（7d，見 growth.ts computeGrowthDelta）：落選者
    // （draftPick null）＋年輕＋高工作態度者，另有獨立一輪
    // undraftedBreakoutChance 機率成長 ×undraftedBreakoutMultiplier（與
    // 一般 breakout 獨立擲骰；兩者皆中時只乘一次落選倍率，不疊乘）。
    // 7c 實測落選 5 年後 ≥75 為 0/155——落選者須有很小但真實的翻身管道。
    undraftedBreakoutChance: 0.15, // 階段 10：0.10→0.15
    undraftedBreakoutMultiplier: 2.0,
    // 單一能力單季變化上限（階段 7 修正回合 7b，見 growth.ts applyPlayerGrowth）：
    // 細項能力一季最多 ±N 點。無上限時二分搜尋放大倍率（最高 ×4）會讓單一
    // 能力一季 +9–14（年輕球員籃板，10 季實測）或 −13（40 歲老將速度）。
    // 上限 4 點仍容許明顯的單季進步（例：新秀籃板 55→59），只擋荒謬值。
    maxSingleRatingDeltaPerSeason: 4,
    // 成長側單季下限（階段 7 修正回合 7b）：基準 ≥0 的成長期球員一季最多
    // 掉 N 點（含 bust 與隨機波動）；到頂者另見 computeGrowthDelta 的
    // headroom ≤ 0.5 時變化為 0（舊版 min() 封頂讓正波動被砍、負波動全留，
    // 到頂球員平均 −0.37／季，探針實測）。
    growthMinDelta: -2,
    // 接近上限減速（階段 7 修正回合 7b 第二輪微調，見 growth.ts computeGrowthDelta）：
    // headroomScale = min(1, headroom / headroomFullScale)——上限差 ≥ 此值時全速、
    // 差 1 時只剩 1/N 速。分母 4 → 3：生涯探針（70 分新秀、上限 86）29 歲
    // 均值 81.78 → 81.88、站上 85 機率 18.7% → 21.3%（效果小，主因是
    // 巔峰期基準太小、見下；但離上限 2 分時速度由 1/2 升為 2/3，仍有幫助）。
    headroomFullScale: 3,
    // ---- 細項分配權重 ----
    // 成長：權重 ∝ 該項距上限的空間（上限＝潛力上限＋growthHeadroomBonus），
    // 弱項長得快；高工作態度／高爆發特質另有細項加權（見下）。
    growthHeadroomBonus: 10,
    // 訓練重點加權（見 training.ts TRAINING_FOCUS_RATINGS）：重點類能力權重
    // ×focusBoost，其餘 ×focusOther；總量不變（分配後再正規化回目標總量）。
    focusBoost: 1.6,
    focusOther: 0.85,
    // 特質細項加權：highMotor 者 hustle／stamina 權重 ×motorBoost；
    // highBbiqGrowth 者心理五項權重 ×bbiqBoost；lowBbiqGrowth 者 ×bbiqLowFactor。
    motorBoost: 1.5,
    motorKeys: ['hustle', 'stamina'] as const,
    bbiqBoost: 1.5,
    bbiqLowFactor: 0.5,
    bbiqKeys: ['passingIQ', 'intangibles', 'helpDefenseIQ', 'offensiveConsistency', 'defensiveConsistency'] as const,
    // ---- 不同能力衰退速度（衰退期各細項的權重乘數；1.0＝平均速度）----
    // 速度／彈跳／爆發力最快；投籃／罰球／籃球智商最慢，老將甚至能小幅進步
    // （declineSlowGain：慢速項在衰退期仍可 ＋N 點，見 growth.ts——以總衰退量
    // 的一小部分回補給慢速項，總量不變）。
    declineSpeed: {
      speed: 1.6, acceleration: 1.6, vertical: 1.7, lateralQuickness: 1.4,
      drivingDunk: 1.3, stamina: 1.2, layup: 1.1, standingDunk: 1.1,
      ballHandle: 1.0, speedWithBall: 1.1, closeShot: 0.7, midRange: 0.6,
      postControl: 0.7, hands: 0.8, strength: 0.9, hustle: 0.9, durability: 1.0,
      passingAccuracy: 0.7, passingVision: 0.6, interiorDefense: 0.8,
      perimeterDefense: 0.9, steal: 0.9, block: 0.9, offensiveRebound: 0.8,
      defensiveRebound: 0.8, offensiveConsistency: 0.6, defensiveConsistency: 0.6,
      threePoint: 0.4, freeThrow: 0.3, passingIQ: 0.5, helpDefenseIQ: 0.6,
      intangibles: 0.3,
    } as Record<string, number>,
    // 慢速項回補：衰退總量（絕對值）的此比例，以正成長分給 threePoint／
    // freeThrow／passingIQ／intangibles（老將投籃與球商小幅進步）。
    declineSlowGainShare: 0.15,
    declineSlowGainKeys: ['threePoint', 'freeThrow', 'passingIQ', 'intangibles'] as const,
    // ---- Overall ↔ 細項換算 ----
    // 1 Overall 點 ≈ 此數值的細項平均分（calibrateOverall 中段斜率約 1.4，
    // 倒數約 0.7）；分配總量＝目標 Overall 變化 × ratingPointsPerOverall × 32 項。
    // 這只是一階近似：applyPlayerGrowth 會以公式變化量為準二分搜尋縮放細項
    // 倍率（分段斜率 1.0–1.45 且成長權重集中低細項時，固定換算會讓實際變化
    // 偏離目標數倍——實測目標 +2.6 曾跑出 +8 或 0）。
    ratingPointsPerOverall: 0.7,
    // ---- 賽季中微幅變動（applyInSeasonGrowthMicro；每月一次）----
    // 每月幅度＝休賽期基準 × microMonthlyShare：0.02 時 12 個月累計約為
    // 休賽期基準的 24%，Overall 變化絕對值超過 microMaxOverallMonthly 者截斷；
    // 四捨五入後多為 0，不影響賽季平衡。
    microMonthlyShare: 0.02,
    microMaxOverallMonthly: 0.2,
    // ---- 成長報告（League.growthReports）----
    // 只存 |overallDelta| ≥ reportMinAbsDelta 者；每位球員 growthHistory 只留
    // 最近 reportHistoryKeep 季。存檔壓縮見 rollover.ts（元組編碼）。
    reportMinAbsDelta: 1,
    reportHistoryKeep: 5,
  },
  // 訓練（階段 7，見 src/lib/training.ts）：
  // 訓練重點只改「成長方向」，不改總量上限（見 growth.ts 的分配正規化）。
  training: {
    focuses: ['shooting', 'playmaking', 'defense', 'rebounding', 'conditioning', 'inside', 'balanced'] as const,
    intensities: ['light', 'normal', 'high'] as const,
    // 強度成長乘數（乘在成長側；衰退期不乘）。
    intensityGrowthFactor: { light: 0.8, normal: 1.0, high: 1.25 },
    // 強度受傷係數（供傷病模組用：受傷機率 × 此係數；階段 7 只提供係數函式，
    // 實際受傷判定由傷病工作員接）。
    intensityInjuryFactor: { light: 0.8, normal: 1.0, high: 1.4 },
    // 強度疲勞係數（供疲勞模組參考；階段 7 只提供數字，不接疲勞結算）。
    intensityFatigueFactor: { light: 0.7, normal: 1.0, high: 1.5 },
    // AI 自動設定：年輕高潛力球員採高強度的機率（其餘為正常強度）。
    aiHighIntensityChanceYoung: 0.2,
    // AI 自動設定：高潛力門檻（潛力 − 現值 ≥ 此值視為高潛力）。
    aiHighPotentialGap: 6,
    // AI 自動設定：老將／傷病史多者改輕強度的年齡與傷病史門檻。
    aiLightIntensityAge: 32,
    aiLightIntensityInjuryCount: 2,
  },
  // 退休（階段 7，見 src/lib/retirement.ts）：
  // 每年休賽期判定一次；機率查表＋修正，夾在 [0, maxProbability]。
  // 無合約且能力低於輪替水準（rotationLevel）者退休機率高；
  // 40+ 且 overall < 75 強制高機率退休（見 retirementForce）。
  retirement: {
    // 輪替水準：低於此 Overall 視為低於輪替水準。
    rotationLevel: 72,
    // 年齡／能力查表（取第一個符合者；條件為 age ≥ minAge 且 overall < maxOverall）。
    probabilityTable: [
      { minAge: 40, maxOverall: 75, probability: 0.9 },
      { minAge: 38, maxOverall: 78, probability: 0.45 },
      { minAge: 36, maxOverall: 70, probability: 0.35 },
      { minAge: 33, maxOverall: 68, probability: 0.2 },
      { minAge: 30, maxOverall: 65, probability: 0.1 },
      // 24 歲以下低能力者不退休（發展期）：舊版 minAge 0 讓 19 歲落選新秀
      // 每年以 15–40% 機率退休（自由球員加成另計），人才管線低端直接滲漏，
      // 2026-12-09 階段 7 成長探針實測確認；24 歲後再以此列＋自由球員加成淘汰。
      { minAge: 24, maxOverall: 60, probability: 0.15 },
      // 兜底：38 歲以上高能力者（未命中以上各列者）仍有小機率退休，
      // 否則 40 歲 90 分球星的退休機率會是 0、永遠不退休。
      { minAge: 38, maxOverall: 99, probability: 0.1 },
    ],
    // 無合約（自由球員）加成：低於輪替水準者 ＋此值。
    freeAgentBelowRotationBonus: 0.15,
    // 無合約且能力極低（< freeAgentLowOverall）者再 ＋此值。
    freeAgentLowOverall: 62,
    freeAgentLowBonus: 0.1,
    // 自由球員加成只適用於此年齡以上者：24 歲以下未簽約球員還在發展期，
    // 不因「低於輪替水準」而退休（見上：19 歲落選新秀每年 15–40% 退休的滲漏）。
    freeAgentYoungAge: 24,
    // 傷病史加成：每 1 次 ＋此值（以 injuryHistoryCount 計）。
    // 階段 7 收尾（2026-12-09）：0.07 → 0.01——0.07 是 injuryHistoryCount
    // 恆為 0（傷病模組未維護計數）時的死碼，從未以真實計數校準過；
    // 計數修復後生涯累計可達 5–8 次，0.07 使傷病史成為多數球員（年齡／
    // 能力表機率為 0 的中生代）唯一的退休驅動，每季 ＋0.35–0.56，10 季
    // 退休 380 → 653 人、均齡 33.1 → 29.8 歲，薪資總量失血、補發
    // $190.8M → $5,122M（見 scripts/phase7-ten-season-results.json 對照）。
    // 0.01 使傷病史回到「微調」量級（生涯 5 次約 ＋0.05，低於自由球員
    // 加成 0.10–0.15），成長／訓練側的傷病係數不動（十季數字幾無變化）。
    injuryHistoryPerCount: 0.01,
    // 球星保護：overall ≥ starOverall 者機率 × 此係數（40 歲以上強制條款除外）。
    starOverall: 85,
    starFactor: 0.3,
    // 40+ 年齡下限：球星保護不得把高齡球星的退休機率壓到接近 0
    // （否則 42 歲 88 分球星每年只剩 3%、幾乎永遠不退休）。
    // 下限＝(age − oldAgeFloorAge + 1) × oldAgeFloorPerYear，上限 oldAgeFloorCap。
    oldAgeFloorAge: 40,
    oldAgeFloorPerYear: 0.15,
    oldAgeFloorCap: 0.6,
    // 年輕保護：年齡 < youngAge 且 overall ≥ youngOverall 者不退休。
    // 階段 7 修正回合 7b：28 歲／80 分 → 30 歲／70 分——10 季實測 25–29 歲
    // 每季仍有 10–11 人退休（多為有能力的年輕球員），且 29 歲球星可能因
    // 隨機波動掉到 80 分以下就失去保護；唯一例外是生涯重傷 ≥
    // severeInjuryMajorCount 次者（重傷導致嚴重退化，見下）。
    youngAge: 30,
    youngOverall: 70,
    // 重傷例外（階段 7 修正回合 7b）：30 歲以下高能力球員原則不退休，
    // 唯一例外是生涯重傷達此次數者，以 severeInjuryYoungProbability 的
    // 機率退休（生涯毀滅性傷病，例如連續兩次十字韌帶／阿基里斯腱重傷），
    // 異動紀錄須寫明原因「重傷後退化」（見 retirementReasonOf）。
    severeInjuryMajorCount: 2,
    severeInjuryYoungProbability: 0.2,
    // 機率上限（再老的球員也有小機率再打一年；強制條款見下）。
    maxProbability: 0.95,
    // 長期無合約離開聯盟（階段 7 第二輪修正 7c，見 retirement.ts）：
    // 連續 unsignedSeasons 達 minUnsignedSeasons 季、且 Overall 低於
    // exitBelowOverall 的自由球員，視為離開聯盟（去海外／發展聯盟），
    // 不再留在自由球員池裡。7b 實測：每年選秀流入約 70 人、退休僅約 35 人，
    // 自由球員池由 0 滾到 400+ 人、聯盟總人數 528 → 882 人——池子裡的
    // 低能力球員退休機率太低（24 歲 OVR 65 自由球員每年僅約 15%），
    // 預期滯留 6–7 年。現實中連續整季無人簽約的低能力球員幾乎不會再回
    // NBA：完整一季無約本身就是「沒人要」的證據，故門檻為 1 季（不是 2 季）。
    // 第一版 7c 參數（門檻 2 季、45% 起）實測仍不夠：10 季連跑總人數
    // 528→750（2027 年已 592 人），池子要先滾到約 230 人、海外離開
    // 每年 77 人才勉強打平流入——均衡點約 770 人，遠高於開局 ±5%
    // （502–554 人）。第二版改為門檻 1 季、60% 起、每年 +20%、3 季
    // 無約且低於 72 分者強制離開；實測總人數 528→598、在約 580–600
    // 企穩（自由球員池約 90–110 人），仍高於目標帶約 25–45 人。
    // 第三版再加嚴：60% → 75% 起、每年 +25%（2 季即達 95% 上限）；
    // 單階穩態池子約與 (1−p)/p 成正比，75% 時池子約為 60% 時的一半，
    // 預期總人數回到約 530–550（見 phase7-design.md §11.11）。
    // 只看「連續」季數：有合約者每年歸 0（見 processRetirements），
    // 簽約權持有者不計（未簽約是球隊保留決定，不是沒人要）。
    // 機率：base ＋ perExtraSeason × (unsignedSeasons − minUnsignedSeasons)，
    // 夾在 [0, maxProbability]；年輕保護（30 歲以下 OVR ≥70 不退休）對
    // 此條款不適用——連續無約本身就是「沒人要」的證據。
    unsignedExitMinSeasons: 1,
    unsignedExitBelowOverall: 75,
    unsignedExitBase: 0.75,
    unsignedExitPerExtraSeason: 0.25,
    unsignedExitForceSeasons: 3,
    unsignedExitForceOverall: 72,
    // 強制退休：年齡 ≥ forceAge 且 overall < forceOverall 者，機率視為 1
    // （真實球星不能 40 歲還打主力；此條款不受球星保護影響）。
    forceAge: 40,
    forceOverall: 75,
  },
  // ---- 傷病（階段 7，見 src/lib/injuries.ts）----
  // 校準錨：真實 NBA 每季約 15–20% 球員缺席 10+ 場；本遊戲目標為每隊
  // 每季約 5–8 人次受傷、重傷約 1–2 人／隊。機率為「每場每人」：
  // 基準球員（耐久 75、30 分鐘、疲勞 30、非背靠背、27 歲、無傷病史、
  // 正常訓練）每場約 1.1%——實際球員多半疲勞較低（疲勞 0 時係數 0.76）、
  // 上場時間不足 30 分鐘，實測 3 季平均約 5.4 人次／隊（見
  // scripts/phase7-injury-probe-results.json；基線 0.0085 時僅約 4 人次／隊，
  // 故調高到 0.011）。
  injury: {
    basePerGame: 0.011,
    // 耐久度：因子 = 1 + (75 − durability) × durabilityPerPoint，夾在
    // [durabilityFactorMin, durabilityFactorMax]（耐久 90→0.7、60→1.3、50→1.5）。
    durabilityPerPoint: 0.02,
    durabilityFactorMin: 0.5,
    durabilityFactorMax: 2.0,
    // 上場時間：因子 = minutes／minutesReference，夾在
    // [minutesFactorMin, minutesFactorMax]（36 分鐘→1.2、20 分鐘→0.67）。
    minutesReference: 30,
    minutesFactorMin: 0.2,
    minutesFactorMax: 1.6,
    // 疲勞：因子 = 1 + (fatigue − fatigueReference) × fatiguePerPoint，
    // 夾在 [fatigueFactorMin, fatigueFactorMax]（疲勞 80→1.4、疲勞 0→0.76）。
    fatigueReference: 30,
    fatiguePerPoint: 0.008,
    fatigueFactorMin: 0.6,
    fatigueFactorMax: 1.8,
    // 背靠背第二場全隊機率 × 此係數。
    backToBackFactor: 1.25,
    // 年齡：≤25 歲 young、26–29 歲 prime、30–32 歲 age30、33–34 歲 age33、35+ 歲 age35。
    ageYoungMax: 25,
    ageYoung: 0.9,
    agePrime: 1.0,
    age30Max: 32,
    age30: 1.15,
    age33Max: 34,
    // 階段 7 收尾微調（2026-12-09）：30+ 佔比 18.9%→34.2% 亦推高晚季傷病率，
    // 但年齡因子貢獻較小（反事實僅 −1.7%），故只小幅下調、不動年齡分段。
    age33: 1.2,
    age35: 1.35,
    // 傷病傾向（DraftProspect.hiddenTraits 的 injuryProne）：機率 × 此係數。
    injuryProneFactor: 1.6,
    // 生成球員耐久下限（階段 7 收尾，2026-12-09，見 draftProspects.buildRatings／
    // freeAgency.generateReplacementFreeAgents）：生成球員的 durability 不得低於此值。
    // 探針：新鮮選秀班 durability 均值僅 58.1（93.1% ≤65），主因是 buildRatings
    // 把全部能力值（含 durability）一起往目標 Overall 平移——低順位新秀的耐久被
    // 整體平移拖低；補位自由球員均值 63.9 亦低於真實名單 68.2。durability 不計入
    // Overall（見 ratings.ts RATING_CATEGORIES），加下限不影響能力校準。
    generatedDurabilityFloor: 65,
    // 傷病史：每 1 次舊傷 ＋historyPerInjury、每 1 次重傷再 ＋historyPerMajor，
    // 總因子夾在 1–historyFactorMax（復發風險，見 injuries.ts）。
    // 階段 7 收尾（2026-12-09，探針 scripts/phase7-injury-diagnosis-results.json）：
    // 舊值（0.12／0.25／上限 2.0）下傷病史只增不減，10 季後名單均值 3.8 次、
    // 24.7% 球員頂到上限 2.0、平均傷病史因子 1.419，是受傷人次 6.3→11.4
    // 的主因；新值把上限壓到 1.4、斜率減半，反事實重算 2036 均值機率為舊值
    // 的 83%（再疊年齡微調為 82%），首季幾乎不受影響（傷病史為 0，僅年齡
    // 項動到 99%），10 季平均目標 5–8 人次／隊。
    historyPerInjury: 0.06,
    historyPerMajor: 0.12,
    historyFactorMax: 1.4,
    // 訓練強度係數（由成長／訓練工作員的 training.ts 提供，
    // trainingInjuryCoefficient(player)；BALANCE.training.intensityInjuryFactor
    // 為唯一來源，本模組不另設係數，避免兩處數字打架）。
    // 嚴重程度分布（輕傷／中傷／重傷；傷病傾向者或 33 歲以上者重傷機率
    // 再 ＋majorProbBonusProneOrOld，由輕傷機率扣抵）。
    // 重傷佔 15%：以每隊約 7 人次／季計，重傷約 1.05 人／隊（目標 1–2 人／隊）。
    severityProb: { minor: 0.55, moderate: 0.3, major: 0.15 },
    majorProbBonusProneOrOld: 0.04,
    // 比賽中受傷退場時間（受傷後再打幾分鐘退場，見 sim.ts；上限不超過
    // 該球員本場目標分鐘）。
    exitMinuteMin: 2,
    exitMinuteMax: 24,
    // 帶傷上陣（季後賽輕傷硬上，見 playoffs.ts／injuries.ts）：
    // 能力打折 ratingPenalty 點、目標分鐘上限 minutesCap、
    // 每場惡化機率 worsenProbPerGame（惡化即升級為中傷、當場退場）。
    playThrough: { ratingPenalty: 6, minutesCap: 20, worsenProbPerGame: 0.2 },
    // 傷病特例（DPE，見 injuries.ts／salary.ts／trade.ts）：
    // 金額 = min(受傷球員年薪 × dpeSalaryPct，全額中產 fullMLE)；
    // expiryDays：申請日起的有效天數；簽約只可簽 dpeMaxYears 年。
    dpeSalaryPct: 0.5,
    dpeExpiryDays: 180,
    dpeMaxYears: 1,
    // 傷病目錄（部位＋名稱＋恢復天數範圍＋復發率＋永久下降能力）：
    // 永久下降為復出後能力值 −N（只在重傷明顯；十字韌帶／阿基里斯腱
    // 的速度／彈跳下降最明顯，見 injuries.ts applyPermanentDecline）。
    catalog: [
      { bodyPart: '腳踝', name: '腳踝扭傷', severity: 'minor', recoveryDaysMin: 1, recoveryDaysMax: 7, recurrenceRate: 0.08, permanentDecline: {} },
      { bodyPart: '膝蓋', name: '膝蓋挫傷', severity: 'minor', recoveryDaysMin: 2, recoveryDaysMax: 7, recurrenceRate: 0.05, permanentDecline: {} },
      { bodyPart: '手指', name: '手指扭傷', severity: 'minor', recoveryDaysMin: 1, recoveryDaysMax: 5, recurrenceRate: 0.03, permanentDecline: {} },
      { bodyPart: '背部', name: '背部痙攣', severity: 'minor', recoveryDaysMin: 2, recoveryDaysMax: 7, recurrenceRate: 0.06, permanentDecline: {} },
      { bodyPart: '大腿', name: '輕微腿筋拉傷', severity: 'minor', recoveryDaysMin: 3, recoveryDaysMax: 7, recurrenceRate: 0.1, permanentDecline: { speed: -1 } },
      { bodyPart: '腿筋', name: '腿筋拉傷', severity: 'moderate', recoveryDaysMin: 14, recoveryDaysMax: 28, recurrenceRate: 0.18, permanentDecline: { speed: -1, acceleration: -1 } },
      { bodyPart: '膝蓋', name: '膝蓋半月板撕裂', severity: 'moderate', recoveryDaysMin: 21, recoveryDaysMax: 42, recurrenceRate: 0.15, permanentDecline: { speed: -1, lateralQuickness: -1 } },
      { bodyPart: '腳踝', name: '高位腳踝扭傷', severity: 'moderate', recoveryDaysMin: 14, recoveryDaysMax: 35, recurrenceRate: 0.12, permanentDecline: { speed: -1 } },
      { bodyPart: '肩膀', name: '肩膀脫臼', severity: 'moderate', recoveryDaysMin: 21, recoveryDaysMax: 42, recurrenceRate: 0.1, permanentDecline: { strength: -1 } },
      { bodyPart: '腹股溝', name: '腹股溝拉傷', severity: 'moderate', recoveryDaysMin: 14, recoveryDaysMax: 28, recurrenceRate: 0.12, permanentDecline: { acceleration: -1 } },
      { bodyPart: '手掌', name: '手掌骨折', severity: 'moderate', recoveryDaysMin: 28, recoveryDaysMax: 42, recurrenceRate: 0.08, permanentDecline: { hands: -1 } },
      { bodyPart: '背部', name: '背部椎間盤突出', severity: 'moderate', recoveryDaysMin: 21, recoveryDaysMax: 42, recurrenceRate: 0.12, permanentDecline: { strength: -1 } },
      { bodyPart: '膝蓋', name: '膝蓋十字韌帶撕裂', severity: 'major', recoveryDaysMin: 240, recoveryDaysMax: 300, recurrenceRate: 0.12, permanentDecline: { speed: -4, vertical: -4, acceleration: -3, lateralQuickness: -3 } },
      { bodyPart: '阿基里斯腱', name: '阿基里斯腱斷裂', severity: 'major', recoveryDaysMin: 270, recoveryDaysMax: 330, recurrenceRate: 0.15, permanentDecline: { speed: -5, vertical: -5, acceleration: -4, lateralQuickness: -2 } },
      { bodyPart: '髖關節', name: '髖關節手術', severity: 'major', recoveryDaysMin: 210, recoveryDaysMax: 270, recurrenceRate: 0.1, permanentDecline: { speed: -3, vertical: -3 } },
      { bodyPart: '脛骨', name: '脛骨骨折', severity: 'major', recoveryDaysMin: 180, recoveryDaysMax: 240, recurrenceRate: 0.1, permanentDecline: { speed: -2, vertical: -2 } },
    ],
  },
  draft: {
    // ---- 樂透（階段 6 第二波，見 src/lib/lottery.ts）----
    // 狀元機率表（現行 NBA，2019 年扁平化後沿用至今；查核 2026-12-09：
    // Hoops Rumors Glossary、Sports Illustrated、Athlon 三家一致，
    // 140／140／140／125／105／90／75／60／45／30／20／15／10／5 組合／1000）。
    // 戰績相同者平分該段順位的組合數（例：兩隊並列第 4 差者各 115 組＝11.5%）。
    lotteryOdds: [14, 14, 14, 12.5, 10.5, 9, 7.5, 6, 4.5, 3, 2, 1.5, 1, 0.5] as const, // 14 支樂透隊，第 1 順位機率 %
    /** 樂透抽前 N 順位（現行 NBA 為前 4 順位）。 */
    lotteryTopPicksDrawn: 4,
    /** 樂透／選秀／夏季聯賽日（距剛結束賽季例行賽最後一天的天數；
     * 真實 NBA：樂透約在例行賽結束後 5 週、選秀約 10 週後、夏季聯賽再約 2 週後，
     * 取整為 30／75／90 天。日期只作紀錄與簽約日，不推進 currentDate。） */
    lotteryDaysAfterSeasonEnd: 30,
    draftDaysAfterSeasonEnd: 75,
    summerLeagueDaysAfterSeasonEnd: 90,
    /** 夏季聯賽每隊打幾場（簡化版：用現有 sim 引擎打，無比賽畫面）。 */
    summerLeagueGames: 5,
    /** 夏季聯賽參賽資格（階段 7，見 rookieContracts.ts isSummerLeagueEligible）：
     * 只放新秀、第二年球員與邊緣年輕球員，主力絕不能出現（例：Wembanyama
     * 96 分、22 歲，舊版「年齡 ≤24」會把他放進夏季聯賽）。
     * - 本屆新秀（draftYear＝當屆選秀年）一律可參加（夏季聯賽的主體，
     *   其新秀級距合約剩 4 年，不受 maxContractYearsRemaining 限制）；
     * - 其餘者須同時滿足：年資 ≤ maxServiceYears（以 draftYear 計，
     *   無 draftYear 者以 yearsInTeam 計）、合約剩餘 ≤ maxContractYearsRemaining
     *   年（新秀級距合約第二年者剩 3 年，以「合約第 2 年內」認定，不在此限——
     *   否則第二年首輪新秀會被自己的級距合約排除）、Overall < maxOverall
     *   （低於先發水準；聯盟前 150 名門檻為 79，取 80 為界）。
     * - 每隊名單：minSquadSize 人以下不參賽（舊版以最年輕者補滿到 8 人，
     *   會把主力拉進來）；上限 maxSquadSize 人。 */
    summerLeague: {
      maxServiceYears: 3,
      maxContractYearsRemaining: 2,
      maxOverall: 80,
      minSquadSize: 5,
      maxSquadSize: 8,
    },
    /** 夏季聯賽後球探誤差縮小：誤差半寬 × 此係數（打完夏季聯賽多看 5 場，
     * 誤差縮小 20%）。見 scouting.ts estimateProspect 的 summerLeagueShrink。 */
    summerLeagueErrorShrink: 0.8,
    /** AI 對 AI 選秀日交易：每屆 0–2 筆（選秀日當天、選秀開始前一次掃描，
     * 見 draft.ts runDraftDayAiTrades；選秀進行中的交易由玩家手動操作）。 */
    aiDraftDayTradesMax: 2,
    // ---- AI 選人（階段 6 第二波，見 src/lib/draft.ts；修正回合重調）----
    // 評分＝價值（估計 Overall×定位權重＋估計潛力×定位權重，皆為該隊自己的
    // 球探估計值，絕對不用真實值）＋微調（位置需求＋個性，合計夾在
    // ±maxAdjustment 內；前 topPickGuardMaxPick 順位再收緊為 ±topPickMaxAdjustment）。
    // 修正回合（2026-12-09）重調原因：舊權重下重建隊看潛力 6 成，位置需求最高
    // ＋6（最低 −2，來回 8 分）再疊個性 ＋2，10 分的即戰力差距可被翻轉——
    // 探針（seed 1–120 掃描）即重現 6 例狀元選了公開估計低 6–11 分者，主因有三：
    // (a) 各隊自家球探偏差（sd 3）使自家視圖與公開視圖差到 11 分（如 seed 31：
    // 公開最佳 80 分者自家視圖僅 69 分、被選者公開 69 分自家視圖 73 分）；
    // (b) 重建權重 0.4／0.6 讓潛力主導（該例被選者價值 83.8 vs 公開最佳 76.2，
    // 潛力 91 vs 81 的差距 ×0.6 即 ＋6 分）；
    // (c) 需求 ＋6／個性 ＋2 可再疊 8 分。修正後：定位權重收為爭冠 0.7／0.3、
    // 競爭 0.6／0.4、重建 0.5／0.5；需求加成收為 ＋2～−1；個性加分收為 ＋0.5；
    // 需求＋個性合計夾 ±2（前 5 順位 ±1），價值差超過微調上限者不再被需求翻轉。
    // (a) 的自家偏差是球探設計本意（各隊評估本就不同），不在本次修正範圍；
    // 修正針對 (b)(c)——即「需求／個性翻轉明顯較差者」。
    aiPick: {
      currentWeight: { contender: 0.7, competitive: 0.6, rebuilding: 0.5 },
      potentialWeight: { contender: 0.3, competitive: 0.4, rebuilding: 0.5 },
      /** 位置需求加成（該位置隊內前二平均 Overall 查表，沿用估價 needByTop2Avg 的
       * 同一區間；加成以 OVR 點數計，進微調合計、受 maxAdjustment 夾取）。 */
      needBonusByTop2Avg: [
        { maxAvg: 0, bonus: 2 },
        { maxAvg: 69, bonus: 1.5 },
        { maxAvg: 73, bonus: 1 },
        { maxAvg: 77, bonus: 0.5 },
        { maxAvg: 81, bonus: 0 },
        { maxAvg: 84, bonus: -0.5 },
        { maxAvg: 99, bonus: -1 },
      ],
      /** 個性微調（OVR 點數）：激進重潛力上限、保守重確定性（區間窄者加分）、
       * 偏好年輕者年輕加分、偏好老將者即戰力再加分。 */
      personalityPotentialBonus: 0.5, // aggressive：估計潛力 ≥85 者 ＋0.5
      personalityPotentialThreshold: 85,
      personalitySafeBonus: 0.5, // conservative：區間寬度 ≤6 者 ＋0.5
      personalitySafeRangeWidth: 6,
      personalityYouthBonus: 0.5, // youthFirst：年齡 ≤20 者 ＋0.5
      personalityYouthMaxAge: 20,
      personalityVeteranBonus: 0.5, // veteranFirst：年齡 ≥21 者 ＋0.5
      personalityVeteranMinAge: 21,
      /** 需求＋個性合計微調上限（OVR 點數）。 */
      maxAdjustment: 2,
      /** 前 N 順位的微調上限（更緊；狀元等前段順位不能因需求選明顯較差者）。 */
      topPickMaxAdjustment: 1,
      /** 收緊微調的順位上限（含）：第 1–5 順位。 */
      topPickGuardMaxPick: 5,
      /** 接近同分時的隨機抖動（OVR 點數，sd；避免永遠選同一人）。 */
      jitterSd: 0.5,
    },
    picksPerDraft: 60,
    // ---- 階段 6：選秀班生成（見 src/lib/draftProspects.ts）----
    // 合理性目標（實測聯盟分布，data/roster-2026-27.json，528 名名單球員）：
    // Overall 中位數 76、p25 72、p75 80、最低 68；聯盟前 150 名門檻為 79；
    // 輪替帶約 68–75（251 人）、先發帶 76+（277 人）。
    // 據此：狀元目標帶 68–78（平均 73，約 11% 機率 ≥76 直接先發、約 1% 機率 ≥79
    // 進前 150 名）；首輪後段與次輪平均 60–66，大多低於聯盟平均、須靠成長（階段 7）。
    // 每屆第一年即進前 150 名者預期 0–1 人（多數年份 0 人）。
    classSize: 70, // 每屆生成人數（60 順位＋10 落選者進自由市場）
    sourceMix: { college: 0.55, overseas: 0.20, highSchool: 0.15, gLeague: 0.10 },
    // 選秀班強弱：每屆抽一個強度（常態 mean 1.0、sd 0.10，夾 [0.75, 1.30]）；
    // 以 OVR 點數體現：trueOvr ＋round((strength−1)×10)、潛力上限 ＋round((strength−1)×8)，
    // 弱年約 −2～−3 分、強年約 ＋2～＋3 分；長期平均維持 1.0。
    classStrengthMean: 1.0,
    classStrengthSd: 0.08, // 階段 10：0.10→0.08（弱年屆造成 85+ 單季下陷）
    classStrengthMin: 0.75,
    classStrengthMax: 1.3,
    classStrengthOvrPerUnit: 10,
    classStrengthCeilingPerUnit: 8,
    // 真實能力目標（依預測順位 band；常態分布，夾 [55, 85]）。
    // 參照：近年 2K 新秀狀元約 72–80（2024 狀元 Risacher 約 72、Wembanyama 84 為特例），
    // 本遊戲聯盟中位數 76、輪替帶 68–75，故狀元平均取 74（大多為輪替、少數直接先發）。
    // 階段 7 經濟調校 v2（2026-12-09）：均值＋1（73→74），新秀進聯盟即強 1 分。
    // 7d v2（2026-12-11）：全帶再 ＋1——v1 20 季連跑均值由 77.9 漂至 76.0，
    // 生成球員進聯盟時的即戰力須再補 1 分，否則中段球員永遠追不上開局分布。
    overallByPickBand: [
      { maxPick: 1, mean: 75, sd: 2.5 },
      { maxPick: 5, mean: 72, sd: 2.5 },
      { maxPick: 10, mean: 70, sd: 2.5 },
      { maxPick: 14, mean: 68.5, sd: 2.5 },
      { maxPick: 20, mean: 67, sd: 2.5 },
      { maxPick: 30, mean: 65.5, sd: 2.5 },
      { maxPick: 45, mean: 65, sd: 2.5 },
      { maxPick: 60, mean: 63.5, sd: 2.5 },
      { maxPick: 70, mean: 62, sd: 2.5 },
    ],
    // 潛力上限目標（同 band；狀元平均 87、約 8% 機率 ≥92）。
    // 階段 7 經濟調校 v2（2026-12-09）：均值＋1（73→74），新秀進聯盟即強 1 分。
    // 7d 長期衰退修正（2026-12-11）：假說探針判定 panda 的推測正確——
    // 開局真實球員均值 76.7、85+ 58 人（11.0%）、90+ 25 人（4.7%），
    // 第 15–20 季生成球員均值僅 74.4、85+ 3.9%、90+ 0.4%，每屆 5 年後
    // 僅 1.6 人站上 85+（穩態需 5.8 人／屆，供需比 0.28）。生涯探針
    // （40 屆、30 分鐘、12 年）基線：每屆峰值 85+ 6.43 人、90+ 1.40 人，
    // 天花板 ≥85 者每屆 10.8 人、兌現率約 60%、天花板 ≥90 者每屆 3.25 人、
    // 兌現率約 43%——全季實測兌現約為探針的一半（上場時間／淘汰），故
    // 探針目標訂為每屆峰值 85+ 約 12–13 人、90+ 約 3.5–4.5 人。
    // v1（前四帶均值各 +4、15–30 順位 +3、31–60 順位 +1、落選帶 +1；
    // 標準差 3.5→4.5）：探針每屆峰值 85+ 10.83 人、90+ 3.63 人。
    // v1 20 季連跑未達標：均值 77.9→76.0（−1.9）、85+ 峰值 74 後跌至
    // 37–40、90+ 末期 6–12、落選 5 年後 ≥75 仍 0/155——生成球員流入
    // 仍不足，且均值持續下漂。v2（2026-12-11）：前四帶不動（已夠強，
    // 再加會撞 ceilingMax 96 的截斷），15–30 順位再 +3、31–60 順位再 +3、
    // 落選帶再 +2，15 順位以後標準差 4.5→5.0（加肥中後段上尾，靠量取勝）；
    // 入選即戰力 overallByPickBand 全帶 +1（均值下漂須從進聯盟即補）。
    // 天花板只影響生成新秀（真實球員上限為資料固定值），故不動開局分布。
    // 階段 10（30 季基線診斷）：穩態生成球員均值 76.7、85+ 約 53 人、
    // 90+ 約 11 人，轉換期（2037–2045）85+ 跌至 46–56、90+ 7–15；
    // 低順位（31+／落選）5 年後 ≥78 僅 3.9%、落選 ≥75 僅 1.6%。
    // 中後段天花板再加碼（6–14 順位 +1、15–30 +1、31–60 +2、落選 +3），
    // 只影響生成新秀、不動開局真實分布；前 5 順位不動（早期 90+ 已 25+）。
    ceilingByPickBand: [
      { maxPick: 1, mean: 94, sd: 4.5 },
      { maxPick: 5, mean: 93, sd: 4.5 },
      { maxPick: 10, mean: 92, sd: 4.5 },
      { maxPick: 14, mean: 89, sd: 4.5 },
      { maxPick: 20, mean: 87, sd: 5.0 },
      { maxPick: 30, mean: 85, sd: 5.0 },
      { maxPick: 45, mean: 82, sd: 5.0 },
      { maxPick: 60, mean: 80, sd: 5.0 },
      { maxPick: 70, mean: 78, sd: 5.0 },
    ],
    // 7c 後段下滑修正（2026-12-10）：20 季連跑 85+ 由 58 掉到 13 人、
    // 90+ 由 27 掉到 1 人、超稅後段歸 0——開局真實名單的球星老去後，
    // 生成新秀補不上。探針（前 5 順位、30 分鐘、10 年生涯、40 屆、n=200）：
    // 均值天花板 83.8、均值峰值 82.0（落差僅 1.8——球員大致兌現天花板，
    // 成長預算不是瓶頸）；峰值 ≥90 僅 5.0%（10/200），每屆約 0.25 人——
    // 瓶頸是天花板分布本身（天花板 ≥90 者僅 12%，其中 42% 兌現）。
    // 故前四帶均值各 +3（狀元 87→90、2–5 順位 85→88、6–10 順位 83→86、
    // 11–14 順位 81→84）：天花板 ≥90 者由每屆約 0.8 人升至約 2.3 人，
    // 預期每屆約 0.95 人站上 90+（兌現率 42%），20 季末 90+ 回到約 7–9 人。
    // 15 順位以後不動（steal 管線已足夠：20 季 steal 6.3%）。
    trueOverallMin: 55,
    trueOverallMax: 85,
    ceilingMinGap: 2, // 潛力上限至少比當前能力高 N 分
    ceilingMax: 96,
    // 落選秀 gem 尾巴（7d，見 draft.ts 步驟 11）：落選新秀轉自由球員時，
    // undraftedGemChance 機率真實上限 ＋undraftedGemCeilingBonus（封頂
    // ceilingMax）。球探在選秀時看到的 scoutedPotential 不變——gem 只在
    // 落選轉球員時揭曉，選秀 AI 不會因此提前選走他，翻身只發生在落選者身上。
    // v2（2026-12-11）：8% → 12%、＋8 → ＋10——v1 20 季連跑落選 5 年後
    // ≥75 仍 0/155：落選者多在第一個休賽期就海外離開（75%），gem 須更多、
    // 更強才有人活到長出來。
    undraftedGemChance: 0.20, // 階段 10：0.12→0.20（落選 5 年後 ≥75 基線僅 1.6%）
    undraftedGemCeilingBonus: 12, // 階段 10：+10→+12
    // 對手強度係數（學院／海外統計的解讀折扣：高中與弱聯盟數據打折）。
    opponentStrength: { college: 1.0, overseasEuroLeague: 0.95, overseasNbl: 0.9, overseasOther: 0.8, highSchool: 0.55, gLeague: 0.9 },
    // 年齡範圍（依來源；開季日年齡）
    ageRange: { college: [18, 23], overseas: [18, 22], highSchool: [18, 19], gLeague: [19, 22] },
    // ---- 球探評估（見 src/lib/scouting.ts）----
    scout: {
      grade: 'C', // 玩家球探等級（現階段固定 C；階段 8 接職員系統）
      // 各球探等級的基準誤差半寬（OVR 點數；選秀日、平均曝光度時）。
      baseHalfWidthByGrade: { 'A+': 2.0, A: 2.5, B: 3.5, C: 5.0, D: 6.5, F: 8.0 },
      // 曝光度乘數：曝光 1 → 0.8、曝光 0 → 1.6（線性內插）。
      exposureFactorLow: 1.6,
      exposureFactorHigh: 0.8,
      // 時間乘數：選秀日前 daysToDraftFull 天以上誤差 ×timeFactorMax，選秀日 ×1.0（線性收斂）。
      daysToDraftFull: 240,
      timeFactorMax: 1.5,
      focusSlots: 10, // 玩家重點觀察名額
      focusFactor: 0.55, // 被重點觀察者誤差 ×0.55
      biasSd: 3.0, // 每名新秀固定球探偏差（常態 sd 3，夾 ±biasMax；正＝高估、負＝低估）
      biasMax: 6,
      teamBiasSd: 3.0, // AI 各隊對同一名新秀的偏差 sd（與玩家偏差獨立）
      // 階段 8：評估快照鎖定——選秀前此天數鎖定各隊球探等級（見 staff.ts
      // lockScoutSnapshot），當屆評估用快照等級；臨時換球探不改變當屆評估。
      lockDaysBeforeDraft: 30,
    },
    // ---- 新秀合約（階段 6 第二波，見 src/lib/rookieContracts.ts／salary.ts）----
    // 2025 梯首輪新秀合約 120% 表（4 年年薪，USD；來源見
    // research_notes/salary-numbers-2025-26.json rookieScale2025.byPick，
    // Hoops Rumors via Yardbarker「Rookie scale salaries for 2025 NBA
    // first-round picks」）：第 1 年為級距、第 2 年 ＝第 1 年 ×1.05、
    // 第 3 年 ＝第 1 年 ×1.10、第 4 年為選項年（金額由級距公式定，
    // 狀元約第 1 年 ×1.39、第 30 順位約 ×1.99，逐順位見本表）。
    // 各賽季年薪＝本表 × 該季薪資帽／2025 薪資帽（與階段 4 新秀薪資表
    // 同一做法：2026-27 首年由本表推算，與 config.rookieScaleByPick
    // 一致，例：狀元 13,825,920 × 164,961,000／154,647,000 ＝ 14,748,000）。
    // 前 2 年保證，第 3、4 年為球隊選項（標「推算」：2026 梯以後無單獨列表，
    // 以薪資帽成長率推算）。
    rookieScale2025ByPick: [
      [13825920, 14517480, 15208680, 19178145],
      [12370320, 12989040, 13607760, 17172993],
      [11108880, 11663880, 12219840, 15445878],
      [10015680, 10516560, 11017560, 13937213],
      [9069840, 9523080, 9976560, 12640302],
      [8237640, 8649600, 9061680, 11490210],
      [7520040, 7896240, 8271960, 10505389],
      [6889200, 7233720, 7578240, 9639521],
      [6332520, 6649560, 6966000, 8874684],
      [6016080, 6316680, 6617160, 8436879],
      [5715120, 6001080, 6286920, 8342743],
      [5429520, 5701200, 5972760, 8230463],
      [5157960, 5416080, 5673840, 8107917],
      [4900320, 5145360, 5390640, 7983538],
      [4655040, 4887720, 5120400, 7849573],
      [4422360, 4643520, 4864920, 7462787],
      [4201080, 4411200, 4621200, 7098163],
      [3991320, 4190520, 4390320, 6752312],
      [3811560, 4002000, 4193040, 6457282],
      [3658800, 3841680, 4024440, 6205686],
      [3512520, 3688320, 3864000, 6155352],
      [3372240, 3540600, 3709320, 6101831],
      [3237480, 3399480, 3560880, 6042813],
      [3108120, 3263400, 3418800, 5979481],
      [2983320, 3132360, 3282000, 5910882],
      [2884560, 3028560, 3172920, 5720775],
      [2801280, 2941440, 3081840, 5559639],
      [2783880, 2923560, 3062640, 5528065],
      [2763960, 2902080, 3040320, 5487778],
      [2743800, 2880960, 3018480, 5448356],
    ] as const,
    /** 首輪新秀合約年限（4 年）與保證年數（前 2 年）。 */
    rookieContractYears: 4,
    rookieGuaranteedYears: 2,
    /** 第二輪新秀底薪合約年限（2 年，全額保證；見 rookieContracts.ts）。 */
    secondRoundContractYears: 2,
    /** 第二輪未簽約者簽約權保留年數（3 年後失效，見 rookieContracts.ts）。 */
    secondRoundRightsExpiryYears: 3,
    /** 第二輪簽約門檻（AI 決定簽約或保留簽約權用）：該隊球探估計 Overall
     * ≥ 此值即簽底薪合約，否則保留簽約權（見 rookieContracts.ts）。 */
    secondRoundSignEstimateThreshold: 62,
  },
  // ---- 存檔（見 src/lib/rollover.ts）----
  save: {
    // 超過 N 季以前的逐場比賽只留摘要（見 rollover.ts 第 9 項）：該季比賽
    // pack 成每季一條摘要字串（隊伍＋比分，不留 id／日期／各節比分），
    // 以 archivedGamesSummary 寫出；最近 N 季維持現有元組格式。
    archivedGamesSummaryAfterSeasons: 2,
    // 階段 10 存檔壓縮（見 rollover.serializeLeague）：舊季逐場摘要
    // 門檻 3→2 季；guidedHistory 只留最近 N 季完整狀態、更舊者只留
    // 每關摘要文字；growthReports 只留最近 N 季；已完成（done）的
    // guidedOffseason 不寫 WeakMap 快照與逐人數據。生涯／獎項／
    // 選秀結果／交易紀錄永久保留，壓縮不改模擬結果。
    guidedHistoryFullSeasons: 3,
    growthReportsKeepSeasons: 5,
  },
  // ---- 職員（階段 8，見 src/lib/staff.ts）----
  // 薪資行情來源：公開報導的估算區間（見 phase8-design.md §2.5）——
  // 總教練約 $2M–$15M（頂級如 Kerr／Spoelstra 約 $15M–$17M，見
  // Spotrac／ESPN 報導；遊戲內 A+ 封頂 $12M 以免職員薪資壓過底薪球員）、
  // 助理教練約 $0.3M–$2.5M、球探約 $0.15M–$1.5M、財務長約 $0.5M–$3M、
  // 球隊經理約 $0.5M–$5M、訓練員約 $0.25M–$2M。以下皆標「估算」，
  // baseSalaryByRole 為該職位 F 級基準年薪，gradeMultiplier 為各等級乘數。
  staff: {
    // 職員團隊總薪資上限（USD／季）：六職全 A+＝基準總和 $4.3M×6.0＝$25.8M。
    // 階段 8 修正回合由 $20M 降至 $17M：開局最高隊 $16.16M 不超限，但
    // 「五職 A+＋總教練 C」$17.8M、「總教練 A+＋其餘 B」$18.44M 皆請不起，
    // 取捨才真正成立（$20M 時兩者皆可、平均僅花 $10.6M）。超上限聘用擋下。
    teamSalaryCap: 17_000_000,
    // 加成生效門檻：在職滿此天數後職員加成才生效（防反覆聘雇刷加成）。
    vestingDays: 30,
    // 解雇冷卻：同一職位解雇後此天數內不得再聘同一人（防刷）。
    rehireCooldownDays: 90,
    // 職員合約年限範圍（年）：新聘時 rng 在此區間抽。
    contractYearsMin: 1,
    contractYearsMax: 4,
    // 各職位 F 級基準年薪（USD）與等級乘數（F→A+）。
    baseSalaryByRole: {
      headCoach: 2_000_000,
      assistantCoach: 400_000,
      scout: 200_000,
      cfo: 600_000,
      generalManager: 800_000,
      trainer: 300_000,
    } as Record<string, number>,
    gradeMultiplier: { F: 1.0, D: 1.4, C: 2.0, B: 2.8, A: 4.0, 'A+': 6.0 } as Record<string, number>,
    // 等級分數（F=0 … A+=5）：所有加成公式以此線性內插，C 級（2 分）為中性。
    gradeScore: { F: 0, D: 1, C: 2, B: 3, A: 4, 'A+': 5 } as Record<string, number>,
    // 助理教練成長加成：growthMult = 1 + (score − 2) × assistantGrowthPerScore；
    // F 0.96、A+ 1.06。
    assistantGrowthPerScore: 0.02,
    // 主教練成長加成（coachGrowthBonus）：同助理教練公式，但主教練只影響
    // 戰術執行（見 tactics），不另加成長；此鍵保留供日後微調，現值 0。
    headCoachGrowthPerScore: 0,
    // 訓練員受傷機率乘數：injuryFactor = 1 − (score − 2) × trainerInjuryPerScore；
    // 階段 10：0.04→0.055（F 1.11、A+ 0.835），讓訓練員單季勝場影響
    // 看得出來（階段 8b 實測 F→A+ 僅 +1.0 勝），配合總教練下調重新平衡
    // 六職影響占比（見 phase10-design.md）。
    trainerInjuryPerScore: 0.055,
    // 訓練員復原天數乘數：recoveryFactor = 1 − (score − 2) × trainerRecoveryPerScore；
    // 階段 10：0.03→0.04（F 1.08、A+ 0.88）。
    trainerRecoveryPerScore: 0.04,
    // 訓練員重傷永久下降機率乘數：declineFactor = 1 − (score − 2) × trainerDeclinePerScore；
    // F 1.10、A+ 0.85。
    trainerDeclinePerScore: 0.05,
    // 財務長期望薪資折扣：discount = (score − 2) × cfoDiscountPerScore；
    // A+ −1.5%（便宜 1.5%）、F ＋1%（貴 1%），夾在 ±cfoDiscountMax。
    // 2026-12-11 校準：初版 ±3% 使全聯盟薪資系統性通縮——20 季連跑
    // 超稅均 7.6 隊（7d 8.8）、第 15／17 季最低薪資線補發共 $12.0M（7d $0）；
    // 改為 ±1.5% 後重跑（見 §7）。
    cfoDiscountPerScore: 0.005,
    cfoDiscountMax: 0.015,
    // 球隊經理（階段 10 重做語意，見 tradeAi.evaluateCore）：
    // 舊版只看「被提案方（AI）經理」，且 A+ 經理反而讓自家門檻降低
    // （較易被佔便宜）、玩家自家經理完全無作用，固定提案集接受率差
    // 僅 0.34pp（phase8b 實測），幾乎是 0。新版雙向：
    // (1) 提案方經理談判力：門檻 −(score−2)×gmSlackPerScore，夾 ±gmSlackMax
    //     （A+ 提案方 −3pp、F 提案方 ＋3pp）；
    // (2) 被提案方經理守門：門檻 ＋(score−2)×gmProtectPerScore，夾
    //     ±gmProtectMax（A+ 守門 ＋1.5pp、F 守門 −1.5pp）。
    // 兩者合計門檻下限 gmThresholdFloorPct（玩家面 12% 門檻最低降到
    // 7.5%，floor 5% 為硬底）；合法性檢查、硬性檢查與中立價值護欄
    // （neutralFloorPct −10%）一律不放寬，不能變成交易漏洞。
    gmSlackPerScore: 0.015,
    gmSlackMax: 0.03,
    gmProtectPerScore: 0.0075,
    gmProtectMax: 0.015,
    gmThresholdFloorPct: 0.05,
    // 職員能力成長／衰退（每季休賽期一次，見 staff.ts ageStaff）：
    // 潛力高且年輕者有機率升一級、年長者有機率降一級。
    // 2026-12-11 校準：初版 55 歲起每年 25%／技能降級，10 季後 F 級
    // 職員 9→52 人（29%）、職員薪資均 $10.22M→$7.97M，全聯盟職員
    // 品質系統性崩跌（與「小幅成長或衰退」的設計意圖不符）；先改為 58 歲
    // 起每年 12%，10 季後 F 級 7→26 人仍偏多、20 季後 F 級 61 人（34%）
    // 且均值第 16 季跌至 76.7（7d ±1 帶外）、最低薪資線補發 $12.0M；
    // 再改為 58 歲起每年 6%／技能、年輕成長 30%／年（上限 50 歲），
    // 讓老化是緩慢漂移而非崩跌（見 §7 20 季重跑）。
    ageDeclineStart: 58, // 此年齡起每年有機率降一級
    ageDeclineChance: 0.06,
    youngGrowthMaxAge: 50, // 此年齡以下、潛力高於現值者有機率升一級
    youngGrowthChance: 0.3,
    // 職員市場（每個休賽期）：每職位生成此人數候選人。
    marketPerRole: 2,
    // AI 職員決策：戰績勝率低於此值者，休賽期有此機率開除總教練。
    aiFireCoachWinPct: 0.35,
    aiFireCoachChance: 0.7,
    // 開局職員等級分布權重（rng 加權抽）：多為 B／C，A+ 稀少。
    openingGradeWeights: { F: 0.05, D: 0.15, C: 0.35, B: 0.3, A: 0.12, 'A+': 0.03 } as Record<string, number>,
  },
  // ---- 戰術（階段 8，見 src/lib/tactics.ts）----
  tactics: {
    // 戰術執行（總教練戰術能力）：executionFgDelta = (avgOffDefScore − 2) × coachExecutionPerScore
    // （命中率百分點），夾在 ±coachExecutionMax。
    // 階段 8 修正回合：0.01／0.03→0.0038／0.012（F −0.76pp、A+ ＋1.14pp），
    // 實測總教練單獨 F→A+ +7.5 勝、比其他五職合計（+1.0）還重要，不合理。
    // 階段 10 第一輪：0.0038→0.0014（差 0.70pp）＋助理 0.50pp，實測
    // 全 A+ vs 全 F 僅 +2.25 勝（8 種子，低於 4–8 目標）。
    // 階段 10 定版：0.0026／max 0.009（F −0.52pp、A+ ＋0.78pp，差 1.30pp），
    // 助理差 1.00pp（下），教練團合計差 2.30pp 分散於兩職，
    // 目標六職差距 4–8 勝且總教練 ≤ 其他五職合計
    // （scripts/phase10-staff-experiments.ts 實測，見 phase10-design.md）。
    coachExecutionPerScore: 0.0026,
    coachExecutionMax: 0.009,
    // 助理教練執行（階段 10 新增）：assistantExecutionFgDelta =
    // (score − 2) × assistantExecutionPerScore，夾 ±assistantExecutionMax
    // （F −0.40pp、A+ ＋0.60pp，F→A+ 差 1.00pp；第一輪 0.50pp 實測
    // 差距不足後放大）。助理教練除成長加成外
    // 亦參與戰術執行（輪替／對位調整），使六職影響不再集中於總教練。
    // 與總教練執行同受 totalFgDeltaMax 總上限約束，戰術總影響不變大。
    assistantExecutionPerScore: 0.002,
    assistantExecutionMax: 0.007,
    // 總教練偏好風格與玩家設定戰術不符時的執行打折（命中率百分點）。
    // 修正回合由 0.015 降至 0.005。
    styleMismatchPenalty: 0.005,
    // 戰術與陣容配合：三分傾向與陣容三分能力落差每 10 點（0–100 尺度）扣
    // fitPenaltyPerGap 命中率百分點；低位／切入比重與陣容內線能力同理
    // （共用同一係數）。配合差者三分出手佔比亦被壓低（見 threeSharePenalty）。
    // 修正回合由 0.008／0.03 降至 0.0025／0.01：合理 vs 明顯不配合
    // 勝率差目標約 5–8pp、極端錯誤 ≤約 12pp（600 場實測）。
    fitPenaltyPerGap: 0.0025,
    fitPenaltyMax: 0.01,
    // 三分出手佔比：跟隨三分傾向設定（50 為中性，每偏離 10 點佔比 ±2pp，
    // 夾 ±threeShareMax）；傾向高但射手少時，佔比照樣上升、效率由配合
    // 懲罰（fitPenalty）打折——「亂投三分」的效果差，體現在命中率而非
    // 出手數被系統偷改。舊 threeSharePenaltyPerGap（只壓低）已移除：
    // 它讓 85 與 15 傾向的出手數完全相同，戰術幾乎不影響比賽。
    threeShareTendencyScale: 0.08,
    threeShareMax: 0.05,
    // 戰術總影響上限（命中率百分點，含教練執行＋風格＋配合三項合計）。
    totalFgDeltaMax: 0.02,
    // 防守戰術：包夾頻率每 10 點提升對手失誤率 0.2pp、但自身犯規率 ＋0.3pp；
    // 換防率高降低錯位懲罰（見 tactics.ts）。以下為係數（失誤率為每回合機率）。
    doubleTeamTurnoverPer10: 0.002,
    doubleTeamFoulPer10: 0.003,
    // 節奏：pace 每高於 50 十點，回合數 ＋0.5（與 BALANCE.sim.possessionsPaceRange
    // 並行的小幅調整，夾在 ±pacePossessionMax）。
    pacePossessionPer10: 0.5,
    pacePossessionMax: 1.5,
  },
  // ---- 士氣（階段 8，見 src/lib/morale.ts）----
  morale: {
    // 士氣 0–100，開局＝中性點。每季／每月更新（見 morale.ts）。
    // 修正回合做法 (a)：中性點抽成設定（moraleNeutral），並修漂移讓聯盟
    // 平均穩定在中性附近——reversionTarget 拉到中性、上場時間懲罰只對
    // 輪替級以上（minutesPenaltyMinOverall）、合約門檻放寬。舊版中性寫死
    // 70、回歸目標 60，聯盟平均漂到 48.9，正常球隊被系統性扣分。
    initial: 60,
    moraleNeutral: 60,
    // 均值回歸：每月士氣向 reversionTarget 回拉 reversionRate（見 morale.ts）。
    reversionTarget: 60,
    reversionRate: 0.16,
    // 上場時間懲罰只對此 Overall 以上（輪替級）球員：深板凳目標分鐘天然
    // 高於實際，是舊版結構性負漂移主因。
    minutesPenaltyMinOverall: 70,
    // 上場時間：實際分鐘與目標分鐘每差 5 分鐘，士氣 ∓minutesPerGap，
    // 每月上限 −minutesMaxPenalty。
    minutesPerGap: 2,
    minutesMaxPenalty: 3,
    // 角色：先發／替補／邊緣與球員預期角色（依 Overall 分層）不符時 ∓roleMismatch。
    roleMismatch: 3,
    // 球隊戰績：勝率每高於／低於 50% 十個百分點，士氣 ±recordPer10Pct。
    recordPer10Pct: 2,
    // 合約公平性：年薪低於期望薪資 ×contractUnfairThreshold 時，每低 20%
    // 士氣 −contractUnfairPer20Pct，每月上限 −contractUnfairMaxPerMonth；
    // 年薪高於期望 ×contractOverpayThreshold 時每月 ＋contractOverpayBonus。
    contractUnfairThreshold: 0.6,
    contractUnfairPer20Pct: 2,
    contractUnfairMaxPerMonth: 4,
    contractOverpayThreshold: 1.3,
    contractOverpayBonus: 2,
    // 明星隊友：隊上有 90+ 球星且戰績 ≥50% 時，角色球員士氣 ＋starTeammateBonus。
    starTeammateBonus: 3,
    // 教練不合（coachConflict 0–100）：每月因角色／時間不符或風格衝突累積；
    // conflictMonthlyGain 為每月基礎累積（有不符因素時），無不符時每月衰減
    // conflictMonthlyDecay。
    conflictMonthlyGain: 5, // 階段 10 第二輪 5→6 使單季衝到 11 次，回復 5（demandMonths 3 保留）
    conflictMonthlyDecay: 5,
    // 要求交易門檻：不合 ≥demandThreshold 且連續 demandMonths 個月，
    // 且球員 Overall ≥demandMinOverall、士氣 <demandMaxMorale 時才要求交易。
    // 修正回合全面提高門檻（舊 70／2 月／75／55 → 每季 15–34 人）：
    // 目標全聯盟每季約 2–8 人、以長期不滿主力為主。
    demandThreshold: 90,
    demandMonths: 3, // 階段 10：4→3
    demandMinOverall: 80,
    demandMaxMorale: 45,
    // 撤回要求交易：無角色／時間不符、不合降至此值以下且士氣回升至
    // withdrawMinMorale 以上時自動撤回（寫 history「撤回要求交易」）。
    withdrawConflictMax: 60,
    withdrawMinMorale: 60,
    // 教練被開除門檻：戰績勝率低於 fireWinPct 且不合 ≥fireConflictThreshold
    // 的球員達 fireUnhappyCount 人時，休賽期開除總教練。
    fireWinPct: 0.35,
    fireConflictThreshold: 70,
    fireUnhappyCount: 3,
    // 續約要價：士氣每低於 50 十分，續約要價 ＋renewalPer10Below50
    // （士氣 30 者要價 ＋10%）；士氣 ≥80 者要價 −renewalDiscountHigh（留隊意願高）。
    renewalPer10Below50: 0.05,
    renewalDiscountHigh: 0.03,
    renewalHighMorale: 80,
    // 士氣對比賽的影響（見 chemistry.simEffectCap 共用上限）：單一球員士氣
    // 不直接進模擬，以球隊平均士氣計（見 chemistry）。
  },
  // ---- 球隊化學反應（階段 8，見 src/lib/morale.ts）----
  chemistry: {
    // 化學反應 0–100，開局＝中性點（chemistryNeutral，修正回合抽成設定）。
    initial: 65,
    chemistryNeutral: 65,
    // 目標值基準：target＝targetBase＋留隊比例×stabilityPer10Pct×10＋…
    // 正常陣容（留隊約 70%）目標約 64，接近中性不扣分；只有大幅換血
    // （留隊低＋turnoverPenalty）或球星要求交易才明顯下降。
    targetBase: 56,
    // 陣容穩定度：上季留隊球員佔名單比例（continuity）每 10%，化學反應 ＋stabilityPer10Pct。
    // 2026-12-11 校準：每 10% ＋3 時，開局 continuity＝1 的全聯盟目標值
    // 高達 90、整季後化學均 88.8、隊間幾乎無差異（87–92）；改為 ＋1.5，
    // 目標值約 75（穩定隊）～57（換血隊），以 70 中性點為中心拉開分布。
    stabilityPer10Pct: 1.2,
    // 大幅換血懲罰：單季換入先發級球員（Overall ≥78）達 turnoverStars 人的
    // 該季，化學反應 −turnoverPenalty，之後每月回升 turnoverRecoveryPerMonth。
    turnoverStars: 2,
    turnoverPenalty: 12,
    turnoverRecoveryPerMonth: 2,
    // 角色清楚度：先發五人角色皆有明確分工時 ＋roleClarityBonus。
    roleClarityBonus: 5,
    // 球星關係：兩名 85+ 球星同隊且皆士氣 ≥60 時 ＋starRelationBonus；
    // 任一球星要求交易時 −starRelationPenalty。
    starRelationBonus: 5,
    starRelationPenalty: 10,
    // 比賽影響上限（命中率百分點，士氣＋化學反應合計）：單場影響不超過此值。
    // 修正回合由 0.03 降至 0.007：舊版極端最好 vs 最壞（6pp 命中率差）
    // 勝率差 24.7pp、場均差 10.1 分；1pp 命中率≈4.1pp 勝率、1.68 分，
    // 故合計範圍 1.4pp → 勝率差約 5.7pp、場均差約 2.4 分（600 場實測）。
    simEffectCap: 0.007,
    // 球隊平均士氣每偏離 moraleNeutral 一分，比賽命中率 ∓／± moralePerPoint。
    moralePerPoint: 0.0002,
    // 化學反應每偏離 chemistryNeutral 一分，比賽命中率 ∓／± chemistryPerPoint。
    chemistryPerPoint: 0.0002,
  },
  // ---- AI 球隊行為（階段 9，見 src/lib/aiBehavior.ts）----
  // 定位分數（classifyTeamDynamic）：有戰績時以戰績為主、陣容強度為輔；
  // 無戰績（開局）以輪替前 8 人平均 Overall 為主。輪替平均年齡、核心合約
  // 剩餘年限、未來首輪資產皆為小幅修正，合計不應蓋過戰績本身。
  // 遲滯（hysteresis）：已在某定位時，須跨過門檻再加 hysteresisMargin
  // 才離開，避免季中每週在門檻邊緣來回跳；分數衝到 bigSwing 門檻外
  // （戰績大幅變化）可直接跨兩級切換（爭冠↔重建）。
  ai: {
    classification: {
      contenderThreshold: 10,
      rebuildingThreshold: -4,
      /** 遲滯（修正回合加大 2.5→5.0）：離開爭冠須跌破 5、離開重建須升破 1；
       * 競爭隊進入兩端另加 entryMargin（進爭冠須 ≥14、進重建須 ≤−8），
       * 避免門檻邊緣來回跳（階段 9 首版 10 季切換 99 次）。 */
      hysteresisMargin: 5.0,
      entryMargin: 4.0,
      /** 大幅變化直接跨兩級的門檻（修正回合拉遠 13/−10→16/−13）。 */
      bigSwingContenderScore: 16,
      bigSwingRebuildingScore: -13,
      /** 最短維持時間：定位自 phaseSinceSeason 起至少維持 minPhaseSeasons 季
       * 才可再切換（phaseSinceSeason < currentSeason 才放行；bigSwing 且在
       * 切換窗口內可提前）。開局 force 不受限。 */
      minPhaseSeasons: 1,
      /** 切換窗口：休賽期／季前（offseason 等階段）隨時可切；例行賽中只在
       * 交易截止日前 switchWindowDaysBeforeDeadline 天內可切，其餘時間
       * 只更新分數／原因、定位維持。 */
      switchWindowDaysBeforeDeadline: 45,
      /** 有戰績（≥20 場）時：(勝率−0.5)×recordWeight。50 勝約 +9.9、35 勝約 −6.6。 */
      recordWeight: 90,
      recordMinGames: 20,
      /** 有戰績時強度修正：(前8平均−strengthCenter)×strengthWeightWithRecord，夾 ±strengthCapWithRecord。 */
      strengthCenter: 80.5,
      strengthWeightWithRecord: 1.2,
      strengthCapWithRecord: 6,
      /** 無戰績時強度主項：(前8平均−strengthCenter)×strengthWeightNoRecord（不夾取，開局分布靠它拉開）。 */
      strengthWeightNoRecord: 2.5,
      /** 輪替（前 10 人）平均年齡修正：(平均年齡−ageCenter)×ageWeight，夾 ±ageCap。
       * 年長＝窗口在現在（偏爭冠）、年輕＝時間線在未來（偏重建）；只表時間線、不表強弱。 */
      ageCenter: 27,
      ageWeightWithRecord: 0.8,
      ageCapWithRecord: 3.2,
      ageWeightNoRecord: 1.2,
      ageCapNoRecord: 4,
      /** 核心（Overall 前 2 人）合約修正：平均剩餘年限查表（取第一個 minYears ≤ 平均年限者）。 */
      coreContractBonus: [
        { minYears: 3, bonus: 2 },
        { minYears: 2, bonus: 1 },
        { minYears: 1, bonus: -2 },
        { minYears: 0, bonus: -3 },
      ],
      /** 未來首輪資產修正：未來 pickHorizonYears 年內持有首輪數與基準 pickBaselineCount
       * （每年 1 張）之差 × pickWeight，夾 ±pickCap；符號依戰績／強度方向：
       * 強隊多籤＝交易籌碼（加分）、弱隊多籤＝重建資產（扣分往重建）、
       * 弱隊少籤＝無坦克誘因（小幅加分往競爭）。聯盟完全無選秀權資料時不計。 */
      pickHorizonYears: 4,
      pickBaselineCount: 4,
      pickWeight: 0.6,
      pickCap: 2.4,
    },
    /** 個性開局分布權重（rng 加權抽，見 assignAiPersonalities）：balanced 最多。 */
    personalityWeights: {
      conservative: 0.18, aggressive: 0.18, youthFirst: 0.18, veteranFirst: 0.18, balanced: 0.28,
    } as Record<string, number>,
    behavior: {
      /** 交易估價定位／個性額外偏好（加在 valuation.preferenceMultiplier 的 adj 上，
       * 合計夾 ±preferenceExtraCap；既有定位偏好不動，此為階段 9 的小幅增量）。 */
      preferenceExtraCap: 0.06,
      contenderWinNowBonus: 0.03, // 爭冠：Overall ≥ contenderWinNowMinOverall 即戰力加成
      contenderWinNowMinOverall: 80,
      contenderYoungPenalty: -0.02, // 爭冠：年輕球員折價（願意拿年輕人換即戰力）
      contenderYoungMaxAge: 23,
      rebuildingYoungBonus: 0.03, // 重建：年輕球員加成
      rebuildingYoungMaxAge: 25,
      rebuildingVeteranPenalty: -0.04, // 重建：老將折價（願意賣老將）
      rebuildingVeteranMinAge: 31,
      personalityAggressiveStarBonus: 0.02, // 激進：Overall ≥85
      personalityConservativeStarPenalty: -0.02, // 保守：Overall ≥90
      personalityConservativeYoungBonus: 0.02, // 保守：年齡 ≤25
      personalityYouthBonus: 0.03, // 偏好年輕：年齡 ≤25
      personalityYouthVeteranPenalty: -0.03, // 偏好年輕：年齡 ≥32
      personalityVeteranBonus: 0.03, // 偏好老將：年齡 ≥30
      personalityVeteranYoungPenalty: -0.02, // 偏好老將：年齡 ≤23
      /** 選秀權估價額外乘數（乘在 valuation.pickValueBySlot 既有定位／個性乘數上，
       * 合計夾 [pickMultMin, pickMultMax]）：爭冠折價（願意送籤）、重建溢價（想收籤）。 */
      pickPhaseMult: { contender: 0.97, competitive: 1.0, rebuilding: 1.04 } as Record<string, number>,
      pickPersonalityMult: {
        conservative: 1.03, aggressive: 0.98, youthFirst: 1.02, veteranFirst: 0.98, balanced: 1.0,
      } as Record<string, number>,
      pickMultMin: 0.9,
      pickMultMax: 1.12,
      /** 交易接受門檻個性修正（百分點，只加不減——反作弊盈餘門檻不得放寬；
       * 激進隊的差異表現在交易頻率，不是門檻）。 */
      thresholdBonusByPersonality: {
        conservative: 0.02, aggressive: 0, youthFirst: 0, veteranFirst: 0, balanced: 0,
      } as Record<string, number>,
      /** AI 對 AI 交易執行機率乘數（runAiTrades，取交易雙方平均、夾 [0.3, 2]）。 */
      tradeFrequencyMultByPersonality: {
        conservative: 0.6, aggressive: 1.5, youthFirst: 0.9, veteranFirst: 0.9, balanced: 1.0,
      } as Record<string, number>,
      /** 自由球員出價積極度：首年出價目標＝要價×offerAskingMult（有空間時；
       * 仍受下方期望薪資上限與頂薪、可用空間夾取）。爭冠願意小幅溢價搶人，
       * 重建不溢價（清空間優先）；底線溢價路徑（守最低薪資線）不受此乘數影響。 */
      offerAskingMultByPhase: { contender: 1.01, competitive: 1.02, rebuilding: 0.96 } as Record<string, number>, // 階段 10：競爭 1.02→1.04、重建 0.93→0.98；階段 10b：爭冠 1.04→1.01、競爭 1.04→1.02、重建 0.98→0.96（前期競爭隊 14–15 隊、約 9 隊超稅，出價溢價推高薪資中位）
      offerAskingMultByPersonality: {
        conservative: 0.98, aggressive: 1.03, youthFirst: 1.0, veteranFirst: 1.0, balanced: 1.0,
      } as Record<string, number>,
      /** 出價上限（防爛合約）：首年不得超過期望薪資×maxOfferVsExpected
       * （底線溢價 1 年約除外，見 offseason 說明；Bird 續約按要價、要價本身
       * 已由 extensionDemand 夾在頂薪內）。個性再微調 ±personalityOfferCapAdj。 */
      maxOfferVsExpectedByPhase: { contender: 1.11, competitive: 1.07, rebuilding: 1.02 } as Record<string, number>, // 階段 10：競爭 1.10→1.12、重建 0.99→1.05；階段 10b：爭冠 1.15→1.11、競爭 1.12→1.07、重建 1.05→1.02
      personalityOfferCapAdj: {
        conservative: -0.02, aggressive: 0.02, youthFirst: 0, veteranFirst: 0, balanced: 0,
      } as Record<string, number>,
      /** 合約年限上限依定位／年齡（修正回合收緊，見 offerYearsFor）。 */
      rebuildingVeteranAge: 29,
      rebuildingVeteranMaxYears: 1,
      competitiveVeteranMaxYears: 2,
      /** 修正回合：重建隊中生代（≥27 歲）長約上限 2 年、爭冠隊老將（≥32 歲）
       * 上限 3 年、競爭隊 30 歲以上上限 2 年——重建清長期大合約、累積彈性。 */
      rebuildingMidAge: 27,
      rebuildingMidMaxYears: 2,
      contenderVeteranAge: 32,
      contenderVeteranMaxYears: 3,
      competitiveMidAge: 30,
      /** 超稅隊續約門檻（Overall）：爭冠隊願意進稅留中段核心，
       * 重建隊門檻最高（清薪資）。修正回合調參：83/85/85→81/83/87，
       * 且爭冠／競爭 85+ 核心不受此門檻擋下（核心保留優先，見設計文件 §10）。
       * 階段 9 首版紀錄：定位門檻 10／稅線 83 時超稅均 11.1 隊但後期掉到
       * 2 隊（薪資佔帽比下滑，見 §10.1 診斷）。 */
      taxRenewalMinOverallByPhase: { contender: 84, competitive: 85, rebuilding: 87 } as Record<string, number>, // 階段 10：81/83/87→80/81/85；階段 10b：80/81/85→84/85/87（第一輪 83/84/86 實測不足，再上調）（超稅隊前期 16–22 隊、後段 5–7 隊，此門檻天然前期加權：超稅隊不再以 Bird 留 80–83 中段，薪資轉移至有空間隊／中產上限）
      /** 休賽期出價目標排序的位置缺口加權（Overall 點數）：該位置前二平均
       * Overall 查表（與 valuation.needByTop2Avg 同區間精神，幅度較小）。
       * 只改「先對誰出價」的順序，不改出價金額。 */
      positionNeedBonusByTop2Avg: [
        { maxAvg: 0, bonus: 4 },
        { maxAvg: 69, bonus: 3 },
        { maxAvg: 73, bonus: 2 },
        { maxAvg: 77, bonus: 1 },
        { maxAvg: 81, bonus: 0 },
        { maxAvg: 84, bonus: -0.5 },
        { maxAvg: 99, bonus: -1 },
      ],
      /** 出價排序的年齡偏好（Overall 點數，夾 ±agePreferenceCap）。 */
      offerAgePreferenceCap: 1.5,
      /** 重建隊輪替分鐘（只影響 AI 隊）：年齡 ≤ youngAge 者目標分鐘 +youngMinutesBonus，
       * 年齡 ≥ veteranAge 者 −veteranMinutesPenalty，總和維持 240（見 aiBehavior）。 */
      rebuildingRotation: { youngAge: 23, youngMinutesBonus: 4, veteranAge: 32, veteranMinutesPenalty: 4, maxMinutes: 40 },
      /** 核心提前續約（合約最後一季、賽季中每月檢查，見 offseason.aiExtendCorePlayers）：
       * Overall ≥ coreExtensionMinOverall 且為隊內前 coreExtensionTopN 人者優先續約；
       * 重建隊只續年齡 < rebuildingCoreExtensionMaxAge 者（老核心留待市場／交易）。 */
      coreExtensionMinOverall: 85,
      coreExtensionTopN: 3,
      rebuildingCoreExtensionMaxAge: 30,
      /** 核心保留（修正回合，見 offseason.aiExtendCorePlayers／tradeFlow 賣出）：
       * 爭冠／競爭隊到期核心優先提前續約（門檻依定位放寬至隊內前 3 人），
       * 例外：年齡衰退風險高（≥coreDeclineAge 且 Overall < coreDeclineMinOverall）、
       * 要價遠超市場價值（askingAvg > 期望薪資×coreMaxAskingVsExpected）、
       * 球員士氣過低不願留（morale < coreMinMorale）。重建隊老核心不續約，
       * 改在到期前主動交易換年輕球員／選秀權（走既有 AI 交易門檻）。
       * 續約失敗可重試（間隔 coreExtensionRetryDays 天、每季最多次數上限）。 */
      coreExtensionMinOverallByPhase: { contender: 83, competitive: 84, rebuilding: 85 } as Record<string, number>,
      coreDeclineAge: 34,
      coreDeclineMinOverall: 88,
      coreMaxAskingVsExpected: 1.18,
      coreMinMorale: 30,
      coreExtensionMaxAttemptsPerSeason: 3,
      coreExtensionRetryDays: 28,
      /** 重建賣出到期核心：Overall ≥ sellCoreMinOverall、合約最後一季、
       * 年齡 ≥ sellCoreMinAge（或續約被拒／跳過者）列入賣出清單；
       * 每位核心每季最多評估 sellCoreMaxEvaluations 組包裹。 */
      sellCoreMinOverall: 81, // 階段 10：83→81（後段賣出歸零，候選太窄）
      sellCoreMinAge: 27, // 階段 10：28→27
      sellCoreMaxEvaluations: 60, // 階段 10：30→60
      /** 核心自由離隊（階段 10，見 offseason.processExpiringContracts）：
       * 季末 85+ 核心舊版一律嘗試續約且按要價必成，校準口徑離隊 0%
       * 太保險。改為依理由擲骰放走：基礎機率＋重建隊老核心（時間線
       * 不合）＋高齡衰退＋超稅隊老核心（薪資）＋士氣低／要求交易
       * （球員想離開），合計夾上限；放走逐人寫入 coreExtensionLog
       * （action='letGo'）與到期處理明細，校準表逐人列原因。
       * 目標核心自由離隊 10–20%，不回到階段 9 前約 50%。 */
      coreLetGo: {
        base: 0.04, // 接手查核：0.02 使離隊僅 5.9%，上調
        rebuildingAge31: 0.18, // 接手查核：0.14→0.18
        rebuildingAge34: 0.15,
        age35: 0.12,
        overTaxAge32: 0.16, // 階段 10b：0.10→0.16（超稅老核心放走機率，前期超稅隊多）
        lowMorale: 0.08, // 士氣 < lowMoraleThreshold
        lowMoraleThreshold: 50,
        tradeDemand: 0.20,
        max: 0.55,
      },
    },
    /** AI 主動向玩家提案頻率（階段 9 收斂至此；tradeAi 既有鍵保留相容）：
     * 全聯盟每季最多 maxPerSeason 次、兩次間隔至少 minIntervalDays 天、
     * 同一隊每季最多 maxPerTeamPerSeason 次。提案仍須過玩家面 12% 盈餘門檻
     * 與中立價值公平上限，頻率放寬不放寬價值門檻。 */
    proposal: {
      maxPerSeason: 4,
      minIntervalDays: 21,
      maxPerTeamPerSeason: 2,
    },
    /** 名單結構：每隊至少要有控衛（PG）與長人（C）覆蓋（主位置或副位置皆算）；
     * 補滿流程優先補缺口位置，校準量測違規次數應為 0。 */
    rosterStructure: {
      requiredPositions: ['PG', 'C'] as const,
    },
  },
  // ---- 事件通知（階段 9，見 src/lib/events.ts）----
  events: {
    /** 資訊事件重要門檻：他隊交易／簽約涉入球員 Overall ≥ 此值或首年年薪 ≥ 此值才列入。 */
    importantOverall: 80,
    importantSalaryUsd: 20_000_000,
    /** 重大傷病資訊事件：只列重傷（major）。 */
    majorInjuryOnly: true,
    /** 事件保留上限（存檔大小控制）：資訊事件只留最近 maxInfoEvents 筆、
     * 已解決決策事件只留最近 maxResolvedDecisionEvents 筆（待處理者永不截斷）。 */
    maxInfoEvents: 300,
    maxResolvedDecisionEvents: 100,
    /** 合約即將到期決策事件：玩家隊 Overall ≥ 此值且合約剩 1 年者，在賽季中
     * 檢查點（每月）產生一次（每季每人至多一筆，見 events.refreshDecisionEvents）。 */
    expiringDecisionMinOverall: 78,
    /** 要求更多上場時間偵測：主力（Overall ≥ 此值）目標分鐘與實際輪替分鐘
     * 差距 ≥ minutesGap 且持續檢查點累計 ≥ consecutiveChecks 次才產生事件。 */
    minutesDemandMinOverall: 78,
    minutesDemandGap: 10,
    minutesDemandConsecutiveChecks: 2,
    /** 上場時間檢查間隔：決策事件改為每日刷新後，連續檢查以至少間隔
     * 本天數計一次（維持原「連續兩個每月檢查點」的時間尺度）。 */
    minutesDemandCheckIntervalDays: 28,
    /** 首頁儀表板最近重要事件筆數。 */
    dashboardRecentCount: 8,
  },
  // ---- 引導式王朝／休賽期（階段 9B，見 src/lib/guided.ts）----
  guided: {
    /** 自由市場日期：7/1 開市談判，7/6 起才能正式簽約（moratorium 天數，
     * dayIndex 0＝7/1，dayIndex >= 本值＝7/6 起可簽）。 */
    faMoratoriumDays: 5,
    /** 自由市場總天數（含 moratorium 5 天；階段 9B 修正回合由 30 改 35，
     * 使可簽約天數＝30 天，與原 runFreeAgency 路徑一致。舊值使簽約期只剩
     * 24 天，後段市場未成交球員與未花空間累積，薪資總額逐年下滑）。 */
    faMarketDays: 35,
    /** 玩家撤回自由球員出價後的冷卻天數（階段 10 反作弊）：冷卻內不得
     * 對同一球員重新出價，防反覆撤回／提高刷球員好感；球員好感本就不
     * 累積（scoreOffer 只看當下報價），冷卻使試探成本明確。 */
    faWithdrawCooldownDays: 2,
    /** 職員挖角：每休賽期別隊挖角玩家職員的機率（確定性種子抽，結果進存檔）。 */
    staffPoachChance: 0.55,
    /** 挖角出價年薪＝現年薪 ×（1＋本值）；玩家加薪留人須至少匹配此年薪。 */
    staffPoachRaisePct: 0.15,
    /** 放人補償：挖角隊支付現年薪 × 本值的現金補償（入帳紀錄，不計薪資帽）。 */
    staffPoachCompensationPct: 0.25,
    /** 職員續約年限上限（年）與單次加薪上限比例。 */
    staffExtensionMaxYears: 4,
    staffExtensionMaxRaisePct: 0.5,
    /** 選秀日 AI 主動向玩家提出順位交易的機率與每屆上限（防洗版）。
     * 階段 9B 修正回合：0.6→0.9（舊形狀恆被 validateTrade 擋下為 0 次；
     * 新形狀合法後仍多數屆無提案，玩家當屆無順位時另有未來籤形狀）。 */
    draftTradeOfferChance: 0.9,
    draftTradeOfferMax: 2,
    /** 季前賽：每隊 4–5 場；傷病率乘數（相對例行賽，不改例行賽平衡）、
     * 化學反應小幅上升（點）、主力預設分鐘上限。 */
    preseasonInjuryRateMultiplier: 0.2,
    preseasonChemistryGain: 1.5,
    preseasonStarMinutesCapDefault: 24,
    preseasonStarOverall: 82,
    /** 訓練營化學反應小幅上升（點，auto 與手動完成皆同）。 */
    trainingCampChemistryGain: 1,
    /** 談判（續約／提前續約／自由球員共用，見 guidedNegotiation.ts）。 */
    negotiation: {
      /** 每個 session 最多出價次數（還價一次另計，見設計文件）。 */
      maxRounds: 3,
      /** 殺價幅度選項（相對要價）。 */
      discountSteps: [0, 0.05, 0.1, 0.2],
      /** 出價＝要價（殺價 0%）時的同意機率。 */
      baseAcceptAtAsk: 0.92,
      /** 殺價每多 1（100%）同意機率下降幅度（線性）。 */
      slopePerDiscount: 3.2,
      minAccept: 0.03,
      maxAccept: 0.97,
      /** 條款對有效要價的影響：球員選項降價、球隊選項加價、NTC 降價。 */
      playerOptionDiscount: 0.03,
      teamOptionPremium: 0.04,
      noTradeDiscount: 0.02,
      /** 年限每比期望多 1 年，有效要價下降比例（安全感）；少 1 年則上升。 */
      yearsPreferencePerYear: 0.01,
      /** 財務長等級 → 同意機率估計誤差（百分點 ±pp）。
       * 階段 10 校準修正：舊值 B5／A3／A+2 小於 1000 次抽樣的統計噪聲
       * （p≈0.6 時標準差約 1.55pp），A+ 實測實際率偏離估計 3.0pp 超出
       * 顯示 ±2pp——誤差標示不誠實。調為 B6／A4.5／A+3.5（約 2.3 個
       * 標準差），等級排序不變；探針見 scripts/phase10-anti-cheat.ts。 */
      cfoEstimateErrorPpByGrade: { F: 12, D: 10, C: 8, B: 6, A: 4.5, 'A+': 3.5 } as Record<string, number>,
      /** 談崩冷卻天數（與 BALANCE.salary.negotiationCooldownDays 同口徑）。 */
      cooldownDays: 7,
    },
  },
} as const;
export const TEAMS_META: Array<{ id: string; name: string; nameZh: string; abbreviation: string; conference: 'East' | 'West'; division: string; city: string }> = [
  { id: 'ATL', name: 'Atlanta Hawks', nameZh: '亞特蘭大老鷹', abbreviation: 'ATL', conference: 'East', division: 'Southeast', city: 'Atlanta' },
  { id: 'BOS', name: 'Boston Celtics', nameZh: '波士頓塞爾提克', abbreviation: 'BOS', conference: 'East', division: 'Atlantic', city: 'Boston' },
  { id: 'BKN', name: 'Brooklyn Nets', nameZh: '布魯克林籃網', abbreviation: 'BKN', conference: 'East', division: 'Atlantic', city: 'Brooklyn' },
  { id: 'CHA', name: 'Charlotte Hornets', nameZh: '夏洛特黃蜂', abbreviation: 'CHA', conference: 'East', division: 'Southeast', city: 'Charlotte' },
  { id: 'CHI', name: 'Chicago Bulls', nameZh: '芝加哥公牛', abbreviation: 'CHI', conference: 'East', division: 'Central', city: 'Chicago' },
  { id: 'CLE', name: 'Cleveland Cavaliers', nameZh: '克里夫蘭騎士', abbreviation: 'CLE', conference: 'East', division: 'Central', city: 'Cleveland' },
  { id: 'DET', name: 'Detroit Pistons', nameZh: '底特律活塞', abbreviation: 'DET', conference: 'East', division: 'Central', city: 'Detroit' },
  { id: 'IND', name: 'Indiana Pacers', nameZh: '印第安納溜馬', abbreviation: 'IND', conference: 'East', division: 'Central', city: 'Indiana' },
  { id: 'MIA', name: 'Miami Heat', nameZh: '邁阿密熱火', abbreviation: 'MIA', conference: 'East', division: 'Southeast', city: 'Miami' },
  { id: 'MIL', name: 'Milwaukee Bucks', nameZh: '密爾瓦基公鹿', abbreviation: 'MIL', conference: 'East', division: 'Central', city: 'Milwaukee' },
  { id: 'NYK', name: 'New York Knicks', nameZh: '紐約尼克', abbreviation: 'NYK', conference: 'East', division: 'Atlantic', city: 'New York' },
  { id: 'ORL', name: 'Orlando Magic', nameZh: '奧蘭多魔術', abbreviation: 'ORL', conference: 'East', division: 'Southeast', city: 'Orlando' },
  { id: 'PHI', name: 'Philadelphia 76ers', nameZh: '費城 76 人', abbreviation: 'PHI', conference: 'East', division: 'Atlantic', city: 'Philadelphia' },
  { id: 'TOR', name: 'Toronto Raptors', nameZh: '多倫多暴龍', abbreviation: 'TOR', conference: 'East', division: 'Atlantic', city: 'Toronto' },
  { id: 'WAS', name: 'Washington Wizards', nameZh: '華盛頓巫師', abbreviation: 'WAS', conference: 'East', division: 'Southeast', city: 'Washington' },
  { id: 'DAL', name: 'Dallas Mavericks', nameZh: '達拉斯獨行俠', abbreviation: 'DAL', conference: 'West', division: 'Southwest', city: 'Dallas' },
  { id: 'DEN', name: 'Denver Nuggets', nameZh: '丹佛金塊', abbreviation: 'DEN', conference: 'West', division: 'Northwest', city: 'Denver' },
  { id: 'GSW', name: 'Golden State Warriors', nameZh: '金州勇士', abbreviation: 'GSW', conference: 'West', division: 'Pacific', city: 'San Francisco' },
  { id: 'HOU', name: 'Houston Rockets', nameZh: '休士頓火箭', abbreviation: 'HOU', conference: 'West', division: 'Southwest', city: 'Houston' },
  { id: 'LAC', name: 'LA Clippers', nameZh: '洛杉磯快艇', abbreviation: 'LAC', conference: 'West', division: 'Pacific', city: 'Los Angeles' },
  { id: 'LAL', name: 'Los Angeles Lakers', nameZh: '洛杉磯湖人', abbreviation: 'LAL', conference: 'West', division: 'Pacific', city: 'Los Angeles' },
  { id: 'MEM', name: 'Memphis Grizzlies', nameZh: '曼菲斯灰熊', abbreviation: 'MEM', conference: 'West', division: 'Southwest', city: 'Memphis' },
  { id: 'MIN', name: 'Minnesota Timberwolves', nameZh: '明尼蘇達灰狼', abbreviation: 'MIN', conference: 'West', division: 'Northwest', city: 'Minnesota' },
  { id: 'NOP', name: 'New Orleans Pelicans', nameZh: '紐奧良鵜鶘', abbreviation: 'NOP', conference: 'West', division: 'Southwest', city: 'New Orleans' },
  { id: 'OKC', name: 'Oklahoma City Thunder', nameZh: '奧克拉荷馬雷霆', abbreviation: 'OKC', conference: 'West', division: 'Northwest', city: 'Oklahoma City' },
  { id: 'PHX', name: 'Phoenix Suns', nameZh: '鳳凰城太陽', abbreviation: 'PHX', conference: 'West', division: 'Pacific', city: 'Phoenix' },
  { id: 'POR', name: 'Portland Trail Blazers', nameZh: '波特蘭拓荒者', abbreviation: 'POR', conference: 'West', division: 'Northwest', city: 'Portland' },
  { id: 'SAC', name: 'Sacramento Kings', nameZh: '沙加緬度國王', abbreviation: 'SAC', conference: 'West', division: 'Pacific', city: 'Sacramento' },
  { id: 'SAS', name: 'San Antonio Spurs', nameZh: '聖安東尼奧馬刺', abbreviation: 'SAS', conference: 'West', division: 'Southwest', city: 'San Antonio' },
  { id: 'UTA', name: 'Utah Jazz', nameZh: '猶他爵士', abbreviation: 'UTA', conference: 'West', division: 'Northwest', city: 'Utah' },
];

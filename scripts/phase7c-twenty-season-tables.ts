/**
 * 階段 7 第二輪修正（7c）：由 20 季連跑結果 JSON 產生統計表（Markdown）
 * 跑法：cd ~/workspace/basketball-sim && node scripts/phase7c-twenty-season-tables.ts [結果 JSON] [輸出 .md]
 * 預設輸入 scripts/phase7c-twenty-season-results.json，預設輸出 scripts/phase7c-twenty-season-tables.md。
 * 表格（任務書第六節全部內容）：
 * - 表一：季後賽系列賽勝率與奪冠分布（對照階段 3）
 * - 表二：傷病（人次、缺席、重傷、永久下降、缺席 10+ 場占比）
 * - 表三：成長（年齡層平均變化、聯盟 OVR 前 10 名逐季、20 年後能力分布 vs 初始）
 * - 表四：新秀 5 年後 OVR 與順位關係（bust／steal 定義、比例、典型例子）
 * - 表五：退休（每季人數與平均年齡）
 * - 表六：訓練強度三檔對照（高／正常／輕：成長與受傷率）
 * - 表七：經濟（逐季超稅、補發、薪資中位數、明星留人、違規）
 * - 表八：存檔大小（須 < 6 MB）與選秀摘要
 * renderPhase7Tables 為純函式（供測試引用）；直接執行本檔時才讀檔寫檔。
 */
import { readFileSync, writeFileSync } from 'node:fs';

type AnyRow = Record<string, unknown>;
interface TenSeasonResults {
  generatedAt: string;
  seasons: AnyRow[];
  aggregate: Record<string, unknown>;
}

function m1(n: unknown): string {
  if (typeof n !== 'number') return String(n ?? '');
  return String(Math.round(n * 10) / 10);
}

function moneyM(n: unknown): string {
  if (typeof n !== 'number') return String(n ?? '');
  return `$${(n / 1e6).toFixed(1)}M`;
}

export function renderPhase7cTables(data: TenSeasonResults): string {
  const agg = data.aggregate as Record<string, any>;
  const rows = data.seasons as AnyRow[];
  const lines: string[] = [];
  lines.push('# 階段 7 第二輪修正（7c）二十季連跑統計表');
  lines.push('');
  lines.push(`產生時間：${data.generatedAt}；種子 1–20；20 季（2026–2045）。`);
  lines.push('');

  // ---- 表一：季後賽 ----
  const series = agg.series20Seasons as any;
  lines.push('## 表一：季後賽系列賽勝率與奪冠分布（對照階段 3）');
  lines.push('');
  lines.push('階段 3 對照：20 季驗收首輪 1v8 67.5%、2v7 75%、奪冠 1 種子 7 次；repeat-200：1v8 82.0%、2v7 74.8%。');
  lines.push('');
  lines.push('| 首輪對戰 | 場數 | 較高種子勝率 |');
  lines.push('|---|---|---|');
  for (const r of series.firstRoundWinRateByMatchup as Array<{ matchup: string; n: number; highSeedWinRatePct: number }>) {
    lines.push(`| ${r.matchup} | ${r.n} | ${r.highSeedWinRatePct}% |`);
  }
  lines.push('');
  lines.push('| 全部輪次對戰 | 場數 | 較高種子勝率 |');
  lines.push('|---|---|---|');
  for (const r of series.allRoundsWinRateByMatchup as Array<{ matchup: string; n: number; highSeedWinRatePct: number }>) {
    lines.push(`| ${r.matchup} | ${r.n} | ${r.highSeedWinRatePct}% |`);
  }
  lines.push('');
  lines.push('| 賽季 | 冠軍 | 冠軍種子 |');
  lines.push('|---|---|---|');
  for (const c of series.champions as Array<{ season: number; champion: string; championSeed: number }>) {
    lines.push(`| ${c.season} | ${c.champion} | ${c.championSeed} |`);
  }
  lines.push('');
  lines.push(`奪冠種子分布：${Object.entries(series.championSeeds as Record<string, number>).map(([s, n]) => `${s} 種子 ${n} 次`).join('、') || '無'}。`);
  lines.push('');

  // ---- 表二：傷病 ----
  const inj = agg.injuries20Seasons as any;
  lines.push('## 表二：傷病');
  lines.push('');
  lines.push('現實 NBA 對照：每隊每季約 5–8 人次受傷、重傷約 1–2 人／隊、缺席 10+ 場約 15–20% 球員。注意：現實的缺席 10+ 場含輪休，本模型只計傷病，兩者差距須註明。');
  lines.push('');
  lines.push('註：本表平均缺席場數只計已結案者（與 phase7-injury-probe 同口徑；探針單季 4.4–5.0 場）。階段 7 收尾修正（2026-12-09）：傷病史回饋上限 2.0→1.4、每傷 0.12→0.06、每重傷 0.25→0.12、年齡 33–34／35+ 因子 1.3／1.5→1.2／1.35、生成球員耐久下限 65（診斷探針見 scripts/phase7-injury-diagnosis-results.json：20 季後傷病史均值 3.8 次、24.7% 球員頂到舊上限 2.0、新鮮選秀班耐久均值僅 58.1）。');
  lines.push('');
  {
    const per = inj.perSeason as Array<Record<string, any>>;
    const first = per[0]!;
    const last = per[per.length - 1]!;
    lines.push(`每隊人次由 ${first.season} 年 ${first.incidentsPerTeam} 升至 ${last.season} 年 ${last.incidentsPerTeam}、缺席 10+ 場由 ${first.playersMissed10PlusPct}% 升至 ${last.playersMissed10PlusPct}%；20 季平均 ${inj.incidentsPerTeamPerSeason} 人次／隊、缺席 10+ 場 ${inj.playersMissed10PlusPctAvg}%（目標 5–8 人次／隊、15–20%）。`);
    lines.push('');
  }
  lines.push('');
  lines.push(`20 季總計：受傷 ${inj.totalIncidents} 人次（每隊每季 ${inj.incidentsPerTeamPerSeason} 人次）、重傷 ${inj.totalMajor} 人次（每隊每季 ${inj.majorPerTeamPerSeason} 人）、平均每起缺席 ${inj.avgGamesMissedPerIncident} 場、永久下降 ${inj.permanentDeclinePlayers} 人、缺席 10+ 場球員平均 ${inj.playersMissed10PlusPctAvg}%。`);
  lines.push('');
  lines.push('| 賽季 | 受傷人次 | 每隊人次 | 重傷人次 | 每隊重傷 | 平均缺席場數 | 永久下降人數 | 缺席 10+ 場球員 |');
  lines.push('|---|---|---|---|---|---|---|---|');
  for (const r of inj.perSeason as Array<Record<string, any>>) {
    lines.push(`| ${r.season} | ${r.incidents} | ${r.incidentsPerTeam} | ${r.majorIncidents} | ${r.majorPerTeam} | ${r.avgGamesMissedPerIncident} | ${r.permanentDeclinePlayers} | ${r.playersMissed10Plus} 人（${r.playersMissed10PlusPct}%） |`);
  }
  lines.push('');

  // ---- 表三：成長 ----
  const growth = agg.growth20Seasons as any;
  lines.push('## 表三：成長');
  lines.push('');
  lines.push('| 年齡層 | 人數 | 20 季平均單季 Overall 變化 |');
  lines.push('|---|---|---|');
  for (const b of growth.byAge as Array<{ band: string; n: number; avgDelta: number }>) {
    lines.push(`| ${b.band} 歲 | ${b.n} | ${b.avgDelta > 0 ? '+' : ''}${b.avgDelta} |`);
  }
  lines.push('');
  lines.push('### 聯盟 OVR 前 10 名（逐季，開季）');
  lines.push('');
  for (const row of growth.top10PerSeason as Array<{ season: number; top10: Array<{ name: string; overall: number; age: number; teamId: string | null }> }>) {
    lines.push(`**${row.season} 季**：${row.top10.map((p) => `${p.name} ${p.overall}（${p.age} 歲、${p.teamId ?? 'FA'}）`).join('、')}`);
    lines.push('');
  }
  lines.push('### 20 年後聯盟整體能力分布 vs 初始');
  lines.push('');
  const init = growth.initialOverallDist as any;
  const fin = growth.finalOverallDist as any;
  lines.push(`| 指標 | 初始（2026 開季） | 20 年後（${fin.season} 開季） |`);
  lines.push('|---|---|---|');
  lines.push(`| 均值 | ${init.mean} | ${fin.mean} |`);
  lines.push(`| 中位數 | ${init.median} | ${fin.median} |`);
  lines.push(`| p25 | ${init.p25} | ${fin.p25} |`);
  lines.push(`| p75 | ${init.p75} | ${fin.p75} |`);
  lines.push(`| 85+ 人數 | ${init.bands['85+'] ?? 0} | ${fin.bands['85+'] ?? 0} |`);
  lines.push(`| 80–84 人數 | ${init.bands['80-84'] ?? 0} | ${fin.bands['80-84'] ?? 0} |`);
  lines.push(`| 75–79 人數 | ${init.bands['75-79'] ?? 0} | ${fin.bands['75-79'] ?? 0} |`);
  lines.push(`| 70–74 人數 | ${init.bands['70-74'] ?? 0} | ${fin.bands['70-74'] ?? 0} |`);
  lines.push(`| <70 人數 | ${init.bands['<70'] ?? 0} | ${fin.bands['<70'] ?? 0} |`);
  lines.push('');
  lines.push(`20 年後前 10 名：${(growth.finalTop10 as Array<{ name: string; overall: number; age: number; teamId: string | null }>).map((p) => `${p.name} ${p.overall}（${p.age} 歲、${p.teamId ?? 'FA'}）`).join('、')}`);
  lines.push('');
  lines.push('### 逐季聯盟平均 OVR、85+ 與 90+ 人數（開季）');
  lines.push('');
  lines.push('| 賽季 | 平均 OVR | 85+ 人數 | 90+ 人數 |');
  lines.push('|---|---|---|---|');
  for (const r of agg.rosteredMeanPerSeason as Array<{ season: number; mean: number; n85Plus: number; n90Plus: number }>) {
    lines.push(`| ${r.season} | ${r.mean} | ${r.n85Plus} | ${r.n90Plus} |`);
  }
  lines.push('');
  lines.push(`註：初始分布為 2026 開季全部 ${Object.values(init.bands as Record<string, number>).reduce((a: number, b: number) => a + b, 0)} 名有隊球員；20 年後分布為 ${fin.season} 開季名單內 ${fin.n} 人。均值由 ${init.mean} 變為 ${fin.mean}（差 ${(Math.round((fin.mean - init.mean) * 10) / 10 > 0 ? '+' : '')}${Math.round((fin.mean - init.mean) * 10) / 10}，目標：20 季後與開局相差 1 以內）；85+ 由 ${init.bands['85+'] ?? 0} 變為 ${fin.bands['85+'] ?? 0} 人（目標：每季約 40–60 人）。`);
  lines.push('');

  // ---- 表四：新秀 ----
  const rk = agg.rookies5y as any;
  lines.push('## 表四：新秀 5 年後 OVR 與選秀順位');
  lines.push('');
  lines.push(`定義：bust＝${rk.definitions.bust}；steal＝${rk.definitions.steal}。樣本：${rk.n} 人（${(rk.classes as number[]).join('、')} 屆，5 年後量測）。`);
  lines.push('');
  lines.push(`前 5 順位 bust：${rk.bustNTop5}/${rk.top5N}（${rk.bustRateTop5Pct}%）；15 順位以後 steal：${rk.stealN15Plus}/${rk.pick15PlusN}（${rk.stealRate15PlusPct}%）；落選 steal：${rk.undraftedStealN}/${rk.undraftedN}。`);
  lines.push('');
  lines.push('| 順位帶 | 人數 | 選秀時均 OVR | 5 年後均 OVR |');
  lines.push('|---|---|---|---|');
  for (const b of rk.byBand as Array<{ band: string; n: number; meanOverall5y: number; meanOverallAtDraft: number }>) {
    lines.push(`| ${b.band} | ${b.n} | ${b.meanOverallAtDraft} | ${b.meanOverall5y} |`);
  }
  lines.push('');
  if ((rk.bustExamples as Array<any>).length > 0) {
    lines.push(`典型 bust：${(rk.bustExamples as Array<{ name: string; draftYear: number; pick: number; overallAtDraft: number; overall5y: number }>).map((e) => `${e.name}（${e.draftYear} 年第 ${e.pick} 順位，選秀時 ${e.overallAtDraft} → 5 年後 ${e.overall5y}）`).join('、')}。`);
    lines.push('');
  }
  if ((rk.stealExamples as Array<any>).length > 0) {
    lines.push(`典型 steal：${(rk.stealExamples as Array<{ name: string; draftYear: number; pick: number | null; overallAtDraft: number; overall5y: number }>).map((e) => `${e.name}（${e.draftYear} 年第 ${e.pick === null ? '落選' : e.pick + ' 順位'}，選秀時 ${e.overallAtDraft} → 5 年後 ${e.overall5y}）`).join('、')}。`);
    lines.push('');
  }

  // ---- 表五：退休 ----
  const ret = agg.retirements20Seasons as any;
  lines.push('## 表五：退休');
  lines.push('');
  lines.push(`20 季總計退休 ${ret.total} 人，平均年齡 ${ret.avgAge} 歲。`);
  lines.push('');
  lines.push('| 賽季 | 退休人數 | 平均年齡 | 平均 Overall | 聯盟球員總數 |');
  lines.push('|---|---|---|---|---|');
  for (const r of ret.perSeason as Array<{ season: number; n: number; avgAge: number; avgOverall: number; totalPlayers: number }>) {
    lines.push(`| ${r.season} | ${r.n} | ${r.avgAge} | ${r.avgOverall} | ${r.totalPlayers} |`);
  }
  lines.push('');
  lines.push(`20 季退休原因合計：${Object.entries(ret.byReason20Seasons as Record<string, number>).map(([k, v]) => `${k} ${v} 人`).join('、')}。`);
  lines.push('');
  lines.push('### 每季最年輕的 5 位退休者');
  lines.push('');
  for (const r of ret.perSeason as Array<{ season: number; youngest5: Array<{ name: string; age: number; overall: number; reason: string }> }>) {
    lines.push(`**${r.season} 季**：${(r.youngest5 as Array<{ name: string; age: number; overall: number; reason: string }>).map((y) => `${y.name} ${y.age} 歲、OVR ${y.overall}（${y.reason}）`).join('、') || '無'}`);
    lines.push('');
  }

  // ---- 表六：訓練強度 ----
  lines.push('## 表六：訓練強度三檔對照');
  lines.push('');
  const tp = agg.trainingProbe as any;
  if (tp) {
    const g = tp.growthAvgDeltaPerSeason as Record<string, { avgDelta: number }>;
    const mc = tp.injuryMonteCarlo82Games as Record<string, { incidentsPerPlayerSeason: number; majorIncidents: number; estGamesMissedPerPlayerSeason: number }>;
    lines.push(`樣本：${tp.cohort}。成長係數 ${JSON.stringify(tp.config.growthFactor)}、受傷係數 ${JSON.stringify(tp.config.injuryFactor)}。`);
    lines.push('');
    lines.push('| 強度 | 單季平均成長（Overall） | 每人每季受傷人次 | 重傷人次（200 人） | 預計缺席場數／人／季 |');
    lines.push('|---|---|---|---|---|');
    for (const k of ['light', 'normal', 'high'] as const) {
      const label = k === 'light' ? '輕' : k === 'normal' ? '正常' : '高';
      lines.push(`| ${label} | +${g[k]!.avgDelta} | ${mc[k]!.incidentsPerPlayerSeason} | ${mc[k]!.majorIncidents} | ${mc[k]!.estGamesMissedPerPlayerSeason} |`);
    }
    lines.push('');
    lines.push(tp.verdict as string);
  } else {
    lines.push('訓練探針結果檔 scripts/phase7-training-probe-results.json 不存在，請先跑 node scripts/phase7-training-probe.ts。');
  }
  lines.push('');

  // ---- 表七：經濟 ----
  lines.push('## 表七：經濟');
  lines.push('');
  lines.push(`20 季平均超稅 ${agg.avgOverTaxTeams} 隊；補發 ${agg.shortfallDistributedTeams20Seasons} 隊次、${moneyM(agg.shortfallDistributedTotalUsd)}；明星留人 ${agg.starRetention20Seasons.rate}%（${agg.starRetention20Seasons.retained}/${agg.starRetention20Seasons.expiring}）；總違規 ${agg.totalViolations} 項。`);
  lines.push('');
  const econ = agg.economy20Seasons as any;
  const medBySeason = new Map<number, number>((econ.medianPayrollMPerSeason as Array<{ season: number; medianM: number }>).map((r) => [r.season, r.medianM]));
  const capBySeason = new Map<number, number>((econ.capMPerSeason as Array<{ season: number; capM: number }>).map((r) => [r.season, r.capM]));
  const floorBySeason = new Map<number, number>((econ.floorMPerSeason as Array<{ season: number; floorM: number }>).map((r) => [r.season, r.floorM]));
  lines.push('| 賽季 | 薪資帽 | 底線 | 薪資中位數 | 超稅隊數 | 補發隊數 | 補發金額 | 明星留人 | 補滿單張最高 |');
  lines.push('|---|---|---|---|---|---|---|---|---|');
  for (const r of rows) {
    const off = r.offseason as any;
    const shortTotal = (off.shortfallDistributed as Array<{ total: number }>).reduce((a, d) => a + d.total, 0);
    const fillMax = typeof off.fillMaxFirstYear === 'number' && off.fillMaxFirstYear > 0 ? moneyM(off.fillMaxFirstYear) : '—';
    lines.push(`| ${r.season} | $${capBySeason.get(r.season as number)}M | $${floorBySeason.get(r.season as number)}M | $${medBySeason.get(r.season as number)}M | ${(r.overTaxTeams as string[]).length} | ${off.shortfallDistributed.length} | ${moneyM(shortTotal)} | ${off.starRetention.retained}/${off.starRetention.expiring} | ${fillMax} |`);
  }
  lines.push('');
  {
    const fill = agg.fillContracts20Seasons as any;
    if (fill) {
      const max = fill.maxContract as { season: number; playerName: string; teamId: string; overall: number; firstYear: number; exception: string };
      lines.push(`補滿單張最高（20 季）：${moneyM(fill.maxFirstYearUsd)}（${max.season} 季 ${max.playerName}／${max.teamId}，OVR ${max.overall}，${max.exception}）；空間例外補滿共 ${fill.capSpaceTotalN20Seasons} 張、${moneyM(fill.capSpaceTotalUsd20Seasons)}。階段 7 收尾前（v3 無上限）2035 年空間例外 14 張共 $594.8M、平均 $42.5M／張；修法後單張上限為 max(期望薪資 ×1.5，全額中產），超過部分留給最低薪資線補發。`);
      lines.push('');
    }
  }

  // ---- 表八：存檔 ----
  lines.push('## 表八：存檔大小與選秀摘要');
  lines.push('');
  lines.push(`20 季後存檔 ${agg.saveMBLastSeason} MB（須 < 6 MB）。拆解：${JSON.stringify(agg.saveBreakdownMB)}。`);
  lines.push('');
  lines.push(`選秀 20 屆：AI 平均順位差 ${agg.aiPickMeanDistance20Seasons}（前 5 順位 ${agg.aiPickTop5MeanDistance20Seasons}）、球探平均絕對誤差 ${agg.scoutError20Seasons.meanAbsError}、首輪簽約 ${agg.rookieContracts20Seasons.round1Signed} 人、次輪簽約 ${agg.rookieContracts20Seasons.round2Signed} 人。`);
  lines.push('');
  lines.push(`每屆強度：${(agg.classStrengths as Array<{ draftYear: number; classStrength: number; classLabel: string }>).map((c) => `${c.draftYear} 年 ${c.classStrength}（${c.classLabel}）`).join('、')}。`);
  lines.push('');

  // ---- 表九：單一能力與 OVR 單季極值（7b 新增）----
  const ratingEx = agg.ratingExtremes20Seasons as any;
  const ovrEx = agg.ovrExtremes20Seasons as any;
  lines.push('## 表九：單一能力與 OVR 單季變化極值（20 季彙總）');
  lines.push('');
  lines.push(`單一能力單季上限為 ±${4} 點（BALANCE.growth.maxSingleRatingDeltaPerSeason）；以下為 20 季中單一能力單季成長最大的 10 例。`);
  lines.push('');
  lines.push('| # | 賽季 | 球員 | 年齡 | 球隊 | 能力 | 變化 | 該季 OVR 變化 |');
  lines.push('|---|---|---|---|---|---|---|---|');
  (ratingEx.topGains as Array<{ season: number; name: string; age: number; teamId: string | null; key: string; delta: number; overallDelta: number }>).forEach((e, i) => {
    lines.push(`| ${i + 1} | ${e.season} | ${e.name} | ${e.age} | ${e.teamId ?? 'FA'} | ${e.key} | +${e.delta} | ${e.overallDelta > 0 ? '+' : ''}${e.overallDelta} |`);
  });
  lines.push('');
  lines.push('單一能力單季下降最大的 10 例：');
  lines.push('');
  lines.push('| # | 賽季 | 球員 | 年齡 | 球隊 | 能力 | 變化 | 該季 OVR 變化 |');
  lines.push('|---|---|---|---|---|---|---|---|');
  (ratingEx.topDeclines as Array<{ season: number; name: string; age: number; teamId: string | null; key: string; delta: number; overallDelta: number }>).forEach((e, i) => {
    lines.push(`| ${i + 1} | ${e.season} | ${e.name} | ${e.age} | ${e.teamId ?? 'FA'} | ${e.key} | ${e.delta} | ${e.overallDelta > 0 ? '+' : ''}${e.overallDelta} |`);
  });
  lines.push('');
  lines.push('OVR 單季上升最大的 10 例：');
  lines.push('');
  lines.push('| # | 賽季 | 球員 | 年齡 | 球隊 | OVR 變化 | 原因 |');
  lines.push('|---|---|---|---|---|---|');
  (ovrEx.topGains as Array<{ season: number; name: string; age: number; teamId: string | null; overallDelta: number; reason: string }>).forEach((e, i) => {
    lines.push(`| ${i + 1} | ${e.season} | ${e.name} | ${e.age} | ${e.teamId ?? 'FA'} | +${e.overallDelta} | ${e.reason} |`);
  });
  lines.push('');
  lines.push('OVR 單季下降最大的 10 例：');
  lines.push('');
  lines.push('| # | 賽季 | 球員 | 年齡 | 球隊 | OVR 變化 | 原因 |');
  lines.push('|---|---|---|---|---|---|');
  (ovrEx.topDeclines as Array<{ season: number; name: string; age: number; teamId: string | null; overallDelta: number; reason: string }>).forEach((e, i) => {
    lines.push(`| ${i + 1} | ${e.season} | ${e.name} | ${e.age} | ${e.teamId ?? 'FA'} | ${e.overallDelta} | ${e.reason} |`);
  });
  lines.push('');

  // ---- 表十：38+ 先發（7b 新增）----
  const s38 = agg.starters38Plus20Seasons as Array<{ season: number; name: string; age: number; overall: number; teamId: string }>;
  lines.push('## 表十：38 歲以上先發（20 季全部）');
  lines.push('');
  if (s38.length === 0) {
    lines.push('20 季中沒有 38 歲以上球員擔任先發。');
  } else {
    lines.push('| 賽季 | 球員 | 年齡 | Overall | 球隊 |');
    lines.push('|---|---|---|---|---|');
    for (const e of s38) {
      lines.push(`| ${e.season} | ${e.name} | ${e.age} | ${e.overall} | ${e.teamId} |`);
    }
  }
  lines.push('');


  // ---- 表十一：聯盟人口（7c 新增）----
  const pop = agg.population7c as any;
  lines.push('## 表十一：聯盟人口（逐季開季快照＋休賽期流出）');
  lines.push('');
  lines.push(`目標：20 季內每季總人數維持在開局人數 ±5% 內（開局 ${pop.openingTotal} 人 → ${pop.targetBand[0]}–${pop.targetBand[1]} 人），每季退休人數大約等於新進人數。20 季新進 ${pop.totalNewEntrants} 人、退休＋離開 ${pop.totalRetired} 人（其中長期無約離開聯盟（海外）${pop.totalOverseasLeft} 人）。流量恆等式 total(S+1) ＝ total(S) ＋ newEntrants(S+1) － retired(S)：${(pop.flowCheck as Array<{ ok: boolean }>).every((c) => c.ok) ? '全部通過' : '有不符（見下表）'}。`);
  lines.push('');
  lines.push('| 賽季 | 總人數 | 有合約 | 自由球員 | G League 池 | 雙向 | 新進（本屆選秀） | 其中已簽約 | 退休＋離開（本季後休賽期） | 其中海外 | 存檔 |');
  lines.push('|---|---|---|---|---|---|---|---|---|---|---|');
  for (const r of pop.perSeason as Array<Record<string, any>>) {
    lines.push(`| ${r.season} | ${r.total} | ${r.rostered} | ${r.freeAgents} | ${r.gLeague} | ${r.twoWay} | ${r.newEntrants} | ${r.newEntrantsSigned} | ${r.retired} | ${r.overseasLeft} | ${r.saveMB} MB |`);
  }
  lines.push('');
  lines.push('註：總人數＝聯盟內未退休球員（有合約＋自由球員＋G League 池＋簽約權持有者）；開局 528 人全為有隊球員（標準 438＋雙向 90），名單檔的自由球員池 36 人＋G League 池 21 人不在開局聯盟內。2026 季新進 40 人為開局名單內的 2026 屆新秀（已計入開局總人數）。雙向人數為各隊 twoWayIds 合計（上限 3 人／隊、共 90 人）。');
  lines.push('');

  // ---- 表十二：Curry 逐季（7c 新增）----
  const curry = agg.curry7c as Array<{ season: number; overall: number; age: number; teamId: string | null; targetMinutes: number; isStarter: boolean; retired: boolean }>;
  lines.push('## 表十二：Stephen Curry 逐季');
  lines.push('');
  lines.push('目標上場時間＝輪替決定的計畫分鐘；是否先發以 defaultRotation 先發名單為準（與表十同口徑）。');
  lines.push('');
  lines.push('| 賽季 | 年齡 | Overall | 球隊 | 目標上場時間 | 先發 |');
  lines.push('|---|---|---|---|---|---|');
  for (const c of curry) {
    lines.push(`| ${c.season} | ${c.age} | ${c.retired ? '已退休' : c.overall} | ${c.teamId ?? '—'} | ${c.retired ? '—' : c.targetMinutes} | ${c.retired ? '—' : c.isStarter ? '是' : '否'} |`);
  }
  lines.push('');

  return lines.join('\n');
}

function main(): void {
  const input = process.argv[2] ?? 'scripts/phase7c-twenty-season-results.json';
  const output = process.argv[3] ?? 'scripts/phase7c-twenty-season-tables.md';
  const data = JSON.parse(readFileSync(input, 'utf-8')) as TenSeasonResults;
  const md = renderPhase7cTables(data);
  writeFileSync(output, md);
  console.log(`寫入 ${output}`);
}

if (process.argv[1]?.endsWith('phase7c-twenty-season-tables.ts')) main();

/** 組裝：東區＋西區 raw 名單 → 驗證 → 換算能力值 → 輸出最終名單 JSON/CSV＋品質報告。
 * 跑法：cd ~/workspace/basketball-sim && node scripts/assemble.ts
 * 輸出：data/roster-2026-27.json、data/roster-2026-27.csv、data/QUALITY_REPORT.md
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { validateRosterImport } from '../src/lib/validate.ts';
import { enrichPlayer, estimatePotential, computeTendencies, estimateTeamPpg, usesCareerThreeShare, peerThreeShare } from '../src/lib/ratings.ts';
import { defaultRotation } from '../src/lib/rotation.ts';
import { minimumSalaryForSeason, yearsOfServiceOf } from '../src/lib/salary.ts';
import { BALANCE, TEAMS_META } from '../src/config.ts';

/** 舊雙向合約球員（研究筆記點名；7d 已移除雙向合約，此表僅用作
 * 「遞補標準名額／轉自由球員」的識別，不再決定 contractType） */
const LEGACY_TWO_WAY_NAMES = new Set([
  'RayJ Dennis', 'Jalen Wilson', 'Rafael Castro', // ATL
  'Devin Carter', 'Dillon Mitchell', 'Amari Williams', // BOS
  'Chaney Johnson', 'Grant Nelson', 'Tyler Bilodeau', // BKN
  'Kobe Brown', // IND
  'Keshad Johnson', // MIA
  'Dalton Knecht', // NYK
  'Cam Whitmore', // DEN
  'Johni Broome', // MIN
  'Pat Spencer', // PHX
  'John Tonje', // POR
  'David Jones García', // SAS
  'Oscar Tshiebwe', // HOU
  'Dylan Cardwell', // SAC
]);

const east = JSON.parse(readFileSync('data/roster-east-raw.json', 'utf8'));
const west = JSON.parse(readFileSync('data/roster-west-raw.json', 'utf8'));
/** 7d：舊雙向合約球員 id（遞補標準名額／轉自由球員的識別用，不寫入 JSON）。 */
const legacyTwoWayIds = new Set<string>();
const rawPlayers = [...(Array.isArray(east) ? east : east.players ?? []), ...(Array.isArray(west) ? west : west.players ?? [])]
  // 正規化：研究員交來的 salary 可能包在 contract 物件裡，先攤平成頂層欄位
  .map((p: any) => {
    const c = p.contract ?? {};
    // 7d：雙向合約已移除，名單內球員一律為標準合約；舊雙向合約者
    // （研究筆記點名；BOS 三人有薪資 $678,882 所以不能只看年薪 null）
    // 只記入識別集合，由下方的 post-pass 決定遞補或轉自由球員。
    if (LEGACY_TWO_WAY_NAMES.has(p.name) || (p.salary2026_27 ?? c.salary2026_27) == null) {
      if (p.id) legacyTwoWayIds.add(p.id);
    }
    return {
      ...p,
      salary2026_27: p.salary2026_27 ?? c.salary2026_27 ?? null,
      contractYearsRemaining: p.contractYearsRemaining ?? c.yearsRemaining ?? null,
      playerOption: p.playerOption ?? c.playerOption ?? false,
      teamOption: p.teamOption ?? c.teamOption ?? false,
      noTradeClause: p.noTradeClause ?? c.noTrade ?? false,
      guaranteed: p.guaranteed ?? c.guaranteed ?? true,
      contractType: 'standard',
    };
  });
console.log(`raw 球員數：東 ${Array.isArray(east) ? east.length : '?'} / 西 ${Array.isArray(west) ? west.length : '?'} / 合計 ${rawPlayers.length}`);

// ---- 自由球員池＋G League 池（2026-12-07 研究，見 research_notes/basketball-sim-phase1/） ----
// 規則：(1) 已在 30 隊名單內者跳過（Batum）；(2) 兩池同名者保留自由球員版（NBA 數據較可信）；
//     比對時姓名先正規化（去小數點、壓空白），否則 "J.D. Davison" 與 "JD Davison" 會被當成兩人——
//     2026-12-08 查證兩者確為同一人（皆 PG、24 歲、Alabama 出身的塞爾提克雙向後衛；
//     自由球員版上季效力 HOU 有 NBA 出賽，G League 版為 Orlando Exhibit 10 效力 Osceola，
//     時間線銜接；身高 185／191 只是 6'1" 與 6'3" 兩種公開登錄，見 free-agents-notes.md），
//     已從 data/gleague-2026-27.json 移除 G League 版，只留自由球員版；
// (3) G League 數據強度低於 NBA，計分數據 ×0.5 折算後再換算，命中率不動
// （×0.7 實測仍讓 G League 刷子衝到 88，等同聯盟前 30 名球星，明顯高估；
//  0.5 是發展聯盟數據轉 NBA 的常用折算區間，且折算後最高約 80，符合雙向／邊緣輪替定位）；
// (4) 體重無公開來源，以位置 BMI 估算（PG 24、SG/SF 24.5、PF 25.5、C 26.5），並標示估算。
const faRaw = JSON.parse(readFileSync('data/free-agents-2026-27.json', 'utf8'));
const glRaw = JSON.parse(readFileSync('data/gleague-2026-27.json', 'utf8'));
const rosterNames = new Set(rawPlayers.map((p: any) => String(p.name).toLowerCase()));
const BMI_BY_POS: Record<string, number> = { PG: 24, SG: 24.5, SF: 24.5, PF: 25.5, C: 26.5 };
const estWeight = (pos: string, h: number) => Math.round((BMI_BY_POS[pos] ?? 24.5) * (h / 100) ** 2);
const GL_DISCOUNT = 0.5;
const discountStats = (s: any) => {
  const o = { ...s };
  for (const k of ['ppg', 'rpg', 'apg', 'spg', 'bpg']) if (typeof o[k] === 'number') o[k] = Math.round(o[k] * GL_DISCOUNT * 10) / 10;
  return o;
};
const keptFaNames = new Set<string>();
// 姓名正規化（去小數點、壓空白）："J.D. Davison" 與 "JD Davison" 應視為同一人
const poolName = (s: string) => String(s).toLowerCase().replace(/\./g, '').replace(/\s+/g, ' ').trim();
const poolPlayers: any[] = [];
for (const f of faRaw) {
  if (rosterNames.has(String(f.name).toLowerCase())) { console.log(`  跳過自由球員 ${f.name}：已在 30 隊名單內`); continue; }
  keptFaNames.add(poolName(f.name));
  poolPlayers.push({ id: f.id, teamId: null, name: f.name, nameZh: null, position: f.position, secondaryPositions: [], jersey: null, age: f.age, heightCm: f.heightCm, weightKg: estWeight(f.position, f.heightCm), wingspanCm: null, hand: null, nationality: 'unknown', draftYear: null, draftPick: null, yearsInTeam: 0, stats2025_26: f.stats2025_26, contract: null, salary2026_27: null, contractYearsRemaining: null, playerOption: false, teamOption: false, noTradeClause: false, guaranteed: false, contractType: 'freeAgent', pool: 'freeAgent', gleagueTeam: null, nbaRights: null, dataNotes: `自由球員（2026-12-07）；上季效力 ${f.lastTeam}；以 NBA 2025-26 數據換算；要價未公開；體重以位置 BMI 估算` });
}
for (const g of glRaw) {
  const nm = poolName(g.name);
  if (rosterNames.has(String(g.name).toLowerCase())) { console.log(`  跳過 G League ${g.name}：已在 30 隊名單內`); continue; }
  if (keptFaNames.has(nm)) { console.log(`  跳過 G League ${g.name}：自由球員池已有同名球員，保留 NBA 數據版本`); continue; }
  const stats = g.statsSource === 'gleague' ? discountStats(g.stats) : g.stats;
  poolPlayers.push({ id: g.id, teamId: null, name: g.name, nameZh: null, position: g.position, secondaryPositions: [], jersey: null, age: g.age, heightCm: g.heightCm, weightKg: estWeight(g.position, g.heightCm), wingspanCm: null, hand: null, nationality: 'unknown', draftYear: null, draftPick: null, yearsInTeam: 0, stats2025_26: stats, contract: null, salary2026_27: null, contractYearsRemaining: null, playerOption: false, teamOption: false, noTradeClause: false, guaranteed: false, contractType: 'freeAgent', pool: 'gLeague', gleagueTeam: g.gleagueTeam ?? null, nbaRights: g.nbaRights ?? null, dataNotes: `G League 球員（${g.gleagueTeam ?? '球隊未確認'}）；G League 數據經 ×0.5 強度折算後換算，公式 Overall 再線性壓縮進 67–75（邊緣輪替區間）；體重以位置 BMI 估算${g.nbaRights ? `；${g.nbaRights} 持有 NBA 權利` : ''}` });
}
console.log(`自由球員池 ${poolPlayers.filter((p) => p.pool === 'freeAgent').length} 人／G League 池 ${poolPlayers.filter((p) => p.pool === 'gLeague').length} 人`);

// ---- 2K Overall 採用＋中文譯名（2026-12-08，使用者要求） ----
// (1) 2K 名單（data/2k-roster-2026-27.json，527 人）：球隊與我方名單 0 差異，無人需更動球隊；
//     Overall 有 2K 值的直接採用並標「2K」，無 2K 值的才用我方公式估算並標「估算」。
//     細項能力值不抄 2K，仍由我方公式從真實數據換算並標「估算」。
const normName = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/’/g, "'").replace(/\./g, '').replace(/-/g, ' ').replace(/\s+/g, ' ').trim();
// 姓名寫法差異對照（我方寫法 → 2K 寫法，見 2k-roster-diff.md；同人不同拼寫）
const NAME_ALIASES: Record<string, string> = {
  'alex sarr': 'alexandre sarr', 'nic claxton': 'nicolas claxton', 'robert williams': 'robert williams iii',
  'bobby portis': 'bobby portis jr.', 'christian anderson jr': 'christian anderson', 'ron holland ii': 'ron holland',
  'mo bamba': 'mohamed bamba', 'bub carrington': 'carlton carrington', 'bronny james': 'bronny james jr.',
  'svi mykhailiuk': 'sviatoslav mykhailiuk',
};
const twoKRaw = JSON.parse(readFileSync('data/2k-roster-2026-27.json', 'utf8'));
const twoKByName = new Map<string, number>();
for (const k of twoKRaw) twoKByName.set(normName(k.name), k.overall2k);
const overall2kFor = (name: string): number | null => {
  const n = normName(name);
  if (twoKByName.has(n)) return twoKByName.get(n)!;
  const alias = NAME_ALIASES[n];
  if (alias) return twoKByName.get(normName(alias)) ?? null;
  return null;
};
// ---- 2025-26 真實出手數據（2026-12-08 研究，見 shooting-attempts-2025-26.json） ----
// 用於 computeTendencies 實測路徑：FGA／3PA／FTA（每場平均）與 USG%（BRef 每場＋進階表）。
// JSON 以我方名單姓名為鍵（研究時已對照別名）；先直接比對，找不到才試別名。
// G League 來源 37 人即使 BRef 有數據也不採用（G League 數據已 ×0.5 折算，傾向維持估算路徑）。
const attemptsRaw = JSON.parse(readFileSync('../research_notes/basketball-sim-phase1/shooting-attempts-2025-26.json', 'utf8'));
const attemptsByName = new Map<string, any>();
for (const a of attemptsRaw) attemptsByName.set(normName(a.name), a);
const attemptsFor = (name: string): any | null => {
  const n = normName(name);
  if (attemptsByName.has(n)) return attemptsByName.get(n)!;
  const alias = NAME_ALIASES[n];
  if (alias) return attemptsByName.get(normName(alias)) ?? null;
  return null;
};
// ---- 生涯出手數據（2026-12-08 修正第 5 步，見 career-attempts-2026-12-08.json） ----
// 小樣本量測修正：該季 gp<20 或總 FGA<150 者，三分佔比以生涯三分佔比為主；
// 無 2025-26 數據者只有生涯總出手 ≥150 才套用。JSON 以我方名單姓名為鍵；
// G League 來源者一律不採用（setTendencies 以 useMeasured=false 擋下）。
const careerRaw = JSON.parse(readFileSync('../research_notes/basketball-sim-phase1/career-attempts-2026-12-08.json', 'utf8'));
const careerByName = new Map<string, any>();
for (const c of careerRaw) careerByName.set(normName(c.name), c);
const careerFor = (name: string): any | null => {
  const n = normName(name);
  if (careerByName.has(n)) return careerByName.get(n)!;
  const alias = NAME_ALIASES[n];
  if (alias) return careerByName.get(normName(alias)) ?? null;
  return null;
};
// foulDraw ＝ 球員真實 FTA／FGA ÷ 聯盟平均 FTA／FGA（FGA 加權，ΣFTA×gp／ΣFGA×gp）。
// 聯盟平均 0.2659；Doncic 1.67、SGA 1.74、Duren 1.99、Kessler 2.03、Lopez 0.52。
// 模擬端投籃犯規機率 × foulDraw（見 src/lib/sim.ts）：無 BRef 數據者與 G League 來源者取 1.0（中性）。
// 這是獨立的真實數據欄位，不動傾向（tendencies）本身；夾取範圍見 BALANCE.sim。
const leagueFtaPerFga = (() => {
  let totFga = 0;
  let totFta = 0;
  for (const a of attemptsRaw) {
    const gp = a.gp ?? 0;
    totFga += (a.fga ?? 0) * gp;
    totFta += (a.fta ?? 0) * gp;
  }
  return totFga > 0 ? totFta / totFga : 0.266;
})();
const foulDrawFor = (att: any | null, useMeasured: boolean): number => {
  if (!useMeasured || !att || !(att.fga > 0) || att.fta == null) return 1;
  const v = (att.fta / att.fga) / leagueFtaPerFga;
  return Math.round(Math.max(BALANCE.sim.foulDrawMin, Math.min(BALANCE.sim.foulDrawMax, v)) * 100) / 100;
};
// (4) G League 池中有 2K 球隊歸屬者（如雙向合約球員）移入該隊名單：
//     依 2K 名單為準，他們是球隊的人，不可留在自由池子裡被別隊簽走。
const twoKTeamByName = new Map<string, string>();
for (const k of twoKRaw) twoKTeamByName.set(normName(k.name), k.team);
let movedToTeams = 0;
for (const p of poolPlayers) {
  if (p.pool !== 'gLeague') continue;
  const n = normName(p.name);
  const team = twoKTeamByName.get(n) ?? (NAME_ALIASES[n] ? twoKTeamByName.get(normName(NAME_ALIASES[n])) : undefined);
  if (!team) continue;
  p.teamId = team; p.contractType = 'standard'; p.pool = undefined;
  if (p.id) legacyTwoWayIds.add(p.id); // 7d：舊雙向合約識別（遞補／轉自由球員用）
  p.dataNotes = `${p.dataNotes}；2K 名單顯示為 ${team} 球員，已移入該隊名單（原雙向合約，7d 已移除雙向合約）`;
  movedToTeams++;
}
console.log(`G League 池 ${movedToTeams} 人依 2K 名單移入球隊（7d：雙向合約已移除，改列標準合約）`);
// (2) 2K 有、我方缺的 59 名板凳末端／雙向／新秀（data/2k-missing-58.json，實為 59 人，見其 notes）：
//     以雙向合約補入，無出賽數據故細項以位置先驗估算，Overall 採用 2K 值，年薪以雙向薪資估算。
const missingRaw = JSON.parse(readFileSync('data/2k-missing-58.json', 'utf8'));
const slugify = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/['’.]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const missingPlayers: any[] = missingRaw.map((m: any) => ({
  id: `${m.team}-${slugify(m.name)}`, teamId: m.team, name: m.name, nameZh: null,
  position: m.position, secondaryPositions: [], jersey: null, age: m.age, heightCm: m.heightCm,
  weightKg: estWeight(m.position, m.heightCm), wingspanCm: null, hand: null, nationality: 'unknown',
  draftYear: null, draftPick: null, yearsInTeam: 0, stats2025_26: null, contract: null,
  salary2026_27: null, contractYearsRemaining: null, playerOption: false, teamOption: false,
  noTradeClause: false, guaranteed: false, contractType: 'standard',
  dataNotes: `2K 名單補入（2026-12-08）；無 2025-26 出賽數據，細項能力值以位置先驗估算；Overall 採用 2K 公開評分；年薪未知，以底薪估算；體重以位置 BMI 估算`,
}));
for (const mp of missingPlayers) legacyTwoWayIds.add(mp.id); // 7d：舊雙向合約識別（遞補／轉自由球員用）
console.log(`2K 缺失補入 ${missingPlayers.length} 人（7d：雙向合約已移除，改列標準合約）`);
// (3) 台灣繁體譯名（data/namezh-tw-2026-12-08.json，527 人＋30 隊；59 名新球員譯名另見 data/2k-missing-58-namezh.json）
const nameZhRaw = JSON.parse(readFileSync('data/namezh-tw-2026-12-08.json', 'utf8'));
const nameZhById = new Map<string, string>(nameZhRaw.players.map((p: any) => [p.id, p.nameZh]));
const teamZhById = new Map<string, string>(nameZhRaw.teams.map((t: any) => [t.teamId, t.nameZh]));
let missingZh = new Map<string, string>();
try {
  const mz = JSON.parse(readFileSync('data/2k-missing-58-namezh.json', 'utf8'));
  missingZh = new Map(mz.map((p: any) => [p.name, p.nameZh]));
} catch { console.log('  2k-missing-58-namezh.json 尚未就緒，59 名新球員 nameZh 先留 null'); }

const importFile = {
  meta: { leagueName: 'NBA', season: 2026, exportedAt: new Date().toISOString().slice(0, 10), source: 'Basketball-Reference / Spotrac / ESPN（見 roster-*-notes.md）' },
  teams: TEAMS_META.map((t) => ({ ...t, nameZh: teamZhById.get(t.id) ?? t.nameZh })),
  players: [...rawPlayers, ...poolPlayers, ...missingPlayers],
};
// 驗證移到能力值換算與 7d 雙向 post-pass 之後（見下方）：MIL／LAC 開局
// 標準合約 16 人，須先由 post-pass 決定遞補／轉自由球員，驗證時每隊才 ≤15 人。

const enriched = [...rawPlayers, ...poolPlayers, ...missingPlayers].map((p: any) => {
  // 台灣繁體譯名：對照表為準；59 名新球員用另表；都沒有就保留原值
  const nameZh = nameZhById.get(p.id) ?? missingZh.get(p.name) ?? p.nameZh ?? null;
  // 2K Overall 採用：有 2K 值就直接用（標「2K」），沒有才用我方公式（標「估算」）；potential 依最終 Overall 重算
  const adopt2k = (overall: number) => {
    const o2k = overall2kFor(p.name);
    return o2k != null
      ? { overall: o2k, overallSource: '2K' as const, potential: estimatePotential(o2k, p.age) }
      : { overall, overallSource: 'estimated' as const, potential: estimatePotential(overall, p.age) };
  };
  // 自由球員池／G League 池：無合約、無年薪，dataSource 固定 estimated，保留研究註記
  if (p.contractType === 'freeAgent') {
    const { ratings, overall } = enrichPlayer({ position: p.position, age: p.age, stats2025_26: p.stats2025_26 ?? null, ratings: p.ratings ?? null });
    const adopted = adopt2k(overall);
    // G League 池公式 Overall 壓縮（2026-12-08）：G League 數據即使 ×0.5 折算，
    // 公式 Overall 仍衝到 85（Mark Sears），等同聯盟先發等級，明顯高估——
    // G League 球員至多是邊緣輪替，不應落在先發／全明星區間。
    // 只壓「公式估算」的池內球員：線性對照進 67–75（輪替區間），
    // overall_gl = 67 + (formula - 69) × 0.5，四捨五入後夾在 60–75（Sears 85→75）；
    // 依 2K 名單移入球隊的 16 人採 2K Overall 不動（已非池內球員）；自由球員池不動。
    if (p.pool === 'gLeague' && adopted.overallSource === 'estimated') {
      const compressed = Math.min(75, Math.max(60, Math.round(67 + (adopted.overall - 69) * 0.5)));
      return { ...p, nameZh, ratings, overall: compressed, overallSource: 'estimated' as const, potential: estimatePotential(compressed, p.age), dataSource: 'estimated', dataNotes: p.dataNotes ?? null, salary2026_27: null };
    }
    return { ...p, nameZh, ratings, ...adopted, dataSource: 'estimated', dataNotes: p.dataNotes ?? null, salary2026_27: null };
  }
  const { ratings, overall } = enrichPlayer({ position: p.position, age: p.age, stats2025_26: p.stats2025_26 ?? null, ratings: p.ratings ?? null });
  const adopted = adopt2k(overall);
  const salaryKnown = typeof p.salary2026_27 === 'number';
  const contractType = 'standard'; // 7d：雙向合約已移除，名單內球員一律標準合約
  const stats = p.stats2025_26 ?? {};
  const noStats = ['ppg', 'rpg', 'apg'].every((k) => stats[k] == null);
  const notes = [
    p.dataNotes ?? null,
    salaryKnown ? null : '年薪未查到，暫以底薪估算',
    noStats ? '2025-26 無出賽數據（新秀／整季報銷／海外回歸），能力值以位置先驗估算，可能低估' : null,
  ].filter(Boolean).join('；');
  return {
    ...p,
    nameZh,
    contractType,
    ratings, ...adopted,
    dataSource: salaryKnown && !noStats ? 'verified' : noStats ? 'estimated' : 'unknown',
    dataNotes: notes || null,
    // 7d：年薪未知者以當季底薪表估算（依年資），不再用雙向薪資。
    salary2026_27: salaryKnown ? p.salary2026_27 : minimumSalaryForSeason(yearsOfServiceOf(p as any, 2026), 2026),
  };
});

// ---- 階段 7 第三輪修正（7d）：雙向合約已移除，開局名單 post-pass ----
// 每隊空出的標準名額（15 − 非舊雙向標準合約人數），由該隊 Overall 最高的
// 舊雙向球員遞補為標準底薪合約（1 年、年薪按年資取底薪表）；其餘舊雙向
// 球員改為自由球員（teamId null、pool 'freeAgent'、contractType 'freeAgent'、
// 年薪與合約年數清空、合約快照清空）。非舊雙向的標準合約球員一律留隊；
// MIL／LAC 標準 16 人、無空位，不遞補，超編由開季強制裁員處理（見 phase5b 測試）。
// 舊雙向球員中具真實標準合約者（Nance／Vukcevic，見合約檔）若在此被轉為
// 自由球員，由 scripts/apply-contracts.ts 依合約檔 teamId 恢復回隊。
let promoted7d = 0;
let demoted7d = 0;
for (const t of TEAMS_META) {
  const teamPlayers = enriched.filter((p: any) => p.teamId === t.id);
  const nonLegacyStd = teamPlayers.filter((p: any) => !legacyTwoWayIds.has(p.id)).length;
  const slots = Math.max(0, BALANCE.salary.rosterMaxRegular - nonLegacyStd);
  const legacy = teamPlayers.filter((p: any) => legacyTwoWayIds.has(p.id)).sort((a: any, b: any) => b.overall - a.overall);
  for (const p of legacy.slice(0, slots)) {
    p.contractType = 'standard';
    p.salary2026_27 = minimumSalaryForSeason(yearsOfServiceOf(p as any, 2026), 2026);
    p.contractYearsRemaining = 1;
    p.guaranteed = false;
    p.contract = null;
    p.dataNotes = p.dataNotes ? `${p.dataNotes}；7d：原雙向合約球員遞補標準名額，底薪 1 年` : '7d：原雙向合約球員遞補標準名額，底薪 1 年';
    promoted7d++;
  }
  for (const p of legacy.slice(slots)) {
    p.teamId = null;
    p.pool = 'freeAgent';
    p.contractType = 'freeAgent';
    p.salary2026_27 = null;
    p.contractYearsRemaining = null;
    p.guaranteed = false;
    p.contract = null;
    p.dataNotes = p.dataNotes ? `${p.dataNotes}；7d：未遞補標準名額，改為自由球員` : '7d：未遞補標準名額，改為自由球員';
    demoted7d++;
  }
}
console.log(`7d 雙向合約移除：遞補標準名額 ${promoted7d} 人，其餘 ${demoted7d} 人改為自由球員`);

// 驗證（能力值換算與 7d post-pass 之後跑：每隊標準名單須 ≤15 人才通過）。
const v = validateRosterImport({ meta: importFile.meta, teams: importFile.teams, players: enriched });
console.log(`驗證：ok=${v.ok}，teams=${v.teamCount}，players=${v.playerCount}，issues=${v.issues.length}`);
for (const i of v.issues) console.log(`  [${i.level}] ${i.field}：${i.message}`);
if (!v.ok) { console.error('驗證失敗，停止組裝（先修 raw 檔再重跑）。'); process.exit(1); }

// ---- 出手傾向（2026-12-08，階段 2 修正；2026-12-08 改以真實出手數據為主） ----
// usage 需要同隊輪替得分上下文，故第二遍才算：每隊以 defaultRotation 排輪替 →
// estimateTeamPpg 算同隊預期總得分 → 逐人算 tendencies；自由球員池／G League 池無球隊，
// 以聯盟平均 112 估算。有 BRef 真實出手數據者標 measured（三分佔比與 usage 以實測為主）；
// 無數據者與 G League 來源者標 estimated（G League 數據已 ×0.5 折算，傾向維持估算路徑）。
const TENDENCY_NOTE_MEASURED = '出手傾向：三分佔比與使用率以 2025-26 真實出手數據（BRef FGA／3PA／USG%）計算，標 measured；中距離／切入／低位／擋拆仍為估算（BRef 無此拆分），見 src/lib/ratings.ts computeTendencies';
const TENDENCY_NOTE_ESTIMATED = '出手傾向以 2025-26 數據＋位置先驗估算（usage／出手比例皆為估算，見 src/lib/ratings.ts computeTendencies）';
const TENDENCY_NOTE_CAREER_SMALL = '三分佔比以生涯數據取代該季小樣本測得值（BRef 生涯三分佔比，2026-12-08 查核）';
const TENDENCY_NOTE_CAREER_NODATA = '出手傾向：三分佔比以生涯數據（BRef，2026-12-08）計算；使用率與其餘出手比例為估算（見 src/lib/ratings.ts computeTendencies）';
// G League 來源：仍在池內者 pool === 'gLeague'；已依 2K 名單移入球隊者 dataNotes 有「已移入該隊名單」
const isGlOrigin = (p: any) => p.pool === 'gLeague' || (p.dataNotes ?? '').includes('已移入該隊名單');
const setTendencies = (p: any, teamPpg?: number) => {
  const att = attemptsFor(p.name);
  const career = careerFor(p.name);
  const useMeasured = !isGlOrigin(p);
  p.tendencies = computeTendencies(p.position, p.stats2025_26 ?? {}, p.ratings, teamPpg != null ? { teamPpg } : undefined, att, useMeasured, career);
  const seasonMeasured = !!(att && att.fga > 0 && useMeasured);
  const careerApplied = usesCareerThreeShare(att, career, useMeasured);
  p.tendencySource = seasonMeasured || careerApplied ? 'measured' : 'estimated';
  p.foulDraw = foulDrawFor(att, useMeasured);
  const note = careerApplied
    ? (seasonMeasured ? `${TENDENCY_NOTE_MEASURED}；${TENDENCY_NOTE_CAREER_SMALL}` : TENDENCY_NOTE_CAREER_NODATA)
    : (seasonMeasured ? TENDENCY_NOTE_MEASURED : TENDENCY_NOTE_ESTIMATED);
  p.dataNotes = p.dataNotes ? `${p.dataNotes}；${note}` : note;
  return { seasonMeasured, careerApplied };
};
let careerSmallCount = 0, careerNoDataCount = 0;
// 第一遍 teamPpg（第二遍同類型重算時沿用同一分母，usage 不變）
const teamPpgById = new Map<string, number | undefined>();
for (const t of TEAMS_META) {
  const teamPlayers = enriched.filter((p: any) => p.teamId === t.id);
  if (teamPlayers.length === 0) continue;
  const rotation = defaultRotation(teamPlayers);
  const teamPpg = estimateTeamPpg(new Map(teamPlayers.map((p: any) => [p.id, p])), rotation);
  for (const p of teamPlayers) {
    teamPpgById.set(p.id, teamPpg);
    const r = setTendencies(p, teamPpg);
    if (r.careerApplied && r.seasonMeasured) careerSmallCount++;
    if (r.careerApplied && !r.seasonMeasured) careerNoDataCount++;
  }
}
for (const p of enriched.filter((p: any) => !p.teamId)) {
  teamPpgById.set(p.id, undefined);
  const r = setTendencies(p);
  if (r.careerApplied && r.seasonMeasured) careerSmallCount++;
  if (r.careerApplied && !r.seasonMeasured) careerNoDataCount++;
}
// ---- 第二遍：估算路徑 C 球員以同類型實測球員平均重算三分佔比（2026-12-08 步驟 0） ----
// 第一遍算完後實測球員的傾向已定，以他們為同類型池（同位置＋threePoint 相近，見 peerThreeShare）；
// 只重算 C 的 estimated 者（ppg 硬上限已刪，見 src/lib/ratings.ts）：usage 與其餘四項的
// 計算條件不變（同一 teamPpg、同一 attempts／career），只有三分佔比改為同類型平均，
// 其餘四項隨 (1 − 三分佔比) 等比縮放。tendencySource 維持 estimated，dataNotes 加註同類型依據。
const measuredPlayers = enriched.filter((p: any) => p.tendencySource === 'measured');
let peerRecomputed = 0;
const peerDetails: string[] = [];
for (const p of enriched.filter((p: any) => p.position === 'C' && p.tendencySource === 'estimated')) {
  const peer = peerThreeShare(measuredPlayers, 'C', p.ratings.threePoint);
  if (peer == null) continue;
  const before = p.tendencies.three;
  const teamPpg = teamPpgById.get(p.id);
  p.tendencies = computeTendencies(p.position, p.stats2025_26 ?? {}, p.ratings, teamPpg != null ? { teamPpg } : undefined, attemptsFor(p.name), !isGlOrigin(p), careerFor(p.name), peer.share);
  p.dataNotes = `${p.dataNotes}；長人三分佔比以同類型實測中鋒平均推算（threePoint ${p.ratings.threePoint}，±${peer.band === Number.POSITIVE_INFINITY ? '∞' : peer.band} 帶內 ${peer.peers} 人，平均 ${peer.share}，2026-12-08）`;
  peerRecomputed++;
  peerDetails.push(`${p.name} ${before}→${p.tendencies.three}（threePoint ${p.ratings.threePoint}，n=${peer.peers}）`);
}
console.log(`同類型重算：估算路徑 C 球員 ${peerRecomputed} 人三分佔比改以實測平均推算：${peerDetails.join('、')}`);
const measuredCount = enriched.filter((p: any) => p.tendencySource === 'measured').length;
console.log(`出手傾向：${enriched.filter((p: any) => p.tendencies).length} 人已算（measured ${measuredCount} 人、estimated ${enriched.length - measuredCount} 人；其中生涯數據取代小樣本 ${careerSmallCount} 人、無數據轉生涯 ${careerNoDataCount} 人）`);

// 每隊薪資統計
const lines: string[] = ['# 名單品質報告（階段 1）', '', `產生時間：${new Date().toISOString()}`, `球員總數：${enriched.length}`, ''];
const perTeam: string[] = [];
for (const t of TEAMS_META) {
  const ps = enriched.filter((p: any) => p.teamId === t.id);
  const total = ps.reduce((a: number, p: any) => a + (p.salary2026_27 ?? 0), 0);
  const unknown = ps.filter((p: any) => p.dataSource === 'unknown').length;
  const top = [...ps].sort((a: any, b: any) => b.overall - a.overall)[0];
  const status = total > BALANCE.salary.luxuryTaxLine ? '超過奢侈稅線' : total > BALANCE.salary.cap ? '超過薪資帽' : total < BALANCE.salary.minTeamSalary ? '低於最低薪資線' : '帽內';
  perTeam.push(`| ${t.id} ${t.nameZh} | ${ps.length} | $${(total / 1e6).toFixed(1)}M | ${status} | ${unknown} | ${top ? `${top.name} OVR ${top.overall}` : '—'} |`);
}
lines.push('| 球隊 | 人數 | 總薪資 | 狀態 | 年薪未知人數 | 最高 OVR |');
lines.push('|---|---|---|---|---|---|');
lines.push(...perTeam);
lines.push('', `7d 雙向合約移除：遞補標準名額 ${promoted7d} 人、其餘 ${demoted7d} 人改為自由球員（MIL／LAC 標準 16 人超編，由開季強制裁員處理）。`, '');
lines.push('', `薪資帽 $${(BALANCE.salary.cap / 1e6).toFixed(1)}M｜奢侈稅線 $${(BALANCE.salary.luxuryTaxLine / 1e6).toFixed(1)}M｜最低薪資線 $${(BALANCE.salary.minTeamSalary / 1e6).toFixed(1)}M`, '');
lines.push('## 能力值分布', '');
const ovrs = enriched.map((p: any) => p.overall).sort((a: number, b: number) => a - b);
lines.push(`- Overall 中位數 ${ovrs[Math.floor(ovrs.length / 2)]}，最高 ${ovrs[ovrs.length - 1]}，最低 ${ovrs[0]}`);
lines.push(`- OVR ≥ 90：${ovrs.filter((o: number) => o >= 90).length} 人；80–89：${ovrs.filter((o: number) => o >= 80 && o < 90).length} 人；70–79：${ovrs.filter((o: number) => o >= 70 && o < 80).length} 人；<70：${ovrs.filter((o: number) => o < 70).length} 人`);
lines.push('- 全部能力值皆為「估算」（見 src/lib/ratings.ts 換算方法），非官方數據。');
const faPool = enriched.filter((p: any) => p.pool === 'freeAgent');
const glPool = enriched.filter((p: any) => p.pool === 'gLeague');
const topOf = (ps: any[]) => ps.length ? [...ps].sort((a: any, b: any) => b.overall - a.overall)[0] : null;
const faTop = topOf(faPool), glTop = topOf(glPool);
lines.push('', '## 自由球員池／G League 池（2026-12-07）', '');
lines.push(`- 自由球員 ${faPool.length} 人，最高 OVR ${faTop ? `${faTop.name} ${faTop.overall}` : '—'}；G League ${glPool.length} 人，最高 OVR ${glTop ? `${glTop.name} ${glTop.overall}` : '—'}。`);
lines.push('- 自由球員以 NBA 2025-26 數據換算；G League 數據經 ×0.5 強度折算後換算，公式 Overall 再線性壓縮進 67–75（邊緣輪替區間，Sears 85→75）；兩池球員體重以位置 BMI 估算，皆標「估算」。');
lines.push('- 排除：Batum 已在快艇名單內；Sochan／Orlando Robinson／Trey Alexander／J.D. Davison 兩池同名，保留自由球員版（NBA 數據），Davison 的 G League 版已自來源檔移除。');
const band = (o: number) => o >= 93 ? '93+' : o >= 85 ? '85–92' : o >= 76 ? '76–84' : o >= 68 ? '68–75' : '60–67';
const bandCount = (b: string) => enriched.filter((p: any) => band(p.overall) === b).length;
const top20 = [...enriched].sort((a: any, b: any) => b.overall - a.overall).slice(0, 20);
const adoptedCount = enriched.filter((p: any) => p.overallSource === '2K').length;
lines.push('', '## 2K Overall 採用（2026-12-08）', '');
lines.push(`- Overall 採用 2K 公開評分 ${adoptedCount} 人（標「2K」），我方估算 ${enriched.length - adoptedCount} 人（標「估算」）；細項能力值皆為我方估算。`);
lines.push(`- 全聯盟 Overall 分布：93+ ${bandCount('93+')} 人；85–92 ${bandCount('85–92')} 人；76–84 ${bandCount('76–84')} 人；68–75 ${bandCount('68–75')} 人；60–67 ${bandCount('60–67')} 人。`);
lines.push(`- 前 20 名：${top20.map((p: any) => `${p.name} ${p.overall}`).join('、')}。`);
lines.push('- 2K 名單補入 59 人（板凳末端／新秀），7d 已移除雙向合約：其中遞補標準名額者為底薪 1 年、其餘改為自由球員；Batum 未出現在 2K 快艇名單上，依「不要更動球隊」指示保留在快艇，Overall 為估算。');
const key3 = ['Luka Doncic', 'Stephen Curry', 'Shai Gilgeous-Alexander', 'Walker Kessler', 'Rudy Gobert', 'Brook Lopez', 'Jalen Duren'];
const key3Str = key3.map((n) => { const pp = enriched.find((q: any) => q.name === n); return pp ? `${n} ${pp.tendencies.three}` : `${n} —`; }).join('、');
lines.push('', '## 出手傾向（2026-12-08，真實出手數據；小樣本生涯量測修正見下）', '');
lines.push(`- 三分佔比與使用率以 2025-26 真實出手數據計算者（measured）${measuredCount} 人，估算者 ${enriched.length - measuredCount} 人（無 BRef 數據的新秀／整季報銷／G League 來源）。來源：Basketball-Reference 每場＋進階表，見 shooting-attempts-2025-26.json（2026-12-08 查核）。`);
lines.push(`- 小樣本量測修正（2026-12-08 第 5 步）：該季小樣本者以生涯三分佔比取代單季測得值 ${careerSmallCount} 人；無 2025-26 數據且生涯總出手 ≥150 者轉用生涯三分佔比 ${careerNoDataCount} 人（tendencySource 改為 measured）。來源：BRef 生涯每場表，見 career-attempts-2026-12-08.json（226 人，2026-12-08 查核；14 人無 BRef 生涯列，維持估算）。`);
lines.push(`- 估算路徑長人三分（2026-12-08 步驟 0）：ppg 硬上限已刪除（見 src/lib/ratings.ts），${peerRecomputed} 名估算路徑 C 球員的三分佔比改以同類型實測中鋒平均推算（同位置＋threePoint 相近，見 peerThreeShare）：${peerDetails.join('、')}。`);
lines.push(`- 關鍵球員三分佔比：${key3Str}。`);
lines.push('- 中距離／切入／低位／擋拆四項 BRef 無拆分，仍以位置先驗＋能力值推算；FTA 用於造犯規能力 foulDraw（真實 FTA／FGA ÷ 聯盟平均 0.2659，見 types.ts），不直接用於傾向。');

mkdirSync('data', { recursive: true });
writeFileSync('data/roster-2026-27.json', JSON.stringify({ meta: importFile.meta, teams: TEAMS_META, players: enriched }, null, 2));
const header = 'id,teamId,name,nameZh,position,secondaryPositions,jersey,age,heightCm,weightKg,wingspanCm,hand,nationality,draftYear,draftPick,yearsInTeam,salary2026_27,contractYearsRemaining,playerOption,teamOption,noTradeClause,guaranteed,gp,mpg,ppg,rpg,apg,spg,bpg,fgPct,threePct,ftPct,overall,overallSource,pool,potential';
const csv = [header, ...enriched.map((p: any) => {
  const s = p.stats2025_26 ?? {};
  const q = (v: unknown) => v == null ? '' : String(v);
  return [p.id, p.teamId, `"${p.name}"`, q(p.nameZh), p.position, (p.secondaryPositions ?? []).join('|'), q(p.jersey), p.age, p.heightCm, p.weightKg, q(p.wingspanCm), q(p.hand), q(p.nationality), q(p.draftYear), q(p.draftPick), q(p.yearsInTeam), p.salary2026_27, q(p.contractYearsRemaining), p.playerOption ?? '', p.teamOption ?? '', p.noTradeClause ?? '', p.guaranteed ?? '', q(s.gp), q(s.mpg), q(s.ppg), q(s.rpg), q(s.apg), q(s.spg), q(s.bpg), q(s.fgPct), q(s.threePct), q(s.ftPct), p.overall, q(p.overallSource), q(p.pool), p.potential].join(',');
})].join('\n');
writeFileSync('data/roster-2026-27.csv', csv);
writeFileSync('data/QUALITY_REPORT.md', lines.join('\n'));
console.log('輸出完成：data/roster-2026-27.json / .csv / QUALITY_REPORT.md');

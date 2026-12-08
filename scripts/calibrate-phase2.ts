/** 校準腳本（階段 2）：跑 N 季完整例行賽，輸出聯盟平均數據與目標範圍對照。
 * 跑法：cd ~/workspace/basketball-sim && node scripts/calibrate-phase2.ts [種子...]
 * 預設種子 1–10 各跑一季；只給種子時只跑那些季（例：node scripts/calibrate-phase2.ts 1 2 3）。
 * 每季印一行進度（種子、模擬耗時、得分、FG%、三分出手），結束印對照表，
 * 並把完整結果寫入 scripts/calibration-results.json（設計文件取數以此檔為準）。
 * 另輸出：三分出手／命中率前 15 名（10 季平均）、代表性長人整季三分出手數、
 * 勝分差分布（1–5／6–10／11–20／21–30／30+、40+、最大分差、平均分差、標準差）、
 * 每季主場勝率。平衡調整紀錄見 BALANCE_ADJUSTMENTS（寫入 JSON 同名字段）。
 *
 * 聯盟建法：載入 data/roster-2026-27.json 的 30 隊球員（teamId 非 null 者），
 * 輪替用 defaultRotation（Team.rotation.auto = true），球隊戰術 pace 預設 50
 * （sim 目前以輪替球員平均速度算節奏，tactics.pace 尚未接入，見設計文件）。
 * 賽程用 generateSchedule（種子＝季種子），比賽用 simulateUntil 打到季末。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { BALANCE, TEAMS_META } from '../src/config.ts';
import { createRng } from '../src/lib/rng.ts';
import { generateSchedule } from '../src/lib/schedule.ts';
import { simulateUntil } from '../src/lib/season.ts';
import { aggregateSeasonStats, leagueAverages, sortLeaders } from '../src/lib/seasonStats.ts';
import type { Game, League, Player, Team } from '../src/types.ts';
import type { PlayerSeasonLine } from '../src/lib/seasonStats.ts';

/** 代表性內線長人（C 為主，含能投三分的高得分長人）：整季三分出手數供使用者確認像不像真的。 */
const BIG_MEN_IDS = [
  'LAL-walker-kessler',
  'MIN-rudy-gobert',
  'CLE-jarrett-allen',
  'NYK-karl-anthony-towns',
  'DEN-nikola-jokic',
  'LAC-brook-lopez',
  'IND-ivica-zubac',
  'CHI-nic-claxton',
  'DET-jalen-duren',
] as const;

/**
 * 三分放大修正的關鍵追蹤球員（2026-12-08，模擬端修正第 4 步；2026-12-08 第 5 步更新 Kessler 真實值）。
 * 真實值：BRef 2025-26 每場（FGA／3PA／FTA），見 shooting-attempts-2025-26.json；
 * Kessler 的 2025-26 只有 5 場（3PA 1.6／場），生涯 0.296／場（約 24 顆／季，見 career-attempts-2026-12-08.json），
 * 第 5 步起以生涯速率為真實參照（舊版寫 0.2／場、16 顆／季是低估）；傾向亦改以生涯三分佔比為主（0.046）。
 * 驗收標準：Doncic 3PA 9–11／場、Curry 11–12、SGA 4–6、Kessler ≤20 顆／季、
 * Lopez 150–300 顆／季、Duren ≤15 顆／季；有效三分佔比（三PA／FGA）應接近傾向值。
 */
const KEY_PLAYERS = [
  { id: 'LAL-luka-doncic', realThreePerGame: 10.8, realFgaPerGame: 22.8, realFtaPerGame: 10.1, acceptThree: '9–11／場' },
  { id: 'GSW-stephen-curry', realThreePerGame: 11.3, realFgaPerGame: 18.6, realFtaPerGame: 5.1, acceptThree: '11–12／場' },
  { id: 'OKC-shai-gilgeous-alexander', realThreePerGame: 4.4, realFgaPerGame: 19.4, realFtaPerGame: 9.0, acceptThree: '4–6／場' },
  { id: 'LAL-walker-kessler', realThreePerGame: 0.3, realFgaPerGame: 7.4, realFtaPerGame: 4.0, acceptThree: '≤20／季' },
  { id: 'LAC-brook-lopez', realThreePerGame: 4.2, realFgaPerGame: 7.2, realFtaPerGame: 1.0, acceptThree: '150–300／季' },
  { id: 'DET-jalen-duren', realThreePerGame: 0.0, realFgaPerGame: 11.5, realFtaPerGame: 6.1, acceptThree: '≤15／季' },
  { id: 'NYK-karl-anthony-towns', realThreePerGame: 4.1, realFgaPerGame: 13.8, realFtaPerGame: 5.5, acceptThree: '3–5／場' },
  { id: 'DEN-nikola-jokic', realThreePerGame: 4.5, realFgaPerGame: 17.4, realFtaPerGame: 7.4, acceptThree: '參考（無驗收）' },
] as const;

interface KeyPlayerSeason {
  name: string;
  teamId: string;
  tendencyThree: number;
  /** 模擬有效三分佔比 = 3PA／FGA（含補籃等全部出手；與傾向值的差距見 §9.8 續） */
  effThreeShare: number;
  threePerGame: number;
  threeAtt: number;
  fgaPerGame: number;
  ftaPerGame: number;
  gp: number;
}

interface ThreeAttLeader {
  name: string;
  teamId: string;
  threeAtt: number;
  threeAttPerGame: number;
}

interface ThreePctLeader {
  name: string;
  teamId: string;
  threePct: number;
  threeAtt: number;
  threeMade: number;
}

interface BigManThree {
  name: string;
  teamId: string;
  threeAtt: number;
  threeAttPerGame: number;
}

interface MarginBuckets {
  '1-5': number;
  '6-10': number;
  '11-20': number;
  '21-30': number;
  '30+': number;
  maxMargin: number;
  /** 40 分以上場數（NBA 實際非常少見；單季通常個位數） */
  over40: number;
  meanMargin: number;
  marginStd: number;
}

function marginBuckets(games: Game[]): MarginBuckets {
  const b: MarginBuckets = { '1-5': 0, '6-10': 0, '11-20': 0, '21-30': 0, '30+': 0, maxMargin: 0, over40: 0, meanMargin: 0, marginStd: 0 };
  let sum = 0;
  let sumSq = 0;
  let n = 0;
  for (const g of games) {
    if (g.status !== 'final' || g.homeScore === null || g.awayScore === null) continue;
    const m = Math.abs(g.homeScore - g.awayScore);
    if (m <= 5) b['1-5'] += 1;
    else if (m <= 10) b['6-10'] += 1;
    else if (m <= 20) b['11-20'] += 1;
    else if (m <= 30) b['21-30'] += 1;
    else b['30+'] += 1;
    if (m > 40) b.over40 += 1;
    if (m > b.maxMargin) b.maxMargin = m;
    sum += m;
    sumSq += m * m;
    n += 1;
  }
  if (n > 0) {
    b.meanMargin = Math.round((sum / n) * 10) / 10;
    b.marginStd = Math.round(Math.sqrt(Math.max(0, sumSq / n - (sum / n) ** 2)) * 10) / 10;
  }
  return b;
}

function homeWins(games: Game[]): number {
  let n = 0;
  for (const g of games) {
    if (g.status === 'final' && g.homeScore !== null && g.awayScore !== null && g.homeScore > g.awayScore) n += 1;
  }
  return n;
}

function threeAttLeaders(lines: PlayerSeasonLine[], nameById: Map<string, string>, limit = 15): ThreeAttLeader[] {
  return [...lines]
    .sort((a, b) => b.threeAtt - a.threeAtt || b.gp - a.gp)
    .slice(0, limit)
    .map((l) => ({
      name: nameById.get(l.playerId) ?? l.playerId,
      teamId: l.teamId,
      threeAtt: l.threeAtt,
      threeAttPerGame: Math.round((l.threeAtt / Math.max(1, l.gp)) * 10) / 10,
    }));
}

function threePctLeaders(lines: PlayerSeasonLine[], nameById: Map<string, string>, minAtt = 200, limit = 15): ThreePctLeader[] {
  return lines
    .filter((l) => l.threeAtt >= minAtt)
    .sort((a, b) => b.threePct - a.threePct || b.threeAtt - a.threeAtt)
    .slice(0, limit)
    .map((l) => ({
      name: nameById.get(l.playerId) ?? l.playerId,
      teamId: l.teamId,
      threePct: Math.round(l.threePct * 1000) / 10,
      threeAtt: l.threeAtt,
      threeMade: l.threeMade,
    }));
}

function bigMenThree(lines: PlayerSeasonLine[], nameById: Map<string, string>): BigManThree[] {
  const byId = new Map(lines.map((l) => [l.playerId, l]));
  return BIG_MEN_IDS.map((id) => {
    const l = byId.get(id);
    return {
      name: nameById.get(id) ?? id,
      teamId: l?.teamId ?? '',
      threeAtt: l?.threeAtt ?? 0,
      threeAttPerGame: l && l.gp > 0 ? Math.round((l.threeAtt / l.gp) * 100) / 100 : 0,
    };
  });
}

function keyPlayersSeason(
  lines: PlayerSeasonLine[],
  playersById: Map<string, { name: string; teamId: string | null; tendencies?: { three: number } }>,
): KeyPlayerSeason[] {
  const byId = new Map(lines.map((l) => [l.playerId, l]));
  return KEY_PLAYERS.map((k) => {
    const l = byId.get(k.id);
    const p = playersById.get(k.id);
    const gp = l?.gp ?? 0;
    return {
      name: p?.name ?? k.id,
      teamId: l?.teamId ?? p?.teamId ?? '',
      tendencyThree: p?.tendencies?.three ?? 0,
      effThreeShare: l && l.fgAtt > 0 ? Math.round((l.threeAtt / l.fgAtt) * 1000) / 1000 : 0,
      threePerGame: gp > 0 ? Math.round((l!.threeAtt / gp) * 100) / 100 : 0,
      threeAtt: l?.threeAtt ?? 0,
      fgaPerGame: gp > 0 ? Math.round((l!.fgAtt / gp) * 100) / 100 : 0,
      ftaPerGame: gp > 0 ? Math.round((l!.ftAtt / gp) * 100) / 100 : 0,
      gp,
    };
  });
}

const TARGETS = {
  pts: [110, 118], poss: [96, 102], fgPct: [0.45, 0.48], threeAtt: [33, 40],
  threePct: [0.34, 0.37], ftPct: [0.76, 0.80], reb: [42, 46], ast: [24, 29],
  tov: [12, 15], stl: [7, 9], blk: [4, 6],
  scoringLeader: [30, 35], count20: [25, 40], rebLeader: [11, 14], astLeader: [9, 11],
} as const;

/**
 * 平衡調整紀錄（階段 2 修正第 2 步，2026-12-08）。調前基準：10 季 12,300 場，
 * 30+ 大勝 8.7%、40+ 2.3%、最大分差 65 分、平均勝分差 14.3 分、主場勝率 55.3%、
 * 15 項指標全在範圍（助攻 29.0 恰在上限、助攻王 9.0 恰在下限）。
 * 每次調整後皆以種子 1–2 速測、再以種子 1–10 全跑確認；最終數字見本次 JSON。
 */
const BALANCE_ADJUSTMENTS = [
  {
    date: '2026-12-08',
    what: 'shotSkillSlope 0.004→0.0028、defenseSlope 0.003→0.0021（各 ×0.7），壓縮強弱隊命中率差距',
    before: '30+ 8.7%、40+ 2.3%、最大 65 分（種子 1–2：30+ 9.1%、最大 65 分）',
    after: '種子 1–2：30+ 8.1%、最大 58 分；聯盟 FG% 47.8%→47.5% 仍在範圍。效果有限：分差尾部主要來自逐回合二項變異，非能力差距，故另加垃圾時間機制。',
  },
  {
    date: '2026-12-08',
    what: '新增 BALANCE.sim.garbageTime：第三節起領先 ≥20 分的進攻方投籃命中率 ×(1−0.25)（初版第四節起 ×0.15）',
    before: '僅壓斜率時 30+ 8.1%、40+ 2.3%、最大 58 分（種子 1–2）',
    after: 'Q4 ×0.15：30+ 5.7%、40+ 1.0%、最大 60 分；Q3 起 ×0.20：30+ 4.2%、40+ 0.7%、最大 50 分；Q3 起 ×0.25：30+ 3.1%、40+ 0.3%、最大 52 分（皆為種子 1–2）。',
  },
  {
    date: '2026-12-08',
    what: 'garbageTime.leadShotPenalty 0.25→0.22（微調回 3–5% 目標帶內）；homeFgBoost 0.012→0.015（補回垃圾時間壓低的主場勝率）；usageSlope 0.047→0.052（助攻王 8.8 跌破下限 9，拉回組織集中度）',
    before: '0.25 版 10 季：30+ 2.9%（略低於 3% 下限）、主場勝率合計 54.7% 且 3 季 <54%、助攻王 8.8',
    after: '最終 10 季：30+ 3.2%、40+ 0.5%、最大 64 分、主場勝率合計 55.5%、助攻王 9.3、15 項指標全在範圍。',
  },
  {
    date: '2026-12-08',
    what: '傾向改以 BRef 2025-26 真實出手數據為主（464 人 measured；見 phase2-design.md §9.1）：三分佔比＝實測 3PA／FGA 向先驗縮估（shrinkK 200），usage 以真實 USG% 為主；另 pickAndRollMinThreeTendency 0.05→0.10、playTypeSkillAdjSlope 0.2→0.1',
    before: '舊推算版 10 季：Doncic 12.2 顆／場、Kessler 約 8 顆／季；重算後第一輪（僅換傾向）：Doncic 12.7、Kessler 74.6 顆／季——傾向對了，但模擬有效佔比仍高於傾向（skill adj＋擋拆分流重複放大），Kessler 0.068 的三分傾向在分流裡被放大成 21%',
    after: '第二輪 10 季：Kessler 42.9 顆／季（有效佔比 0.097→0.056，擋拆外彈已攔住）、Lopez 328.1（真實約 315）、Duren 5.5、Gobert 7.1；Doncic 13.3、Curry 13.1、SGA 7.1 仍高於真實（10.8／11.3／4.4）——殘留差距來自模擬端罰球量僅真實一半（Doncic FTA 5.4 vs 10.1）致 FGA 膨脹＋有效佔比仍高於傾向，屬模擬平衡範疇，不再硬壓傾向（傾向數值本身與真實一致，見 §9.1）。15 項指標全在範圍；30+ 3.7%、40+ 0.5%、最大 63 分；主場勝率合計 55.9% 且 10 季皆在 54–58%。',
  },
  {
    date: '2026-12-08',
    what: '模擬端三分放大修正（見 phase2-design.md §9.8 續）：(1) drawPlayType 取代 pickPlayType——出手方式直接以傾向為權重抽，無能力值調節（playTypeSkillAdjSlope 0.1→0，停用）、擋拆分流不再重正規化（外彈三分機率上限即三分傾向；pickAndRollMinThreeTendency 鍵刪除）；(2) 真實罰球量：新增 Player.foulDraw（實測 FTA／FGA ÷ 聯盟平均 0.2659，夾限 0.3–2.5，464 人 measured 皆有；非傾向改動，是新增的獨立欄位），shootingFoulProbability ＝基礎犯規率 × foulDraw，shootingFoulRateByType 各 +10%、nonShootingFoulRate 0.12→0.10；(3) 進攻籃板踢出重組 orebKickoutRate 0.6（補籃三分率為 0 的稀釋修正；踢出時重新跑正常進攻選擇，助攻歸一般進攻、不算給搶板者；重組 75% 回到原持球者 orebKickoutReturnToHandler 0.75）；(4) 出手挑選權重改以 FGA 佔比 fgaRate（(FGA／MP)／0.37×20，與 usage 同尺度；數學上 ∝ FGA／MP，不必另補失誤數據），持球者仍以 USG% usage 挑；(5) 附帶修復 sim.ts 模組層 clamp 上限從未生效的 bug（v > max ? v : v → v > max ? max : v）。傾向數據本身零改動（464 人 measured 五項傾向值與上一輪逐值比對無差異，僅新增 foulDraw／fgaRate 兩欄）。',
    before: '10 季舊版：Doncic 13.3 顆／場（有效佔比 0.538 vs 傾向 0.477）、Curry 13.1、SGA 7.1、Kessler 42.9 顆／季、Lopez 328.1、Duren 5.5；聯盟 FTA 18.9（真實約 22–23）、三分出手 30.7 次、FG% 48.3%。',
    after: '10 季新版：Doncic 11.1 顆／場（906.6 顆／季，場均 11.06，較上限 11 高出 0.06，屬邊界值；有效佔比 0.487 vs 傾向 0.477）、Curry 11.9（0.584 vs 0.586）、SGA 5.4（0.274 vs 0.263）、Kessler 41.9 顆／季（0.072 vs 0.068）、Lopez 318.3（0.425 vs 0.434）、Duren 4.1（0.005 vs 0.006）、Jokic 4.2（0.229 vs 0.225）——有效佔比與傾向誤差皆 ≤0.011；聯盟 FTA 22.6、Doncic FTA 9.6（真實 10.1）、SGA 8.8（9.0）、Kessler 4.2（4.0）；13/15 指標在範圍，未達：三分出手 32.9（目標 33–40，差 0.1）、助攻王 8.7（目標 9–11，差 0.3）；驗收 3/6 乾淨達標（Curry／SGA／Duren）＋Doncic 邊界（超 0.1），未達：Kessler 41.9（≤20 在數學上不可達：傾向 0.068×真實 FGA 7.4×82 ≈ 41 為下限）、Lopez 318.3（150–300，超 18；主因模擬上場時間高於真實 21.8 分鐘，FGA 9.1 vs 真實 7.2，屬輪替模型範疇）；30+ 3.4%、40+ 0.4%、最大 54 分、主場勝率合計 54.7%（在 54–58% 內；上一輪同指標 56.3%，差異為隨機流改變的季間波動，非機制效應）。延長賽率 1.5%（真實約 5–6%，模擬缺終場犯規戰術，舊有限制；OT 測試搜尋範圍由 200 個種子放寬為 500 個）。',
  },
  {
    date: '2026-12-08',
    what: '小樣本傾向量測修正（見 phase2-design.md §9.8 續續）：只動三分佔比的量測來源，其餘不動。該季小樣本（gp<20 或總 FGA<150）者 121 人，三分佔比改以生涯值為主（three = wCareer×生涯佔比＋(1−wCareer)×先驗，wCareer = 生涯總 FGA／(生涯總 FGA＋200)，與實測路徑共用 shrinkK=200）；無 2025-26 數據且生涯總出手 ≥150 者 19 人轉用生涯三分佔比（tendencySource 改為 measured）；生涯 <150 者 46 人＋無 BRef 生涯列 14 人維持估算；G League 來源 37 人一律不採用生涯數據。usage、foulDraw、Overall、32 項能力值、薪資、合約全部零更動（逐值比對驗證）。來源：BRef 生涯每場表 tfoot 生涯列 csk 精確值，見 career-attempts-2026-12-08.json（226 人，2026-12-08 查核，含進行中 2026-27 賽季）；Jr./Sr. 父子撞名已更正（Harper Jr. harpero02、Nance Jr. nancela02、JJJ jacksja02）。',
    before: '10 季舊版（第 4 步）：Kessler 傾向 0.068、41.9 顆／季；Tatum 0.469、Garland 0.494、Trae Young 0.480、JJJ 0.321、Harper Jr. 0.531、Nance Jr. 0.376、Bamba 0.027；Doncic／Curry／SGA／Lopez／Duren 傾向分別為 0.477／0.586／0.263／0.434／0.006。',
    after: '10 季新版：Doncic 11.05 顆／場（906.2 顆／季，有效佔比 0.486 vs 傾向 0.477）、Curry 12.03（986.1 顆／季，0.591 vs 0.586）、SGA 5.42（0.272 vs 0.263）、Kessler 26.1 顆／季（0.047 vs 0.046）、Lopez 311.9（0.421 vs 0.434）、Duren 5.7（0.007 vs 0.006）、Jokic 4.19（0.227 vs 0.225）——有效佔比與傾向誤差皆 ≤0.009；聯盟 FTA 22.6 不變；13/15 指標在範圍，未達：三分出手 32.7（目標 33–40，差 0.3；較第 4 步 32.9 再降 0.2，主因 Tatum／Garland／Trae 等小樣本球星三分傾向下修，更接近真實生涯佔比，不為湊 0.1 破壞模擬）、助攻王 8.7（目標 9–11，差 0.3，與第 4 步相同）；驗收：SGA／Duren 乾淨達標，Doncic 邊界（11.05，超 0.05）、Curry 邊界（12.03，超 0.03），未達：Kessler 26.1（≤20 在數據上不可達：生涯僅 0.296 顆／場，82 場按生涯速率也有約 24 顆，模擬 26.1 已接近生涯速率下限）、Lopez 311.9（150–300，超 11.9；主因模擬上場時間高於真實 21.8 分鐘，FGA 9.0 vs 真實 7.2，屬輪替模型範疇）；30+ 3.3%、40+ 0.6%、最大 68 分、主場勝率合計 56.5%（在 54–58% 內；逐季 9/10 在範圍，seed 4 為 59.8% 超出，屬季間波動）。',
  },
  {
    date: '2026-12-08',
    what: '階段 3 步驟 0（階段 2 遺留修正，見 phase2-design.md §9.8 續續續）：(1) 刪除估算路徑長人 ppg 硬上限（bigThreeCapLow／Mid／High＋threeBase／threePerRating／threeRatingFloor 六鍵移出 BALANCE.tendencies），C 估算路徑三分佔比改以同類型實測球員平均推算（peerThreeShare：同位置＋threePoint 相近，±10 起逐級放寬；assemble.ts 兩遍計算，第二遍重算 16 名估算路徑 C 球員；無同類型數據時退回位置先驗）；(2) 新增三分出手飽和 BALANCE.sim.threeSaturation { threshold: 0.45, damp: 0.5 }（見 sim.ts saturatedThreeShare／drawPlayType）：傾向本身不動，高三分傾向的模擬邊際遞減（Curry 0.586→0.518、Doncic 0.477→0.464），拿掉的三分質量按比例分攤給其餘四項；(3) 排行榜門檻寫進 BALANCE.leaderThresholds：三分命中率整季至少 200 次出手（舊 50 次），投籃 100 次／罰球 50 次，皆另要求 gp ≥ 20，門檻依已賽場數等比縮放；排行榜新增三分出手數（總數）排序；(4) 新增 allSeasonLines（含 0 出賽者）與 filterSeasonLinesByTeam（球員詳細頁／數據頁用；aggregateSeasonStats 不變）；(5) Doncic 12.1 查明：邏輯層 30 季（種子 1–10＋11–30）整季 3PA／場最高 11.99、無一季 ≥12.1，單季波動排除；開季 10／20 場後累計值 2–3／20 季 ≥12.1（最高 13.6），季中小樣本可解釋；預設輪替 Doncic 35 分鐘，12.1 相當於 38.3 分鐘；同步前遊戲內校準頁曾顯示約 12.2（舊版數據），三者皆需遊戲內頁面確認，見 §9.8 續續續。',
    before: '10 季舊版（第 5 步）：Doncic 11.05 顆／場（906.2 顆／季）、Curry 12.03（986.1 顆／季）、SGA 5.42、Kessler 26.1、Lopez 311.9、Duren 5.7、Towns 278.8；聯盟三分出手 32.7（目標 33–40，差 0.3）、FG% 47.7%、助攻王 8.7；估算路徑 C 球員 16 人三分佔比皆為硬上限 0.01。',
    after: '10 季新版：Doncic 10.78 顆／場（884.3 顆／季，各季 839–929，有效佔比 0.475 vs 傾向 0.477）、Curry 10.74（880.4 顆／季，0.528 vs 傾向 0.586，飽和所致）、SGA 5.41、Kessler 26.3、Lopez 313.1、Duren 6.3、Towns 277.3（3.38／場，真實 4.1）、Jokic 342.9——有效佔比與傾向誤差：門檻以下者皆 ≤0.009，門檻以上者為飽和設計值；13/15 指標在範圍，未達：三分出手 31.5（目標 33–40，差 1.5；飽和的代價，全聯盟 215 名球員三分傾向 >0.45，角色射手的三分也被壓低，見 §9.8 續續續取捨）、助攻王 8.8（目標 9–11，差 0.2，與第 5 步相同）；FG% 47.98%（目標上限 48%，原 47.7%，三分轉兩分所致，恰在邊緣）；30+ 3.0%（目標 3–5%，下限邊緣）、40+ 0.5%、最大 65 分、主場勝率合計 56.0%（逐季 9/10 在 54–58%，seed 7 為 59.9% 超出，屬季間波動）；估算路徑 C 球員三分佔比改為同類型平均：threePoint 50／51 者 0.142（±10 帶內 60／61 人）、Skal Labissiere 0.234、Colin Castleton 0.269。',
  },
] as const;

interface SeasonResult {
  seed: number;
  games: number;
  simSeconds: number;
  scheduleSeconds: number;
  avg: ReturnType<typeof leagueAverages>;
  scoringLeaderPpg: number;
  count20: number;
  rebLeaderRpg: number;
  astLeaderApg: number;
  top10: {
    ppg: Array<{ name: string; teamId: string; value: number }>;
    rpg: Array<{ name: string; teamId: string; value: number }>;
    apg: Array<{ name: string; teamId: string; value: number }>;
  };
  margin: MarginBuckets;
  homeWins: number;
  homeWinPct: number;
  threeAttTop15: ThreeAttLeader[];
  threePctTop15: ThreePctLeader[];
  bigMenThree: BigManThree[];
  keyPlayers: KeyPlayerSeason[];
  /** 完整球員賽季線（僅供主程式跨季彙總用，寫入 JSON 前剝掉）。 */
  lines: PlayerSeasonLine[];
}

function buildLeague(players: Player[]): League {
  const teams: Team[] = TEAMS_META.map((t) => ({
    id: t.id,
    name: t.name,
    nameZh: t.nameZh,
    abbreviation: t.abbreviation,
    conference: t.conference,
    division: t.division,
    city: t.city,
    colors: { primary: '#000000', secondary: '#ffffff' },
    rosterIds: players.filter((p) => p.teamId === t.id).map((p) => p.id),
    twoWayIds: [],
    gLeagueIds: [],
    tactics: {
      pace: 50,
      threePointTendency: 50,
      playMix: { pickAndRoll: 25, post: 25, drive: 25, motion: 25 },
      defense: { scheme: 'man', switchRate: 50, doubleTeam: 0, protectPaint: 50, contestThree: 50 },
      roles: {},
    },
    rotation: { starters: [], benchOrder: [], targetMinutes: {}, auto: true },
    staffIds: [],
    draftPickIds: [],
    phase: 'competitive',
    aiPersonality: 'balanced',
    wins: 0,
    losses: 0,
  }));
  return {
    id: 'calibration-league',
    name: 'Calibration League',
    currentSeason: 2026,
    season: {
      id: '2026-27',
      year: 2026,
      currentDate: '2026-10-20', // 開幕日前一天；simulateUntil 從隔天開始推進
      phase: 'regular',
      standings: {},
      championTeamId: null,
      awards: [],
    },
    teams,
    players,
    prospects: [],
    picks: [],
    staff: [],
    games: [],
    transactions: [],
    history: [],
    userTeamId: 'LAL',
    seed: 0,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    version: 1,
  };
}

function runSeason(players: Player[], seed: number): SeasonResult {
  const league = buildLeague(players);
  const t0 = performance.now();
  league.games = generateSchedule(2026, createRng(seed));
  const t1 = performance.now();
  const { played } = simulateUntil(league, BALANCE.schedule.seasonEnd, createRng(seed * 7919 + 101));
  const t2 = performance.now();
  if (played.length !== 1230) throw new Error(`種子 ${seed}：只打了 ${played.length} 場，應為 1230 場`);

  const avg = leagueAverages(played);
  const lines = aggregateSeasonStats(played, players);
  const nameById = new Map(players.map((p) => [p.id, p.name]));
  const playersById = new Map(players.map((p) => [p.id, p]));
  const top = (key: 'ppg' | 'rpg' | 'apg') =>
    sortLeaders(lines, key, 10).map((l) => ({
      name: nameById.get(l.playerId) ?? l.playerId,
      teamId: l.teamId,
      value: Math.round(l[key] * 10) / 10,
    }));
  const ppgLeaders = sortLeaders(lines, 'ppg');
  const hw = homeWins(played);
  return {
    seed,
    games: played.length,
    simSeconds: Math.round(((t2 - t1) / 1000) * 10) / 10,
    scheduleSeconds: Math.round(((t1 - t0) / 1000) * 10) / 10,
    avg,
    scoringLeaderPpg: Math.round((ppgLeaders[0]?.ppg ?? 0) * 10) / 10,
    count20: lines.filter((l) => l.ppg >= 20).length,
    rebLeaderRpg: Math.round((sortLeaders(lines, 'rpg')[0]?.rpg ?? 0) * 10) / 10,
    astLeaderApg: Math.round((sortLeaders(lines, 'apg')[0]?.apg ?? 0) * 10) / 10,
    top10: { ppg: top('ppg'), rpg: top('rpg'), apg: top('apg') },
    margin: marginBuckets(played),
    homeWins: hw,
    homeWinPct: Math.round((hw / played.length) * 1000) / 10,
    threeAttTop15: threeAttLeaders(lines, nameById),
    threePctTop15: threePctLeaders(lines, nameById),
    bigMenThree: bigMenThree(lines, nameById),
    keyPlayers: keyPlayersSeason(lines, playersById),
    lines,
  };
}

function fmt(n: number, digits = 1): string {
  return n.toFixed(digits);
}

function inRange(v: number, [lo, hi]: readonly [number, number]): boolean {
  return v >= lo && v <= hi;
}

function main(): void {
  const seeds = process.argv.slice(2).map(Number).filter((n) => Number.isInteger(n) && n > 0);
  const runSeeds = seeds.length > 0 ? seeds : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  const data = JSON.parse(readFileSync('data/roster-2026-27.json', 'utf8'));
  const players = (data.players as Player[]).filter((p) => p.teamId);
  console.log(`名單：${players.length} 名球員（30 隊）；種子：${runSeeds.join(', ')}`);

  const results: SeasonResult[] = [];
  for (const seed of runSeeds) {
    const r = runSeason(players, seed);
    results.push(r);
    console.log(
      `季 seed=${seed}：模擬 ${fmt(r.simSeconds)} 秒（賽程 ${fmt(r.scheduleSeconds)} 秒）｜` +
      `得分 ${fmt(r.avg.pts)}｜FG% ${(r.avg.fgPct * 100).toFixed(1)}%｜三分出手 ${fmt(r.avg.threeAtt)}｜` +
      `罰球 ${(r.avg.ftPct * 100).toFixed(1)}%｜籃板 ${fmt(r.avg.reb)}｜得分王 ${fmt(r.scoringLeaderPpg)}`,
    );
  }

  // 10 季平均（各季先算平均再平均；指標皆為每隊每場，故等權平均即為聯盟平均）
  const n = results.length;
  const mean = (f: (r: SeasonResult) => number) =>
    Math.round((results.reduce((s, r) => s + f(r), 0) / n) * 10) / 10;
  const meanPct = (f: (r: SeasonResult) => number) =>
    Math.round((results.reduce((s, r) => s + f(r), 0) / n) * 1000) / 10;
  const rows: Array<[string, number, readonly [number, number], string]> = [
    ['得分', mean((r) => r.avg.pts), TARGETS.pts, '分'],
    ['回合', mean((r) => r.avg.poss), TARGETS.poss, ''],
    ['FG%', meanPct((r) => r.avg.fgPct), [45, 48], '%'],
    ['三分出手', mean((r) => r.avg.threeAtt), TARGETS.threeAtt, '次'],
    ['三分命中率', meanPct((r) => r.avg.threePct), [34, 37], '%'],
    ['罰球命中率', meanPct((r) => r.avg.ftPct), [76, 80], '%'],
    ['籃板', mean((r) => r.avg.reb), TARGETS.reb, '個'],
    ['助攻', mean((r) => r.avg.ast), TARGETS.ast, '次'],
    ['失誤', mean((r) => r.avg.tov), TARGETS.tov, '次'],
    ['抄截', mean((r) => r.avg.stl), TARGETS.stl, '次'],
    ['阻攻', mean((r) => r.avg.blk), TARGETS.blk, '次'],
    ['得分王', mean((r) => r.scoringLeaderPpg), TARGETS.scoringLeader, '分'],
    ['20+ 分球員', mean((r) => r.count20), TARGETS.count20, '人'],
    ['籃板王', mean((r) => r.rebLeaderRpg), TARGETS.rebLeader, '個'],
    ['助攻王', mean((r) => r.astLeaderApg), TARGETS.astLeader, '次'],
  ];
  console.log(`\n=== ${n} 季平均 vs 目標（聯盟平均每隊每場）===`);
  for (const [label, v, [lo, hi], unit] of rows) {
    const ok = inRange(v, [lo, hi]);
    console.log(`${label.padEnd(6, ' ')} ${fmt(v)}${unit}　目標 ${lo}–${hi}${unit}　${ok ? 'OK' : '超出'}`);
  }
  const avgSim = mean((r) => r.simSeconds);
  console.log(`\n整季模擬耗時平均 ${fmt(avgSim)} 秒（1230 場；不含賽程產生，賽程平均 ${fmt(mean((r) => r.scheduleSeconds))} 秒）`);

  // ---- 跨季彙總：三分榜與長人三分（以 10 季平均為準；未出賽的季以 0 計）----
  const nameById = new Map(players.map((p) => [p.id, p.name]));
  const teamById = new Map(players.map((p) => [p.id, p.teamId ?? '']));
  interface Agg { att: number[]; made: number[]; gp: number[] }
  const agg = new Map<string, Agg>();
  for (const r of results) {
    for (const l of r.lines) {
      let a = agg.get(l.playerId);
      if (!a) { a = { att: [], made: [], gp: [] }; agg.set(l.playerId, a); }
      a.att.push(l.threeAtt); a.made.push(l.threeMade); a.gp.push(l.gp);
    }
  }
  const meanAtt = (a: Agg) => a.att.reduce((s, v) => s + v, 0) / n;
  const totalAtt = (a: Agg) => a.att.reduce((s, v) => s + v, 0);
  const totalMade = (a: Agg) => a.made.reduce((s, v) => s + v, 0);
  const threeAttAvgTop15 = [...agg.entries()]
    .map(([id, a]) => ({
      name: nameById.get(id) ?? id,
      teamId: teamById.get(id) ?? '',
      meanThreeAtt: Math.round(meanAtt(a) * 10) / 10,
      meanThreeAttPerGame: Math.round((meanAtt(a) / Math.max(1, a.gp.reduce((s, v) => s + v, 0) / n)) * 10) / 10,
      minThreeAtt: Math.min(...a.att),
      maxThreeAtt: Math.max(...a.att),
    }))
    .sort((x, y) => y.meanThreeAtt - x.meanThreeAtt)
    .slice(0, 15);
  // 命中率榜：10 季加權命中率，門檻為每季平均至少 200 次出手（總計 ≥ 200×季數）
  const threePctAvgTop15 = [...agg.entries()]
    .filter(([, a]) => totalAtt(a) >= 200 * n)
    .map(([id, a]) => ({
      name: nameById.get(id) ?? id,
      teamId: teamById.get(id) ?? '',
      threePct: Math.round((totalMade(a) / totalAtt(a)) * 1000) / 10,
      meanThreeAtt: Math.round(meanAtt(a) * 10) / 10,
      totalThreeAtt: totalAtt(a),
      totalThreeMade: totalMade(a),
    }))
    .sort((x, y) => y.threePct - x.threePct)
    .slice(0, 15);
  const bigMenAvg = BIG_MEN_IDS.map((id) => {
    const a = agg.get(id);
    const atts = a?.att ?? [];
    return {
      name: nameById.get(id) ?? id,
      teamId: teamById.get(id) ?? '',
      meanThreeAtt: atts.length > 0 ? Math.round((atts.reduce((s, v) => s + v, 0) / n) * 10) / 10 : 0,
      minThreeAtt: atts.length > 0 ? Math.min(...atts) : 0,
      maxThreeAtt: atts.length > 0 ? Math.max(...atts) : 0,
    };
  });

  console.log(`\n=== 三分出手前 15 名（${n} 季平均整季出手數；括號為各季最低–最高）===`);
  for (const [i, l] of threeAttAvgTop15.entries()) {
    console.log(`${String(i + 1).padStart(2, ' ')}. ${l.name} (${l.teamId})　${fmt(l.meanThreeAtt)} 顆／季（${l.meanThreeAttPerGame}／場；${l.minThreeAtt}–${l.maxThreeAtt}）`);
  }
  console.log(`\n=== 三分命中率前 15 名（${n} 季加權；門檻每季平均 ≥ 200 次出手）===`);
  for (const [i, l] of threePctAvgTop15.entries()) {
    console.log(`${String(i + 1).padStart(2, ' ')}. ${l.name} (${l.teamId})　${fmt(l.threePct)}%（平均 ${fmt(l.meanThreeAtt)} 顆／季）`);
  }
  console.log(`\n=== 代表性長人整季三分出手數（${n} 季平均；括號為各季最低–最高）===`);
  for (const l of bigMenAvg) {
    console.log(`${l.name} (${l.teamId})　${fmt(l.meanThreeAtt)} 顆／季（${l.minThreeAtt}–${l.maxThreeAtt}）`);
  }

  // ---- 關鍵球員：傾向 vs 有效三分佔比 vs 真實（${n} 季平均）----
  const keyPlayersAvg = KEY_PLAYERS.map((k) => {
    const per = results.map((r) => r.keyPlayers.find((x) => x.name === (nameById.get(k.id) ?? k.id))!);
    const meanOf = (f: (x: KeyPlayerSeason) => number) =>
      Math.round((per.reduce((s, x) => s + f(x), 0) / n) * 100) / 100;
    const meanShare = (f: (x: KeyPlayerSeason) => number) =>
      Math.round((per.reduce((s, x) => s + f(x), 0) / n) * 1000) / 1000;
    return {
      name: nameById.get(k.id) ?? k.id,
      teamId: teamById.get(k.id) ?? '',
      tendencyThree: per[0]?.tendencyThree ?? 0,
      effThreeShare: meanShare((x) => x.effThreeShare),
      threePerGame: meanOf((x) => x.threePerGame),
      threeAtt: meanOf((x) => x.threeAtt),
      fgaPerGame: meanOf((x) => x.fgaPerGame),
      ftaPerGame: meanOf((x) => x.ftaPerGame),
      realThreePerGame: k.realThreePerGame,
      realFgaPerGame: k.realFgaPerGame,
      realFtaPerGame: k.realFtaPerGame,
      acceptThree: k.acceptThree,
    };
  });
  const leagueFtaAvg = Math.round((results.reduce((s, r) => s + r.avg.fta, 0) / n) * 10) / 10;
  console.log(`\n=== 關鍵球員：傾向 vs 模擬有效三分佔比 vs 真實（${n} 季平均）===`);
  console.log('球員　傾向三分佔比｜模擬有效佔比｜模擬 3PA／場（真實）｜模擬 FGA／場（真實）｜模擬 FTA／場（真實）｜驗收');
  for (const k of keyPlayersAvg) {
    console.log(
      `${k.name}　${k.tendencyThree}｜${k.effThreeShare}｜${fmt(k.threePerGame)}（${k.realThreePerGame}）｜` +
      `${fmt(k.fgaPerGame)}（${k.realFgaPerGame}）｜${fmt(k.ftaPerGame)}（${k.realFtaPerGame}）｜${k.acceptThree}`,
    );
  }
  console.log(`聯盟平均 FTA：${fmt(leagueFtaAvg)} 次／隊／場（真實 NBA 約 22–23）`);

  // ---- 分差分布與主場勝率（同一次跑的全部比賽）----
  const totalGames = results.reduce((s, r) => s + r.games, 0);
  const marginTotal: MarginBuckets = { '1-5': 0, '6-10': 0, '11-20': 0, '21-30': 0, '30+': 0, maxMargin: 0, over40: 0, meanMargin: 0, marginStd: 0 };
  let pooledSumSq = 0;
  for (const r of results) {
    marginTotal['1-5'] += r.margin['1-5'];
    marginTotal['6-10'] += r.margin['6-10'];
    marginTotal['11-20'] += r.margin['11-20'];
    marginTotal['21-30'] += r.margin['21-30'];
    marginTotal['30+'] += r.margin['30+'];
    marginTotal.over40 += r.margin.over40;
    if (r.margin.maxMargin > marginTotal.maxMargin) marginTotal.maxMargin = r.margin.maxMargin;
    // 匯總標準差：由每季 mean／std 還原 sum 與 sumSq（n＝1230）
    pooledSumSq += r.games * (r.margin.marginStd ** 2 + r.margin.meanMargin ** 2);
  }
  const pooledMean = results.reduce((s, r) => s + r.margin.meanMargin * r.games, 0) / totalGames;
  marginTotal.meanMargin = Math.round(pooledMean * 10) / 10;
  marginTotal.marginStd = Math.round(Math.sqrt(Math.max(0, pooledSumSq / totalGames - pooledMean ** 2)) * 10) / 10;
  const marginPct = (k: keyof Omit<MarginBuckets, 'maxMargin'>) =>
    Math.round((marginTotal[k] / totalGames) * 1000) / 10;
  const totalHomeWins = results.reduce((s, r) => s + r.homeWins, 0);
  const homeWinPctOverall = Math.round((totalHomeWins / totalGames) * 1000) / 10;
  console.log(`\n=== 勝分差分布（${totalGames} 場；NBA 實際：30+ 約 3–5%，40+ 非常少見）===`);
  for (const k of ['1-5', '6-10', '11-20', '21-30', '30+'] as const) {
    console.log(`${k.padEnd(6, ' ')} ${marginTotal[k]} 場　${fmt(marginPct(k))}%`);
  }
  console.log(`最大分差：${marginTotal.maxMargin} 分；40+ 分差：${marginTotal.over40} 場（${fmt((marginTotal.over40 / totalGames) * 100)}%）`);
  console.log(`平均勝分差：${fmt(marginTotal.meanMargin)} 分；分差標準差：${fmt(marginTotal.marginStd)} 分`);
  console.log(`\n=== 主場勝率（目標約 54–58%）===`);
  for (const r of results) {
    const ok = r.homeWinPct >= 54 && r.homeWinPct <= 58;
    console.log(`seed=${r.seed}　${fmt(r.homeWinPct)}%　${ok ? 'OK' : '超出'}`);
  }
  console.log(`10 季合計：${fmt(homeWinPctOverall)}%（${totalHomeWins}／${totalGames}）`);

  // 中位數季：以聯盟平均得分排序取中間（偶數季取下中位數）
  const byPts = [...results].sort((a, b) => a.avg.pts - b.avg.pts);
  const median = byPts[Math.floor((byPts.length - 1) / 2)];
  console.log(`中位數季：seed=${median.seed}（得分 ${fmt(median.avg.pts)}）`);

  const jsonSeasons = results.map(({ lines: _lines, ...rest }) => rest);
  writeFileSync(
    'scripts/calibration-results.json',
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        page: CALIBRATION_PAGE,
        seeds: runSeeds,
        balanceSim: BALANCE.sim,
        balanceTendencies: BALANCE.tendencies,
        targets: TARGETS,
        meanSimSeconds: avgSim,
        medianSeed: median.seed,
        seasons: jsonSeasons,
        averages: Object.fromEntries(rows.map(([label, v]) => [label, v])),
        leagueFtaPerGame: leagueFtaAvg,
        keyPlayersAvg,
        threeAttAvgTop15,
        threePctAvgTop15,
        bigMenThreeAvg: bigMenAvg,
        marginDistribution: {
          totalGames,
          buckets: marginTotal,
          percentages: {
            '1-5': marginPct('1-5'),
            '6-10': marginPct('6-10'),
            '11-20': marginPct('11-20'),
            '21-30': marginPct('21-30'),
            '30+': marginPct('30+'),
          },
          perSeason: results.map((r) => ({ seed: r.seed, ...r.margin })),
        },
        homeWinRate: {
          overallPct: homeWinPctOverall,
          totalHomeWins,
          totalGames,
          perSeason: results.map((r) => ({ seed: r.seed, homeWins: r.homeWins, pct: r.homeWinPct })),
        },
        balanceAdjustments: [...BALANCE_ADJUSTMENTS],
      },
      null,
      2,
    ),
  );
  console.log('結果已寫入 scripts/calibration-results.json');
}

/**
 * 校準頁文案與階段 4 驗收摘要（供遊戲內校準頁讀取；寫入 calibration-results.json 的 page 欄位）：
 * - 標題已改為階段 4 的內容：合約不再是簡化版、自由球員市場已開放，
 *   校準頁除了沿用階段 2 的模擬數據校準（本腳本產出），
 *   同時呈現階段 4 自由球員／薪資／休賽期的十季驗收數字。
 * - stage4Validation 的數字取自 scripts/phase4b-ten-season-results.json
 *   （aggregate；2026-12-08 經濟線第三輪實測，種子 1–10）：
 *   頂級自由球員 10 季 100/100 簽約、明星留人 80%（148/185）、違規 0 項、
 *   最低薪資線補發後仍低於底線 0 隊。數字有變動時以該檔為準同步更新此處。
 */
const CALIBRATION_PAGE = {
  title: '階段 4 校準',
  subtitle: '模擬數據校準（階段 2 基準）＋自由球員／薪資／休賽期十季驗收（階段 4）',
  stage: 4,
  statusLines: [
    '合約已是正式版（真實薪資＋Bird 權利＋中產／底薪例外），不再是簡化版簽約',
    '自由球員市場已開放（休賽期 30 天市場＋續約談判＋讓渡認領）',
    '十季連跑違規 0 項；頂級自由球員 100/100 簽約；明星留人 80%',
  ],
  stage4Validation: {
    source: 'scripts/phase4b-ten-season-results.json',
    topFreeAgentsSigned: '100/100',
    starRetention: '80%（148/185）',
    totalViolations: 0,
    shortfallStillBelowTeams: 0,
  },
} as const;

main();

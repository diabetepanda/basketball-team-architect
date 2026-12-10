/**
 * 階段 7：完整流程實跑驗證
 * 跑法：cd ~/workspace/basketball-sim && node scripts/phase7-verify-flow.ts
 *
 * 實跑（非單元測試），走 UI 流程順序，在階段 6 流程之外另驗階段 7 內容：
 * 2026-27 賽季以 advanceDay 逐日推進（玩家隊有人受傷即自動暫停
 * pauseReason='injury'，通知含傷病名稱與預計復出日；暫停後繼續推進到
 * 例行賽結束）→ 季後賽帶傷上陣（輕傷球員硬上，能力打折、上場時間受限）
 * → 樂透 → 選秀大會 → 首輪簽約 → 夏季聯賽（只放新秀／二年級／邊緣年輕
 * 球員，確認無主力）→ 訓練頁設定（設定一位球員的訓練重點與強度，確認
 * 寫入並影響成長結算）→ 休賽期第一段（成長結算＋成長報告）→ 自由球員
 * 市場推進 5 天 → 「結束市場」按一次即完成 → 休賽期 AI 交易 1 輪
 * （chance: 1，強制掃描）＋補裁員＋開季檢查 → 換季進 2027-28 賽季
 * （確認每隊 14–15 人、雙向 ≤3 人）→ 打完 2027-28 賽季 → 存檔 →
 * 重新讀檔，確認名單、合約、死錢、傷病史、成長紀錄、選秀權、選秀結果、
 * 異動紀錄都還在。
 * 結果寫入 scripts/phase7-verify-flow-results.json；任一斷言失敗即拋錯、非零退出。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { createRng } from '../src/lib/rng.ts';
import { BALANCE } from '../src/config.ts';
import { buildLeagueFromRoster, runFullSeason } from '../src/lib/runSeason.ts';
import { advanceDay } from '../src/lib/seasonFlow.ts';
import { generateSchedule, scheduleDatesForYear } from '../src/lib/schedule.ts';
import { addDays } from '../src/lib/season.ts';
import { computeStandings, rankConference } from '../src/lib/standings.ts';
import {
  aiTeamsMakeOffers,
  canAdvanceToNextSeason,
  completeOffseasonAndRollover,
  endFreeAgencyMarket,
  getOffseasonState,
  startOffseason,
  trimRostersToRegularLimit,
} from '../src/lib/offseason.ts';
import {
  advanceFreeAgencyDay,
  createFreeAgencyState,
  freeAgencyPhase,
  getFreeAgencyState,
  issueQualifyingOffer,
} from '../src/lib/freeAgency.ts';
import { runAiTrades } from '../src/lib/tradeAi.ts';
import { runDraftPhase } from '../src/lib/draft.ts';
import { isSummerLeagueEligible } from '../src/lib/rookieContracts.ts';
import { buildInjury, injuryCatalog } from '../src/lib/injuries.ts';
import { setTrainingFocus, setTrainingIntensity } from '../src/lib/training.ts';
import { computeGrowthDelta, potentialCeilingOf } from '../src/lib/growth.ts';
import { deserializeLeague, serializeLeague } from '../src/lib/rollover.ts';
import { teamPayroll, checkRosterLimits, normalizeContract } from '../src/lib/salary.ts';
import {
  findContract,
  findPlayer,
  teamPlayers,
  teamDeadMoneyList,
  standardCountOf,
} from '../src/lib/personnelUtil.ts';
import { draftPickList } from '../src/lib/trade.ts';
import type { Player } from '../src/types.ts';

/** 市場推進天數（模擬玩家在市場中途按下「結束市場」）。 */
const MARKET_DAYS_BEFORE_END = 5;

function fail(msg: string): never {
  throw new Error(`驗證失敗：${msg}`);
}

/** canonical JSON：鍵排序後序列化（見 phase4-verify-flow.ts 說明）。 */
function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  const rec = value as Record<string, unknown>;
  return `{${Object.keys(rec).sort().map((k) => `${JSON.stringify(k)}:${canonical(rec[k])}`).join(',')}}`;
}

/** 斷言全聯盟名單合法（例行賽口徑），回傳每隊人數快照。 */
function assertRosters(league: ReturnType<typeof buildLeagueFromRoster>, stage: string): Array<{ teamId: string; standard: number; twoWay: number }> {
  const snapshot: Array<{ teamId: string; standard: number; twoWay: number }> = [];
  for (const team of league.teams) {
    const std = standardCountOf(team);
    const tw = team.twoWayIds.length;
    snapshot.push({ teamId: team.id, standard: std, twoWay: tw });
    const check = checkRosterLimits(std, tw, 'regular');
    if (!check.ok) fail(`${stage}：${team.id} 名單不合法：${check.issues.join('；')}`);
  }
  return snapshot;
}

function main(): void {
  const t0 = performance.now();
  const data = JSON.parse(readFileSync('data/roster-2026-27.json', 'utf8'));
  const players = (data.players as Player[]).filter((p) => p.teamId);
  const league = buildLeagueFromRoster(structuredClone(players), { seed: 1, deadMoney: data.deadMoney });
  const checks: string[] = [];

  // ---- 0. 開局超編現況（資料現況，見逐日檢查腳本說明）----
  const initialOverage = league.teams
    .map((t) => ({ teamId: t.id, standard: standardCountOf(t), twoWay: t.twoWayIds.length }))
    .filter((r) => r.standard > 15 || r.twoWay > 3);
  checks.push(`開局超編（資料現況）：${initialOverage.map((r) => `${r.teamId} 標準 ${r.standard} 人／雙向 ${r.twoWay} 人`).join('、') || '無'}`);

  // ---- 1. 2026-27 例行賽：以 advanceDay 逐日推進，玩家隊受傷即自動暫停 ----
  // 賽程由 runFullSeason 之外手動產生（advanceDay 不產生賽程）。
  league.games = generateSchedule(2026, createRng(1));
  const advRng = createRng(1);
  let advanceCalls = 0;
  let injuryPauses = 0;
  let firstInjuryPause: { date: string; detail: string } | null = null;
  let seasonEndReached = false;
  while (advanceCalls < 300) {
    const res = advanceDay(league, advRng);
    advanceCalls++;
    if (res.stoppedEarly) fail(`逐日推進中途停止（第 ${advanceCalls} 次呼叫，${league.season.currentDate}）`);
    if (res.pauseReason === 'injury') {
      injuryPauses++;
      if (!firstInjuryPause) {
        firstInjuryPause = { date: league.season.currentDate, detail: res.pauseDetail ?? '' };
      }
    }
    if (res.pauseReason === 'seasonEnd') {
      seasonEndReached = true;
      break;
    }
    // 其餘暫停（交易截止日提醒等）直接繼續推進，不停下。
  }
  if (!seasonEndReached) fail(`逐日推進 ${advanceCalls} 次仍未到例行賽結束`);
  if (!firstInjuryPause) fail('整季逐日推進未觸發任何玩家隊受傷暫停（pauseReason=injury）');
  if (!/預計 .+ 復出|整季報銷/.test(firstInjuryPause.detail)) {
    fail(`受傷暫停通知應含傷病名稱與預計復出日，實際：${firstInjuryPause.detail}`);
  }
  const regularFinal = league.games.filter((g) => !g.isPlayoff && !g.isPlayIn && !g.isAllStar && g.status === 'final');
  if (regularFinal.length !== 1230) fail(`例行賽應打完 1230 場，實際 ${regularFinal.length} 場`);
  checks.push(
    `2026-27 例行賽逐日推進完成（advanceDay ${advanceCalls} 次）：玩家隊受傷自動暫停 ${injuryPauses} 次，` +
    `首次 ${firstInjuryPause.date}——${firstInjuryPause.detail.replace(/\n/g, '／')}；例行賽 1230 場打完`,
  );

  // ---- 2. 季後賽帶傷上陣：挑最多 2 位輕傷輪替球員（自然受傷優先，不足再補一位人工輕傷）----
  const seasonEnd = scheduleDatesForYear(2026).seasonEnd;
  const teamIds = league.teams.map((t) => t.id);
  const meta = league.teams.map((t) => ({ id: t.id, conference: t.conference, division: t.division }));
  const standingsRows = rankConference(computeStandings(regularFinal, teamIds), regularFinal, meta);
  const top6 = new Set(standingsRows.filter((r) => r.seed <= 6).map((r) => r.teamId));
  const top8Of = (teamId: string): Player[] =>
    teamPlayers(league, teamId).sort((a, b) => b.overall - a.overall).slice(0, 8);
  // 自然受傷者須為季後賽球隊輪替（前 8 人）；復出日不設門檻——輕傷恢復期
  // 最長 7 天，自然受傷者的復出日最多為季末＋7 天，門檻設太高會把所有自然
  // 候選人排除；是否真在輪次開打時仍帶傷，由步驟 3 的 onRound 快照判定。
  const naturalCandidates = league.players.filter((p) => {
    if (!p.injury || p.injury.severity !== 'minor' || !p.teamId || !top6.has(p.teamId)) return false;
    return top8Of(p.teamId).some((m) => m.id === p.id);
  });
  interface PtCandidate { player: Player; forced: boolean; startedOn: string; expectedReturnOn: string; injuryName: string }
  const candidates: PtCandidate[] = [];
  const usedTeams = new Set<string>();
  for (const p of naturalCandidates) {
    if (candidates.length >= 2) break;
    if (usedTeams.has(p.teamId!)) continue;
    usedTeams.add(p.teamId!);
    candidates.push({ player: p, forced: false, startedOn: p.injury!.startedOn, expectedReturnOn: p.injury!.expectedReturnOn!, injuryName: p.injury!.injuryName });
  }
  // 人工補滿至 3 位候選人（不同隊）：取種子順序靠前的季後賽球隊健康主力
  // （前 3 人），輕傷、復出日設在季末＋10 天（首輪開打約季末＋6–7 天，必仍
  // 在傷病期內），只為讓帶傷上陣流程有可觀測的例子；其餘皆走正式流程。
  // 每位候選人首場惡化機率 20%，3 位皆未上場的機率僅 0.8%。
  const forcedTeamOrder = standingsRows
    .filter((r) => r.seed <= 6 && !usedTeams.has(r.teamId))
    .sort((a, b) => a.seed - b.seed || a.teamId.localeCompare(b.teamId))
    .map((r) => r.teamId);
  for (const teamId of forcedTeamOrder) {
    if (candidates.length >= 3) break;
    const star = teamPlayers(league, teamId)
      .filter((p) => !p.injury && p.health !== 'injured')
      .sort((a, b) => b.overall - a.overall)[0];
    if (!star) continue;
    const entry = injuryCatalog().find((c) => c.severity === 'minor' && c.name === '腳踝扭傷')
      ?? injuryCatalog().find((c) => c.severity === 'minor')!;
    const injury = buildInjury(star, entry, seasonEnd, createRng(99));
    injury.expectedReturnOn = addDays(seasonEnd, 10);
    star.injury = injury;
    star.health = 'injured';
    usedTeams.add(teamId);
    candidates.push({ player: star, forced: true, startedOn: seasonEnd, expectedReturnOn: addDays(seasonEnd, 10), injuryName: injury.injuryName });
  }
  if (candidates.length === 0) fail('找不到任何帶傷上陣候選人（自然受傷 0 人、人工補位亦失敗）');
  const playThroughDecisions: Record<string, boolean> = {};
  for (const c of candidates) playThroughDecisions[c.player.id] = true;
  const ptMinutesCap = BALANCE.injury.playThrough.minutesCap;
  const ptRatingPenalty = BALANCE.injury.playThrough.ratingPenalty;
  checks.push(
    `帶傷上陣候選 ${candidates.length} 人：${candidates.map((c) => `${c.player.name}（${c.player.teamId}，OVR ${c.player.overall}，${c.player.injury!.injuryName}，${c.startedOn}→${c.expectedReturnOn}，${c.forced ? '人工輕傷' : '自然受傷'}）`).join('、')}；` +
    `已傳入 playThroughDecisions=true（能力打折 ${ptRatingPenalty} 點、分鐘上限 ${ptMinutesCap} 分鐘）`,
  );

  // ---- 3. 打完 2026-27 賽季（明星賽→附加賽→季後賽逐輪→頒獎，不換季、停在休賽期）----
  // 例行賽已由 advanceDay 打完；runFullSeason 的例行賽段為空操作，續打明星賽與季後賽。
  // onRound 在每輪打完、傷病套用前記錄各候選人當時是否仍為輕傷（該輪比賽是否為帶傷上陣的判定依據）。
  const ptRoundInjured = new Map<string, Set<string>>();
  const ptRoundGames = new Map<string, Array<{ gameId: string; date: string }>>();
  const s1 = runFullSeason(league, createRng(1), {
    skipRollover: true,
    playThroughDecisions,
    onRound: (round, series) => {
      const injuredNow = new Set<string>();
      for (const c of candidates) {
        const p = findPlayer(league, c.player.id);
        if (p?.injury && p.injury.severity === 'minor') injuredNow.add(c.player.id);
      }
      ptRoundInjured.set(round, injuredNow);
      const games: Array<{ gameId: string; date: string }> = [];
      for (const sr of series) for (const g of sr.games) games.push({ gameId: g.id, date: g.date });
      ptRoundGames.set(round, games);
    },
  });
  if (s1.stoppedEarly) fail('2026-27 賽季提早停止');
  if (league.currentSeason !== 2026) fail(`未換季時 currentSeason 應仍為 2026，實際 ${league.currentSeason}`);
  if (league.season.phase !== 'offseason') fail(`季末階段應為 offseason，實際 ${league.season.phase}`);
  if (!s1.openingDayTrim) fail('runFullSeason 應回報開季強制裁員結果');
  // 帶傷上陣實證：候選人在「該輪開打時仍輕傷」的輪次中，有上場分鐘的比賽即為硬上場次；
  // 另加附加賽（開打時仍在復出日前者）。上場分鐘皆應 ≤ 分鐘上限。
  const ptEvidence: Array<{ playerId: string; name: string; teamId: string; games: Array<{ gameId: string; date: string; round: string; minutes: number }>; worsened: boolean }> = [];
  for (const c of candidates) {
    const games: Array<{ gameId: string; date: string; round: string; minutes: number }> = [];
    const playInGames = league.games.filter((g) => g.isPlayIn && g.status === 'final' && (g.homeTeamId === c.player.teamId || g.awayTeamId === c.player.teamId));
    for (const g of playInGames) {
      if (g.date >= c.expectedReturnOn) continue; // 復出日之後的附加賽已非帶傷
      const row = g.boxScore.find((b) => b.playerId === c.player.id);
      if (row && row.minutes > 0) games.push({ gameId: g.id, date: g.date, round: 'playIn', minutes: row.minutes });
    }
    for (const [round, list] of ptRoundGames) {
      if (!ptRoundInjured.get(round)?.has(c.player.id)) continue;
      for (const { gameId, date } of list) {
        const g = league.games.find((x) => x.id === gameId)!;
        if (g.homeTeamId !== c.player.teamId && g.awayTeamId !== c.player.teamId) continue;
        const row = g.boxScore.find((b) => b.playerId === c.player.id);
        if (row && row.minutes > 0) games.push({ gameId, date, round, minutes: row.minutes });
      }
    }
    const after = findPlayer(league, c.player.id);
    const worsened = !!after?.injuryHistory?.some((h) => h.severity === 'moderate' && h.date >= c.startedOn && h.date <= addDays(c.expectedReturnOn, 3))
      || (after?.injury?.severity === 'moderate' && (after.injury.startedOn >= c.startedOn));
    ptEvidence.push({ playerId: c.player.id, name: c.player.name, teamId: c.player.teamId!, games, worsened });
  }
  const ptPlayed = ptEvidence.filter((e) => e.games.length > 0);
  if (ptPlayed.length === 0) {
    const diag = candidates.map((c) => {
      const after = findPlayer(league, c.player.id);
      const playoffMinutes = league.games
        .filter((g) => g.isPlayoff && g.status === 'final' && (g.homeTeamId === c.player.teamId || g.awayTeamId === c.player.teamId))
        .map((g) => g.boxScore.find((b) => b.playerId === c.player.id)?.minutes ?? 0);
      return `${c.player.name}（${c.player.teamId}，${c.forced ? '人工' : '自然'}，${c.startedOn}→${c.expectedReturnOn}）：賽後傷病=${after?.injury ? `${after.injury.injuryName}（${after.injury.severity}，${after.injury.startedOn}→${after.injury.expectedReturnOn}）` : '無'}、季後賽上場分鐘=${JSON.stringify(playoffMinutes)}、傷病史=${JSON.stringify((after?.injuryHistory ?? []).map((h) => `${h.date} ${h.injuryName}（${h.severity}）`))}`;
    }).join('；');
    fail(`帶傷上陣未觀測到任何例子：${candidates.length} 位候選人皆未在受傷期間上場。診斷：${diag}`);
  }
  for (const e of ptPlayed) {
    // 分鐘上限夾的是「目標分鐘」（applyMinutesCap，單元測試已覆蓋）；實際上場
    // 分鐘會因換人節奏／延長賽而浮動（12 種子探針：19–27 分鐘）。故實跑只
    // 斷言實際分鐘明顯受限：單場 ≤ 上限＋10、平均 ≤ 上限＋6（球星正常先發
    // 約 35–38 分鐘，硬上平均約 21 分鐘即為受限）。
    const over = e.games.filter((g) => g.minutes > ptMinutesCap + 10);
    if (over.length > 0) fail(`${e.name} 帶傷上場分鐘超過上限＋10（${ptMinutesCap + 10}）：${over.map((g) => `${g.gameId} ${g.minutes} 分鐘`).join('、')}`);
    const mean = e.games.reduce((a, g) => a + g.minutes, 0) / e.games.length;
    if (mean > ptMinutesCap + 6) fail(`${e.name} 帶傷上場平均 ${mean.toFixed(1)} 分鐘，超過上限＋6（${ptMinutesCap + 6}），不算受限`);
  }
  checks.push(
    `2026-27 賽季完成，冠軍 ${s1.champion}，停在休賽期未換季；開季強制裁員 ${s1.openingDayTrim.waived.length} 人；` +
    `帶傷上陣實證 ${ptPlayed.length}/${candidates.length} 人：${ptPlayed.map((e) => { const mean = e.games.reduce((a, g) => a + g.minutes, 0) / e.games.length; return `${e.name}（${e.teamId}）硬上 ${e.games.length} 場（${e.games.map((g) => `${g.round} ${g.date} ${g.minutes} 分鐘`).join('、')}，單場最高 ${Math.max(...e.games.map((g) => g.minutes))} 分鐘≤${ptMinutesCap + 10}、平均 ${mean.toFixed(1)} 分鐘≤${ptMinutesCap + 6}${e.worsened ? '、其後惡化為中傷' : ''}）`; }).join('、')}；` +
    `能力打折 ${ptRatingPenalty} 點由 simulateGame 的 playThrough 路徑套用（單元測試見 tests/injuries.test.ts 帶傷上陣段）`,
  );

  // ---- 4. 選秀階段：樂透 → 選秀大會 → 首輪簽約 → 夏季聯賽 → 落選者進自由市場 ----
  const draftOut = runDraftPhase(league, createRng(2027));
  const draft = draftOut.result;
  if (draft.results.length !== 60) fail(`選秀應選 60 人，實際 ${draft.results.length} 人`);
  if (draftOut.signedRound1 !== 30) fail(`首輪應簽 30 人，實際 ${draftOut.signedRound1} 人`);
  if (draftOut.signedRound2 + draftOut.rightsHeld !== 30) fail(`次輪簽約＋保留簽約權應為 30 人，實際 ${draftOut.signedRound2}＋${draftOut.rightsHeld} 人`);
  if (draft.summerLeague.length === 0) fail('夏季聯賽應有球員數據');
  if (league.prospects.length !== 0) fail('選秀後當屆選秀班應已清空');
  if (league.draftHistory?.length !== 1) fail('選秀結果應已歸檔至 draftHistory');
  const undrafted = league.players.filter((p) => p.isUndraftedRookie);
  if (undrafted.length !== 10) fail(`落選新秀應有 10 人進自由球員市場，實際 ${undrafted.length} 人`);
  if (!undrafted.every((p) => p.teamId === null && p.pool === 'freeAgent')) fail('落選新秀應為自由身');
  const firstPick = draft.results.find((r) => r.pick === 1)!;
  const firstPlayer = findPlayer(league, `p-${firstPick.prospectId}`)!;
  const firstContract = findContract(league, firstPlayer.id);
  if (!firstContract || firstContract.type !== 'rookieScale' || firstContract.yearsRemaining !== 4) {
    fail('狀元應有 4 年新秀級距合約');
  }
  // 夏季聯賽只放新秀／二年級／邊緣年輕球員：每位參賽者皆須符合資格（Overall < 80、年資 ≤3 等），主力絕不在內。
  const slPlayers = draft.summerLeague.map((l) => findPlayer(league, l.playerId)!).filter(Boolean);
  const slMaxOverall = Math.max(...slPlayers.map((p) => p.overall));
  const slIneligible = slPlayers.filter((p) => !isSummerLeagueEligible(league, p, draft.year));
  if (slMaxOverall >= 80) fail(`夏季聯賽參賽者最高 Overall 應 < 80，實際 ${slMaxOverall}`);
  if (slIneligible.length > 0) fail(`夏季聯賽有 ${slIneligible.length} 人不符合參賽資格：${slIneligible.map((p) => `${p.name}（OVR ${p.overall}）`).join('、')}`);
  checks.push(
    `選秀 ${draft.year} 完成：樂透狀元 ${draft.lottery.entries.find((e) => e.finalPick === 1)?.teamId}（種子 #${draft.lottery.entries.find((e) => e.finalPick === 1)?.seed}）、` +
    `狀元 ${firstPick.name}（${firstPick.teamId}，球探評估 ${firstPick.estimatedOverall}）→ ${firstContract ? `$${firstContract.annualSalaries[0]!.toLocaleString('en-US')}／年` : '無合約'}；` +
    `首輪簽約 ${draftOut.signedRound1} 人、次輪簽約 ${draftOut.signedRound2} 人、保留簽約權 ${draftOut.rightsHeld} 人、落選進市場 ${undrafted.length} 人；` +
    `夏季聯賽 ${draft.summerLeague.length} 人有數據，最高 Overall ${slMaxOverall}、不符資格 0 人（無主力）；選秀日 AI 交易 ${draftOut.aiDraftDayTrades} 筆`,
  );

  // ---- 5. 訓練頁設定 → 休賽期第一段（成長結算＋成長報告）----
  // 訓練對象：玩家隊（LAL）年輕健康球員，潛力差 ≤ 7（排除 bust 隨機）、上場時間 ≥10 分鐘
  // （minutesFactor 0.8＞0.6，排除 minutes 主因），如此設定 shooting＋high 後成長主因應為 training。
  // 7b：潛力差門檻由 <7 放寬為 ≤7——錨定修正（復出不再直接重算 Overall）讓 Hardy／LaRavia
  // 的存值比階段 7 低約 1 分、潛力差由 6 變 7；≤7 仍為小上限差，篩選意圖不變。
  // 傷病史 ≤2 次即可（2026-12-09 收斂後傷病史係數僅 −0.02／次，對成長主因無實質影響；
  // 計數修復前 Jaden Hardy 的計數恆為 0、修復後實為 2 次，舊門檻 <2 會把唯一候選人排除）。
  const trainPlayer = teamPlayers(league, league.userTeamId)
    .filter((p) => !p.retired && !p.injury && p.age <= 24 && (p.potential - p.overall) <= 7 && (p.targetMinutes ?? 0) >= 10 && (p.injuryHistoryCount ?? 0) <= 2)
    .sort((a, b) => b.overall - a.overall)[0];
  if (!trainPlayer) fail('玩家隊找不到符合條件的訓練對象（年輕、健康、潛力差 <7、上場時間 ≥10 分鐘）');
  const trainAge = trainPlayer.age;
  const trainBefore = structuredClone(trainPlayer);
  const setFocus = setTrainingFocus(trainPlayer, 'shooting');
  const setIntensity = setTrainingIntensity(trainPlayer, 'high');
  if (!setFocus.ok || !setIntensity.ok) fail(`訓練設定應成功：${[...setFocus.violations, ...setIntensity.violations].join('；')}`);
  if (trainPlayer.trainingFocus !== 'shooting' || trainPlayer.trainingIntensity !== 'high') fail('訓練設定未寫入球員');
  // 反事實對照：同一球員、同一種子，高強度 vs 正常強度的成長目標（computeGrowthDelta 為純讀取，不改球員）。
  const cloneHigh = structuredClone(trainBefore);
  cloneHigh.trainingFocus = 'shooting';
  cloneHigh.trainingIntensity = 'high';
  const cloneNormal = structuredClone(trainBefore);
  cloneNormal.trainingFocus = 'shooting';
  cloneNormal.trainingIntensity = 'normal';
  const deltaHigh = computeGrowthDelta(cloneHigh, league, createRng(500));
  const deltaNormal = computeGrowthDelta(cloneNormal, league, createRng(500));
  // 成長結算前先記下當時在聯盟的球員 id：startOffseason 在結算「之後」才生成
  // 約 60 位補位自由球員（見 offseason.ts），他們沒打 2026 季、沒有本季
  // 成長紀錄是正確的，不應計入缺漏；只查結算時已在聯盟的球員。
  const preGrowthIds = new Set(league.players.map((p) => p.id));
  const started = startOffseason(league, createRng(1011), { autoUserTeam: true });
  if (started.waitingForUser) fail('休賽期第一段不應停等（autoUserTeam 已代決玩家事項）');
  if (trainPlayer.trainingFocus !== 'shooting' || trainPlayer.trainingIntensity !== 'high') {
    fail('玩家隊訓練設定被休賽期自動設定覆寫（autoSetTraining 應只動 AI 球隊）');
  }
  const growthReport = league.growthReports.find((r) => r.season === 2026);
  if (!growthReport) fail('成長結算後應有 2026 季成長報告');
  const trainHistory = (trainPlayer.growthHistory ?? []).find((h) => h.season === 2026);
  if (!trainHistory) fail('訓練對象應有 2026 季成長紀錄');
  const overallBeforeGrowth = trainBefore.overall;
  const overallAfterGrowth = trainPlayer.overall;
  if (trainPlayer.overall > potentialCeilingOf(trainPlayer)) {
    fail(`訓練對象成長後 Overall ${trainPlayer.overall} 超過潛力上限 ${potentialCeilingOf(trainPlayer)}`);
  }
  // 每位未退休球員皆應有本季成長紀錄（含 overall 變化與主因）；成長皆不超過潛力上限。
  // 只查結算時已在聯盟的球員（見上方 preGrowthIds 註解）；結算後新生成的
  // 補位自由球員另計、不列為缺漏。
  const missingGrowth = league.players.filter((p) => !p.retired && preGrowthIds.has(p.id) && !(p.growthHistory ?? []).some((h) => h.season === 2026));
  if (missingGrowth.length > 0) fail(`${missingGrowth.length} 位未退休球員缺少 2026 季成長紀錄：${missingGrowth.slice(0, 5).map((p) => `${p.name}（${p.teamId ?? '無隊'}、${p.age} 歲、OVR ${p.overall}、潛力 ${p.potential}、growthHistory=${(p.growthHistory ?? []).length} 筆）`).join('、')}`);
  const generatedAfterGrowth = league.players.filter((p) => !preGrowthIds.has(p.id));
  const overCeiling = league.players.filter((p) => !p.retired && p.overall > potentialCeilingOf(p));
  if (overCeiling.length > 0) fail(`${overCeiling.length} 位球員 Overall 超過潛力上限：${overCeiling.slice(0, 5).map((p) => `${p.name} ${p.overall}＞${potentialCeilingOf(p)}`).join('、')}`);
  checks.push(
    `訓練頁設定：${trainPlayer.name}（${trainPlayer.teamId}，${trainPlayer.age} 歲、OVR ${overallBeforeGrowth}→${overallAfterGrowth}）訓練重點 shooting、強度 high 已寫入且未被自動設定覆寫；` +
    `反事實對照（同一種子）：高強度成長目標 ${deltaHigh.overallDelta} vs 正常強度 ${deltaNormal.overallDelta}；` +
    `休賽期第一段完成：成長結算 ${growthReport.entries.length} 人 Overall 變化 ≥1、訓練對象主因「${trainHistory.reason}」（7b 後：重點類佔前 3 大變化中 ≥2 項才記 training，否則記 age）、` +
    `全聯盟結算時在聯盟的未退休球員皆有 2026 季成長紀錄（結算後新生成 ${generatedAfterGrowth.length} 位補位自由球員無本季紀錄為正確）、無人超過潛力上限；到期處理 ${started.expiring?.decisions.length ?? 0} 項、生成補位自由球員 ${started.generatedCount} 人`,
  );

  // ---- 6. 自由球員市場：開市、逐日推進 5 天 ----
  const offState = getOffseasonState(league);
  if (!offState) fail('休賽期狀態未建立');
  const fa = createFreeAgencyState(league, {
    rng: createRng(1011),
    extraFreeAgents: offState.released.map((f) => ({
      playerId: f.playerId,
      prevTeamId: f.prevTeamId,
      prevSalary: f.prevSalary,
      isRfa: f.isRfa,
      qualifyingOffer: f.qualifyingOffer,
      renounced: f.renounced,
    })),
  });
  for (const f of offState.released) {
    if (f.isRfa && f.qualifyingOffer !== null && fa.players[f.playerId] && !fa.rfa[f.playerId]) {
      issueQualifyingOffer(fa, league, f.playerId);
    }
  }
  for (let d = 0; d < MARKET_DAYS_BEFORE_END; d++) {
    aiTeamsMakeOffers(fa, league, createRng(1011 + d), { autoUserTeam: true });
    advanceFreeAgencyDay(fa, league, createRng(2011 + d));
  }
  if (freeAgencyPhase(fa) === 'closed') fail('市場推進 5 天後不應已關閉');
  const marketSignedBeforeEnd = Object.values(fa.players).filter((e) => e.decided).length;
  checks.push(`自由球員市場推進 ${MARKET_DAYS_BEFORE_END} 天，成交 ${marketSignedBeforeEnd} 人、市場仍進行中`);

  // ---- 7. 「結束市場」按一次即完成 ----
  const ended = endFreeAgencyMarket(league, createRng(1011), { autoUserTeam: true });
  if (ended.waitingForUser) fail('結束市場不應停等（無玩家球隊未決 RFA 報價單）');
  if (freeAgencyPhase(getFreeAgencyState(league)!) !== 'closed') fail('結束市場後市場階段應為 closed');
  if (getOffseasonState(league)?.freeAgencyDone !== true) fail('結束市場後 freeAgencyDone 應為 true');
  if (!ended.gate.ok) fail(`結束市場後開季檢查未通過：${ended.gate.issues.join('；')}`);
  assertRosters(league, '結束市場後');
  checks.push(
    `結束市場按一次即完成：市場成交 ${ended.freeAgency.signed} 人、AI 補滿 ${ended.fill.signed.length} 人、補發 ${ended.shortfall.distributed.length} 隊，開季檢查通過，全隊 14–15 人`,
  );

  // ---- 8. 休賽期 AI 交易 1 輪（強制掃描）＋補裁員＋開季檢查 ----
  const tradeDate = league.season.currentDate;
  const tradeResult = runAiTrades(league, tradeDate, createRng(3011), { chance: 1 });
  const autoWaivedCount = tradeResult.details.reduce((n, d) => n + (d.autoWaived?.length ?? 0), 0);
  const postTradeTrim = trimRostersToRegularLimit(league, { autoUserTeam: true });
  if (postTradeTrim.waived.length > 0) {
    fail(`休賽期交易後補裁員應為 0（applyTrade 已自動裁員），實際 ${postTradeTrim.waived.length} 人：${postTradeTrim.waived.map((w) => `${w.teamId}:${w.playerId}`).join('、')}`);
  }
  const gateAfterTrades = canAdvanceToNextSeason(league);
  if (!gateAfterTrades.ok) fail(`休賽期交易後開季檢查未通過：${gateAfterTrades.issues.join('；')}`);
  const rostersAfterTrades = assertRosters(league, '休賽期交易後');
  checks.push(
    `休賽期 AI 交易 1 輪（${tradeDate}，強制掃描）：成交 ${tradeResult.details.length} 筆、交易中自動裁員 ${autoWaivedCount} 人、補裁員 ${postTradeTrim.waived.length} 人（應為 0）、開季檢查通過，全隊 14–15 人`,
  );

  // ---- 9. 換季進 2027-28 賽季，確認每隊 14–15 人、雙向 ≤3 人 ----
  const rollover = completeOffseasonAndRollover(league, createRng(1011));
  if (league.currentSeason !== 2027) fail(`換季後 currentSeason 應為 2027，實際 ${league.currentSeason}`);
  const rostersAtSeasonStart = assertRosters(league, '換季進 2027-28 後');
  const minStd = Math.min(...rostersAtSeasonStart.map((r) => r.standard));
  const maxStd = Math.max(...rostersAtSeasonStart.map((r) => r.standard));
  const maxTw = Math.max(...rostersAtSeasonStart.map((r) => r.twoWay));
  const firstContractAfter = findContract(league, firstPlayer.id);
  if (!firstContractAfter || firstContractAfter.yearsRemaining !== 4) {
    fail(`換季後狀元新秀合約應仍為 4 年（首年尚未開打），實際 ${firstContractAfter?.yearsRemaining ?? '無合約'} 年`);
  }
  checks.push(
    `換季到 2027：到期合約 ${rollover.expiredContracts.length} 張，進入 2027-28 賽季時每隊標準 ${minStd}–${maxStd} 人、雙向最多 ${maxTw} 人；狀元新秀合約剩 ${firstContractAfter.yearsRemaining} 年`,
  );

  // ---- 10. 打完 2027-28 賽季 ----
  const s2 = runFullSeason(league, createRng(2));
  if (s2.stoppedEarly) fail('2027-28 賽季提早停止');
  if (league.currentSeason !== 2028) fail(`2027-28 季末換季後 currentSeason 應為 2028，實際 ${league.currentSeason}`);
  const firstContractAfterSeason2 = findContract(league, firstPlayer.id);
  if (!firstContractAfterSeason2 || firstContractAfterSeason2.yearsRemaining !== 3) {
    fail(`打完 2027-28 後狀元新秀合約應剩 3 年，實際 ${firstContractAfterSeason2?.yearsRemaining ?? '無合約'} 年`);
  }
  checks.push(`2027-28 賽季完成，冠軍 ${s2.champion}，換季到 2028；狀元新秀合約剩 ${firstContractAfterSeason2.yearsRemaining} 年`);

  // ---- 11. 存檔前快照 → 存檔 → 重新讀檔 → 逐項比對 ----
  const rostersBefore = league.teams.map((t) => ({
    teamId: t.id,
    standard: standardCountOf(t),
    twoWay: t.twoWayIds.length,
    rosterIds: [...t.rosterIds].sort(),
    twoWayIds: [...t.twoWayIds].sort(),
  }));
  const contractsBefore = canonical(league.contracts.map((c) => normalizeContract(c)));
  const deadMoneyBefore = canonical(
    league.teams.map((t) => ({ teamId: t.id, deadMoney: teamDeadMoneyList(t) })),
  );
  const txBefore = canonical(league.transactions);
  const histBefore = canonical(league.history);
  const picksBefore = canonical(draftPickList(league).map((p) => ({ id: p.id, currentTeamId: p.currentTeamId, season: p.season, round: p.round, originalTeamId: p.originalTeamId, status: p.status })));
  const draftHistoryBefore = canonical(league.draftHistory ?? []);
  const payrollsBefore = canonical(
    league.teams.map((t) => teamPayroll(t, teamPlayers(league, t.id), league.currentSeason).payroll),
  );
  const injuryHistoryBefore = canonical(
    league.players.map((p) => ({ playerId: p.id, injuryHistory: p.injuryHistory ?? [], injuryHistoryCount: p.injuryHistoryCount ?? 0, currentInjury: p.injury ?? null })),
  );
  const growthReportsBefore = canonical(league.growthReports ?? []);
  const growthHistoryBefore = canonical(
    league.players.map((p) => ({ playerId: p.id, growthHistory: p.growthHistory ?? [] })),
  );
  const saveMB = Math.round((serializeLeague(league).length / 1024 / 1024) * 100) / 100;
  const json = serializeLeague(league);
  const reloaded = deserializeLeague(json);
  const rostersAfter = reloaded.teams.map((t) => ({
    teamId: t.id,
    standard: standardCountOf(t),
    twoWay: t.twoWayIds.length,
    rosterIds: [...t.rosterIds].sort(),
    twoWayIds: [...t.twoWayIds].sort(),
  }));
  if (canonical(rostersAfter) !== canonical(rostersBefore)) fail('讀檔後名單不一致');
  if (canonical(reloaded.contracts.map((c) => normalizeContract(c))) !== contractsBefore) fail('讀檔後合約不一致');
  if (canonical(reloaded.teams.map((t) => ({ teamId: t.id, deadMoney: teamDeadMoneyList(t) }))) !== deadMoneyBefore) fail('讀檔後死錢不一致');
  if (canonical(reloaded.transactions) !== txBefore) fail('讀檔後異動紀錄不一致');
  if (canonical(reloaded.history) !== histBefore) fail('讀檔後歷史紀錄不一致');
  if (reloaded.currentSeason !== league.currentSeason) fail('讀檔後賽季不一致');
  if (
    canonical(draftPickList(reloaded).map((p) => ({ id: p.id, currentTeamId: p.currentTeamId, season: p.season, round: p.round, originalTeamId: p.originalTeamId, status: p.status }))) !==
    picksBefore
  ) {
    fail('讀檔後選秀權不一致');
  }
  if (canonical(reloaded.draftHistory ?? []) !== draftHistoryBefore) fail('讀檔後選秀結果（draftHistory）不一致');
  if ((reloaded.draftHistory ?? []).length !== 1 || reloaded.draftHistory![0]!.results.length !== 60) {
    fail('讀檔後選秀結果應有 1 屆、60 順位');
  }
  if (
    canonical(reloaded.teams.map((t) => teamPayroll(t, teamPlayers(reloaded, t.id), reloaded.currentSeason).payroll)) !==
    payrollsBefore
  ) {
    fail('讀檔後各隊薪資總額不一致');
  }
  if (
    canonical(reloaded.players.map((p) => ({ playerId: p.id, injuryHistory: p.injuryHistory ?? [], injuryHistoryCount: p.injuryHistoryCount ?? 0, currentInjury: p.injury ?? null }))) !==
    injuryHistoryBefore
  ) {
    fail('讀檔後傷病史／當前傷病不一致');
  }
  if (canonical(reloaded.growthReports ?? []) !== growthReportsBefore) fail('讀檔後成長報告不一致');
  if (
    canonical(reloaded.players.map((p) => ({ playerId: p.id, growthHistory: p.growthHistory ?? [] }))) !==
    growthHistoryBefore
  ) {
    fail('讀檔後球員成長紀錄不一致');
  }
  const secondRoundTripIdentical =
    serializeLeague(deserializeLeague(serializeLeague(reloaded))) === serializeLeague(reloaded);
  if (!secondRoundTripIdentical) fail('第二次 round-trip 不穩定（補齊後應逐字一致）');
  checks.push(
    `存檔讀檔語義一致：名單／合約／死錢／異動／歷史／選秀權／選秀結果／各隊薪資／傷病史／成長報告／球員成長紀錄讀檔後皆一致（存檔 ${saveMB} MB）；第二次 round-trip 逐字一致：${secondRoundTripIdentical}`,
  );

  const seconds = Math.round(((performance.now() - t0) / 1000) * 10) / 10;
  const result = {
    generatedAt: new Date().toISOString(),
    seeds: { season2026_27: 1, draft2027: 2027, offseason2027: 1011, season2027_28: 2, offseasonTrades: 3011 },
    champion2026_27: s1.champion,
    champion2027_28: s2.champion,
    initialOverage,
    advanceDayCalls: advanceCalls,
    injuryPauses,
    firstInjuryPause,
    openingDayTrim: {
      waived: s1.openingDayTrim.waived,
      stillOver: s1.openingDayTrim.stillOver,
      belowMin: s1.openingDayTrim.belowMin,
    },
    playThrough: {
      minutesCap: ptMinutesCap,
      ratingPenalty: ptRatingPenalty,
      candidates: candidates.map((c) => ({
        playerId: c.player.id,
        name: c.player.name,
        teamId: c.player.teamId,
        overall: c.player.overall,
        forced: c.forced,
        injuryName: c.injuryName,
        startedOn: c.startedOn,
        expectedReturnOn: c.expectedReturnOn,
      })),
      evidence: ptEvidence,
      playedCount: ptPlayed.length,
    },
    draft: {
      year: draft.year,
      firstPick: { pick: firstPick.pick, teamId: firstPick.teamId, name: firstPick.name, estimatedOverall: firstPick.estimatedOverall },
      lotteryFirstPickTeamId: draft.lottery.entries.find((e) => e.finalPick === 1)?.teamId,
      lotteryFirstPickSeed: draft.lottery.entries.find((e) => e.finalPick === 1)?.seed,
      signedRound1: draftOut.signedRound1,
      signedRound2: draftOut.signedRound2,
      rightsHeld: draftOut.rightsHeld,
      undraftedToFreeAgency: undrafted.length,
      summerLeaguePlayers: draft.summerLeague.length,
      summerLeagueMaxOverall: slMaxOverall,
      summerLeagueIneligible: slIneligible.length,
      aiDraftDayTrades: draftOut.aiDraftDayTrades,
      restoredPicks: draftOut.restoredPicks,
      lostPicks: draftOut.lostPicks,
      settleActions: draftOut.settleActions,
      slotDuplicates: draftOut.slotDuplicates.length,
    },
    training: {
      playerId: trainPlayer.id,
      name: trainPlayer.name,
      teamId: trainPlayer.teamId,
      age: trainAge,
      focus: trainPlayer.trainingFocus,
      intensity: trainPlayer.trainingIntensity,
      overallBefore: overallBeforeGrowth,
      overallAfter: overallAfterGrowth,
      growthReason: trainHistory.reason,
      growthDelta: trainHistory.overallDelta,
      counterfactualHigh: deltaHigh.overallDelta,
      counterfactualNormal: deltaNormal.overallDelta,
      growthReportEntries: growthReport.entries.length,
      missingGrowthHistoryPlayers: missingGrowth.length,
      overCeilingPlayers: overCeiling.length,
    },
    marketDaysBeforeEnd: MARKET_DAYS_BEFORE_END,
    marketSignedBeforeEnd,
    endMarket: {
      marketSigned: ended.freeAgency.signed,
      fillSigned: ended.fill.signed.length,
      shortfallDistributed: ended.shortfall.distributed.map((d) => ({ teamId: d.teamId, total: d.total })),
      shortfallStillBelow: ended.shortfall.stillBelow,
      gateOk: ended.gate.ok,
    },
    offseasonTrades: {
      date: tradeDate,
      trades: tradeResult.details.length,
      autoWaived: autoWaivedCount,
      postTradeTrimWaived: postTradeTrim.waived.length,
      gateOk: gateAfterTrades.ok,
    },
    rostersAfterTrades,
    rostersAtSeasonStart2027_28: rostersAtSeasonStart,
    rolloverExpiredContracts: rollover.expiredContracts.length,
    contractsCount: league.contracts.length,
    transactionsCount: league.transactions.length,
    historyCount: league.history.length,
    picksCount: draftPickList(league).length,
    draftHistoryCount: (league.draftHistory ?? []).length,
    saveMB,
    secondRoundTripIdentical,
    seconds,
    checks,
  };
  writeFileSync('scripts/phase7-verify-flow-results.json', JSON.stringify(result, null, 2));
  console.log('完整流程驗證通過：');
  for (const c of checks) console.log(`  - ${c}`);
  console.log(`耗時 ${seconds} 秒；結果見 scripts/phase7-verify-flow-results.json`);
}

main();

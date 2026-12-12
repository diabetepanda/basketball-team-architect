/**
 * 統一談判（階段 9B）：續約／新秀提前續約／自由球員共用 session。
 * ============================================================
 * - 顯示預期年薪／年限；殺價 0/5/10/20% 同意機率估計表，財務長等級
 *   決定估計誤差（±pp 標示；估計值＝真實機率＋session 固定偏移，
 *   不洩漏實際隨機結果）。
 * - 可調年限、球員選項、球隊選項、NTC：條款影響有效要價
 *   （球員選項降價、球隊選項加價、NTC 降價、年限安全感，參數在
 *   BALANCE.guided.negotiation）。
 * - 出價次數有限（maxRounds）；被拒後球員還價一次，玩家可接受還價
 *   或再出價；談崩進冷卻（自由球員留在市場、續約等冷卻後再談）。
 * - 新秀提前續約：rookieScale 且合約剩 2 年可談（到期前一年），
 *   延長年限接在現約之後；剩 1 年走一般續約（既有行為不回歸）。
 * - 機率函式為純函式；實際結果以種子 RNG 抽並寫入 session 存檔，
 *   讀檔不重抽。
 */
import { BALANCE } from '../config.ts';
import type {
  Contract, GuidedNegotiationSession, League, Player, StaffGrade,
} from '../types.ts';
import {
  buildContract, contractSalaries, displayName, findContract, findPlayer,
  findTeam, recordPersonnelMove, syncPlayerContractSnapshot, teamPlayers,
} from './personnelUtil.ts';
import { validateOffer, type ExceptionKind, type Offer } from './salary.ts';
import {
  expectedSalary, expectedYears, getFreeAgencyState, rosterPhaseForSeasonPhase,
  signPlayerFromOffer, submitOffer,
} from './freeAgency.ts';
import {
  extensionDemand, negotiationCooldownUntil, recordNegotiationFailure,
  setNegotiationCooldown,
} from './negotiation.ts';
import { staffByRole } from './staff.ts';
import { addDays } from './season.ts';
import {
  derivedGuidedRng, nextGuidedRng, recordGuidedHistory,
  requireGuidedState, syncGuidedWeakMaps,
} from './guidedState.ts';

const N = BALANCE.guided.negotiation;

export interface NegotiationTerms {
  years: number;
  playerOption?: boolean;
  teamOption?: boolean;
  noTradeClause?: boolean;
}

/** 條款調整後的有效要價（純函式）：球員選項／NTC 降價、球隊選項加價、
 * 年限比期望長降價（安全感）、比期望短加價。 */
export function effectiveAskingAvg(
  askingAvg: number, askingYears: number, terms: NegotiationTerms,
): number {
  let mult = 1;
  if (terms.playerOption) mult -= N.playerOptionDiscount;
  if (terms.teamOption) mult += N.teamOptionPremium;
  if (terms.noTradeClause) mult -= N.noTradeDiscount;
  mult -= (terms.years - askingYears) * N.yearsPreferencePerYear;
  return Math.round(askingAvg * mult);
}

/**
 * 同意機率（純函式）：出價均薪相對有效要價的殺價幅度線性決定。
 * 殺價 0%（出價＝有效要價）→ baseAcceptAtAsk；殺價 20% → 約 0.28；
 * 溢價（負殺價）→ 接近上限。夾在 [minAccept, maxAccept]。
 */
export function negotiationAcceptProbability(input: {
  askingAvg: number;
  askingYears: number;
  offerAvg: number;
  terms: NegotiationTerms;
}): number {
  const eff = effectiveAskingAvg(input.askingAvg, input.askingYears, input.terms);
  const discount = eff > 0 ? 1 - input.offerAvg / eff : 0;
  const p = N.baseAcceptAtAsk - N.slopePerDiscount * discount;
  return Math.round(Math.max(N.minAccept, Math.min(N.maxAccept, p)) * 1000) / 1000;
}

/** 財務長等級 → 估計誤差（百分點）。 */
export function cfoEstimateErrorPp(grade: StaffGrade): number {
  return N.cfoEstimateErrorPpByGrade[grade] ?? 8;
}

function cfoGradeOf(league: League, teamId: string): StaffGrade {
  const cfo = staffByRole(league, teamId, 'cfo');
  if (!cfo) return 'C';
  return (cfo.skills.finance ?? cfo.potential ?? 'C') as StaffGrade;
}

/** 是否可談新秀提前續約：rookieScale 合約且剩 2 年（到期前一年）。 */
export function isEarlyExtensionEligible(contract: Contract | undefined): boolean {
  return !!contract && contract.type === 'rookieScale' && contract.yearsRemaining === 2;
}

/** 是否可談一般續約：合約剩 1 年，或已到期（0 年且列入 expiredContracts）。 */
export function isExtensionEligible(league: League, player: Player): boolean {
  const contract = findContract(league, player.id);
  if (!contract || !player.teamId) return false;
  if (contract.yearsRemaining === 1) return true;
  return contract.yearsRemaining === 0
    && (league.expiredContracts ?? []).some((e) => e.playerId === player.id);
}

export interface StartNegotiationResult {
  ok: boolean;
  violations: string[];
  session?: GuidedNegotiationSession;
}

/**
 * 開啟（或取回既有未結束的）談判 session。同一球員同一季同一種類
 * 只開一個；已結束（signed/broken 且冷卻中）者回傳違規說明。
 */
export function startGuidedNegotiation(
  league: League,
  input: { playerId: string; kind: GuidedNegotiationSession['kind']; teamId?: string },
): StartNegotiationResult {
  const g = requireGuidedState(league);
  const player = findPlayer(league, input.playerId);
  if (!player) return { ok: false, violations: [`找不到球員 ${input.playerId}`] };
  if (player.retired) return { ok: false, violations: [`${displayName(player)}已退休，不能談判簽約`] };
  const teamId = input.teamId ?? league.userTeamId;
  const id = `neg:${g.seasonYear}:${input.kind}:${input.playerId}:${teamId}`;
  const existing = g.negotiationSessions[id];
  if (existing && (existing.status === 'open' || existing.status === 'countered')) {
    return { ok: true, violations: [], session: existing };
  }
  if (existing && existing.status === 'signed') {
    return { ok: false, violations: [`${displayName(player)}已簽約，談判已結束`] };
  }
  const cooldown = negotiationCooldownUntil(league, input.playerId);
  if (cooldown) {
    return { ok: false, violations: [`與 ${displayName(player)}的談判仍在冷卻期內（至 ${cooldown}）`] };
  }
  let askingAvg: number;
  let askingYears: number;
  let factors: string[] = [];
  if (input.kind === 'freeAgency') {
    if (player.teamId !== null) {
      return { ok: false, violations: [`${displayName(player)}目前仍有球隊，不能以自由球員身分談判`] };
    }
    askingAvg = expectedSalary(player, g.seasonYear);
    askingYears = expectedYears(player);
  } else if (input.kind === 'earlyExtension') {
    const contract = findContract(league, player.id);
    if (!isEarlyExtensionEligible(contract)) {
      return {
        ok: false,
        violations: [`提前續約僅限新秀合約剩 2 年者（到期前一年）；${displayName(player)}目前合約`
          + (contract ? `類型 ${contract.type}、剩 ${contract.yearsRemaining} 年` : '不存在')],
      };
    }
    const demand = extensionDemand(league, player);
    askingAvg = demand.askingAvg;
    askingYears = demand.askingYears;
    factors = demand.factors;
  } else {
    if (!isExtensionEligible(league, player)) {
      return { ok: false, violations: [`${displayName(player)}的合約尚未到期（剩 1 年或已到期才能談續約）`] };
    }
    const demand = extensionDemand(league, player);
    askingAvg = demand.askingAvg;
    askingYears = demand.askingYears;
    factors = demand.factors;
  }
  const grade = cfoGradeOf(league, teamId);
  const errorPp = cfoEstimateErrorPp(grade);
  // 估計偏移：由 session id 派生、固定寫入存檔（±誤差內），與實際抽籤無關。
  const offsetRng = derivedGuidedRng(league, `neg-estimate:${id}`);
  const estimateOffsetPp = Math.round((offsetRng.next() * 2 - 1) * errorPp * 10) / 10;
  const session: GuidedNegotiationSession = {
    id,
    kind: input.kind,
    playerId: input.playerId,
    teamId,
    seasonYear: g.seasonYear,
    askingAvg,
    askingYears,
    factors,
    cfoGrade: grade,
    estimateErrorPp: errorPp,
    estimateOffsetPp,
    roundsLeft: N.maxRounds,
    status: 'open',
    counter: null,
    offers: [],
    cooldownUntil: null,
    pendingAgreement: null,
    createdDate: league.season.currentDate,
    updatedDate: league.season.currentDate,
  };
  g.negotiationSessions[id] = session;
  recordGuidedHistory(league, g.currentStep === 'done' ? 'dynasty' : g.currentStep,
    'negotiationStart', `與 ${displayName(player)}開啟${input.kind === 'freeAgency' ? '自由球員' : input.kind === 'earlyExtension' ? '提前續約' : '續約'}談判（預期均薪 $${askingAvg.toLocaleString('en-US')} × ${askingYears} 年）`);
  syncGuidedWeakMaps(league);
  return { ok: true, violations: [], session };
}

export interface NegotiationView {
  sessionId: string;
  playerId: string;
  playerName: string;
  kind: GuidedNegotiationSession['kind'];
  askingAvg: number;
  askingYears: number;
  factors: string[];
  cfoGrade: StaffGrade;
  estimateErrorPp: number;
  roundsLeft: number;
  status: GuidedNegotiationSession['status'];
  counter: GuidedNegotiationSession['counter'];
  /** 殺價幅度 → 出價均薪與同意機率估計（±estimateErrorPp）。 */
  discountTable: Array<{
    discountPct: number;
    offerAvg: number;
    estimatedAcceptPct: number;
    errorPp: number;
  }>;
  termsEffect: { playerOptionDiscount: number; teamOptionPremium: number; noTradeDiscount: number };
}

/** 談判視圖：機率為估計值（真實機率＋固定偏移），標示 ±pp 誤差。 */
export function guidedNegotiationView(
  league: League, sessionId: string, terms?: NegotiationTerms,
): NegotiationView | null {
  const g = requireGuidedState(league);
  const s = g.negotiationSessions[sessionId];
  if (!s) return null;
  const player = findPlayer(league, s.playerId);
  const t: NegotiationTerms = terms ?? { years: s.askingYears };
  const discountTable = N.discountSteps.map((d) => {
    const offerAvg = Math.round(s.askingAvg * (1 - d));
    const trueP = negotiationAcceptProbability({
      askingAvg: s.askingAvg, askingYears: s.askingYears, offerAvg, terms: t,
    });
    const estimated = Math.max(0, Math.min(100,
      Math.round((trueP * 100 + s.estimateOffsetPp) * 10) / 10));
    return {
      discountPct: d * 100,
      offerAvg,
      estimatedAcceptPct: estimated,
      errorPp: s.estimateErrorPp,
    };
  });
  return {
    sessionId: s.id,
    playerId: s.playerId,
    playerName: player ? displayName(player) : s.playerId,
    kind: s.kind,
    askingAvg: s.askingAvg,
    askingYears: s.askingYears,
    factors: [...s.factors],
    cfoGrade: s.cfoGrade,
    estimateErrorPp: s.estimateErrorPp,
    roundsLeft: s.roundsLeft,
    status: s.status,
    counter: s.counter ? { ...s.counter } : null,
    discountTable,
    termsEffect: {
      playerOptionDiscount: N.playerOptionDiscount,
      teamOptionPremium: N.teamOptionPremium,
      noTradeDiscount: N.noTradeDiscount,
    },
  };
}

function salariesForAvg(avg: number, years: number, exception: ExceptionKind): number[] {
  const raise = exception === 'bird' ? BALANCE.salary.maxRaiseBird : BALANCE.salary.maxRaiseNonBird;
  const step = Math.floor(avg * raise * 0.5);
  const first = avg - Math.floor((step * (years - 1)) / 2);
  return Array.from({ length: years }, (_, i) => first + step * i);
}

function defaultException(league: League, session: GuidedNegotiationSession, player: Player): ExceptionKind {
  if (session.kind !== 'freeAgency') {
    return player.yearsInTeam >= 3 ? 'bird'
      : player.yearsInTeam === 2 ? 'earlyBird'
        : player.yearsInTeam === 1 ? 'nonBird' : 'capSpace';
  }
  const fa = getFreeAgencyState(league);
  const entry = fa?.players[player.id];
  if (entry?.prevTeamId === session.teamId && player.yearsInTeam >= 3) return 'bird';
  return 'capSpace';
}

export interface SubmitNegotiationResult {
  ok: boolean;
  violations: string[];
  accepted?: boolean;
  counter?: GuidedNegotiationSession['counter'];
  status?: GuidedNegotiationSession['status'];
  detail: string;
  /** moratorium 期間談成口頭協議（7/6 起自動簽約）。 */
  pendingAgreement?: boolean;
}

/** 簽下談判合約（接受出價／接受還價共用）。回傳是否完成正式簽約。 */
function signNegotiated(
  league: League,
  session: GuidedNegotiationSession,
  terms: { years: number; annualSalaries: number[]; exception: ExceptionKind; playerOption: boolean; teamOption: boolean; noTradeClause: boolean },
): { ok: boolean; violations: string[]; pendingAgreement?: boolean } {
  const g = requireGuidedState(league);
  const player = findPlayer(league, session.playerId)!;
  const team = findTeam(league, session.teamId)!;
  const date = league.season.currentDate;
  if (session.kind === 'freeAgency') {
    // moratorium：7/6 前只能談，談成先記口頭協議，開簽後自動成交。
    const signingOpens = g.freeAgency?.signingOpensDate;
    if (signingOpens && date < signingOpens) {
      session.pendingAgreement = {
        years: terms.years,
        annualSalaries: [...terms.annualSalaries],
        exception: terms.exception,
        playerOption: terms.playerOption,
        teamOption: terms.teamOption,
        noTradeClause: terms.noTradeClause,
      };
      session.status = 'accepted';
      return { ok: true, violations: [], pendingAgreement: true };
    }
    const fa = getFreeAgencyState(league);
    if (!fa) return { ok: false, violations: ['自由球員市場尚未建立'] };
    const offer: Offer = {
      playerId: player.id, teamId: team.id, years: terms.years,
      annualSalaries: [...terms.annualSalaries], exception: terms.exception,
      playerOption: terms.playerOption, teamOption: terms.teamOption,
    };
    const submitted = submitOffer(fa, league, offer);
    if (!submitted.ok) return { ok: false, violations: submitted.violations };
    const signed = signPlayerFromOffer(fa, league, player.id, offer);
    if (!signed.ok) return { ok: false, violations: signed.violations };
    if (signed.contract && terms.noTradeClause) signed.contract.noTradeClause = true;
    session.status = 'signed';
    return { ok: true, violations: [] };
  }
  // 續約／提前續約：驗證延長部分，合約接在現約之後（提前續約）或取代到期約。
  const offer: Offer = {
    playerId: player.id, teamId: team.id, years: terms.years,
    annualSalaries: [...terms.annualSalaries], exception: terms.exception,
    playerOption: terms.playerOption, teamOption: terms.teamOption,
  };
  const validation = validateOffer(
    { team, players: teamPlayers(league, team.id), seasonYear: g.seasonYear, phase: rosterPhaseForSeasonPhase(league.season.phase) },
    offer,
  );
  if (!validation.ok) return { ok: false, violations: validation.violations };
  const old = findContract(league, player.id);
  const currentSalaries = session.kind === 'earlyExtension' && old
    ? contractSalaries(old).slice(0, old.yearsRemaining)
    : [];
  const allSalaries = [...currentSalaries, ...terms.annualSalaries];
  const avg = Math.round(terms.annualSalaries.reduce((s, v) => s + v, 0) / terms.annualSalaries.length);
  const contract = buildContract({
    id: `contract-${player.id}-guided-${session.kind}-${g.seasonYear}`,
    playerId: player.id,
    teamId: team.id,
    type: terms.exception === 'bird' ? 'bird' : 'standard',
    annualSalaries: allSalaries,
    playerOption: terms.playerOption,
    teamOption: terms.teamOption,
    noTradeClause: terms.noTradeClause,
    exception: terms.exception,
    birdRights: terms.exception === 'bird' ? 'full' : 'none',
    birdYears: player.yearsInTeam,
    signedOn: date,
    extensionDate: date,
    extensionRaisePct: old && contractSalaries(old)[0]
      ? (terms.annualSalaries[0]! - contractSalaries(old)[0]!) / contractSalaries(old)[0]!
      : 0,
  });
  if (!league.contracts) league.contracts = [];
  const idx = old ? league.contracts.findIndex((c) => c.id === old.id) : -1;
  if (idx >= 0) league.contracts[idx] = contract;
  else league.contracts.push(contract);
  if (!team.rosterIds.includes(player.id)) team.rosterIds.push(player.id);
  player.teamId = team.id;
  player.pool = undefined;
  syncPlayerContractSnapshot(player, contract);
  recordPersonnelMove(league, {
    type: 'extension',
    teamIds: [team.id],
    playerIds: [player.id],
    description: `${team.id} 與 ${displayName(player)}${session.kind === 'earlyExtension' ? '提前續約' : '續約'} ${terms.years} 年、均薪 $${avg.toLocaleString('en-US')}`,
    date,
  });
  session.status = 'signed';
  return { ok: true, violations: [] };
}

/**
 * 提交談判出價：機率由純函式計算，隨機結果抽出後先寫入 session
 * （offers 紀錄含 roll）再處理簽約／還價／談崩。
 */
export function submitGuidedNegotiationOffer(
  league: League,
  sessionId: string,
  input: {
    years: number;
    avgAnnual?: number;
    annualSalaries?: number[];
    exception?: ExceptionKind;
    playerOption?: boolean;
    teamOption?: boolean;
    noTradeClause?: boolean;
  },
): SubmitNegotiationResult {
  const g = requireGuidedState(league);
  const session = g.negotiationSessions[sessionId];
  if (!session) return { ok: false, violations: [`找不到談判 session ${sessionId}`], detail: '' };
  if (session.status !== 'open' && session.status !== 'countered') {
    return { ok: false, violations: [`談判已結束（狀態 ${session.status}）`], detail: '' };
  }
  if (session.roundsLeft <= 0) {
    return { ok: false, violations: ['出價次數已用完，請接受還價或結束談判'], detail: '' };
  }
  const player = findPlayer(league, session.playerId);
  if (!player) return { ok: false, violations: ['找不到球員'], detail: '' };
  const exception = input.exception ?? defaultException(league, session, player);
  const annualSalaries = input.annualSalaries
    ?? salariesForAvg(input.avgAnnual ?? session.askingAvg, input.years, exception);
  const avgAnnual = Math.round(annualSalaries.reduce((s, v) => s + v, 0) / annualSalaries.length);
  const terms: NegotiationTerms = {
    years: input.years,
    playerOption: input.playerOption ?? false,
    teamOption: input.teamOption ?? false,
    noTradeClause: input.noTradeClause ?? false,
  };
  // 合法性先驗（不消耗出價次數）：自由球員走 submitOffer 的驗證口徑，
  // 續約走 validateOffer；違規直接回傳，不抽籤。
  const team = findTeam(league, session.teamId)!;
  const probe: Offer = {
    playerId: player.id, teamId: team.id, years: input.years,
    annualSalaries, exception,
    playerOption: terms.playerOption, teamOption: terms.teamOption,
  };
  if (session.kind !== 'freeAgency') {
    const v = validateOffer(
      { team, players: teamPlayers(league, team.id), seasonYear: g.seasonYear, phase: rosterPhaseForSeasonPhase(league.season.phase) },
      probe,
    );
    if (!v.ok) return { ok: false, violations: v.violations, detail: '' };
  }
  const p = negotiationAcceptProbability({
    askingAvg: session.askingAvg, askingYears: session.askingYears,
    offerAvg: avgAnnual, terms,
  });
  const rng = nextGuidedRng(league, `neg-offer:${session.id}`);
  const roll = Math.round(rng.next() * 10000) / 10000;
  const accepted = roll < p;
  session.roundsLeft -= 1;
  session.updatedDate = league.season.currentDate;
  session.offers.push({
    years: input.years, avgAnnual, annualSalaries: [...annualSalaries],
    playerOption: terms.playerOption ?? false,
    teamOption: terms.teamOption ?? false,
    noTradeClause: terms.noTradeClause ?? false,
    exception, acceptProbability: p, roll, accepted,
    date: league.season.currentDate,
  });
  if (accepted) {
    const signed = signNegotiated(league, session, {
      years: input.years, annualSalaries, exception,
      playerOption: terms.playerOption ?? false,
      teamOption: terms.teamOption ?? false,
      noTradeClause: terms.noTradeClause ?? false,
    });
    syncGuidedWeakMaps(league);
    if (!signed.ok) {
      return { ok: false, violations: signed.violations, accepted: true, status: session.status, detail: '球員同意，但簽約驗證失敗' };
    }
    recordGuidedHistory(league, g.currentStep === 'done' ? 'dynasty' : g.currentStep,
      'negotiationAccepted', `${displayName(player)}接受出價（${input.years} 年、均薪 $${avgAnnual.toLocaleString('en-US')}）${signed.pendingAgreement ? '，moratorium 口頭協議，7/6 後正式簽約' : ''}`);
    return {
      ok: true, violations: [], accepted: true, status: session.status,
      pendingAgreement: signed.pendingAgreement ?? false,
      detail: signed.pendingAgreement
        ? `${displayName(player)}同意口頭協議，7/6 起正式簽約`
        : `${displayName(player)}接受出價並簽約`,
    };
  }
  // 被拒：第一次被拒時球員還價一次（介於出價與有效要價之間）。
  if (!session.counter && session.roundsLeft > 0) {
    const eff = effectiveAskingAvg(session.askingAvg, session.askingYears, terms);
    const counterAvg = Math.round(Math.max(avgAnnual, (avgAnnual + eff) / 2));
    session.counter = {
      years: input.years, avgAnnual: counterAvg,
      playerOption: terms.playerOption ?? false,
      teamOption: terms.teamOption ?? false,
      noTradeClause: terms.noTradeClause ?? false,
    };
    session.status = 'countered';
    syncGuidedWeakMaps(league);
    return {
      ok: true, violations: [], accepted: false, counter: session.counter,
      status: session.status,
      detail: `${displayName(player)}拒絕出價，還價 ${input.years} 年、均薪 $${counterAvg.toLocaleString('en-US')}`,
    };
  }
  if (session.roundsLeft <= 0) {
    return breakNegotiation(league, session, player);
  }
  session.status = 'open';
  syncGuidedWeakMaps(league);
  return {
    ok: true, violations: [], accepted: false, status: session.status,
    detail: `${displayName(player)}拒絕出價（剩 ${session.roundsLeft} 次出價機會）`,
  };
}

function breakNegotiation(
  league: League, session: GuidedNegotiationSession, player: Player,
): SubmitNegotiationResult {
  const until = addDays(league.season.currentDate, N.cooldownDays);
  session.status = 'broken';
  session.cooldownUntil = until;
  setNegotiationCooldown(league, player.id, until);
  recordNegotiationFailure(league, player.id);
  syncGuidedWeakMaps(league);
  const g = requireGuidedState(league);
  recordGuidedHistory(league, g.currentStep === 'done' ? 'dynasty' : g.currentStep,
    'negotiationBroken', `與 ${displayName(player)}談判破裂，冷卻至 ${until}`);
  return {
    ok: true, violations: [], accepted: false, status: session.status,
    detail: `談判破裂，冷卻至 ${until}${session.kind === 'freeAgency' ? '；球員留在自由市場' : ''}`,
  };
}

/** 接受球員還價（確定性簽約，不抽籤）。 */
export function acceptGuidedCounterOffer(
  league: League, sessionId: string,
): SubmitNegotiationResult {
  const g = requireGuidedState(league);
  const session = g.negotiationSessions[sessionId];
  if (!session?.counter) {
    return { ok: false, violations: ['沒有可接受的還價'], detail: '' };
  }
  const player = findPlayer(league, session.playerId)!;
  const exception = defaultException(league, session, player);
  const annualSalaries = salariesForAvg(session.counter.avgAnnual, session.counter.years, exception);
  const signed = signNegotiated(league, session, {
    years: session.counter.years, annualSalaries, exception,
    playerOption: session.counter.playerOption,
    teamOption: session.counter.teamOption,
    noTradeClause: session.counter.noTradeClause,
  });
  syncGuidedWeakMaps(league);
  if (!signed.ok) return { ok: false, violations: signed.violations, detail: '接受還價但簽約驗證失敗' };
  return {
    ok: true, violations: [], accepted: true, status: session.status,
    pendingAgreement: signed.pendingAgreement ?? false,
    detail: signed.pendingAgreement
      ? `接受 ${displayName(player)}還價，moratorium 口頭協議，7/6 起正式簽約`
      : `接受 ${displayName(player)}還價並簽約`,
  };
}

/** 結束談判（談崩）：進冷卻，自由球員留在市場。 */
export function endGuidedNegotiation(
  league: League, sessionId: string,
): SubmitNegotiationResult {
  const g = requireGuidedState(league);
  const session = g.negotiationSessions[sessionId];
  if (!session) return { ok: false, violations: [`找不到談判 session ${sessionId}`], detail: '' };
  if (session.status === 'signed' || session.status === 'accepted') {
    return { ok: false, violations: ['談判已達成協議，不能結束'], detail: '' };
  }
  const player = findPlayer(league, session.playerId)!;
  return breakNegotiation(league, session, player);
}

/**
 * moratorium 口頭協議正式簽約（7/6 起由自由市場推進呼叫）：
 * 逐筆 submit+sign，成功者 session 轉 signed；失敗者保留協議並回報。
 */
export function settlePendingAgreements(
  league: League,
): Array<{ playerId: string; ok: boolean; violations: string[] }> {
  const g = requireGuidedState(league);
  const out: Array<{ playerId: string; ok: boolean; violations: string[] }> = [];
  for (const session of Object.values(g.negotiationSessions)) {
    if (!session.pendingAgreement || session.status !== 'accepted') continue;
    const pa = session.pendingAgreement;
    const signed = signNegotiated(league, session, {
      years: pa.years, annualSalaries: pa.annualSalaries,
      exception: pa.exception as ExceptionKind,
      playerOption: pa.playerOption, teamOption: pa.teamOption,
      noTradeClause: pa.noTradeClause,
    });
    if (signed.ok && !signed.pendingAgreement) {
      session.pendingAgreement = null;
      out.push({ playerId: session.playerId, ok: true, violations: [] });
    } else {
      out.push({ playerId: session.playerId, ok: false, violations: signed.violations });
    }
  }
  syncGuidedWeakMaps(league);
  return out;
}

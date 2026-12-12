/**
 * 戰術系統（階段 8）
 * ============================================================
 * 戰術設定結構沿用 types.ts Tactics（已存在）：
 * - 進攻：pace（節奏 0–100）、threePointTendency（三分傾向 0–100）、
 *   playMix（擋拆／低位／切入／傳導比重，加總 100）；
 * - 防守：scheme（人盯人／區域／全場壓迫）、switchRate（換防）、
 *   doubleTeam（包夾頻率）、protectPaint（側重禁區）、contestThree（側重三分）；
 * - 球員角色：roles（playerId → firstOption／playmaker／threeAndD／
 *   defender／benchScorer／role）。
 *
 * 設計原則（見 phase8-design.md §3）：
 * - 每個選項都有代價，沒有永遠最好的設定：三分傾向高但射手少時效果差；
 *   包夾多提升對手失誤、但自身犯規增加；區域聯防護禁區、但放三分；
 *   快節奏多回合、但疲勞與失誤上升（以命中率小幅折抵體現）。
 * - 總教練戰術能力影響執行效果；總教練偏好風格與玩家設定戰術不符時打折。
 * - AI 球隊依陣容自動選擇合理戰術（autoTacticsForTeam）。
 * - 全部影響以命中率百分點（pp）計，合計夾在 ±BALANCE.tactics.totalFgDeltaMax。
 */
import { BALANCE } from '../config.ts';
import type { League, Player, Staff, Tactics, TacticsStyle, Team } from '../types.ts';
import { staffBonusBreakdown, staffByRole } from './staff.ts';
import { findTeam, teamPlayers } from './personnelUtil.ts';
import { defaultRotation } from './rotation.ts';

const T = BALANCE.tactics;

export type DefenseScheme = 'man' | 'zone' | 'press';

/** 戰術風格中文對照（階段 9B 修正回合：介面不得露出 fastThree 等代碼）。 */
export const TACTICS_STYLE_ZH: Record<TacticsStyle, string> = {
  fastThree: '快節奏三分',
  post: '低位進攻',
  defense: '防守優先',
  balanced: '均衡',
};

export function tacticsStyleZh(style: string | null | undefined): string {
  if (!style) return TACTICS_STYLE_ZH.balanced;
  return TACTICS_STYLE_ZH[style as TacticsStyle] ?? style;
}

/** 戰術風格判定（由設定推導，供教練風格比對用）。 */
export function tacticsStyleOf(tactics: Tactics): TacticsStyle {
  if (tactics.threePointTendency >= 65 && tactics.pace >= 60) return 'fastThree';
  if (tactics.playMix.post >= 35) return 'post';
  if (tactics.defense.scheme !== 'man' || tactics.defense.doubleTeam >= 60) return 'defense';
  return 'balanced';
}

/** 戰術設定驗證（非法值回傳錯誤清單；合法回傳空陣列）。 */
export function validateTactics(tactics: Tactics): string[] {
  const issues: string[] = [];
  const range = (v: number, lo: number, hi: number, name: string) => {
    if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi) {
      issues.push(`${name}須在 ${lo}–${hi} 之間，實際為 ${v}`);
    }
  };
  range(tactics.pace, 0, 100, '節奏');
  range(tactics.threePointTendency, 0, 100, '三分傾向');
  const mix = tactics.playMix;
  for (const k of ['pickAndRoll', 'post', 'drive', 'motion'] as const) range(mix[k], 0, 100, `進攻比重 ${k}`);
  const sum = mix.pickAndRoll + mix.post + mix.drive + mix.motion;
  if (Math.abs(sum - 100) > 0.01) issues.push(`進攻比重加總須為 100，實際為 ${sum}`);
  if (!['man', 'zone', 'press'].includes(tactics.defense.scheme)) {
    issues.push(`防守體系須為 man／zone／press，實際為 ${tactics.defense.scheme}`);
  }
  range(tactics.defense.switchRate, 0, 100, '換防率');
  range(tactics.defense.doubleTeam, 0, 100, '包夾頻率');
  range(tactics.defense.protectPaint, 0, 100, '禁區保護');
  range(tactics.defense.contestThree, 0, 100, '三分干擾');
  return issues;
}

/** 設定球隊戰術（驗證後寫入 Team.tactics；非法不寫入）。 */
export function setTeamTactics(team: Team, tactics: Tactics): { ok: boolean; issues: string[] } {
  const issues = validateTactics(tactics);
  if (issues.length > 0) return { ok: false, issues };
  team.tactics = {
    pace: tactics.pace,
    threePointTendency: tactics.threePointTendency,
    playMix: { ...tactics.playMix },
    defense: { ...tactics.defense },
    roles: { ...tactics.roles },
  };
  return { ok: true, issues: [] };
}

export interface TacticsFit {
  /** 陣容三分能力（輪替球員 threePoint 能力按目標分鐘加權，0–100）。 */
  rosterThreeAbility: number;
  /** 陣容內線能力（postControl＋closeShot 加權，0–100）。 */
  rosterInsideAbility: number;
  /** 陣容速度（speed 加權，0–100）。 */
  rosterSpeed: number;
  /** 陣容防守能力（perimeter＋interior 加權，0–100）。 */
  rosterDefense: number;
  /** 配合度 0–1（1＝完全配合）：三分傾向、內線比重、節奏三項落差的平均。 */
  fit: number;
  /** 配合說明（繁中，供戰術頁顯示）。 */
  notes: string[];
}

/**
 * 戰術與陣容配合度：三分傾向 vs 陣容三分能力、內線比重 vs 內線能力、
 * 節奏 vs 陣容速度，三項落差（0–100 尺度）各扣分；落差 0 時配合度 1。
 */
export function tacticsFit(players: Player[], rotationMinutes: Record<string, number>, tactics: Tactics): TacticsFit {
  const notes: string[] = [];
  const byId = new Map(players.map((p) => [p.id, p]));
  const ids = Object.keys(rotationMinutes).filter((id) => byId.has(id) && (rotationMinutes[id] ?? 0) > 0);
  const totalMin = ids.reduce((s, id) => s + (rotationMinutes[id] ?? 0), 0) || 1;
  const wavg = (key: (p: Player) => number): number =>
    ids.reduce((s, id) => s + key(byId.get(id)!) * (rotationMinutes[id] ?? 0), 0) / totalMin;
  const rosterThreeAbility = wavg((p) => p.ratings.threePoint);
  const rosterInsideAbility = wavg((p) => (p.ratings.postControl + p.ratings.closeShot) / 2);
  const rosterSpeed = wavg((p) => p.ratings.speed);
  const rosterDefense = wavg((p) => (p.ratings.perimeterDefense + p.ratings.interiorDefense) / 2);
  const threeGap = Math.abs(tactics.threePointTendency - rosterThreeAbility);
  // 低位比重目標＝內線能力×0.4（內線越強越該多打低位，與 autoTacticsForTeam
  // 同一公式；修正回合前此處寫 (100−內線)×0.4，方向與自動戰術相反，
  // 使自動戰術開局就被扣配合分）。
  const insideGap = Math.abs(tactics.playMix.post - rosterInsideAbility * 0.4);
  const paceGap = Math.abs(tactics.pace - rosterSpeed);
  const fit = Math.max(0, 1 - (threeGap + insideGap + paceGap) / 300);
  if (threeGap > 25) {
    notes.push(tactics.threePointTendency > rosterThreeAbility
      ? `三分傾向 ${tactics.threePointTendency} 高於陣容三分能力 ${Math.round(rosterThreeAbility)}，射手不足、三分效率打折`
      : `陣容三分能力 ${Math.round(rosterThreeAbility)} 高於三分傾向 ${tactics.threePointTendency}，外線火力未充分利用`);
  }
  if (insideGap > 20) notes.push(`低位比重 ${tactics.playMix.post} 與陣容內線能力 ${Math.round(rosterInsideAbility)} 不匹配`);
  if (paceGap > 25) {
    notes.push(tactics.pace > rosterSpeed
      ? `節奏 ${tactics.pace} 快於陣容速度 ${Math.round(rosterSpeed)}，快攻效率打折`
      : `陣容速度 ${Math.round(rosterSpeed)} 高於節奏 ${tactics.pace}，轉換進攻未充分利用`);
  }
  if (notes.length === 0) notes.push('戰術與陣容配合良好');
  return { rosterThreeAbility, rosterInsideAbility, rosterSpeed, rosterDefense, fit, notes };
}

export interface TacticsGameModifier {
  /** 命中率加減（小數，如 0.02＝＋2pp；已含教練執行＋風格＋配合，夾 ±totalFgDeltaMax）。 */
  fgDelta: number;
  /** 三分出手佔比加減（小數，如 ＋0.07＝三分佔比 ＋7pp；跟隨三分傾向設定，50 為中性）。 */
  threeShareDelta: number;
  /** 回合數加減（節奏造成，夾 ±pacePossessionMax）。 */
  possessionDelta: number;
  /** 對手失誤率加減（包夾造成，每回合機率）。 */
  oppTurnoverDelta: number;
  /** 自身犯規率加減（包夾代價，每回合機率）。 */
  ownFoulDelta: number;
  /** 明細（供測試與戰術頁顯示；介面直接顯示這些欄位，勿自行重算）：
   * fgDelta = clamp(coachExecution + styleMismatch + fitPenalty, ±totalFgDeltaMax)；
   * fitPenalty = −min(fitPenaltyMax, (threeGap+insideGap+paceGap)/10 × fitPenaltyPerGap)。 */
  detail: {
    coachExecution: number; assistantExecution: number; styleMismatch: number; fitPenalty: number;
    /** 配合度 0–1（tacticsFit.fit）。 */
    fit: number;
    threeGap: number; insideGap: number; paceGap: number;
    rosterThreeAbility: number; rosterInsideAbility: number; rosterSpeed: number;
  };
}

/**
 * 單場戰術修正（供 sim.ts 用）：
 * - 教練執行：總教練進攻／防守平均等級 → fgDelta（見 staff.ts）；
 * - 風格不符：總教練偏好風格 ≠ 戰術風格時 −styleMismatchPenalty；
 * - 配合：三分／內線／節奏落差 → fitPenalty（每 10 點落差扣 fitPenaltyPerGap）；
 * - 三分佔比：跟隨三分傾向設定（50 為中性）；射手不足時效率由配合懲罰打折；
 * - 節奏：pace 偏離 50 時回合數微調；包夾：對手失誤＋、自身犯規＋。
 * 無總教練／無戰術時回傳全零修正（不影響舊比賽）。
 */
export function tacticsGameModifier(
  players: Player[],
  rotationMinutes: Record<string, number>,
  tactics: Tactics,
  coach: Staff | undefined,
  date?: string,
  league?: League,
): TacticsGameModifier {
  const fit = tacticsFit(players, rotationMinutes, tactics);
  const threeGap = Math.abs(tactics.threePointTendency - fit.rosterThreeAbility);
  const insideGap = Math.abs(tactics.playMix.post - fit.rosterInsideAbility * 0.4);
  const paceGap = Math.abs(tactics.pace - fit.rosterSpeed);
  const totalGap = threeGap + insideGap + paceGap;
  const fitPenalty = -Math.min(T.fitPenaltyMax, (totalGap / 10) * T.fitPenaltyPerGap);
  let coachExecution = 0;
  let assistantExecution = 0;
  let styleMismatch = 0;
  if (coach) {
    if (league) {
      const bonuses = staffBonusBreakdown(league, coach.teamId ?? '', date);
      coachExecution = bonuses.coachExecutionFgDelta;
      // 階段 10：助理教練執行與總教練同列戰術執行，合計仍受
      // totalFgDeltaMax 總上限約束（戰術總影響不變大）。
      assistantExecution = bonuses.assistantExecutionFgDelta;
    } else {
      // 無聯盟上下文時以等級直算（測試用）：(平均分 − 2) × 0.01，夾 ±0.03。
      const scores = ['offense', 'defense'].map((k) => {
        const g = coach.skills[k] ?? coach.potential;
        return ({ F: 0, D: 1, C: 2, B: 3, A: 4, 'A+': 5 } as Record<string, number>)[g] ?? 2;
      });
      const avg = (scores[0]! + scores[1]!) / 2;
      coachExecution = Math.max(-T.coachExecutionMax, Math.min(T.coachExecutionMax, (avg - 2) * T.coachExecutionPerScore));
    }
    const style = tacticsStyleOf(tactics);
    if (coach.style && coach.style !== 'balanced' && style !== 'balanced' && coach.style !== style) {
      styleMismatch = -T.styleMismatchPenalty;
    }
  }
  const fgDelta = Math.max(-T.totalFgDeltaMax, Math.min(T.totalFgDeltaMax, coachExecution + assistantExecution + styleMismatch + fitPenalty));
  // 三分佔比跟隨傾向設定（50 為中性）：傾向高多投三分、傾向低少投；
  // 射手不足時效率由 fitPenalty 打折，不另行壓低出手數。
  const threeShareDelta = Math.max(-T.threeShareMax, Math.min(T.threeShareMax,
    ((tactics.threePointTendency - 50) / 100) * T.threeShareTendencyScale));
  const possessionDelta = Math.max(-T.pacePossessionMax, Math.min(T.pacePossessionMax, ((tactics.pace - 50) / 10) * T.pacePossessionPer10));
  const oppTurnoverDelta = (tactics.defense.doubleTeam / 10) * T.doubleTeamTurnoverPer10;
  const ownFoulDelta = (tactics.defense.doubleTeam / 10) * T.doubleTeamFoulPer10;
  return {
    fgDelta, threeShareDelta, possessionDelta, oppTurnoverDelta, ownFoulDelta,
    detail: {
      coachExecution, assistantExecution, styleMismatch, fitPenalty,
      fit: fit.fit, threeGap, insideGap, paceGap,
      rosterThreeAbility: fit.rosterThreeAbility,
      rosterInsideAbility: fit.rosterInsideAbility,
      rosterSpeed: fit.rosterSpeed,
    },
  };
}

/**
 * AI 球隊自動選擇合理戰術（依陣容）：
 * - 三分傾向＝陣容三分能力（夾 20–80）；
 * - 節奏＝陣容速度（夾 30–80）；
 * - 低位比重＝內線能力高者多打低位（夾 10–40），其餘分給擋拆／切入／傳導；
 * - 防守：防守能力 ≥78 用人盯人＋高換防，禁區強者護禁區、外線強者重三分干擾；
 *   防守差者用區域聯防補位。
 * - 角色：Overall 最高者為第一得分點、組織最高者為組織者、3D 為三分＋防守
 *   皆 ≥75 者、防守專家為防守最高者、板凳火力為替補得分最高者。
 */
export function autoTacticsForTeam(league: League, teamId: string): Tactics {
  const team = findTeam(league, teamId);
  const players = teamPlayers(league, teamId);
  // 開局 Team.rotation.targetMinutes 為空（auto 輪替，實際輪替由
  // defaultRotation 現算）：直接讀空物件會讓陣容能力全算 0、全聯盟
  // 自動戰術都變成 pace 30／三分 20（修正回合發現）。空時用預設輪替。
  const rawRotation = team?.rotation.targetMinutes ?? {};
  const rotation = Object.keys(rawRotation).length > 0
    ? rawRotation
    : defaultRotation(players).targetMinutes;
  const fit = tacticsFit(players, rotation, team?.tactics ?? defaultTactics());
  const three = Math.round(Math.max(20, Math.min(80, fit.rosterThreeAbility)));
  const pace = Math.round(Math.max(30, Math.min(80, fit.rosterSpeed)));
  const post = Math.round(Math.max(10, Math.min(40, fit.rosterInsideAbility * 0.4)));
  const rest = 100 - post;
  const playMix = {
    pickAndRoll: Math.round(rest * 0.4),
    post,
    drive: Math.round(rest * 0.35),
    motion: Math.round(rest * 0.25),
  };
  // 四捨五入後補齊 100。
  playMix.motion += 100 - (playMix.pickAndRoll + playMix.post + playMix.drive + playMix.motion);
  const scheme: DefenseScheme = fit.rosterDefense >= 78 ? 'man' : 'zone';
  const defense = {
    scheme,
    switchRate: scheme === 'man' ? 65 : 30,
    doubleTeam: fit.rosterDefense >= 80 ? 35 : 20,
    protectPaint: Math.round(Math.max(30, Math.min(80, fit.rosterInsideAbility))),
    contestThree: Math.round(Math.max(30, Math.min(80, fit.rosterThreeAbility))),
  };
  const roles: Record<string, 'firstOption' | 'playmaker' | 'threeAndD' | 'defender' | 'benchScorer' | 'role'> = {};
  const sorted = [...players].sort((a, b) => b.overall - a.overall);
  if (sorted[0]) roles[sorted[0].id] = 'firstOption';
  const playmaker = [...players].sort((a, b) => b.ratings.passingVision - a.ratings.passingVision)[0];
  if (playmaker && !roles[playmaker.id]) roles[playmaker.id] = 'playmaker';
  for (const p of players) {
    if (roles[p.id]) continue;
    if (p.ratings.threePoint >= 75 && p.ratings.perimeterDefense >= 75) roles[p.id] = 'threeAndD';
    else if (p.ratings.perimeterDefense >= 80 || p.ratings.interiorDefense >= 80) roles[p.id] = 'defender';
    else roles[p.id] = 'role';
  }
  const bench = sorted.filter((p) => !team?.rotation.starters.includes(p.id));
  if (bench[0] && !roles[bench[0].id]) roles[bench[0].id] = 'benchScorer';
  return { pace, threePointTendency: three, playMix, defense, roles };
}

/** 預設戰術（開局／無戰術時用）。 */
export function defaultTactics(): Tactics {
  return {
    pace: 50,
    threePointTendency: 50,
    playMix: { pickAndRoll: 25, post: 25, drive: 25, motion: 25 },
    defense: { scheme: 'man', switchRate: 50, doubleTeam: 0, protectPaint: 50, contestThree: 50 },
    roles: {},
  };
}

/**
 * 為全聯盟所有球隊（含玩家隊）套用自動戰術（開局用）。
 * 修正回合：玩家隊預設戰術與 AI 用同一套 autoTacticsForTeam 邏輯，
 * 不一開始就因 defaultTactics 與陣容不配合被扣分；玩家之後可手動調。
 */
export function applyAutoTacticsToAllTeams(league: League): void {
  for (const team of league.teams) {
    team.tactics = autoTacticsForTeam(league, team.id);
  }
}

/** 舊名（相容保留）：行為同 applyAutoTacticsToAllTeams，含玩家隊。 */
export function applyAutoTacticsToAiTeams(league: League): void {
  applyAutoTacticsToAllTeams(league);
}

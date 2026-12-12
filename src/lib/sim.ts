/**
 * 回合制比賽模擬（階段 2）
 * ============================================================
 * 用法：simulateGame(input, rng, { includePlayByPlay })。
 * - 回合制：每場先依 BALANCE.sim.possessionsBase 決定兩隊共用的回合數
 *   （真實籃球兩隊回合數基本相同；各自獨立抽會憑空放大分差變異），
 *   再逐回合模擬（持球 → 傳球／失誤 → 出手 → 籃板 → 犯規罰球 → 換人）。
 * - 亂數只用傳入的 Rng（createRng），絕不用 Math.random，
 *   同一種子、同一輸入 → 完全同一結果。
 * - 能力值一律用 32 項細項 ratings；Overall 只用於持球權重次要調節與換人優先順序。
 * - 出手權重改用 Player.tendencies（usage＋五種出手比例，見 ratings.ts computeTendencies）：
 *   持球／出手以 usage 為主加權，出手方式以傾向比例為主抽，能力值只作輕微調節。
 *   舊版直接拿 threePct 換算的能力值當出手權重，中鋒會因三分命中率高就亂投三分（已修正）。
 *   無 tendencies 的舊存檔／舊匯入，開場時以 computeTendencies 即時補算，不壞檔。
 * - 輪替硬性把關：任一隊目標分鐘總和 ≠ 240 時拒絕執行（見 canSimulate）。
 *   UI 接法：按鈕 disabled 用 canSimulate(plan).ok，提示文字用 issues.join('；')。
 * - 主場優勢以主隊命中率微幅加成實現，不直接加分。
 * - 所有平衡係數皆在 BALANCE.sim（src/config.ts），本檔不留散落常數；
 *   僅 QUARTER_MINUTES（NBA 規則 12 分鐘）與 MIN_QUARTER_REMAINING_FOR_SUB_SEC
 *   （換人防呆下限）留在本檔，因其為規則／實作常數而非調校係數。
 */

import { BALANCE } from '../config.ts';
import type { Game, GameEvent, Player, PlayerBoxScore, PlayerTendencies, Position, Ratings, Staff, Tactics } from '../types.ts';
import { rollInjury, type GameInjury } from './injuries.ts';
import { computeTendencies, estimateTeamPpg } from './ratings.ts';
import { createRng, hashSeed } from './rng.ts';
import { validateTargetMinutes } from './rotation.ts';
import type { Rng } from './rng.ts';
import { tacticsGameModifier, type TacticsGameModifier } from './tactics.ts';

// ------------------------------------------------------------------ 規則／實作常數（非調校係數，留在本檔）
/** 單節分鐘數（NBA 規則） */
const QUARTER_MINUTES = 12;
/** 換人時本節剩餘時間少於此秒數就不換人（避免球員只上場幾秒、box score 只有 0 分鐘） */
const MIN_QUARTER_REMAINING_FOR_SUB_SEC = 60;

// ------------------------------------------------------------------ 輸入／輸出型別
export interface RotationPlan {
  starters: string[];
  benchOrder: string[];
  targetMinutes: Record<string, number>;
}

export interface SimTeamInput {
  teamId: string;
  players: Player[];
  rotation: RotationPlan;
  isBackToBack: boolean;
  /** 階段 8：球隊戰術設定（未傳時不套用戰術修正，舊比賽不受影響）。 */
  tactics?: Tactics;
  /** 階段 8：總教練（戰術執行與風格比對用；未傳時不套用教練修正）。 */
  coach?: Staff;
  /** 階段 8：預先算好的戰術修正（流程層以聯盟上下文算出、含在職門檻；
   * 未傳時由 makeTeamState 以等級直算）。 */
  tacticsMod?: TacticsGameModifier;
  /** 階段 8：士氣／化學反應命中率加減（小數，如 0.02＝＋2pp；見 morale.ts
   * simEffectForTeam，夾 ±0.7pp，修正回合）。 */
  moraleChemPct?: number;
  /** 階段 8：訓練員受傷機率乘數（見 staff.ts；未傳時為 1.0）。 */
  trainerInjuryFactor?: number;
  /** 階段 8：訓練員復原天數乘數（未傳時為 1.0）。 */
  trainerRecoveryFactor?: number;
}

export interface SimGameInput {
  gameId: string;
  date: string;
  season: number;
  home: SimTeamInput;
  away: SimTeamInput;
}

export interface SimResult {
  game: Game;
  playByPlay: string[];
  /** 階段 7：本場比賽中受傷的球員（退場時間與傷病內容；流程層據此套用
   * 到聯盟，見 injuries.ts applyGameInjuries）。無受傷時為空陣列。
   * 注意：Game.events 只在 includePlayByPlay 時寫入（舊行為不變），
   * 機器可讀的傷病紀錄以此欄位為準。 */
  injuries: GameInjury[];
}

// ------------------------------------------------------------------ 內部型別與小工具
type PlayType = 'three' | 'midRange' | 'drive' | 'post';

const POSITION_ORDER: Position[] = ['PG', 'SG', 'SF', 'PF', 'C'];

const PLAY_TYPE_ZH: Record<PlayType, string> = {
  three: '三分',
  midRange: '中距離跳投',
  drive: '切入上籃',
  post: '低位單打',
};

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/** 依權重隨機挑一個（權重皆為 0 時退回均勻挑選） */
function weightedPick<T>(rng: Rng, items: readonly T[], weight: (item: T) => number): T {
  let total = 0;
  for (const item of items) total += Math.max(0, weight(item));
  if (total <= 0) return rng.pick(items);
  let r = rng.next() * total;
  for (const item of items) {
    r -= Math.max(0, weight(item));
    if (r <= 0) return item;
  }
  return items[items.length - 1];
}

/**
 * 球員綜合能力（球隊強度的一員，見 teamStrength）：
 * (投籃能力均值 + 防守能力均值) / 2；投籃 = threePoint／midRange／layup／
 * closeShot／postControl／drivingDunk 六項均值，防守 = interiorDefense／
 * perimeterDefense 兩項均值。只用與「把球投進、把對手防下來」直接相關的
 * 能力值——Overall 還含籃板／體能／心理等在模擬裡不主導勝負的成分，
 * 以 Overall 當強度會低估投籃聯盟最佳的球隊（診斷報告 §6.3：LAL 前 8 人
 * Overall 僅 82.0，但投籃能力 76.38 為全聯盟最高、例行賽卻多次拿第 1 種子），
 * 與模擬自身的物理打架；故強度以投籃＋防守複合為準。
 */
const SHOOTING_KEYS: Array<keyof Ratings> = ['threePoint', 'midRange', 'layup', 'closeShot', 'postControl', 'drivingDunk'];
const DEFENSE_KEYS: Array<keyof Ratings> = ['interiorDefense', 'perimeterDefense'];

export function playerStrengthComposite(p: Player): number {
  let s = 0;
  for (const k of SHOOTING_KEYS) s += p.ratings[k];
  const shooting = s / SHOOTING_KEYS.length;
  let d = 0;
  for (const k of DEFENSE_KEYS) d += p.ratings[k];
  const defense = d / DEFENSE_KEYS.length;
  return (shooting + defense) / 2;
}

/**
 * 球隊強度（2026-12-08 季後賽強度修正，見 BALANCE.sim.strengthSlope）：
 * 輪替前 8 人（依目標分鐘由高到低取 8 人；季後賽輪替本來就是 8 人，
 * 例行賽 10 人輪替取前 8 人）平均綜合能力。開場算一次，整場不變；
 * 換人／疲勞不改變它——它是球隊層級的實力，不是場上五人的即時狀態。
 * 匯出供測試與校準腳本驗證（tests/playoffStrength.test.ts）。
 */
export function teamStrength(players: Player[], rotation: RotationPlan): number {
  const byId = new Map(players.map((p) => [p.id, p]));
  const ids = [...rotation.starters, ...rotation.benchOrder]
    .filter((id) => byId.has(id))
    .sort((a, b) => (rotation.targetMinutes[b] ?? 0) - (rotation.targetMinutes[a] ?? 0) || (a < b ? -1 : 1))
    .slice(0, 8);
  if (ids.length === 0) return 75;
  let sum = 0;
  for (const id of ids) sum += playerStrengthComposite(byId.get(id)!);
  return sum / ids.length;
}

/**
 * 三分出手飽和（2026-12-08 步驟 0，見 BALANCE.sim.threeSaturation）：
 * 單一球員場均三分出手上限約 9–11 顆；傾向本身不動（Curry 0.586／Doncic 0.477 皆為實測值），
 * 模擬端對高三分傾向作邊際遞減——three ≤ threshold 時不動，超過部分 × damp。
 * 匯出供測試驗證（tests/sim.test.ts）；drawPlayType 內部以飽和後的值抽，邊際精確等於飽和值。
 */
export function saturatedThreeShare(three: number): number {
  const s = BALANCE.sim.threeSaturation;
  if (three <= s.threshold) return three;
  return s.threshold + (three - s.threshold) * s.damp;
}

/**
 * 進攻方式抽樣（純函式，見 simulateGame 內的 pickPlayType 註解）：
 * 以傾向五項為權重直接抽，擋拆分流以外彈機率＝三分傾向抽、
 * 直接三分權重扣掉外彈質量，四種出手的邊際佔比精確等於傾向值——
 * 但三分傾向超過飽和門檻者，邊際等於飽和後的值（見 saturatedThreeShare），
 * 其餘四項按比例分攤剩下的 (1 − 飽和三分佔比)。
 * 匯出供測試驗證邊際（tests/sim.test.ts）。
 */
export function drawPlayType(t: PlayerTendencies, rng: Rng): PlayType {
  const three = saturatedThreeShare(t.three);
  // 飽和後拿掉的三分質量按比例分攤給其餘四項，權重總和保持為 1，
  // 三分邊際精確等於飽和值（不縮放會因總和 <1 被重正規化、飽和被部分抵銷）。
  const scale = t.three < 1 ? (1 - three) / (1 - t.three) : 1;
  const midRange = t.midRange * scale;
  const drive = t.drive * scale;
  const post = t.post * scale;
  const pickAndRoll = t.pickAndRoll * scale;
  const dm = drive + midRange;
  // 擋拆未外彈時切入／中距離的分配：依兩者傾向比例；兩者皆為 0 時全部分給切入（防呆）
  const driveShare = dm > 0 ? drive / dm : 1;
  const midShare = dm > 0 ? midRange / dm : 0;
  const popThreeProb = clamp(three, 0, 1);
  const weights: Array<[PlayType | 'pickAndRoll', number]> = [
    ['three', Math.max(0, three * (1 - pickAndRoll))],
    ['midRange', midRange + pickAndRoll * popThreeProb * midShare],
    ['drive', drive + pickAndRoll * popThreeProb * driveShare],
    ['post', post],
    ['pickAndRoll', pickAndRoll],
  ];
  const total = weights.reduce((a, [, x]) => a + x, 0);
  let roll = rng.next() * total;
  for (const [type, weight] of weights) {
    roll -= weight;
    if (roll <= 0) {
      if (type !== 'pickAndRoll') return type;
      // 擋拆後出手：外彈投三分的機率＝該球員的三分傾向（上限即傾向值本身，
      // 不重正規化）；未外彈時依切入／中距離傾向比例分流。
      if (rng.next() < popThreeProb) return 'three';
      return rng.next() < driveShare ? 'drive' : 'midRange';
    }
  }
  return 'drive';
}

/** 投籃犯規基準機率 × 出手者的造犯規能力（供測試與 simulateGame 共用）。 */
export function shootingFoulProbability(playType: PlayType, foulDraw: number | null | undefined): number {
  return BALANCE.sim.shootingFoulRateByType[playType]
    * clamp(foulDraw ?? 1, BALANCE.sim.foulDrawMin, BALANCE.sim.foulDrawMax);
}

interface TeamState {
  input: SimTeamInput;
  isHome: boolean;
  byId: Map<string, Player>;
  /** 每人出手傾向（開場解析一次：有 tendencies 就用，沒有就以 computeTendencies 補算） */
  tendencies: Map<string, PlayerTendencies>;
  /** 球隊強度（輪替前 8 人平均綜合能力，見 teamStrength）：開場算一次，整場不變 */
  strength: number;
  onCourt: string[];
  minutes: Map<string, number>; // 浮點分鐘（比賽中累計）
  box: Map<string, PlayerBoxScore>;
  score: number;
  possessions: number;
  quarterStartScore: number;
  /** 階段 7：本場因傷退場的球員 id（退場後不再上場，換人邏輯須排除） */
  injuredOut: Set<string>;
  /** 階段 8：戰術修正（fgDelta／threeShareDelta／possessionDelta／
   * 包夾失誤與犯規；無戰術時為全零修正）。 */
  tacticsMod: TacticsGameModifier;
  /** 階段 8：士氣／化學反應命中率加減（小數）。 */
  moraleChemPct: number;
}

function emptyBox(playerId: string): PlayerBoxScore {
  return {
    playerId, minutes: 0, points: 0, rebounds: 0, assists: 0, steals: 0, blocks: 0,
    turnovers: 0, fouls: 0, fgMade: 0, fgAtt: 0, threeMade: 0, threeAtt: 0,
    ftMade: 0, ftAtt: 0, offReb: 0, defReb: 0, plusMinus: 0,
  };
}

/**
 * 疲勞扣減（能力值等效點數）：每打滿 10 分鐘扣 fatiguePer10Min，
 * 上限 fatigueMaxPenalty；背靠背第二場全隊額外扣 backToBackPenalty。
 */
function fatiguePenalty(minutesPlayed: number, isBackToBack: boolean): number {
  const p = Math.min(BALANCE.sim.fatigueMaxPenalty, (minutesPlayed / 10) * BALANCE.sim.fatiguePer10Min);
  return p + (isBackToBack ? BALANCE.sim.backToBackPenalty : 0);
}

/** 考慮疲勞與背靠背後的等效能力值 */
function effRating(player: Player, key: keyof Ratings, minutesPlayed: number, isBackToBack: boolean): number {
  return clamp(player.ratings[key] - fatiguePenalty(minutesPlayed, isBackToBack), 25, 99);
}

/**
 * 浮點分鐘轉整數分鐘（最大餘數法），保證總和精確等於 total；
 * 有上場（> 0 分鐘）者至少記 1 分鐘，避免 box score 漏列。
 */
function toIntMinutes(floats: Map<string, number>, total: number): Map<string, number> {
  const ids = [...floats.keys()].filter(id => floats.get(id)! > 0);
  const base = new Map<string, number>();
  let sum = 0;
  for (const id of ids) {
    let b = Math.floor(floats.get(id)!);
    if (b < 1) b = 1;
    base.set(id, b);
    sum += b;
  }
  let rem = total - sum;
  const byFrac = ids
    .map(id => ({ id, f: floats.get(id)! - Math.floor(floats.get(id)!) }))
    .sort((a, b) => b.f - a.f || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  if (rem > 0) {
    for (let i = 0; i < rem; i++) {
      const id = byFrac[i % byFrac.length].id;
      base.set(id, base.get(id)! + 1);
    }
  } else if (rem < 0) {
    const byMin = [...ids].sort((a, b) => base.get(b)! - base.get(a)! || (a.id < b.id ? -1 : 1));
    let need = -rem;
    for (const id of byMin) {
      if (need <= 0) break;
      const take = Math.min(base.get(id)! - 1, need);
      if (take > 0) {
        base.set(id, base.get(id)! - take);
        need -= take;
      }
    }
  }
  return base;
}

// ------------------------------------------------------------------ 輪替硬性把關
/**
 * 檢查輪替計畫能否模擬：目標分鐘總和必須為 240（另含 validateTargetMinutes 的
 * 整數／0–48／無未知球員檢查）。UI 接法：按鈕 disabled 用 canSimulate(plan).ok，
 * 提示文字用 issues.join('；')。
 */
export function canSimulate(plan: RotationPlan): { ok: boolean; issues: string[] } {
  const issues: string[] = [];
  if (plan.starters.length !== 5) {
    issues.push(`先發必須為 5 人，實際為 ${plan.starters.length} 人`);
  }
  issues.push(...validateTargetMinutes(plan.targetMinutes, [...plan.starters, ...plan.benchOrder]));
  return { ok: issues.length === 0, issues };
}

// ------------------------------------------------------------------ 主函式
export function simulateGame(
  input: SimGameInput,
  rng: Rng,
  opts?: {
    includePlayByPlay?: boolean;
    postseason?: boolean;
    /** 階段 7：開啟比賽中受傷判定（預設 false；例行賽／季後賽流程層開啟）。
     * 預設關閉是為了舊測試的決定性：舊測試的比賽不受傷病亂數影響。 */
    injuries?: boolean;
    /** 階段 7：帶傷上陣的能力打折（playerId → 扣減點數，見 injuries.ts
     * playThroughPenalty；只影響表現能力值，不影響 durability）。 */
    playThrough?: Record<string, number>;
    /** 階段 9B 季前賽：傷病率乘數（預設 1，例行賽平衡不變）。 */
    injuryRateMultiplier?: number;
  },
): SimResult {
  const includePbp = opts?.includePlayByPlay ?? false;
  /** 季後賽／附加賽：回合數與命中率依 BALANCE.playoffs.pace／defense 調整（見下） */
  const postseason = opts?.postseason ?? false;

  // 階段 7：帶傷上陣的能力打折——只複製受影響球員的 ratings（不動原物件），
  // 其餘球員直接沿用；durability 不扣（打折是表現，不是體質）。
  const applyPlayThrough = (players: Player[]): Player[] => {
    if (!opts?.playThrough) return players;
    return players.map((p) => {
      const pen = opts.playThrough![p.id];
      if (!pen) return p;
      const ratings = { ...p.ratings };
      for (const k of Object.keys(ratings) as (keyof Ratings)[]) {
        if (k === 'durability') continue;
        ratings[k] = Math.max(25, ratings[k] - pen);
      }
      return { ...p, ratings };
    });
  };

  // 輪替硬性把關：任一隊目標分鐘總和 ≠ 240 就拒絕執行（不靜默湊數、不開打才發現）
  for (const side of [input.home, input.away]) {
    const check = canSimulate(side.rotation);
    if (!check.ok) {
      throw new Error(`無法模擬：${side.teamId} 輪替目標分鐘不合法——${check.issues.join('；')}`);
    }
  }

  const home = makeTeamState(
    { ...input.home, players: applyPlayThrough(input.home.players) },
    true,
  );
  const away = makeTeamState(
    { ...input.away, players: applyPlayThrough(input.away.players) },
    false,
  );

  const events: GameEvent[] = [];
  const playByPlay: string[] = [];
  if (includePbp) playByPlay.push('逐回合文字轉播（簡易版，之後加強）');
  let eventSeq = 0;

  // ---------------------------------------------------------- 階段 7：比賽中受傷預抽
  // 傷病亂數以 gameId＋日期派生獨立亂數流（mulberry32，見 rng.ts），
  // 不消耗主模擬亂數流——舊比賽的比分／數據完全不受影響；
  // 同一 gameId＋日期＋同一輸入 → 完全同一傷病結果（決定性）。
  // 順序固定：主隊輪替順序（先發→替補），再客隊。
  const gameInjuries: GameInjury[] = [];
  const exitPlan = new Map<string, { injury: GameInjury['injury']; exitMinute: number; teamId: string }>();
  if (opts?.injuries) {
    const injuryRng = createRng(hashSeed(`${input.gameId}:${input.date}`));
    const rollForTeam = (team: TeamState): void => {
      const order = [...team.input.rotation.starters, ...team.input.rotation.benchOrder];
      for (const id of order) {
        const p = team.byId.get(id);
        if (!p) continue;
        const injury = rollInjury(
          p,
          {
            date: input.date,
            seasonYear: input.season,
            minutes: team.input.rotation.targetMinutes[id] ?? 0,
            fatigue: p.fatigue,
            isBackToBack: team.input.isBackToBack,
            // 階段 8：訓練員加成（受傷機率／復原天數）。
            trainerInjuryFactor: team.input.trainerInjuryFactor,
            trainerRecoveryFactor: team.input.trainerRecoveryFactor,
            rateMultiplier: opts?.injuryRateMultiplier,
          },
          injuryRng,
        );
        if (!injury) continue;
        const target = team.input.rotation.targetMinutes[id] ?? 24;
        const exitMinute = Math.min(
          injuryRng.nextInt(BALANCE.injury.exitMinuteMin, BALANCE.injury.exitMinuteMax),
          target,
        );
        const gi: GameInjury = {
          playerId: id,
          teamId: team.input.teamId,
          injury,
          exitMinute,
          quarter: Math.min(4, Math.floor(exitMinute / 12) + 1),
        };
        gameInjuries.push(gi);
        exitPlan.set(id, { injury, exitMinute, teamId: team.input.teamId });
      }
    };
    rollForTeam(home);
    rollForTeam(away);
  }

  // ---------------------------------------------------------- 轉播工具
  const quarterZh = (q: number): string =>
    q <= 4 ? `第${['一', '二', '三', '四'][q - 1]}節` : `延長賽第${q - 4}節`;
  const clockLabel = (q: number, clockSec: number): string => {
    const label = q <= 4 ? `Q${q}` : `OT${q - 4}`;
    const m = Math.floor(clockSec / 60);
    const s = Math.floor(clockSec % 60);
    return `${label} ${m}:${String(s).padStart(2, '0')}`;
  };
  const logEvent = (
    type: GameEvent['type'], q: number, clockSec: number, text: string,
    playerId: string | null, teamId: string | null, points: number,
  ): void => {
    if (!includePbp) return;
    eventSeq += 1;
    events.push({
      id: `${input.gameId}-e${eventSeq}`, gameId: input.gameId, quarter: q,
      clockSec: Math.round(clockSec), type, text, playerId, teamId, points,
    });
    playByPlay.push(`${clockLabel(q, clockSec)} ${text}`);
  };

  // ---------------------------------------------------------- 球隊小工具
  const avgSpeed = (team: TeamState): number => {
    const ids = [...team.minutes.keys()];
    let sum = 0;
    for (const id of ids) sum += team.byId.get(id)!.ratings.speed;
    return ids.length ? sum / ids.length : 75;
  };

  /** 節奏調整：輪替球員平均速度每差 1 點，回合數 ±0.2，上下限 ±possessionsPaceRange */
  const paceAdj = (team: TeamState): number =>
    clamp((avgSpeed(team) - 75) * 0.2, -BALANCE.sim.possessionsPaceRange, BALANCE.sim.possessionsPaceRange);

  const combinedPace = (paceAdj(home) + paceAdj(away)) / 2;
  // 季後賽回合數：基準回合 × BALANCE.playoffs.pace（<1 打慢，見 config 註解）；
  // 例行賽 pace 乘數為 1，不動。
  const paceMult = postseason ? BALANCE.playoffs.pace : 1;
  const targetPossessions = (): number =>
    clamp(Math.round(BALANCE.sim.possessionsBase * paceMult + combinedPace + (home.tacticsMod.possessionDelta + away.tacticsMod.possessionDelta) / 2 + rng.normal(0, 1.5)), 92, 106);

  /** 把整場回合數拆到四節（帶雜訊，第四節補足總和） */
  const splitQuarters = (total: number): number[] => {
    const qs = [0, 1, 2, 3].map(() => clamp(Math.round(total / 4 + rng.normal(0, 1.2)), 18, 32));
    const sum = qs[0] + qs[1] + qs[2] + qs[3];
    qs[3] = clamp(qs[3] + (total - sum), 15, 35);
    return qs;
  };

  /** 單節各回合的時鐘消耗（秒）：先抽 14–24 秒再等比縮放，保證整節剛好打完 */
  const quarterDurations = (count: number, seconds: number): number[] => {
    const raw: number[] = [];
    let sum = 0;
    for (let i = 0; i < count; i++) {
      const d = rng.nextFloat(14, 24);
      raw.push(d);
      sum += d;
    }
    return raw.map(d => (d * seconds) / sum);
  };

  /** 得分：同時更新球員得分、球隊得分、場上球員正負值 */
  const addPoints = (scoring: TeamState, defending: TeamState, scorerId: string, pts: number): void => {
    scoring.box.get(scorerId)!.points += pts;
    scoring.score += pts;
    for (const id of scoring.onCourt) scoring.box.get(id)!.plusMinus += pts;
    for (const id of defending.onCourt) defending.box.get(id)!.plusMinus -= pts;
  };

  // ---------------------------------------------------------- 選人小工具
  const onCourtPlayers = (team: TeamState): Player[] => team.onCourt.map(id => team.byId.get(id)!);

  /** 持球者：以 usage 為主加權抽（usage 是持球終結進攻的比重）；
   * 權重公式 = usage × exp(0.5×usageSlope×(passingVision−75)) × exp(0.25×usageSlope×(overall−75))，
   * 組織能力與 Overall 只作次要調節。舊版以 Overall 指數加權，會讓高 Overall 的長人
   * （如 Jokic）持球比重過高、低 usage 的弱隊頭號得分手拿不到球。 */
  const pickBallHandler = (team: TeamState): Player =>
    weightedPick(rng, onCourtPlayers(team), p => {
      const t = team.tendencies.get(p.id)!;
      return t.usage
        * Math.exp(BALANCE.sim.usageSlope * 0.5 * (p.ratings.passingVision - 75))
        * Math.exp(BALANCE.sim.usageSlope * 0.25 * (p.overall - 75));
    });

  /** 傳球後的出手者：以 FGA 佔比（fgaRate）為主加權抽；
   * 權重公式 = fgaRate × exp(0.5×usageSlope×(overall−75))，Overall 只作次要調節。
   * 出手權重用 FGA 佔比、不用 USG% usage：USG% 含 FTA 與失誤，會高估高罰球／
   * 高失誤球員的出手比重（Doncic usage 37 vs FGA 佔比約 34，SGA 32.8 vs 約 30；
   * 舊版以 USG% 加權，聯盟三分佔比被壓低——高三分射手的 FGA 佔比高於 USG% 佔比，
   * 數學見設計文件 §9.8 續）。持球者仍以 USG% usage 挑（持球是佔用回合，含 FTA／
   * 失誤才是對的）；無實測數據者 fgaRate 為 undefined，fallback 用 usage（原行為）。
   * 舊版以 Overall 指數加權再乘最高得分能力／75，會讓高 Overall 球員包辦出手，
   * 弱隊頭號得分手（Overall 絕對值低但隊內 usage 高）分不到球。 */
  const pickShooter = (team: TeamState, excludeId: string): Player => {
    const pool = onCourtPlayers(team).filter(p => p.id !== excludeId);
    const list = pool.length ? pool : onCourtPlayers(team);
    return weightedPick(rng, list, p => {
      const t = team.tendencies.get(p.id)!;
      const rate = t.fgaRate ?? t.usage;
      return rate * Math.exp(BALANCE.sim.usageSlope * 0.5 * (p.overall - 75));
    });
  };

  /**
   * 集中度權重：exp(usageSlope × (能力 − 75))，拉開球星與角色球員的差距。
   * 線性權重下球星只比角色球員多拿約 3 成球權，得分王僅約 21 分；
   * 指數權重讓高 Overall／高組織能力的球員真正主導進攻。
   * （持球／出手已改用 usage 加權，此函式只留給助攻者挑選用。）
   */
  const usageWeight = (rating: number): number =>
    Math.exp(BALANCE.sim.usageSlope * (rating - 75));

  /** 助攻者：組織能力高者優先 */
  const pickAssister = (team: TeamState, shooterId: string): Player => {
    const pool = onCourtPlayers(team).filter(p => p.id !== shooterId);
    const list = pool.length ? pool : onCourtPlayers(team);
    return weightedPick(rng, list, p => usageWeight(p.ratings.passingVision) * (p.overall / 75));
  };

  /** 主防者：優先同位置，再依位置距離，能力高者優先 */
  const pickDefender = (off: TeamState, def: TeamState, shooter: Player, playType: PlayType): Player => {
    const defKey: keyof Ratings = playType === 'three' || playType === 'midRange' ? 'perimeterDefense' : 'interiorDefense';
    const shootPosIdx = POSITION_ORDER.indexOf(shooter.position);
    // 已 6 犯者不應再防守（換人會在回合後處理）；有其他人選時先排除
    const allDef = onCourtPlayers(def);
    const eligible = allDef.filter(p => (def.box.get(p.id)?.fouls ?? 0) < 6);
    const candidates = eligible.length ? eligible : allDef;
    candidates.sort((a, b) => {
      const da = Math.abs(POSITION_ORDER.indexOf(a.position) - shootPosIdx);
      const db = Math.abs(POSITION_ORDER.indexOf(b.position) - shootPosIdx);
      if (da !== db) return da - db;
      const ra = effRating(a, defKey, def.minutes.get(a.id)!, def.input.isBackToBack);
      const rb = effRating(b, defKey, def.minutes.get(b.id)!, def.input.isBackToBack);
      return rb - ra;
    });
    return candidates[0];
  };

  /** 籃板者：依籃板能力加權（指數集中，讓頂級長人多搶；見 BALANCE.sim.reboundSlope） */
  const pickRebounder = (team: TeamState, key: 'offensiveRebound' | 'defensiveRebound'): Player =>
    weightedPick(rng, onCourtPlayers(team), p => Math.exp(BALANCE.sim.reboundSlope * (effRating(p, key, team.minutes.get(p.id)!, team.input.isBackToBack) - 75)));

  /**
   * 進攻方式抽樣（2026-12-08 模擬端修正第 4 步，見設計文件 §9.8 續）：
   * 以該球員的傾向五項為權重直接抽，能力值不再調節出手選擇
   * （能力值只決定命中率；傾向本身已含能力微調，模擬端再調是重複計算，
   * 舊版 Doncic 有效三分佔比 0.538 vs 傾向 0.477 就是這樣來的）。
   *
   * 關鍵修正——擋拆分流不再重正規化：傾向的三分佔比是實測邊際值（3PA／FGA），
   * 已包含擋拆外彈三分；若分流再以外彈機率加三分，會重複計算。
   * 因此直接三分權重扣掉擋拆外彈的質量（three × pickAndRoll），扣掉的質量補進
   * 切入／中距離（擋拆未外彈時本來就是切入／中距離），擋拆分流以外彈機率＝三分傾向抽。
   * 四種出手的邊際佔比於是精確等於傾向值——但三分傾向超過飽和門檻者，
   * 邊際等於飽和後的值（2026-12-08 步驟 0，見 drawPlayType／saturatedThreeShare；
   * 拿掉的三分質量按比例分攤給其餘四項，權重總和保持為 1）：
   *   P(三分) ＝ three×(1−pnr) ＋ pnr×three ＝ three（飽和值）；
   *   P(切入) ＝ drive ＋ pnr×drive／(drive＋midRange)；中距離同理；低位 ＝ post；
   *   四者加總為 1。補籃（進攻籃板後的出手）不走此函式，仍為切入／低位。
   * 邊際驗證見 tests/sim.test.ts「drawPlayType 邊際」。
   */
  const pickPlayType = (shooter: Player, team: TeamState): PlayType => {
    const t = team.tendencies.get(shooter.id)!;
    return drawPlayType(t, rng);
  };

  const shotSkillKeys = (playType: PlayType): Array<keyof Ratings> =>
    playType === 'three' ? ['threePoint']
    : playType === 'midRange' ? ['midRange']
    : playType === 'drive' ? ['layup', 'drivingDunk']
    : ['postControl', 'closeShot'];

  const defSkillKey = (playType: PlayType): keyof Ratings =>
    playType === 'three' || playType === 'midRange' ? 'perimeterDefense' : 'interiorDefense';

  const avgEff = (p: Player, keys: Array<keyof Ratings>, team: TeamState): number => {
    let s = 0;
    for (const k of keys) s += effRating(p, k, team.minutes.get(p.id)!, team.input.isBackToBack);
    return s / keys.length;
  };

  /** 罰球一次：回傳是否命中（同時記進 box score） */
  const shootFreeThrow = (team: TeamState, shooter: Player): boolean => {
    const b = team.box.get(shooter.id)!;
    b.ftAtt += 1;
    const ftSkill = effRating(shooter, 'freeThrow', team.minutes.get(shooter.id)!, team.input.isBackToBack);
    // 罰球命中率＝能力值對照（ftIntercept + ftSlope × freeThrow，見 BALANCE.sim），
    // 再扣疲勞，夾在真實 NBA 區間 [ftMin, ftMax] 內。
    const p = clamp(
      BALANCE.sim.ftIntercept + ftSkill * BALANCE.sim.ftSlope
      - fatiguePenalty(team.minutes.get(shooter.id)!, team.input.isBackToBack) * 0.001,
      BALANCE.sim.ftMin, BALANCE.sim.ftMax,
    );
    const made = rng.chance(p);
    if (made) b.ftMade += 1;
    return made;
  };

  /**
   * 錯失後的籃板：回傳進攻籃板者（可延續同一回合），
   * 防守籃板或球出界則回傳 null（回合結束）。
   */
  const reboundAfterMiss = (o: TeamState, d: TeamState, q: number, clockSec: number): Player | null => {
    // 球出界：無人搶到籃板
    if (rng.chance(BALANCE.sim.deadBallRate)) return null;
    const offAvg = o.onCourt.reduce((s, id) => s + effRating(o.byId.get(id)!, 'offensiveRebound', o.minutes.get(id)!, o.input.isBackToBack), 0) / 5;
    const defAvg = d.onCourt.reduce((s, id) => s + effRating(d.byId.get(id)!, 'defensiveRebound', d.minutes.get(id)!, d.input.isBackToBack), 0) / 5;
    const pOreb = clamp(BALANCE.sim.offensiveReboundRate + (offAvg - defAvg) * 0.004, 0.1, 0.45);
    if (rng.chance(pOreb)) {
      const reb = pickRebounder(o, 'offensiveRebound');
      const rb = o.box.get(reb.id)!;
      rb.offReb += 1;
      rb.rebounds += 1;
      logEvent('rebound', q, clockSec, `${reb.name} 搶下進攻籃板`, reb.id, o.input.teamId, 0);
      return reb;
    }
    const reb = pickRebounder(d, 'defensiveRebound');
    const rb = d.box.get(reb.id)!;
    rb.defReb += 1;
    rb.rebounds += 1;
    return null;
  };

  // ---------------------------------------------------------- 單一回合
  const simulatePossession = (off: TeamState, def: TeamState, q: number, clockSec: number): void => {
    off.possessions += 1;
    // 場上球員的 box score 列（第一次上場時建立）
    for (const id of off.onCourt) if (!off.box.has(id)) off.box.set(id, emptyBox(id));
    for (const id of def.onCourt) if (!def.box.has(id)) def.box.set(id, emptyBox(id));

    // 一般犯規（不中斷回合，只記在犯規者身上；階段 8：包夾多者自身犯規＋）
    if (rng.chance(BALANCE.sim.nonShootingFoulRate + def.tacticsMod.ownFoulDelta)) {
      const defPool = onCourtPlayers(def);
      const foulPool = defPool.filter(p => (def.box.get(p.id)?.fouls ?? 0) < 6);
      const fouler = rng.pick(foulPool.length ? foulPool : defPool);
      def.box.get(fouler.id)!.fouls += 1;
      logEvent('foul', q, clockSec, `${fouler.name} 犯規`, fouler.id, def.input.teamId, 0);
    }

    // 持球者（依 usage 加權），可能傳球改換出手者（一次傳球）
    const handler = pickBallHandler(off);
    let shooter = handler;
    let passer: Player | null = null;
    if (rng.chance(BALANCE.sim.passBeforeShotRate)) {
      shooter = pickShooter(off, handler.id);
      passer = handler;
    }

    // 失誤判定（持球者 ballHandle 越高、越不累，失誤越少；對手抄截能力越高，失誤越多）
    const handlerFatigue = fatiguePenalty(off.minutes.get(handler.id)!, off.input.isBackToBack);
    const handlerHandle = clamp(handler.ratings.ballHandle - handlerFatigue, 25, 99);
    const defStealAvg = def.onCourt.reduce((s, id) => s + effRating(def.byId.get(id)!, 'steal', def.minutes.get(id)!, def.input.isBackToBack), 0) / 5;
    let pTo = BALANCE.sim.turnoverRate
      * (1 + (75 - handlerHandle) * 0.006)
      * (1 + (defStealAvg - 75) * 0.003)
      + handlerFatigue * 0.002
      + def.tacticsMod.oppTurnoverDelta; // 階段 8：對手包夾提升失誤率
    pTo = clamp(pTo, 0.05, 0.28);
    if (rng.chance(pTo)) {
      off.box.get(handler.id)!.turnovers += 1;
      let stealText = '';
      if (rng.chance(BALANCE.sim.stealShareOfTurnovers)) {
        const thief = weightedPick(rng, onCourtPlayers(def), p => effRating(p, 'steal', def.minutes.get(p.id)!, def.input.isBackToBack));
        def.box.get(thief.id)!.steals += 1;
        stealText = `（抄截：${thief.name}）`;
      }
      logEvent('turnover', q, clockSec, `${handler.name} 失誤${stealText}`, handler.id, off.input.teamId, 0);
      return;
    }

    // 出手循環（進攻籃板可延續同一回合；補籃多半切入或低位，
    // 但依 orebKickoutRate 踢出重組時重新跑一次正常進攻選擇，見下）
    let chain = 0;
    let currentShooter = shooter;
    /** 進攻籃板後踢出重組時為真：下一球按正常進攻選擇（非補籃）。 */
    let resetAfterRebound = false;
    /**
     * 進攻籃板後的延續：chain 上限內回傳 true 繼續同一回合，否則 false（回合結束）。
     * 以 orebKickoutRate 決定踢出重組（搶板者傳出、重新挑出手者與進攻方式）或補籃
     * （搶板者自己切入／低位）。踢出時搶板者擔任傳球者（進球算他的助攻）。
     */
    const continueAfterOffReb = (reb: Player): boolean => {
      if (chain >= BALANCE.sim.maxOffRebChain) return false;
      chain += 1;
      currentShooter = reb;
      passer = null;
      resetAfterRebound = false;
      if (rng.chance(BALANCE.sim.orebKickoutRate)) {
        // 踢出重組：重新跑一次正常進攻選擇（持球者→可能傳球→出手者），
        // 助攻歸屬與一般進攻相同，不直接把助攻算給搶板者——否則助攻會從主控
        // 流向長人，助攻王掉出目標（實測踢出時助攻算給搶板者，助攻王 9.3→8.4）。
        // 持球者多半是本回合的原持球者（真實籃球習慣：踢出後由原主控重新組織），
        // 其餘才重抽——若每次重抽，重組助攻會在五人之間攤平，助攻王 9.3→8.7。
        const handler2 = rng.chance(BALANCE.sim.orebKickoutReturnToHandler) ? handler : pickBallHandler(off);
        currentShooter = handler2;
        if (rng.chance(BALANCE.sim.passBeforeShotRate)) {
          currentShooter = pickShooter(off, handler2.id);
          passer = handler2;
        }
        resetAfterRebound = true;
      }
      return true;
    };
    while (true) {
      const playType = chain === 0 || resetAfterRebound
        ? pickPlayType(currentShooter, off)
        : rng.chance(0.7) ? 'drive' : 'post';
      resetAfterRebound = false;
      const defender = pickDefender(off, def, currentShooter, playType);
      const shooterBox = off.box.get(currentShooter.id)!;

      // 阻攻（算一次出手不進，再搶籃板；切入／低位較易被蓋）
      const pBlock = clamp(BALANCE.sim.blockRate * (effRating(defender, 'block', def.minutes.get(defender.id)!, def.input.isBackToBack) / BALANCE.sim.blockRatingBase) * BALANCE.sim.blockTypeMult[playType], 0, 0.15);
      if (rng.chance(pBlock)) {
        shooterBox.fgAtt += 1;
        if (playType === 'three') shooterBox.threeAtt += 1;
        def.box.get(defender.id)!.blocks += 1;
        logEvent('shot', q, clockSec, `${currentShooter.name} ${PLAY_TYPE_ZH[playType]}被 ${defender.name} 阻攻`, currentShooter.id, off.input.teamId, 0);
        const reb = reboundAfterMiss(off, def, q, clockSec);
        if (!reb || !continueAfterOffReb(reb)) return;
        continue;
      }

      // 投籃犯規（禁區出手較易被犯規；造犯規能力高的球員更容易要到犯規，見 foulDraw）
      if (rng.chance(shootingFoulProbability(playType, currentShooter.foulDraw))) {
        def.box.get(defender.id)!.fouls += 1;
        const isThree = playType === 'three';
        if (rng.chance(BALANCE.sim.andOneRate)) {
          // 加罰：進球算進，再罰一球
          const pts = isThree ? 3 : 2;
          shooterBox.fgMade += 1;
          shooterBox.fgAtt += 1;
          if (isThree) {
            shooterBox.threeMade += 1;
            shooterBox.threeAtt += 1;
          }
          addPoints(off, def, currentShooter.id, pts);
          const ftMade = shootFreeThrow(off, currentShooter);
          if (ftMade) addPoints(off, def, currentShooter.id, 1);
          logEvent('shot', q, clockSec, `${currentShooter.name} ${PLAY_TYPE_ZH[playType]}命中，加罰${ftMade ? '命中' : '不進'}`, currentShooter.id, off.input.teamId, pts + (ftMade ? 1 : 0));
          return;
        }
        // 一般投籃犯規：不算出手，罰 2 球（三分出手罰 3 球）
        const ftCount = isThree ? 3 : 2;
        let made = 0;
        for (let i = 0; i < ftCount; i++) if (shootFreeThrow(off, currentShooter)) made += 1;
        if (made > 0) addPoints(off, def, currentShooter.id, made);
        if (made < ftCount) {
          // 最後一罰沒進 → 防守籃板
          const reb = pickRebounder(def, 'defensiveRebound');
          const rb = def.box.get(reb.id)!;
          rb.defReb += 1;
          rb.rebounds += 1;
        }
        logEvent('foul', q, clockSec, `${defender.name} 對 ${currentShooter.name} 投籃犯規，${currentShooter.name} 罰球 ${made} 罰 ${ftCount} 中`, defender.id, def.input.teamId, 0);
        return;
      }

      // 正常出手：命中率 = 基準 ＋ 出手者能力 － 防守者能力 ＋ 穩定性 － 疲勞 ＋ 主場
      //   ＋ 球隊強度差（2026-12-08 季後賽強度修正，見 BALANCE.sim.strengthSlope）：
      //   兩隊輪替前 8 人平均綜合能力之差 × strengthSlope，強隊每次出手命中率
      //   直接提高、弱隊降低——球隊實力至此才真正有一條「球隊級」傳導鏈，
      //   不再只靠逐回合個人能力斜率滲透。雙向對稱（強隊 +δ、弱隊 −δ），
      //   聯盟平均 FG% 不變，只拉開強弱隊的分差與勝率。
      const skill = avgEff(currentShooter, shotSkillKeys(playType), off);
      const defSkill = effRating(defender, defSkillKey(playType), def.minutes.get(defender.id)!, def.input.isBackToBack);
      const cons = effRating(currentShooter, 'offensiveConsistency', off.minutes.get(currentShooter.id)!, off.input.isBackToBack);
      let pMake = BALANCE.sim.baseFgPct[playType]
        + (skill - 75) * BALANCE.sim.shotSkillSlope
        - (defSkill - 75) * BALANCE.sim.defenseSlope
        + (cons - 75) * 0.001
        - fatiguePenalty(off.minutes.get(currentShooter.id)!, off.input.isBackToBack) * 0.002
        // 階段 10：季後賽強度差放大（playoffs.strengthSlopeMult，例行賽不變）。
        + (off.strength - def.strength) * BALANCE.sim.strengthSlope
          * (postseason ? BALANCE.playoffs.strengthSlopeMult : 1)
        // 階段 8：戰術執行／配合＋士氣／化學反應（合計小幅加減，見 tactics.ts／morale.ts）。
        + off.tacticsMod.fgDelta
        + off.moraleChemPct;
      if (off.isHome) pMake += BALANCE.sim.homeFgBoost;
      // 季後賽防守加成：命中率 ×(1 − BALANCE.playoffs.defense)，見 config 註解；
      // 只在季後賽／附加賽生效（postseason 由 playPostseasonGame 傳入），
      // 例行賽不動。罰球不受影響（季後賽罰球命中率與例行賽相近是真實寫照）。
      if (postseason) pMake *= 1 - BALANCE.playoffs.defense;
      // 垃圾時間：第三節起領先 ≥20 分的進攻方收手，命中率打折（見 BALANCE.sim.garbageTime）。
      if (q >= BALANCE.sim.garbageTime.minQuarter && off.score - def.score >= BALANCE.sim.garbageTime.leadThreshold) {
        pMake *= 1 - BALANCE.sim.garbageTime.leadShotPenalty;
      }
      pMake = clamp(pMake, 0.15, 0.8);

      shooterBox.fgAtt += 1;
      if (playType === 'three') shooterBox.threeAtt += 1;
      if (rng.chance(pMake)) {
        const pts = playType === 'three' ? 3 : 2;
        shooterBox.fgMade += 1;
        if (playType === 'three') shooterBox.threeMade += 1;
        addPoints(off, def, currentShooter.id, pts);
        let assistText = '';
        if (rng.chance(BALANCE.sim.assistRate)) {
          const assister = passer ?? pickAssister(off, currentShooter.id);
          off.box.get(assister.id)!.assists += 1;
          assistText = `（助攻：${assister.name}）`;
        }
        logEvent('shot', q, clockSec, `${currentShooter.name} ${PLAY_TYPE_ZH[playType]}命中${assistText}`, currentShooter.id, off.input.teamId, pts);
        return;
      }
      logEvent('shot', q, clockSec, `${currentShooter.name} ${PLAY_TYPE_ZH[playType]}不進`, currentShooter.id, off.input.teamId, 0);
      const reb = reboundAfterMiss(off, def, q, clockSec);
      if (!reb || !continueAfterOffReb(reb)) return;
    }
  };

  // ---------------------------------------------------------- 換人
  /**
   * 節奏換人：每人應按 targetMinutes / 比賽總分鐘的節奏累計上場時間；
   * 場上超前最多者與板凳落後最多者差距超過門檻就換人。
   */
  const rotationCheck = (team: TeamState, elapsedMin: number, gameLengthMin: number, q: number, quarterRemainingSec: number): void => {
    // 候選上場者 = 所有不在場上的輪替球員（含先前被換下的先發，不只 benchOrder）
    const allRotation = [...team.input.rotation.starters, ...team.input.rotation.benchOrder];
    const foulsOf = (id: string): number => team.box.get(id)?.fouls ?? 0;
    // 6 犯離場：強制換人（不受本節剩餘時間限制），換上未犯滿且目標分鐘最高者
    // 階段 7：因傷退場者（injuredOut）不列入換人候選。
    for (let i = 0; i < team.onCourt.length; i++) {
      if (foulsOf(team.onCourt[i]) < 6) continue;
      const cands = allRotation.filter(id => !team.onCourt.includes(id) && foulsOf(id) < 6 && !team.injuredOut.has(id))
        .sort((a, b) => (team.input.rotation.targetMinutes[b] ?? 0) - (team.input.rotation.targetMinutes[a] ?? 0));
      if (cands.length === 0) break;
      const outPlayer = team.byId.get(team.onCourt[i])!;
      team.onCourt[i] = cands[0];
      const inPlayer = team.byId.get(cands[0])!;
      logEvent('substitution', q, quarterRemainingSec, `換人：${outPlayer.name} 六犯離場，${inPlayer.name} 上場`, cands[0], team.input.teamId, 0);
    }
    if (quarterRemainingSec < MIN_QUARTER_REMAINING_FOR_SUB_SEC) return;
    // 階段 7：因傷退場者不列入換人候選（退場後不再上場）。
    const offCourt = allRotation.filter(id => !team.onCourt.includes(id) && foulsOf(id) < 6 && !team.injuredOut.has(id));
    if (offCourt.length === 0) return;
    const scale = gameLengthMin / 48;
    const expected = (id: string): number => (team.input.rotation.targetMinutes[id] ?? 0) * scale * (elapsedMin / gameLengthMin);
    let outId: string | null = null;
    let outAhead = 0;
    for (const id of team.onCourt) {
      // 犯規麻煩：犯規越多越早被換下（前三節尤其明顯）
      const foulTrouble = elapsedMin < 36 ? Math.max(0, foulsOf(id) - 3) * 0.5 : 0;
      const ahead = team.minutes.get(id)! - expected(id) + foulTrouble;
      if (ahead > outAhead) {
        outAhead = ahead;
        outId = id;
      }
    }
    let inId: string | null = null;
    let inBehind = 0;
    for (const id of offCourt) {
      const behind = expected(id) - team.minutes.get(id)!;
      if (behind > inBehind) {
        inBehind = behind;
        inId = id;
      }
    }
    if (outId && inId && outAhead + inBehind > BALANCE.sim.subPaceThreshold) {
      const idx = team.onCourt.indexOf(outId);
      team.onCourt[idx] = inId;
      const outPlayer = team.byId.get(outId)!;
      const inPlayer = team.byId.get(inId)!;
      logEvent('substitution', q, quarterRemainingSec, `換人：${inPlayer.name} 上場，${outPlayer.name} 下場`, inId, team.input.teamId, 0);
    }
  };

  // ---------------------------------------------------------- 階段 7：比賽中受傷退場
  // 預抽的傷病在球員打到 exitMinute 時退場（該場不再上場）：換上未受傷、
  // 未犯滿、目標分鐘最高者；無人可換時（小聯盟測試）仍記退場、留在場上
  // （不讓比賽因人數不足崩潰，見 rotationWithoutInjured 的退路說明）。
  const checkInjuryExits = (team: TeamState, elapsedMin: number, q: number, remainingSec: number): void => {
    if (exitPlan.size === 0) return;
    const allRotation = [...team.input.rotation.starters, ...team.input.rotation.benchOrder];
    for (let i = 0; i < team.onCourt.length; i++) {
      const id = team.onCourt[i];
      const plan = exitPlan.get(id);
      if (!plan || team.injuredOut.has(id)) continue;
      if (plan.teamId !== team.input.teamId) continue;
      if (elapsedMin < plan.exitMinute) continue;
      team.injuredOut.add(id);
      const outPlayer = team.byId.get(id)!;
      const cands = allRotation
        .filter(c => !team.onCourt.includes(c) && !team.injuredOut.has(c) && !exitPlan.has(c) && (team.box.get(c)?.fouls ?? 0) < 6)
        .sort((a, b) => (team.input.rotation.targetMinutes[b] ?? 0) - (team.input.rotation.targetMinutes[a] ?? 0));
      if (cands.length > 0) {
        team.onCourt[i] = cands[0];
        const inPlayer = team.byId.get(cands[0])!;
        logEvent('injury', q, remainingSec, `${outPlayer.name} ${plan.injury.injuryName}受傷退場，${inPlayer.name} 上場`, id, team.input.teamId, 0);
      } else {
        logEvent('injury', q, remainingSec, `${outPlayer.name} ${plan.injury.injuryName}受傷退場（無人可換）`, id, team.input.teamId, 0);
      }
    }
  };

  // ---------------------------------------------------------- 整場流程
  // 兩隊共用同一回合數與逐節拆分（真實籃球：兩隊輪流進攻，整場回合數基本相同，
  // 只差收尾回合；各自獨立抽會讓回合數差憑空放大分差變異——3000 場隨機對戰實測
  // 回合數差 SD 2.12、回合數相等時分差 SD 由 15.24 降至 15.01，見診斷報告
  // §8.6 建議 (b) 與季後賽修正探測 /tmp/probe-margin.json）。延長賽回合數亦共用。
  const sharedTarget = targetPossessions();
  const sharedQuarters = splitQuarters(sharedTarget);

  let quarter = 1;
  let elapsedGameMin = 0;
  const qHomeScores: number[] = [];
  const qAwayScores: number[] = [];

  while (true) {
    const isOT = quarter > 4;
    const otPlayed = Math.max(0, quarter - 4);
    const gameLengthMin = 48 + BALANCE.sim.overtimeMinutes * otPlayed;
    const qSeconds = isOT ? BALANCE.sim.overtimeMinutes * 60 : QUARTER_MINUTES * 60;
    const qIndex = quarter - 1;
    // 延長賽回合數兩隊共用（與整場回合數同一道理，見上）；例行賽四節用共用的逐節拆分。
    const qPossOT = isOT
      ? clamp(Math.round(sharedTarget * BALANCE.sim.overtimeMinutes / 48 + rng.normal(0, 1)), 6, 14)
      : 0;
    const qPossHome = isOT ? qPossOT : sharedQuarters[qIndex];
    const qPossAway = isOT ? qPossOT : sharedQuarters[qIndex];
    const totalPoss = qPossHome + qPossAway;
    const durations = quarterDurations(totalPoss, qSeconds);
    home.quarterStartScore = home.score;
    away.quarterStartScore = away.score;

    let hLeft = qPossHome;
    let aLeft = qPossAway;
    let nextIsHome = quarter % 2 === 1;
    let elapsedInQuarter = 0;
    for (let i = 0; i < totalPoss; i++) {
      let isHomePoss: boolean;
      if (nextIsHome && hLeft > 0) {
        isHomePoss = true;
        hLeft -= 1;
      } else if (!nextIsHome && aLeft > 0) {
        isHomePoss = false;
        aLeft -= 1;
      } else if (hLeft > 0) {
        isHomePoss = true;
        hLeft -= 1;
      } else {
        isHomePoss = false;
        aLeft -= 1;
      }
      nextIsHome = !nextIsHome;

      const dur = durations[i];
      const clockSec = qSeconds - elapsedInQuarter;
      const off = isHomePoss ? home : away;
      const def = isHomePoss ? away : home;
      simulatePossession(off, def, quarter, clockSec);

      // 上場時間累計（場上 5 人；第一次上場時才建立 box score 列）
      const addMin = dur / 60;
      for (const id of home.onCourt) {
        if (!home.box.has(id)) home.box.set(id, emptyBox(id));
        home.minutes.set(id, home.minutes.get(id)! + addMin);
      }
      for (const id of away.onCourt) {
        if (!away.box.has(id)) away.box.set(id, emptyBox(id));
        away.minutes.set(id, away.minutes.get(id)! + addMin);
      }
      elapsedInQuarter += dur;
      elapsedGameMin += dur / 60;

      const remainingSec = qSeconds - elapsedInQuarter;
      rotationCheck(home, elapsedGameMin, gameLengthMin, quarter, remainingSec);
      rotationCheck(away, elapsedGameMin, gameLengthMin, quarter, remainingSec);
      // 階段 7：比賽中受傷退場（在換人檢查之後，確保退場者不被換回場上）
      checkInjuryExits(home, elapsedGameMin, quarter, remainingSec);
      checkInjuryExits(away, elapsedGameMin, quarter, remainingSec);
    }

    qHomeScores.push(home.score - home.quarterStartScore);
    qAwayScores.push(away.score - away.quarterStartScore);
    if (includePbp) {
      playByPlay.push(`${quarterZh(quarter)}結束：${home.input.teamId} ${qHomeScores[qIndex]} - ${away.input.teamId} ${qAwayScores[qIndex]}（總比分 ${home.score} - ${away.score}）`);
    }

    // 第四節（或延長賽）結束且分出勝負就結束；平手打延長賽
    if (quarter >= 4 && home.score !== away.score) break;
    quarter += 1;
  }

  // ---------------------------------------------------------- 收尾：box score
  const otCount = Math.max(0, quarter - 4);
  const totalMinutes = 240 + 25 * otCount; // 延長賽每多一節，每隊多 25 分鐘上場時間
  const buildBoxScore = (team: TeamState): PlayerBoxScore[] => {
    const intMinutes = toIntMinutes(team.minutes, totalMinutes);
    const rows: PlayerBoxScore[] = [];
    for (const [id, b] of team.box) {
      const m = intMinutes.get(id) ?? 0;
      if (m <= 0) continue;
      rows.push({ ...b, minutes: m });
    }
    rows.sort((a, b) => b.minutes - a.minutes || (a.playerId < b.playerId ? -1 : 1));
    return rows;
  };

  const game: Game = {
    id: input.gameId,
    season: input.season,
    date: input.date,
    homeTeamId: input.home.teamId,
    awayTeamId: input.away.teamId,
    homeScore: home.score,
    awayScore: away.score,
    status: 'final',
    isPlayoff: false,
    playoffRound: null,
    playoffGame: null,
    isPlayIn: false,
    isAllStar: false,
    boxScore: [...buildBoxScore(home), ...buildBoxScore(away)],
    events: includePbp ? events : [],
    quarterScores: { home: qHomeScores, away: qAwayScores },
    possessions: { home: home.possessions, away: away.possessions },
  };
  // 階段 7：只回傳真正上場過的受傷者——預抽時替補球員可能整場沒被換上場
  // （exitMinute 到了但人還在板凳上），那種「沒上場卻受傷」不應記入。
  const playedInjuries = gameInjuries.filter(
    (gi) => (home.minutes.get(gi.playerId) ?? 0) > 0 || (away.minutes.get(gi.playerId) ?? 0) > 0,
  );
  return { game, playByPlay: includePbp ? playByPlay : [], injuries: playedInjuries };
}

// ------------------------------------------------------------------ 內部建構
/**
 * 出手傾向解析：球員自帶 tendencies 就直接用（assemble.ts 產出或新存檔）；
 * 舊存檔／舊匯入沒有時，以 computeTendencies 即時補算（不壞檔）。
 * teamPpg 以輪替球員 2025-26 ppg 依目標分鐘加權估算（ppg × targetMinutes/mpg，
 * 比率夾在 [0.3, 1.2]；無 mpg 者取 0.7）；全隊無數據時用聯盟平均 112。
 */
function resolveTeamTendencies(input: SimTeamInput): { tendencies: Map<string, PlayerTendencies>; teamPpg: number } {
  const byId = new Map<string, Player>();
  for (const p of input.players) byId.set(p.id, p);
  const teamPpg = estimateTeamPpg(byId, input.rotation);
  const tendencies = new Map<string, PlayerTendencies>();
  for (const p of input.players) {
    tendencies.set(
      p.id,
      p.tendencies ?? computeTendencies(p.position, p.stats2025_26 ?? {}, p.ratings, { teamPpg }),
    );
  }
  return { tendencies, teamPpg };
}

function makeTeamState(input: SimTeamInput, isHome: boolean): TeamState {
  const byId = new Map<string, Player>();
  for (const p of input.players) byId.set(p.id, p);
  if (input.rotation.starters.length !== 5) {
    throw new Error(`輪替先發必須為 5 人，${input.teamId} 只有 ${input.rotation.starters.length} 人`);
  }
  for (const id of [...input.rotation.starters, ...input.rotation.benchOrder]) {
    if (!byId.has(id)) throw new Error(`輪替中有未知球員 ${id}（${input.teamId}）`);
  }
  const { tendencies } = resolveTeamTendencies(input);
  // 階段 8：戰術修正——三分佔比調整直接改 tendencies（每位球員的 three
  // 佔比 ±threeShareDelta，其餘四項按比例重分，總和保持為 1）。
  const tacticsMod: TacticsGameModifier = input.tacticsMod
    ?? (input.tactics
      ? tacticsGameModifier(input.players, input.rotation.targetMinutes, input.tactics, input.coach)
      : { fgDelta: 0, threeShareDelta: 0, possessionDelta: 0, oppTurnoverDelta: 0, ownFoulDelta: 0, detail: { coachExecution: 0, assistantExecution: 0, styleMismatch: 0, fitPenalty: 0 } });
  if (tacticsMod.threeShareDelta !== 0) {
    for (const [id, t] of tendencies) {
      const three = clamp(t.three + tacticsMod.threeShareDelta, 0.02, 0.9);
      const rest = 1 - three;
      const oldRest = Math.max(0.01, 1 - t.three);
      const scale = rest / oldRest;
      tendencies.set(id, {
        ...t,
        three,
        midRange: t.midRange * scale,
        drive: t.drive * scale,
        post: t.post * scale,
        pickAndRoll: t.pickAndRoll * scale,
      });
    }
  }
  const minutes = new Map<string, number>();
  for (const id of [...input.rotation.starters, ...input.rotation.benchOrder]) minutes.set(id, 0);
  for (const id of Object.keys(input.rotation.targetMinutes)) {
    if (!minutes.has(id)) minutes.set(id, 0);
  }
  return {
    input, isHome, byId, tendencies, strength: teamStrength(input.players, input.rotation),
    onCourt: [...input.rotation.starters],
    minutes, box: new Map(), score: 0, possessions: 0, quarterStartScore: 0,
    injuredOut: new Set<string>(),
    tacticsMod,
    moraleChemPct: input.moraleChemPct ?? 0,
  };
}

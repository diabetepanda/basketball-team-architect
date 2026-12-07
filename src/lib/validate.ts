/**
 * 匯入格式驗證（階段 1 單元測試的對象）
 * 規則：
 * - JSON：頂層需有 meta / teams / players；players[].teamId 必須對應 teams[].id
 * - 30 隊、每隊 1–15 人、球員 id 全聯盟唯一
 * - 能力值（若手填）0–99；年薪 ≥ 0；年齡 18–45；身高 160–230cm
 * - CSV：欄位見 data/IMPORT_FORMAT.md，同一批驗證邏輯
 */
import type { RosterImportFile } from '../types.ts';

export interface ValidationIssue { level: 'error' | 'warning'; field: string; message: string; }
export interface ValidationResult { ok: boolean; issues: ValidationIssue[]; teamCount: number; playerCount: number; }

const POSITIONS = new Set(['PG', 'SG', 'SF', 'PF', 'C']);

export function validateRosterImport(data: unknown): ValidationResult {
  const issues: ValidationIssue[] = [];
  const err = (field: string, message: string) => issues.push({ level: 'error', field, message });
  const warn = (field: string, message: string) => issues.push({ level: 'warning', field, message });
  if (!data || typeof data !== 'object') { err('root', '匯入檔不是 JSON 物件'); return { ok: false, issues, teamCount: 0, playerCount: 0 }; }
  const d = data as Partial<RosterImportFile>;
  if (!d.meta?.season) err('meta.season', '缺少 meta.season（開季年，例如 2026）');
  if (!Array.isArray(d.teams) || d.teams.length === 0) err('teams', '缺少 teams 陣列');
  if (!Array.isArray(d.players) || d.players.length === 0) err('players', '缺少 players 陣列');
  if (issues.some(i => i.level === 'error')) return { ok: false, issues, teamCount: 0, playerCount: 0 };

  const teamIds = new Set<string>();
  for (const t of d.teams!) {
    if (!t.id) { err('teams[].id', '球隊缺少 id'); continue; }
    if (teamIds.has(t.id)) err(`teams.${t.id}`, `球隊 id 重複：${t.id}`);
    teamIds.add(t.id);
    if (t.conference !== 'East' && t.conference !== 'West') err(`teams.${t.id}.conference`, 'conference 必須是 East 或 West');
  }
  if (teamIds.size !== 30) warn('teams', `球隊數為 ${teamIds.size} 隊，不是標準 30 隊`);

  const playerIds = new Set<string>();
  const perTeam = new Map<string, number>();
  const perTeamTwoWay = new Map<string, number>();
  for (const p of d.players!) {
    if ((p as { contractType?: string }).contractType === 'twoWay') {
      perTeamTwoWay.set(p.teamId, (perTeamTwoWay.get(p.teamId) ?? 0) + 1);
    }
    const label = p.id || p.name || '(未命名)';
    if (!p.id) { err('players[].id', '球員缺少 id'); continue; }
    if (playerIds.has(p.id)) err(`players.${p.id}`, `球員 id 重複：${p.id}`);
    playerIds.add(p.id);
    // teamId 為 null = 自由球員／G League 池，不佔任何球隊名單，不計入 15 人上限
    if (p.teamId != null) {
      if (!teamIds.has(p.teamId)) err(`players.${p.id}.teamId`, `teamId ${p.teamId} 不存在於 teams`);
      if ((p as { contractType?: string }).contractType !== 'twoWay') perTeam.set(p.teamId, (perTeam.get(p.teamId) ?? 0) + 1);
    }
    if (!p.name) err(`players.${p.id}.name`, '缺少姓名');
    if (!POSITIONS.has(p.position)) err(`players.${p.id}.position`, `位置必須是 PG/SG/SF/PF/C，收到 ${p.position}`);
    if (typeof p.age !== 'number' || p.age < 18 || p.age > 45) err(`players.${p.id}.age`, `年齡不合理：${p.age}`);
    if (typeof p.heightCm !== 'number' || p.heightCm < 160 || p.heightCm > 230) err(`players.${p.id}.heightCm`, `身高不合理：${p.heightCm}cm`);
    if (typeof p.weightKg !== 'number' || p.weightKg < 60 || p.weightKg > 180) warn(`players.${p.id}.weightKg`, `體重異常請確認：${p.weightKg}kg`);
    if (p.salary2026_27 != null && (p.salary2026_27 < 0 || p.salary2026_27 > 80_000_000)) err(`players.${p.id}.salary2026_27`, `年薪不合理：${p.salary2026_27}`);
    if (p.salary2026_27 == null && (p as { contractType?: string }).contractType !== 'freeAgent') warn(`players.${p.id}.salary2026_27`, '年薪未知，匯入後以底薪估算並標示 unknown');
    if (p.ratings) for (const [k, v] of Object.entries(p.ratings)) {
      if (typeof v !== 'number' || v < 0 || v > 99) err(`players.${p.id}.ratings.${k}`, `能力值必須在 0–99，收到 ${v}`);
    }
    if (p.stats2025_26?.fgPct != null && (p.stats2025_26.fgPct < 0 || p.stats2025_26.fgPct > 1)) err(`players.${p.id}.stats.fgPct`, '命中率必須是 0–1 的小數');
  }
  for (const [teamId, n] of perTeam) {
    if (n > 15) err(`teams.${teamId}`, `名單 ${n} 人，超過 15 人上限`);
    if (n < 8) warn(`teams.${teamId}`, `名單只有 ${n} 人，少於正常輪替人數`);
  }
  for (const [teamId, n] of perTeamTwoWay) {
    if (n > 3) warn(`teams.${teamId}`, `雙向合約 ${n} 人，超過 3 人上限`);
  }
  return { ok: !issues.some(i => i.level === 'error'), issues, teamCount: teamIds.size, playerCount: playerIds.size };
}

/** 薪資帽檢查（階段 1 陣容頁用）：回傳總薪資與三條線的距離 */
export function salaryCheck(totalSalary: number, cap: number, taxLine: number, floor: number) {
  return {
    totalSalary,
    vsCap: totalSalary - cap,
    vsTax: totalSalary - taxLine,
    vsFloor: totalSalary - floor,
    overCap: totalSalary > cap,
    overTax: totalSalary > taxLine,
    underFloor: totalSalary < floor,
  };
}

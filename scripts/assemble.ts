/** 組裝：東區＋西區 raw 名單 → 驗證 → 換算能力值 → 輸出最終名單 JSON/CSV＋品質報告。
 * 跑法：cd ~/workspace/basketball-sim && node scripts/assemble.ts
 * 輸出：data/roster-2026-27.json、data/roster-2026-27.csv、data/QUALITY_REPORT.md
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { validateRosterImport } from '../src/lib/validate.ts';
import { enrichPlayer } from '../src/lib/ratings.ts';
import { BALANCE, TEAMS_META } from '../src/config.ts';

/** 雙向合約球員（研究筆記點名，不佔 15 人名單） */
const TWO_WAY_NAMES = new Set([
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
const rawPlayers = [...(Array.isArray(east) ? east : east.players ?? []), ...(Array.isArray(west) ? west : west.players ?? [])]
  // 正規化：研究員交來的 salary 可能包在 contract 物件裡，先攤平成頂層欄位
  .map((p: any) => {
    const c = p.contract ?? {};
    return {
      ...p,
      salary2026_27: p.salary2026_27 ?? c.salary2026_27 ?? null,
      contractYearsRemaining: p.contractYearsRemaining ?? c.yearsRemaining ?? null,
      playerOption: p.playerOption ?? c.playerOption ?? false,
      teamOption: p.teamOption ?? c.teamOption ?? false,
      noTradeClause: p.noTradeClause ?? c.noTrade ?? false,
      guaranteed: p.guaranteed ?? c.guaranteed ?? true,
      // 雙向合約名單（東西區研究筆記點名；BOS 三人有薪資 $678,882 所以不能只看年薪 null）
      contractType: p.contractType ?? (TWO_WAY_NAMES.has(p.name) || (p.salary2026_27 ?? c.salary2026_27) == null ? 'twoWay' : 'standard'),
    };
  });
console.log(`raw 球員數：東 ${Array.isArray(east) ? east.length : '?'} / 西 ${Array.isArray(west) ? west.length : '?'} / 合計 ${rawPlayers.length}`);

// ---- 自由球員池＋G League 池（2026-12-07 研究，見 research_notes/basketball-sim-phase1/） ----
// 規則：(1) 已在 30 隊名單內者跳過（Batum）；(2) 兩池同名者保留自由球員版（NBA 數據較可信）；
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
const poolPlayers: any[] = [];
for (const f of faRaw) {
  if (rosterNames.has(String(f.name).toLowerCase())) { console.log(`  跳過自由球員 ${f.name}：已在 30 隊名單內`); continue; }
  keptFaNames.add(String(f.name).toLowerCase());
  poolPlayers.push({ id: f.id, teamId: null, name: f.name, nameZh: null, position: f.position, secondaryPositions: [], jersey: null, age: f.age, heightCm: f.heightCm, weightKg: estWeight(f.position, f.heightCm), wingspanCm: null, hand: null, nationality: 'unknown', draftYear: null, draftPick: null, yearsInTeam: 0, stats2025_26: f.stats2025_26, contract: null, salary2026_27: null, contractYearsRemaining: null, playerOption: false, teamOption: false, noTradeClause: false, guaranteed: false, contractType: 'freeAgent', pool: 'freeAgent', gleagueTeam: null, nbaRights: null, dataNotes: `自由球員（2026-12-07）；上季效力 ${f.lastTeam}；以 NBA 2025-26 數據換算；要價未公開；體重以位置 BMI 估算` });
}
for (const g of glRaw) {
  const nm = String(g.name).toLowerCase();
  if (rosterNames.has(nm)) { console.log(`  跳過 G League ${g.name}：已在 30 隊名單內`); continue; }
  if (keptFaNames.has(nm)) { console.log(`  跳過 G League ${g.name}：自由球員池已有同名球員，保留 NBA 數據版本`); continue; }
  const stats = g.statsSource === 'gleague' ? discountStats(g.stats) : g.stats;
  poolPlayers.push({ id: g.id, teamId: null, name: g.name, nameZh: null, position: g.position, secondaryPositions: [], jersey: null, age: g.age, heightCm: g.heightCm, weightKg: estWeight(g.position, g.heightCm), wingspanCm: null, hand: null, nationality: 'unknown', draftYear: null, draftPick: null, yearsInTeam: 0, stats2025_26: stats, contract: null, salary2026_27: null, contractYearsRemaining: null, playerOption: false, teamOption: false, noTradeClause: false, guaranteed: false, contractType: 'freeAgent', pool: 'gLeague', gleagueTeam: g.gleagueTeam ?? null, nbaRights: g.nbaRights ?? null, dataNotes: `G League 球員（${g.gleagueTeam ?? '球隊未確認'}）；G League 數據經 ×0.5 強度折算後換算，Overall 可能高估；體重以位置 BMI 估算${g.nbaRights ? `；${g.nbaRights} 持有 NBA 權利` : ''}` });
}
console.log(`自由球員池 ${poolPlayers.filter((p) => p.pool === 'freeAgent').length} 人／G League 池 ${poolPlayers.filter((p) => p.pool === 'gLeague').length} 人`);

const importFile = {
  meta: { leagueName: 'NBA', season: 2026, exportedAt: new Date().toISOString().slice(0, 10), source: 'Basketball-Reference / Spotrac / ESPN（見 roster-*-notes.md）' },
  teams: TEAMS_META,
  players: [...rawPlayers, ...poolPlayers],
};
const v = validateRosterImport(importFile);
console.log(`驗證：ok=${v.ok}，teams=${v.teamCount}，players=${v.playerCount}，issues=${v.issues.length}`);
for (const i of v.issues) console.log(`  [${i.level}] ${i.field}：${i.message}`);
if (!v.ok) { console.error('驗證失敗，停止組裝（先修 raw 檔再重跑）。'); process.exit(1); }

const enriched = [...rawPlayers, ...poolPlayers].map((p: any) => {
  // 自由球員池／G League 池：無合約、無年薪，dataSource 固定 estimated，保留研究註記
  if (p.contractType === 'freeAgent') {
    const { ratings, overall, potential } = enrichPlayer({ position: p.position, age: p.age, stats2025_26: p.stats2025_26 ?? null, ratings: p.ratings ?? null });
    return { ...p, ratings, overall, potential, dataSource: 'estimated', dataNotes: p.dataNotes ?? null, salary2026_27: null };
  }
  const { ratings, overall, potential } = enrichPlayer({ position: p.position, age: p.age, stats2025_26: p.stats2025_26 ?? null, ratings: p.ratings ?? null });
  const salaryKnown = typeof p.salary2026_27 === 'number';
  const contractType = p.contractType ?? (salaryKnown ? 'standard' : 'twoWay');
  const stats = p.stats2025_26 ?? {};
  const noStats = ['ppg', 'rpg', 'apg'].every((k) => stats[k] == null);
  const notes = [
    salaryKnown ? null : '年薪未查到，暫以底薪估算',
    noStats ? '2025-26 無出賽數據（新秀／整季報銷／海外回歸），能力值以位置先驗估算，可能低估' : null,
  ].filter(Boolean).join('；');
  return {
    ...p,
    contractType,
    ratings, overall, potential,
    dataSource: salaryKnown && !noStats ? 'verified' : noStats ? 'estimated' : 'unknown',
    dataNotes: notes || null,
    salary2026_27: salaryKnown ? p.salary2026_27 : BALANCE.salary.twoWaySalary,
  };
});

// 每隊薪資統計
const lines: string[] = ['# 名單品質報告（階段 1）', '', `產生時間：${new Date().toISOString()}`, `球員總數：${enriched.length}`, ''];
const perTeam: string[] = [];
for (const t of TEAMS_META) {
  const ps = enriched.filter((p: any) => p.teamId === t.id && p.contractType !== 'twoWay');
  const tw = enriched.filter((p: any) => p.teamId === t.id && p.contractType === 'twoWay');
  const total = ps.reduce((a: number, p: any) => a + (p.salary2026_27 ?? 0), 0);
  const unknown = ps.filter((p: any) => p.dataSource === 'unknown').length;
  const top = [...ps].sort((a: any, b: any) => b.overall - a.overall)[0];
  const status = total > BALANCE.salary.luxuryTaxLine ? '超過奢侈稅線' : total > BALANCE.salary.cap ? '超過薪資帽' : total < BALANCE.salary.minTeamSalary ? '低於最低薪資線' : '帽內';
  perTeam.push(`| ${t.id} ${t.nameZh} | ${ps.length}（雙向 ${tw.length}） | $${(total / 1e6).toFixed(1)}M | ${status} | ${unknown} | ${top ? `${top.name} OVR ${top.overall}` : '—'} |`);
}
lines.push('| 球隊 | 人數 | 總薪資 | 狀態 | 年薪未知人數 | 最高 OVR |');
lines.push('|---|---|---|---|---|---|');
lines.push(...perTeam);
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
lines.push('- 自由球員以 NBA 2025-26 數據換算；G League 數據經 ×0.5 強度折算後換算，Overall 可能高估；兩池球員體重以位置 BMI 估算，皆標「估算」。');
lines.push('- 排除：Batum 已在快艇名單內；Sochan／Orlando Robinson／Trey Alexander 兩池同名，保留自由球員版（NBA 數據）。');

mkdirSync('data', { recursive: true });
writeFileSync('data/roster-2026-27.json', JSON.stringify({ meta: importFile.meta, teams: TEAMS_META, players: enriched }, null, 2));
const header = 'id,teamId,name,nameZh,position,secondaryPositions,jersey,age,heightCm,weightKg,wingspanCm,hand,nationality,draftYear,draftPick,yearsInTeam,salary2026_27,contractYearsRemaining,playerOption,teamOption,noTradeClause,guaranteed,gp,mpg,ppg,rpg,apg,spg,bpg,fgPct,threePct,ftPct,overall,potential';
const csv = [header, ...enriched.map((p: any) => {
  const s = p.stats2025_26 ?? {};
  const q = (v: unknown) => v == null ? '' : String(v);
  return [p.id, p.teamId, `"${p.name}"`, q(p.nameZh), p.position, (p.secondaryPositions ?? []).join('|'), q(p.jersey), p.age, p.heightCm, p.weightKg, q(p.wingspanCm), q(p.hand), q(p.nationality), q(p.draftYear), q(p.draftPick), q(p.yearsInTeam), p.salary2026_27, q(p.contractYearsRemaining), p.playerOption ?? '', p.teamOption ?? '', p.noTradeClause ?? '', p.guaranteed ?? '', q(s.gp), q(s.mpg), q(s.ppg), q(s.rpg), q(s.apg), q(s.spg), q(s.bpg), q(s.fgPct), q(s.threePct), q(s.ftPct), p.overall, p.potential].join(',');
})].join('\n');
writeFileSync('data/roster-2026-27.csv', csv);
writeFileSync('data/QUALITY_REPORT.md', lines.join('\n'));
console.log('輸出完成：data/roster-2026-27.json / .csv / QUALITY_REPORT.md');

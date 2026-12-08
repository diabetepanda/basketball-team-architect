/**
 * 階段 4b 診斷腳本：薪資通縮真正原因的證據
 * 跑法：cd ~/workspace/basketball-sim && node scripts/phase4b-diagnose.ts
 * 只讀＋記憶體內操作，不寫檔案、不改名單。
 */
import { readFileSync } from 'node:fs';
import { createRng } from '../src/lib/rng.ts';
import { buildLeagueFromRoster } from '../src/lib/runSeason.ts';
import {
  createFreeAgencyState, expectedSalary, scoreOffer, acceptanceThreshold,
  advanceFreeAgencyDay, generateReplacementFreeAgents, listUnsignedFreeAgents,
} from '../src/lib/freeAgency.ts';
import { aiTeamsMakeOffers, aiFillRosters, classifyTeam } from '../src/lib/offseason.ts';
import { negotiateExtension, extensionDemand } from '../src/lib/negotiation.ts';
import { findContract, findPlayer, contractCurrentSalary, teamPlayers } from '../src/lib/personnelUtil.ts';
import { teamPayroll, salaryCapForSeason, minSalaryLineForSeason, midLevelAmount } from '../src/lib/salary.ts';
import type { Player } from '../src/types.ts';

const data = JSON.parse(readFileSync('data/roster-2026-27.json', 'utf8'));
const players = (data.players as Player[]).filter((p) => p.teamId);
const league = buildLeagueFromRoster(structuredClone(players), { seed: 1, deadMoney: data.deadMoney });
const rng = createRng(99);

console.log('=== D1. targetMinutes / satisfaction 缺失 ===');
const missingTM = league.players.filter((p) => typeof (p as any).targetMinutes !== 'number').length;
const missingSat = league.players.filter((p) => typeof (p as any).satisfaction !== 'number').length;
console.log(`全聯盟 ${league.players.length} 人：缺 targetMinutes ${missingTM} 人，缺 satisfaction ${missingSat} 人`);
const gen = generateReplacementFreeAgents(league, createRng(7), { count: 3 });
console.log(`對照：生成球員 targetMinutes=${(gen[0] as any).targetMinutes} satisfaction=${(gen[0] as any).satisfaction}（有預設值）`);
// 把測試用的 3 名生成球員清掉，避免污染後面統計
for (const g of gen) { league.players = league.players.filter((p) => p.id !== g.id); }

console.log('\n=== D2. scoreOffer：真實球員 vs 生成球員 ===');
function releaseToFA(p: Player): number {
  const prev = findContract(league, p.id) ? contractCurrentSalary(findContract(league, p.id)!) : null;
  const team = league.teams.find((t) => t.id === p.teamId);
  if (team) team.rosterIds = team.rosterIds.filter((id) => id !== p.id);
  league.contracts = league.contracts.filter((c) => c.playerId !== p.id);
  p.teamId = null; p.pool = 'freeAgent';
  return prev ?? 0;
}
const stars = [...league.players].filter((p) => p.teamId).sort((a, b) => b.overall - a.overall).slice(0, 5);
const prevSalaries = new Map(stars.map((p) => [p.id, releaseToFA(p)]));
const fa = createFreeAgencyState(league, {
  rng: createRng(5),
  extraFreeAgents: stars.map((p) => ({ playerId: p.id, prevTeamId: null, prevSalary: prevSalaries.get(p.id) ?? null })),
});
for (const p of stars) {
  const asking = expectedSalary(p, 2026);
  const offer = { playerId: p.id, teamId: 'BKN', years: 4, annualSalaries: [asking, asking, asking, asking], exception: 'capSpace' as const };
  const s = scoreOffer(fa, league, p, offer);
  console.log(`${p.name} OVR${p.overall} age${p.age} 要價$${(asking / 1e6).toFixed(1)}M 報價=要價 → total=${s.total} parts=${JSON.stringify(s.parts)} 門檻=${acceptanceThreshold(p)}`);
}
const gen2 = generateReplacementFreeAgents(league, createRng(11), { count: 1 });
const g = gen2[0];
const fa2 = createFreeAgencyState(league, { rng: createRng(6), extraFreeAgents: [{ playerId: g.id, prevTeamId: null, prevSalary: null }] });
const gs = scoreOffer(fa2, league, g, { playerId: g.id, teamId: 'BKN', years: 1, annualSalaries: [expectedSalary(g, 2026)], exception: 'capSpace' });
console.log(`生成球員 ${g.name} OVR${g.overall} 同條件 → total=${gs.total} parts=${JSON.stringify(gs.parts)}（對照組：有限值）`);

console.log('\n=== D3. advanceFreeAgencyDay：NaN 報價永遠不成交 ===');
const before = listUnsignedFreeAgents(fa, league).length;
for (let d = 0; d < 30; d++) {
  aiTeamsMakeOffers(fa, league, createRng(100 + d), { autoUserTeam: true });
  const res = advanceFreeAgencyDay(fa, league, createRng(200 + d));
  if (d < 3 || d === 29) console.log(`第 ${res.dayIndex} 天：決定 ${res.decisions.length} 筆（簽約 ${res.decisions.filter((x) => x.signed).length}），未簽 ${listUnsignedFreeAgents(fa, league).length} 人，範例原因：${res.decisions[0]?.reason ?? '—'}`);
}
console.log(`30 天後：原本 ${before} 名未簽，仍有 ${listUnsignedFreeAgents(fa, league).length} 人未簽（皆為真實球員，NaN 導致 bestScore 永遠不是最佳報價）`);

console.log('\n=== D4. negotiateExtension：真正到期（yearsRemaining=0）的核心球員 ===');
const league2 = buildLeagueFromRoster(structuredClone(players), { seed: 1, deadMoney: data.deadMoney });
const star2 = [...league2.players].filter((p) => p.teamId).sort((a, b) => b.overall - a.overall)[0];
const c2 = findContract(league2, star2.id)!;
console.log(`球員 ${star2.name} OVR${star2.overall} 合約剩 ${c2.yearsRemaining} 年、年薪 $${contractCurrentSalary(c2).toLocaleString('en-US')}`);
c2.yearsRemaining = 0; // 模擬換季後 1→0 到期
const ext0 = negotiateExtension(league2, star2.id, { years: 4, annualSalaries: [50_000_000, 52_500_000, 55_000_000, 57_500_000], exception: 'bird' });
console.log(`yearsRemaining=0 時續約：accepted=${ext0.accepted} violations=${JSON.stringify(ext0.violations)}`);
c2.yearsRemaining = 1; // 對照：還剩 1 年（根本還沒到期）
const ext1 = negotiateExtension(league2, star2.id, { years: 4, annualSalaries: [50_000_000, 52_500_000, 55_000_000, 57_500_000], exception: 'bird' });
console.log(`yearsRemaining=1 時續約：accepted=${ext1.accepted} violations=${JSON.stringify(ext1.violations)}（提早一年續約才走得通）`);

console.log('\n=== D5. 要價尺度：expectedSalary vs 真實年薪（Overall 前 15 名） ===');
const top15 = [...league2.players].filter((p) => p.teamId).sort((a, b) => b.overall - a.overall).slice(0, 15);
for (const p of top15) {
  const real = findContract(league2, p.id) ? contractCurrentSalary(findContract(league2, p.id)!) : 0;
  const exp = expectedSalary(p, 2026);
  console.log(`${p.name} OVR${p.overall} age${p.age} yos${p.draftYear ? 2026 - p.draftYear : '?'} 真實$${(real / 1e6).toFixed(1)}M 期望$${(exp / 1e6).toFixed(1)}M 比率${(exp / real).toFixed(2)}`);
}

console.log('\n=== D6. AI 出價：有空間的重建隊拒簽 30 歲以上球星；room 例外從未被選用 ===');
const league3 = buildLeagueFromRoster(structuredClone(players), { seed: 1, deadMoney: data.deadMoney });
const faStars: Player[] = [];
for (const p of [...league3.players].filter((x) => x.teamId).sort((a, b) => b.overall - a.overall).slice(0, 10)) {
  const team = league3.teams.find((t) => t.id === p.teamId)!;
  team.rosterIds = team.rosterIds.filter((id) => id !== p.id);
  league3.contracts = league3.contracts.filter((c) => c.playerId !== p.id);
  p.teamId = null; p.pool = 'freeAgent'; faStars.push(p);
}
const fa3 = createFreeAgencyState(league3, { rng: createRng(3) });
const offersMade = aiTeamsMakeOffers(fa3, league3, createRng(4), { autoUserTeam: true });
const byExc: Record<string, number> = {};
for (const o of offersMade) { const rec = fa3.offers[o.playerId]?.find((r) => r.teamId === o.teamId); if (rec) byExc[rec.exception] = (byExc[rec.exception] ?? 0) + 1; }
console.log(`AI 首日出價 ${offersMade.filter((o) => o.ok).length} 張成功／${offersMade.length} 張嘗試；依例外：${JSON.stringify(byExc)}（room=0，從未被選用）`);
for (const t of league3.teams) {
  const info = teamPayroll(t, teamPlayers(league3, t.id), 2026);
  if (info.capSpace > 10_000_000) console.log(`有空間隊 ${t.id} 定位=${classifyTeam(league3, t)} 空間$${(info.capSpace / 1e6).toFixed(1)}M`);
}
console.log(`前 10 名自由球員年齡：${faStars.map((p) => `${p.name.split(' ').pop()}(${p.age})`).join('、')}——重建隊 maxAge=25，全數被跳過`);

console.log('\n=== D7. 有報價者的要價永不下降；中產報價滿意度算術 ===');
const ask = expectedSalary(faStars[0], 2026);
const mle = midLevelAmount('fullMLE', 2026);
const salaryScore = Math.min(100, (mle / ask) * 100);
console.log(`例：要價$${(ask / 1e6).toFixed(1)}M 球星收全額中產 $${(mle / 1e6).toFixed(2)}M → 薪水項 ${salaryScore.toFixed(1)} 分；` +
  `總分≈0.45×${salaryScore.toFixed(1)}＋爭冠0.2×90＋上場0.2×100＋忠誠0.15×30＝${(0.45 * salaryScore + 18 + 20 + 4.5).toFixed(1)}＜門檻65，永遠拒絕；` +
  `且有報價者不觸發每日 −3%（只有零報價者才降），要價卡死`);
console.log(`薪資帽 $${(salaryCapForSeason(2026) / 1e6).toFixed(1)}M／最低薪資線 $${(minSalaryLineForSeason(2026) / 1e6).toFixed(1)}M`);

console.log('\n=== D8. aiFillRosters 最低薪資線：只補一人才停 ===');
const league4 = buildLeagueFromRoster(structuredClone(players), { seed: 1, deadMoney: data.deadMoney });
// 把 MEM（開季唯一低於底線的隊）球員薪資砍半模擬：直接把 5 名高薪球員釋出
const mem = league4.teams.find((t) => t.id === 'MEM')!;
const memPlayers = teamPlayers(league4, 'MEM').sort((a, b) => b.overall - a.overall).slice(0, 5);
for (const p of memPlayers) { mem.rosterIds = mem.rosterIds.filter((id) => id !== p.id); league4.contracts = league4.contracts.filter((c) => c.playerId !== p.id); p.teamId = null; p.pool = 'freeAgent'; }
const fa4 = createFreeAgencyState(league4, { rng: createRng(8) });
const beforePayroll = teamPayroll(mem, teamPlayers(league4, 'MEM'), 2026).payroll;
const fill = aiFillRosters(league4, createRng(9), { autoUserTeam: true });
const afterPayroll = teamPayroll(mem, teamPlayers(league4, 'MEM'), 2026).payroll;
console.log(`MEM 補滿前薪資 $${(beforePayroll / 1e6).toFixed(1)}M（底線 $${(minSalaryLineForSeason(2026) / 1e6).toFixed(1)}M，缺口 $${((minSalaryLineForSeason(2026) - beforePayroll) / 1e6).toFixed(1)}M）→ 補滿後 $${(afterPayroll / 1e6).toFixed(1)}M，仍低於底線：${afterPayroll < minSalaryLineForSeason(2026)}；MEM 簽下 ${fill.signed.filter((s) => s.teamId === 'MEM').length} 人；floorFixed 含 MEM：${fill.floorFixed.some((f) => f.teamId === 'MEM')}`);

console.log('\n=== D9. 生成補位球員：每年 12 人、Overall 55–72 ===');
const league5 = buildLeagueFromRoster(structuredClone(players), { seed: 1, deadMoney: data.deadMoney });
const g5 = generateReplacementFreeAgents(league5, createRng(12), { count: 12 });
console.log(`生成 ${g5.length} 人，Overall ${Math.min(...g5.map((p) => p.overall))}–${Math.max(...g5.map((p) => p.overall))}，年齡 ${Math.min(...g5.map((p) => p.age))}–${Math.max(...g5.map((p) => p.age))}，OVR≥70 者 ${g5.filter((p) => p.overall >= 70).length} 人；一屆選秀 60 人，對照缺口約 48 人／年`);

/**
 * 合約資料套用（階段 4 整合）
 * 跑法：cd ~/workspace/basketball-sim && node scripts/apply-contracts.ts
 *
 * 讀 research_notes/basketball-sim-phase1/contracts-2025-26.json（2026-12-08，
 * BRef 驗證），把合約欄位寫進 data/roster-2026-27.json 與 .csv。
 *
 * 為什麼改產出檔、不重跑 scripts/assemble.ts：
 * assemble.ts 從東西區 raw 名單＋自由球員／G League 池＋2K 名單重建整份名單
 * （含能力值換算），重跑會覆蓋合約欄位、且可能牽動其他欄位；
 * 名單本體已定稿，合約是後加的圖層，故只改產出檔。
 * 若日後重跑 assemble，跑完必須再跑一次本腳本（本腳本冪等：以合約檔為準重寫）。
 *
 * 套用規則（見 phase4-design.md §合約資料套用）：
 * - bref-verified（435 人）：salaryByYear＝BRef 年份陣列（只取 2026-27 起、
 *   依年份排序；2025 梯新秀的 2025-26 不列入），yearsRemaining＝陣列長度，
 *   salary2026_27＝首年，contractSource='real'；guaranteed 逐年＝
 *   notFullyGuaranteedYears 未列入者為 true、列入者為 false。
 * - bref-verified 且名單為 twoWay 者（僅 Nance、Miller 2 人）：改為標準合約
 *   （BRef 證實為標準合約；其餘 90 名雙向皆為 roster-only，無 BRef 合約可驗）。
 * - roster-only 雙向（90 人）：年薪統一改為 2026-27 雙向精確值 $678,882、
 *   1 年，contractSource='estimated'。
 * - estimated（Quenton Jackson、Dylan Cardwell、Tristan Vukcevic 3 人）：沿用研究檔
 *   salaries，contractSource='estimated'；Cardwell／Vukcevic 的名單原為雙向，
 *   研究檔 contractType='standard'（2026-02 雙向轉標準約已驗證），故同 bref 分支
 *   改判為標準合約。
 * - not-found 自由球員／G League 池（57 人）：無現役合約，不寫年薪；
 *   研究檔的 estimatedNextSalary 只是「下一張合約的估算」，不是合約，不寫入。
 * - 選項（2026-12-08 逐人查核，見 options-audit-2026-12-08.md）：playerOption／
 *   teamOption／optionYear 皆以合約檔為準寫入 contract 物件，並同步名單頂層旗標＋
 *   optionYear 與 CSV 的 playerOption／teamOption 布林欄；optionYear 只存 JSON，
 *   CSV 不新增欄位。無選項者 optionYear 為 null。雙向 roster-only 強制皆 false／null。
 *   選項年即 salaryByYear 陣列末年（尚未決定的選項年）；已行使的選項不算選項。
 * - NTC：BRef 不顯示、Spotrac 被擋（HTTP 402），全部維持 false（未確認）。
 * - 死錢：合約檔 16 筆 lastKnownDeadCap2026_27（球員本人另有現役合約者 9 筆
 *   為前東家欠的死錢、無現役合約者 7 筆）→ 寫入名單頂層 deadMoney，
 *   歸屬 brefTeam（CHO→CHA、PHO→PHX，其餘代碼與遊戲相同），
 *   amount＝2026-27 年金額、seasonsRemaining＝年數。
 *   注意：研究筆記提到的 Lillard／Beal 延伸死錢（$22,516,603／$19,383,010）
 *   不在合約檔的 lastKnownDeadCap2026_27 內（檔案內無此二筆），本腳本不自行
 *   捏造、未寫入；兩人在遊戲時間線另有 POR／LAC 的新合約。
 * - CSV 同步更新 salary2026_27／contractYearsRemaining／playerOption／teamOption
 *   四欄（CSV 無 contractType 欄，Nance／Miller／Cardwell／Vukcevic 的類型改判只在
 *   JSON 呈現；CSV 無 optionYear 欄，選項年份只存 JSON）。
 */
import { readFileSync, writeFileSync } from 'node:fs';

const CONTRACTS_PATH = '../research_notes/basketball-sim-phase1/contracts-2025-26.json';
const ROSTER_PATH = 'data/roster-2026-27.json';
const CSV_PATH = 'data/roster-2026-27.csv';

const BREF_TEAM_TO_GAME: Record<string, string> = { CHO: 'CHA', PHO: 'PHX' };
const TWO_WAY_2026_27 = 678_882;

interface ContractEntry {
  playerId: string;
  teamId: string | null;
  contractType: string;
  verification: string;
  salaries: Record<string, number>;
  salarySourceByYear: Record<string, string>;
  notFullyGuaranteedYears: string[];
  playerOption: boolean;
  teamOption: boolean;
  optionYear: string | null;
  noTradeClause: boolean;
  lastKnownDeadCap2026_27?: { brefTeam: string; salaries: Record<string, number> };
}

function main(): void {
  const contracts = JSON.parse(readFileSync(CONTRACTS_PATH, 'utf8')) as {
    players: ContractEntry[];
    discrepancies2026_27: Array<{ name: string }>;
  };
  const roster = JSON.parse(readFileSync(ROSTER_PATH, 'utf8')) as {
    meta: Record<string, unknown>;
    teams: Array<{ id: string }>;
    players: Array<Record<string, any>>;
    deadMoney?: Array<{ teamId: string; playerId: string; amount: number; seasonsRemaining: number }>;
  };
  const byId = new Map(contracts.players.map((c) => [c.playerId, c]));
  const teamIds = new Set(roster.teams.map((t) => t.id));

  let real = 0;
  let twoWay = 0;
  let estimatedStd = 0;
  let untouchedFa = 0;
  let reclassified = 0;
  let changedSalary = 0;
  let changedYears = 0;
  const changed: string[] = [];
  const deadMoney: Array<{ teamId: string; playerId: string; amount: number; seasonsRemaining: number }> = [];

  for (const p of roster.players) {
    const c = byId.get(p.id as string);
    if (!c) throw new Error(`合約檔缺 ${p.id}，無法套用`);
    // 死錢（不論該球員有無現役合約，死錢歸屬 brefTeam）
    if (c.lastKnownDeadCap2026_27) {
      const dc = c.lastKnownDeadCap2026_27;
      const teamId = BREF_TEAM_TO_GAME[dc.brefTeam] ?? dc.brefTeam;
      if (!teamIds.has(teamId)) throw new Error(`死錢歸屬球隊 ${teamId}（${dc.brefTeam}）不在名單內：${p.id}`);
      const years = Object.keys(dc.salaries).sort();
      deadMoney.push({
        teamId,
        playerId: p.id as string,
        amount: dc.salaries['2026-27'],
        seasonsRemaining: years.length,
      });
    }
    if (c.verification === 'not-found') {
      untouchedFa += 1;
      continue; // 自由球員池：無合約，不動
    }
    const yearsSorted = Object.keys(c.salaries)
      .filter((y) => y >= '2026-27')
      .sort();
    if (yearsSorted.length === 0) throw new Error(`${p.id}：salaries 無 2026-27 起的年份`);
    const salaryByYear = yearsSorted.map((y) => c.salaries[y]);
    const yearsRemaining = salaryByYear.length;
    const guaranteed = yearsSorted.map((y) => !c.notFullyGuaranteedYears.includes(y));

    if (c.verification === 'bref-verified') {
      real += 1;
      if (p.contractType === 'twoWay') {
        // 僅 Nance、Miller：BRef 證實為標準合約
        p.contractType = 'standard';
        reclassified += 1;
      }
      if (p.salary2026_27 !== salaryByYear[0]) changedSalary += 1;
      if (p.contractYearsRemaining !== yearsRemaining) changedYears += 1;
      p.salary2026_27 = salaryByYear[0];
      p.contractYearsRemaining = yearsRemaining;
      // 選項以合約檔為準（2026-12-08 逐人查核），同步名單頂層與 contract 物件。
      p.playerOption = c.playerOption;
      p.teamOption = c.teamOption;
      p.optionYear = c.optionYear ?? null;
      p.contract = {
        salary2026_27: salaryByYear[0],
        yearsRemaining,
        salaryByYear: [...salaryByYear],
        guaranteed: [...guaranteed],
        playerOption: c.playerOption,
        teamOption: c.teamOption,
        optionYear: c.optionYear ?? null,
        noTrade: false,
        contractSource: 'real',
      };
      p.guaranteed = guaranteed[0];
      p.contractSource = 'real';
      changed.push(p.id as string);
    } else if (c.verification === 'roster-only' && c.contractType === 'twoWay') {
      twoWay += 1;
      if (p.salary2026_27 !== TWO_WAY_2026_27) changedSalary += 1;
      if (p.contractYearsRemaining !== 1) changedYears += 1;
      p.salary2026_27 = TWO_WAY_2026_27;
      p.contractYearsRemaining = 1;
      // 雙向合約無選項：頂層與 contract 物件皆強制 false／null。
      p.playerOption = false;
      p.teamOption = false;
      p.optionYear = null;
      p.contract = {
        salary2026_27: TWO_WAY_2026_27,
        yearsRemaining: 1,
        salaryByYear: [TWO_WAY_2026_27],
        guaranteed: [false],
        playerOption: false,
        teamOption: false,
        optionYear: null,
        noTrade: false,
        contractSource: 'estimated',
      };
      p.guaranteed = false;
      p.contractSource = 'estimated';
      changed.push(p.id as string);
    } else if (c.verification === 'estimated') {
      estimatedStd += 1;
      if (p.contractType === 'twoWay' && c.contractType === 'standard') {
        // Cardwell、Vukcevic：研究檔證實為標準合約（雙向轉標準），改判。
        p.contractType = 'standard';
        reclassified += 1;
      }
      if (p.salary2026_27 !== salaryByYear[0]) changedSalary += 1;
      if (p.contractYearsRemaining !== yearsRemaining) changedYears += 1;
      p.salary2026_27 = salaryByYear[0];
      p.contractYearsRemaining = yearsRemaining;
      // 選項以合約檔為準（2026-12-08 逐人查核），同步名單頂層與 contract 物件。
      p.playerOption = c.playerOption;
      p.teamOption = c.teamOption;
      p.optionYear = c.optionYear ?? null;
      p.contract = {
        salary2026_27: salaryByYear[0],
        yearsRemaining,
        salaryByYear: [...salaryByYear],
        guaranteed: [...guaranteed],
        playerOption: c.playerOption,
        teamOption: c.teamOption,
        optionYear: c.optionYear ?? null,
        noTrade: false,
        contractSource: 'estimated',
      };
      p.guaranteed = guaranteed[0];
      p.contractSource = 'estimated';
      changed.push(p.id as string);
    } else {
      throw new Error(`${p.id}：未處理的 verification／contractType 組合：${c.verification}／${c.contractType}`);
    }
  }

  // 標準名單人數（套用後）：LAC、MIL 會因 Nance／Miller 改判變 16 人；
  // SAC、WAS 會因 Cardwell／Vukcevic 改判變標準 15 人、雙向 3 人，見報告。
  const stdCount: Record<string, number> = {};
  const twCount: Record<string, number> = {};
  for (const p of roster.players) {
    if (!p.teamId) continue;
    if (p.contractType === 'twoWay') twCount[p.teamId] = (twCount[p.teamId] ?? 0) + 1;
    else stdCount[p.teamId] = (stdCount[p.teamId] ?? 0) + 1;
  }
  const overStd = Object.entries(stdCount).filter(([, n]) => n > 15);
  const overTw = Object.entries(twCount).filter(([, n]) => n > 3);
  const payroll: Record<string, number> = {};
  for (const p of roster.players) {
    if (!p.teamId || p.contractType === 'twoWay') continue;
    payroll[p.teamId] = (payroll[p.teamId] ?? 0) + (p.salary2026_27 ?? 0);
  }
  for (const d of deadMoney) payroll[d.teamId] = (payroll[d.teamId] ?? 0) + d.amount;
  const totalPayroll = Object.values(payroll).reduce((a, b) => a + b, 0);

  roster.deadMoney = deadMoney.sort((a, b) => a.teamId.localeCompare(b.teamId) || a.playerId.localeCompare(b.playerId));
  roster.meta = {
    ...roster.meta,
    contractsApplied: {
      date: '2026-12-08',
      source: 'research_notes/basketball-sim-phase1/contracts-2025-26.json（BRef 驗證，2026-12-08）',
      script: 'scripts/apply-contracts.ts',
      counts: { real, twoWayEstimated: twoWay, estimatedStandard: estimatedStd, freeAgentUntouched: untouchedFa, reclassifiedToStandard: reclassified },
      changedSalary,
      changedYears,
      deadMoneyEntries: deadMoney.length,
      overStandardRoster: overStd,
      overTwoWay: overTw,
    },
  };
  writeFileSync(ROSTER_PATH, JSON.stringify(roster, null, 2));

  // CSV 同步：salary2026_27／contractYearsRemaining／playerOption／teamOption 四欄
  // （已驗證：全表 36 欄、無含逗號的引號欄位，split(',') 可直接對齊 header 位置；
  //  選項欄為小寫 true／false；CSV 無 optionYear 欄，選項年份只存 JSON。）
  const csvLines = readFileSync(CSV_PATH, 'utf8').split('\n');
  const header = csvLines[0].split(',');
  const iId = header.indexOf('id');
  const iSal = header.indexOf('salary2026_27');
  const iYrs = header.indexOf('contractYearsRemaining');
  const iPO = header.indexOf('playerOption');
  const iTO = header.indexOf('teamOption');
  const byCsvId = new Map(roster.players.map((p) => [p.id as string, p]));
  let csvChanged = 0;
  for (let i = 1; i < csvLines.length; i++) {
    const line = csvLines[i];
    if (!line.trim()) continue;
    const cols = line.split(',');
    if (cols.length !== header.length) throw new Error(`CSV 第 ${i + 1} 行欄數異常`);
    const p = byCsvId.get(cols[iId]);
    if (!p) throw new Error(`CSV 有名單沒有的球員 ${cols[iId]}`);
    const sal = p.salary2026_27 == null ? '' : String(p.salary2026_27);
    const yrs = p.contractYearsRemaining == null ? '' : String(p.contractYearsRemaining);
    const po = p.playerOption === true ? 'true' : 'false';
    const to = p.teamOption === true ? 'true' : 'false';
    if (cols[iSal] !== sal || cols[iYrs] !== yrs || cols[iPO] !== po || cols[iTO] !== to) csvChanged += 1;
    cols[iSal] = sal;
    cols[iYrs] = yrs;
    cols[iPO] = po;
    cols[iTO] = to;
    csvLines[i] = cols.join(',');
  }
  writeFileSync(CSV_PATH, csvLines.join('\n'));

  const report = {
    generatedAt: new Date().toISOString(),
    players: roster.players.length,
    real,
    twoWayEstimated: twoWay,
    estimatedStandard: estimatedStd,
    freeAgentUntouched: untouchedFa,
    reclassifiedToStandard: reclassified,
    changedSalary,
    changedYears,
    csvChanged,
    deadMoneyEntries: deadMoney.length,
    deadMoney,
    overStandardRoster: overStd,
    overTwoWay: overTw,
    standardCount: stdCount,
    twoWayCount: twCount,
    payrollByTeam: payroll,
    totalPayroll,
    discrepanciesFixed: contracts.discrepancies2026_27.length,
  };
  writeFileSync('scripts/apply-contracts-report.json', JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}

main();

/**
 * 產生選秀權真實歸屬的程式內資料模組（階段 5 整合）
 * ============================================================
 * 來源：~/workspace/research_notes/basketball-sim-phase1/draft-picks-2026-27.json
 * （RealGM NBA Future Drafts Detailed，2026-12-09 查核；逐隊逐年轉錄）。
 * 輸出：
 * - data/draft-picks-2026-27.json（專案內副本，供腳本／測試讀取）
 * - src/lib/draftPickOwnershipData.ts（程式內模組，供 buildLeagueFromRoster
 *   開局套用；不讀檔案、不依賴研究檔路徑，artifact 打包亦可用）
 * 球隊代碼在此正規化（UTH→UTA、BRK→BKN，研究檔用舊代碼、專案用新代碼）；
 * note 文字不帶入程式模組（只留 origin／holder／protection／type，
 * 條件細節見研究檔與 data 副本）。
 *
 * 跑法：cd ~/workspace/basketball-sim && node scripts/generate-draft-pick-ownership.ts
 * 冪等：重跑產生逐字相同的檔案（研究檔未變時）。
 */
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const dir = dirname(fileURLToPath(import.meta.url));
const projectRoot = join(dir, '..');
const RESEARCH_PATH = join(projectRoot, '..', 'research_notes', 'basketball-sim-phase1', 'draft-picks-2026-27.json');

function normalizeCode(code: string): string {
  if (code === 'UTH') return 'UTA';
  if (code === 'BRK') return 'BKN';
  return code;
}

function main(): void {
  const raw = JSON.parse(readFileSync(RESEARCH_PATH, 'utf8')) as {
    meta: { asOf: string; source: string };
    teams: Record<string, Record<string, Record<string, Array<{
      origin: string;
      holder: string | null;
      protection: string | null;
      type: string;
      note: string;
    }>>>>;
  };
  copyFileSync(RESEARCH_PATH, join(projectRoot, 'data', 'draft-picks-2026-27.json'));

  const teams: Record<string, Record<string, Record<string, Array<{
    origin: string;
    holder: string | null;
    protection: string | null;
    type: string;
  }>>>> = {};
  let entries = 0;
  for (const teamKey of Object.keys(raw.teams).sort()) {
    const teamId = normalizeCode(teamKey);
    teams[teamId] = {};
    for (const year of Object.keys(raw.teams[teamKey] ?? {}).sort()) {
      teams[teamId][year] = {};
      for (const round of Object.keys(raw.teams[teamKey][year] ?? {}).sort()) {
        teams[teamId][year][round] = (raw.teams[teamKey][year][round] ?? []).map((e) => {
          entries += 1;
          return {
            origin: e.origin.split('/').map(normalizeCode).join('/'),
            holder: e.holder ? normalizeCode(e.holder) : null,
            protection: e.protection,
            type: e.type,
          };
        });
      }
    }
  }

  const header = `/**
 * 選秀權真實歸屬（2027–2033 年首輪／次輪，2026-12-09 查核）
 * ============================================================
 * 由 scripts/generate-draft-pick-ownership.ts 自研究檔
 * ~/workspace/research_notes/basketball-sim-phase1/draft-picks-2026-27.json
 * （RealGM NBA Future Drafts Detailed）產生；勿手動編輯，改來源後重跑產生器。
 * 查核日：${raw.meta.asOf}；來源：${raw.meta.source}。
 * 條目數：${entries}（首輪／次輪各 210 格，含互換池與條件轉讓；
 * 多隊互換池視為「有條件持有」，不預判贏家，見 trade.ts applyDraftPickOwnership）。
 * 球隊代碼已正規化（UTH→UTA、BRK→BKN）；note 文字見 data/draft-picks-2026-27.json。
 */
import type { DraftPickOwnershipData } from './trade.ts';

export const DRAFT_PICK_OWNERSHIP: DraftPickOwnershipData = `;
  writeFileSync(
    join(projectRoot, 'src', 'lib', 'draftPickOwnershipData.ts'),
    `${header}${JSON.stringify(teams, null, 2)};\n`,
  );
  console.log(`條目 ${entries} 筆；已寫入 data/draft-picks-2026-27.json 與 src/lib/draftPickOwnershipData.ts`);
}

main();

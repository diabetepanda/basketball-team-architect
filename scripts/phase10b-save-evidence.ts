/**
 * 階段 10b 存檔測試實際結果取證（最終報告數據）。
 * 跑法：node scripts/phase10b-save-evidence.ts
 * 以真實開局名單建聯盟，實際執行：雙槽原子寫入＋有效槽截斷回退、
 * quota 錯誤提示＋舊存檔可讀、v1 舊格式（無 saveVersion/checksum）升級、
 * 未來版本／checksum 損壞清楚報錯。結果寫 scripts/phase10b-save-evidence.json。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { buildLeagueFromRoster } from '../src/lib/runSeason.ts';
import {
  serializeLeague, deserializeLeague, CURRENT_SAVE_VERSION,
} from '../src/lib/rollover.ts';
import {
  saveLeagueAtomic, loadLeagueAtomic, createMemorySaveStore,
  type SaveSlotStore,
} from '../src/lib/saveSystem.ts';
import type { Player } from '../src/types.ts';

async function main(): Promise<void> {
  const data = JSON.parse(readFileSync('data/roster-2026-27.json', 'utf8'));
  const players = (data.players as Player[]).filter((p) => p.teamId);
  const mk = (season: number) => {
    const league = buildLeagueFromRoster(structuredClone(players), {
      id: 'evidence', name: 'evidence', userTeamId: 'LAL', seed: 1,
      deadMoney: data.deadMoney,
    });
    league.currentSeason = season;
    return league;
  };

  // 1) 雙槽原子寫入＋中斷（有效槽截斷）回退
  const store = createMemorySaveStore();
  const first = await saveLeagueAtomic(store, 'dynasty-1', mk(2027));
  const second = await saveLeagueAtomic(store, 'dynasty-1', mk(2028));
  const loaded = await loadLeagueAtomic(store, 'dynasty-1');
  const pointer = JSON.parse(store.data.get('dynasty-1:pointer')!) as { active: string };
  const activeKey = `dynasty-1:slot:${pointer.active}`;
  store.data.set(activeKey, store.data.get(activeKey)!.slice(0, 40));
  const recovered = await loadLeagueAtomic(store, 'dynasty-1');
  const empty = await loadLeagueAtomic(createMemorySaveStore(), 'nope');

  // 2) quota 提示＋舊存檔仍可讀
  const inner = createMemorySaveStore();
  await saveLeagueAtomic(inner, 'd', mk(2027));
  const quotaStore: SaveSlotStore = {
    read: (k) => inner.read(k),
    write: () => {
      const err = new Error('QuotaExceededError: storage full');
      err.name = 'QuotaExceededError';
      throw err;
    },
  };
  const quotaFailed = await saveLeagueAtomic(quotaStore, 'd', mk(2028));
  const afterQuota = await loadLeagueAtomic(inner, 'd');

  // 3) 舊存檔升級（v1：無 saveVersion／saveChecksum）＋未來版本／損壞報錯
  const league = mk(2027);
  const json = serializeLeague(league);
  const parsed = JSON.parse(json) as Record<string, unknown>;
  const legacy = { ...parsed };
  delete legacy.saveVersion;
  delete legacy.saveChecksum;
  const migrated = deserializeLeague(JSON.stringify(legacy));
  let futureError: string | null = null;
  try {
    deserializeLeague(JSON.stringify({ ...legacy, saveVersion: CURRENT_SAVE_VERSION + 1 }));
  } catch (e) { futureError = (e as Error).message; }
  let checksumError: string | null = null;
  try {
    deserializeLeague(JSON.stringify({ ...parsed, userTeamId: 'BOS' }));
  } catch (e) { checksumError = (e as Error).message; }

  const out = {
    generatedAt: new Date().toISOString(),
    method: 'scripts/phase10b-save-evidence.ts 實際執行（真實開局名單建聯盟、'
      + 'createMemorySaveStore 雙槽）；同 tests/phase10-fixes.test.ts 存檔三則口徑',
    currentSaveVersion: CURRENT_SAVE_VERSION,
    interruptedWriteFallback: {
      firstSaveOk: first.ok, secondSaveOk: second.ok,
      slotsAlternate: first.ok && second.ok ? first.slot !== second.slot : null,
      loadedSeasonBeforeCorruption: loaded.ok ? loaded.league.currentSeason : null,
      recoveredOk: recovered.ok,
      recoveredSeason: recovered.ok ? recovered.league.currentSeason : null,
      recoveredFromBackup: recovered.ok ? recovered.recoveredFromBackup : null,
      emptyStoreError: empty.ok ? null : empty.error,
      pass: recovered.ok && recovered.league.currentSeason === 2027
        && recovered.recoveredFromBackup === true,
    },
    quota: {
      saveOk: quotaFailed.ok,
      error: quotaFailed.ok ? null : quotaFailed.error,
      oldSaveStillReadable: afterQuota.ok,
      oldSaveSeason: afterQuota.ok ? afterQuota.league.currentSeason : null,
      pass: !quotaFailed.ok && quotaFailed.error.code === 'quotaExceeded' && afterQuota.ok,
    },
    legacyUpgrade: {
      legacySaveVersion: null,
      migratedSaveVersion: migrated.saveVersion ?? null,
      playersPreserved: migrated.players.length === league.players.length,
      teamsPreserved: migrated.teams.length === league.teams.length,
      userTeamPreserved: migrated.userTeamId === league.userTeamId,
      futureVersionError: futureError,
      checksumTamperError: checksumError,
      pass: migrated.saveVersion === CURRENT_SAVE_VERSION
        && migrated.players.length === league.players.length
        && futureError !== null && checksumError !== null,
    },
  };
  writeFileSync('scripts/phase10b-save-evidence.json', JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out, null, 2));
}

main();

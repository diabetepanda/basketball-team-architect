/**
 * 存檔系統（階段 10 邏輯層）：雙槽原子寫入協議。
 * ===========================================================
 * 介面層（IndexedDB）之後只需提供 SaveSlotStore 的 read/write，
 * 原子性與回退邏輯全在此：
 *
 * 寫入（saveLeagueAtomic）：
 * 1. 讀 pointer（{ active: 'a'|'b', seq }）決定目前有效槽；
 * 2. 把新存檔 envelope（{ seq: seq+1, saveVersion, checksum, payload }）
 *    寫入「非有效槽」——寫到一半中斷時，有效槽仍是上一完整存檔；
 * 3. 非有效槽寫完後才切換 pointer 指向它（單一小寫入）。
 * 任一步失敗（quota／IO）回傳明確錯誤狀態，不默默失敗，
 * 且 pointer 未切換、舊存檔仍可讀。
 *
 * 讀取（loadLeagueAtomic）：
 * 1. 讀 pointer，優先讀有效槽，驗 envelope checksum＋
 *    deserializeLeague（內含 saveVersion 遷移與 checksum 檢查）；
 * 2. 有效槽損壞（checksum 不符／JSON 壞／版本不支援）時回退另一槽；
 * 3. 兩槽皆壞或無存檔時回傳明確錯誤，不拋未處理例外。
 */
import type { League } from '../types.ts';
import {
  CURRENT_SAVE_VERSION, deserializeLeague, saveChecksum, serializeLeague,
} from './rollover.ts';

/** 介面層儲存介面（IndexedDB／localStorage／記憶體皆可實作）。 */
export interface SaveSlotStore {
  read(key: string): Promise<string | null> | string | null;
  write(key: string, value: string): Promise<void> | void;
}

export type SaveErrorCode = 'quotaExceeded' | 'writeFailed' | 'readFailed'
  | 'noSave' | 'corrupted' | 'unsupportedVersion';

export interface SaveError {
  code: SaveErrorCode;
  message: string;
}

export type SaveLeagueResult =
  | { ok: true; slot: 'a' | 'b'; seq: number; bytes: number }
  | { ok: false; error: SaveError };

export type LoadLeagueResult =
  | {
    ok: true; league: League; slot: 'a' | 'b'; seq: number;
    /** 是否因有效槽損壞而回退到上一完整存檔。 */
    recoveredFromBackup: boolean;
  }
  | { ok: false; error: SaveError };

interface SaveEnvelope {
  seq: number;
  saveVersion: number;
  checksum: string;
  payload: string;
}

interface SavePointer {
  active: 'a' | 'b';
  seq: number;
}

function slotKey(prefix: string, slot: 'a' | 'b'): string {
  return `${prefix}:slot:${slot}`;
}

function pointerKey(prefix: string): string {
  return `${prefix}:pointer`;
}

function classifyWriteError(err: unknown): SaveError {
  const e = err as { name?: string; code?: number; message?: string } | null;
  const text = `${e?.name ?? ''} ${e?.message ?? String(err)}`;
  if (/quota/i.test(text) || e?.code === 22 || e?.code === 1014) {
    return {
      code: 'quotaExceeded',
      message: '存檔空間不足（quota exceeded）：新存檔未寫入，上一完整存檔仍保留。'
        + '請刪除舊存檔或清理瀏覽器儲存空間後再試。',
    };
  }
  return {
    code: 'writeFailed',
    message: `存檔寫入失敗：${e?.message ?? String(err)}（上一完整存檔仍保留）`,
  };
}

async function readPointer(
  store: SaveSlotStore, prefix: string,
): Promise<SavePointer | null> {
  try {
    const raw = await store.read(pointerKey(prefix));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavePointer>;
    if ((parsed.active === 'a' || parsed.active === 'b')
      && typeof parsed.seq === 'number') {
      return { active: parsed.active, seq: parsed.seq };
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * 原子存檔：寫入非有效槽 → 切換 pointer。
 * 失敗回傳 { ok:false, error }（quota 明確標示），舊存檔不受影響。
 */
export async function saveLeagueAtomic(
  store: SaveSlotStore, prefix: string, league: League,
): Promise<SaveLeagueResult> {
  const pointer = await readPointer(store, prefix);
  const target: 'a' | 'b' = pointer?.active === 'a' ? 'b' : 'a';
  const seq = (pointer?.seq ?? 0) + 1;
  const payload = serializeLeague(league);
  const envelope: SaveEnvelope = {
    seq,
    saveVersion: CURRENT_SAVE_VERSION,
    checksum: saveChecksum(payload),
    payload,
  };
  const envelopeText = JSON.stringify(envelope);
  try {
    await store.write(slotKey(prefix, target), envelopeText);
  } catch (err) {
    return { ok: false, error: classifyWriteError(err) };
  }
  try {
    await store.write(pointerKey(prefix), JSON.stringify({ active: target, seq }));
  } catch (err) {
    // pointer 未切換：新槽內容雖完整但不生效，舊存檔仍為有效存檔。
    return { ok: false, error: classifyWriteError(err) };
  }
  return { ok: true, slot: target, seq, bytes: envelopeText.length };
}

function tryParseEnvelope(raw: string | null): SaveEnvelope | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<SaveEnvelope>;
    if (typeof parsed.seq !== 'number' || typeof parsed.payload !== 'string'
      || typeof parsed.checksum !== 'string') return null;
    if (saveChecksum(parsed.payload) !== parsed.checksum) return null;
    return parsed as SaveEnvelope;
  } catch {
    return null;
  }
}

/**
 * 讀取存檔：有效槽優先，損壞時回退另一槽（上一完整存檔）。
 * 無 pointer 時（首次或 pointer 損壞）挑 seq 較大的完整槽。
 */
export async function loadLeagueAtomic(
  store: SaveSlotStore, prefix: string,
): Promise<LoadLeagueResult> {
  const pointer = await readPointer(store, prefix);
  const order: Array<'a' | 'b'> = pointer
    ? [pointer.active, pointer.active === 'a' ? 'b' : 'a']
    : ['a', 'b'];
  const candidates: Array<{ slot: 'a' | 'b'; envelope: SaveEnvelope }> = [];
  let sawAnyData = false;
  let lastError = '';
  for (const slot of order) {
    let raw: string | null = null;
    try {
      raw = await store.read(slotKey(prefix, slot));
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
      continue;
    }
    if (raw) sawAnyData = true;
    const envelope = tryParseEnvelope(raw);
    if (envelope) candidates.push({ slot, envelope });
  }
  if (!pointer && candidates.length > 1) {
    candidates.sort((x, y) => y.envelope.seq - x.envelope.seq);
  }
  for (let i = 0; i < candidates.length; i++) {
    const { slot, envelope } = candidates[i]!;
    try {
      const league = deserializeLeague(envelope.payload);
      return {
        ok: true, league, slot, seq: envelope.seq,
        recoveredFromBackup: pointer ? slot !== pointer.active : i > 0,
      };
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
      if (/比目前支援的/.test(lastError) && i === candidates.length - 1) {
        return { ok: false, error: { code: 'unsupportedVersion', message: lastError } };
      }
    }
  }
  if (!sawAnyData) {
    return { ok: false, error: { code: 'noSave', message: '找不到存檔（雙槽皆空）' } };
  }
  return {
    ok: false,
    error: {
      code: 'corrupted',
      message: `存檔已損壞且無完整備份可回退${lastError ? `：${lastError}` : ''}`,
    },
  };
}

/** 記憶體版 SaveSlotStore（測試與介面層 fallback 用）。 */
export function createMemorySaveStore(): SaveSlotStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    read: (key) => data.get(key) ?? null,
    write: (key, value) => { data.set(key, value); },
  };
}

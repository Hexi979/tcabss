/**
 * T28 本地断点存档：只负责把 RunSnapshot 原样落本地，云端由 RunSession/SaveQueue 异步写。
 *
 * 存储格式故意包一层 envelope：将来换字段或加签名时，旧存档能被识别并安全忽略，
 * 不会把上一版残留的演示数据当成可恢复断点。
 */
import type { IStoragePort } from '../platform/types';
import type { RunClearMarker, RunLocalStore, RunSnapshot } from './runSession';

export const RUN_SAVE_KEY = 'escape_abss_run_v1';
export const RUN_CLEAR_KEY = 'escape_abss_run_clear_v1';
export const RUN_SAVE_SCHEMA = 1;

interface RunSaveEnvelope {
  schemaVersion: number;
  savedAt: number;
  payload: RunSnapshot;
}

interface RunClearEnvelope extends RunClearMarker {
  schemaVersion: number;
}

export class RunSaveStore implements RunLocalStore {
  constructor(
    private readonly storage: IStoragePort | null,
    private readonly log: (...args: any[]) => void = () => {},
  ) {}

  load(): RunSnapshot | null {
    if (!this.storage) return null;
    try {
      const raw = this.storage.get(RUN_SAVE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as RunSaveEnvelope;
      if (!parsed || parsed.schemaVersion !== RUN_SAVE_SCHEMA || !parsed.payload) return null;
      const snap = parsed.payload;
      // saveVersion 2 是 T28 的完整断点格式；旧版演示快照没有这个字段，直接忽略。
      if (snap.saveVersion !== 2 || typeof snap.runId !== 'string' || !Number.isFinite(snap.node)) {
        return null;
      }
      return snap;
    } catch (e) {
      this.log(`[save] 本地断点读取失败 ${(e as any)?.message || e}`);
      return null;
    }
  }

  save(snapshot: RunSnapshot): void {
    if (!this.storage) return;
    try {
      const envelope: RunSaveEnvelope = {
        schemaVersion: RUN_SAVE_SCHEMA,
        savedAt: Date.now(),
        payload: snapshot,
      };
      this.storage.set(RUN_SAVE_KEY, JSON.stringify(envelope));
      // 新快照代表新一局，旧清档标记作废
      this.storage.remove(RUN_CLEAR_KEY);
    } catch (e) {
      this.log(`[save] 本地断点写入失败 ${(e as any)?.message || e}`);
    }
  }

  clear(): void {
    if (!this.storage) return;
    try {
      this.storage.remove(RUN_SAVE_KEY);
    } catch (e) {
      this.log(`[save] 本地断点清理失败 ${(e as any)?.message || e}`);
    }
  }

  /** 清档标记独立存储：云端删除失败时，靠它压住上一局旧快照 */
  markClear(marker: RunClearMarker): void {
    if (!this.storage) return;
    try {
      const envelope: RunClearEnvelope = { schemaVersion: RUN_SAVE_SCHEMA, ...marker };
      this.storage.set(RUN_CLEAR_KEY, JSON.stringify(envelope));
    } catch (e) {
      this.log(`[save] 清档标记写入失败 ${(e as any)?.message || e}`);
    }
  }

  loadClear(): RunClearMarker | null {
    if (!this.storage) return null;
    try {
      const raw = this.storage.get(RUN_CLEAR_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as RunClearEnvelope;
      if (!parsed || parsed.schemaVersion !== RUN_SAVE_SCHEMA || !Number.isFinite(parsed.clearAt)) return null;
      return {
        clearAt: parsed.clearAt,
        attempts: Number.isFinite(parsed.attempts) ? parsed.attempts : 0,
        nextRetryAt: Number.isFinite(parsed.nextRetryAt) ? parsed.nextRetryAt : 0,
      };
    } catch (e) {
      this.log(`[save] 清档标记读取失败 ${(e as any)?.message || e}`);
      return null;
    }
  }

  clearClear(): void {
    if (!this.storage) return;
    try {
      this.storage.remove(RUN_CLEAR_KEY);
    } catch (e) {
      this.log(`[save] 清档标记清理失败 ${(e as any)?.message || e}`);
    }
  }
}

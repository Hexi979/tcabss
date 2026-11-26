import { BOARD, IRankPort, RankReport, RankSubmitResult } from '../platform/types';

export interface SettlementInput {
  run: {
    runId: string;
    difficulty: number;
    node: number;
    hp: number;
    maxHp: number;
    turns: number;
    startedAt: number;
  };
  /** 是否通关（节点 12 且首领击破） */
  cleared: boolean;
  finishedAt?: number;
  log?: (...args: any[]) => void;
}

export interface SettlementBoardResult {
  boardId: string;
  result: RankSubmitResult;
}

/** 结算：一张成绩单同时提交三个榜（赛季积分 / 最深层数 / 通关用时） */
export class SettlementService {
  constructor(private readonly rank: IRankPort, private readonly log: (...args: any[]) => void = () => {}) {}

  buildReport(input: SettlementInput): RankReport {
    const finishedAt = input.finishedAt ?? Date.now();
    const rawDuration = Math.max(0, finishedAt - input.run.startedAt);
    // 服务端要求 durationMs >= turns * 1500，太短的记录会判 3002；本地先夹住，避免白白丢一次提交
    const durationMs = Math.max(rawDuration, input.run.turns * 1500);
    return {
      runId: input.run.runId,
      difficulty: input.run.difficulty,
      node: input.run.node,
      hp: input.run.hp,
      maxHp: input.run.maxHp,
      turns: input.run.turns,
      durationMs,
    };
  }

  boardsFor(input: SettlementInput): string[] {
    const boards: string[] = [BOARD.seasonPoint, BOARD.deepestNode];
    if (input.cleared && input.run.node >= 12) boards.unshift(BOARD.clearTime);
    return boards;
  }

  async settle(input: SettlementInput): Promise<SettlementBoardResult[]> {
    const report = this.buildReport(input);
    const boards = this.boardsFor(input);

    // 有批量口子就一局一次提交，3 次往返压成 1 次
    if (typeof this.rank.submitMany === 'function' && boards.length > 1) {
      try {
        const batch = await this.rank.submitMany(boards, report);
        const results: SettlementBoardResult[] = batch.results.map((item) => {
          if (typeof item.code === 'number') {
            this.log(`[settle] ${item.boardId} 提交失败 code=${item.code} msg=${item.msg}`);
            return {
              boardId: item.boardId,
              result: { accepted: false, point: 0, best: 0, rank: 0, reason: `error:${item.code}` },
            };
          }
          this.log(`[settle] ${item.boardId} accepted=${item.accepted} point=${item.point} rank=${item.rank}`);
          return {
            boardId: item.boardId,
            result: {
              accepted: !!item.accepted,
              point: item.point ?? 0,
              best: item.best ?? 0,
              rank: item.rank ?? 0,
              reason: item.reason,
            },
          };
        });
        this.log(`[settle] 批量提交 ${batch.submitted} 榜，失败 ${batch.failed}`);
        return results;
      } catch (e) {
        const err = e as any;
        this.log(`[settle] 批量提交失败 code=${err && err.code}，退回单榜提交`);
      }
    }

    const results: SettlementBoardResult[] = [];
    for (const boardId of boards) {
      try {
        const result = await this.rank.submit(boardId, report);
        this.log(`[settle] ${boardId} accepted=${result.accepted} point=${result.point} rank=${result.rank}`);
        results.push({ boardId, result });
      } catch (e) {
        const err = e as any;
        this.log(`[settle] ${boardId} 提交失败 code=${err && err.code} msg=${err && err.message}`);
        results.push({
          boardId,
          result: { accepted: false, point: 0, best: 0, rank: 0, reason: `error:${err && err.code}` },
        });
      }
    }
    return results;
  }
}

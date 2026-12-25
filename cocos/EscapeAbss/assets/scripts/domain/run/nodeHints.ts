/**
 * T20/T19 节点提示：13 个节点各一句玩家向提示，数据来自 nodes.json「nodeHints」。
 * 只做文案数据，不改流程；界面需要时按 index 取用，避免提示散落在各处。
 */
export const NODE_HINTS: Record<number, string> = {};

export function applyNodeHints(hints: Record<string, string> | Record<number, string> | undefined): void {
  if (!hints || typeof hints !== 'object') throw new Error('nodes.json 缺少 nodeHints');
  for (const key of Object.keys(NODE_HINTS)) delete NODE_HINTS[Number(key)];
  for (const key of Object.keys(hints)) {
    const value = hints[key];
    const index = Number(key);
    if (!Number.isInteger(index) || index < 0) throw new Error(`nodeHints 索引非法：${key}`);
    if (typeof value !== 'string' || !value) throw new Error(`nodeHints[${key}] 文案为空`);
    NODE_HINTS[index] = value;
  }
}

export function nodeHint(index: number): string | null {
  return NODE_HINTS[index] ?? null;
}

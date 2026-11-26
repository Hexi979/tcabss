/** 干净示例 · domain 只依赖端口类型，不知道宿主存在 */
export interface DamageInput {
  hp: number;
  attack: number;
}

export function applyDamage(input: DamageInput): number {
  return Math.max(0, input.hp - input.attack);
}

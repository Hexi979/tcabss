/** 失败示例 · A2（无环）：与 a.ts 构成环 */
import { fromA } from './a';

export function fromB(): string {
  return 'B';
}

export function loop(): string {
  return fromA();
}

/** 干净示例 · view 只读 app 给的数据，不碰 platform */
import { boot } from '../app/boot';

export function hudTitle(): string {
  return `v${String(boot).length}`;
}

/**
 * 失败示例 · A2（无环）：domain 内部两个文件互相引用。
 * 环会让打包顺序、mock 注入都变得不可控，必须拆成单向。
 */
import { fromB } from './b';

export function fromA(): string {
  return `A(${fromB()})`;
}

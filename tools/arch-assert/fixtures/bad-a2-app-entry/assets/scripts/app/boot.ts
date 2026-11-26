/**
 * 失败示例 · A2（越界）：app 从 platform 入口拿工厂，等于把宿主装配塞进了业务层。
 * 正确做法是 game/装配根 createPlatform 后把端口注进来，app 只认 platform/types。
 */
import { createPlatform } from '../platform';

export function bootDirect(): string {
  return createPlatform().mode;
}

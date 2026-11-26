/**
 * 失败示例 · A2（方向）：domain 反向依赖 platform 适配器。
 * domain 是最纯的规则层，只能依赖 platform/types 里的端口定义，不能碰 cloudAdapter。
 */
import { CloudAdapter } from '../platform/cloudAdapter';

export interface RuleResult {
  pass: boolean;
}

export function evaluate(): RuleResult {
  return { pass: !!CloudAdapter };
}

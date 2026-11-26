/**
 * 失败示例 · A2（方向）：view 层直接依赖 platform 适配器。
 * view 只认 app 传进来的数据，平台细节必须留在 platform。
 */
import { CloudAdapter } from '../platform/cloudAdapter';

export function hudText(): string {
  return CloudAdapter ? 'cloud' : 'fake';
}

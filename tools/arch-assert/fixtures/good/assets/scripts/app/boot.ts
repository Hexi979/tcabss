/** 干净示例 · app 只引用 platform/types，不引入 platform 入口，也不出现任何宿主符号 */
import { BOARD, ICloudPort } from '../platform/types';

export async function boot(cloud: ICloudPort): Promise<string> {
  await cloud.read();
  return BOARD.seasonPoint;
}

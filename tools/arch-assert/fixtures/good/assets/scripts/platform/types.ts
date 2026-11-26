/** 干净示例 · 端口与常量定义：app 只从这里拿类型 */
export interface ICloudPort {
  read(): Promise<unknown>;
}

export const BOARD = { seasonPoint: 'season_point' } as const;

/** fixture 占位：让 app 的 import 能解析到 platform 入口 */
export function createPlatform(): { mode: string } {
  const api = (globalThis as any).wx;
  return { mode: api ? 'cloud' : 'fake' };
}

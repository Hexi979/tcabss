/** 可注入的随机源：同一种子能复现同一局，便于复现 bug 与批量模拟。 */
export interface IRng {
  next(): number;
  int(maxExclusive: number): number;
  pick<T>(list: T[]): T;
  shuffle<T>(list: T[]): T[];
}

/** mulberry32：轻量、确定性，不用 Math.random。 */
export function createRng(seed: number): IRng {
  let a = seed >>> 0;
  const next = (): number => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (maxExclusive: number): number => (maxExclusive <= 0 ? 0 : Math.floor(next() * maxExclusive));
  const pick = <T>(list: T[]): T => list[int(list.length)];
  const shuffle = <T>(src: T[]): T[] => {
    const out = src.slice();
    for (let i = out.length - 1; i > 0; i -= 1) {
      const j = int(i + 1);
      const tmp = out[i];
      out[i] = out[j];
      out[j] = tmp;
    }
    return out;
  };
  return { next, int, pick, shuffle };
}

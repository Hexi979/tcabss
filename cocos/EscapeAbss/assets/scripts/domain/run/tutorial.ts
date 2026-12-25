/**
 * T19 新手引导脚本：9 步，覆盖目标 → 选难度 → 起始状态 → 出牌 → 敌人意图 → 护甲 → 分支 → 商店/篝火 → 失败重开。
 * 纯数据 + 存档读写，不引用引擎；引导层 UI 在 view/run/TutorialOverlay.ts。
 */
/** 领域层只声明自己用到的存储能力，不依赖 platform 端口类型。 */
export interface TutorialStorage {
  get(key: string): string | null;
  set(key: string, value: string): void;
}

export interface TutorialStep {
  id: string;
  title: string;
  body: string;
}

export const TUTORIAL_STORAGE_KEY = 'tutorial_v1_done';

export const TUTORIAL_STEPS: TutorialStep[] = [
  {
    id: 'goal',
    title: '目标：走完 13 个节点',
    body: '路线固定 13 个节点，最后一个是深渊本体。',
  },
  {
    id: 'difficulty',
    title: '先选难度',
    body: '六档系数，先玩 D1 熟悉流程；通关后逐档解锁，失败不解锁。',
  },
  {
    id: 'start',
    title: '起始状态三选一',
    body: '起始状态全局生效到本局结束',
  },
  {
    id: 'playcard',
    title: '出牌是两段式',
    body: '先点手牌选中，再点锁定区敌人打出；技能牌选中后直接生效。每回合 3 点能量，花完点结束回合。',
  },
  {
    id: 'intent',
    title: '先看敌人意图',
    body: '敌人头顶图标是它下回合要做什么：攻击、加护甲或蓄力。看到攻击意图就优先用盾牌抵消。',
  },
  {
    id: 'block',
    title: '护甲只在当回合有效',
    body: '护甲挡完本回合的攻击，回合结束清零，不要囤；每 1 点护甲等于少挨 1 点伤害。',
  },
  {
    id: 'route',
    title: '第 5 节点前选分支',
    body: '商店优先 / 战斗优先只调整第 5~8 节点的先后，类型与场数完全一样，按当前血量选。',
  },
  {
    id: 'shop',
    title: '商店与篝火怎么用',
    body: '商店 5 张卡 + 1 个删卡位，删卡价格每次 +50、最多 3 次；篝火二选一：回血 20% 或强化 1 张牌。',
  },
  {
    id: 'fail',
    title: '',
    body: '血量归零，失败，需要重新开启新一局。',
  },
];

export function tutorialDone(storage?: TutorialStorage | null): boolean {
  try {
    return !!storage && storage.get(TUTORIAL_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

/** 默认视为需要「不再提示」；只有用户明确取消勾选（写入 '0'）后才继续自动弹出 */
export function tutorialDontShow(storage?: TutorialStorage | null): boolean {
  try {
    return !storage || storage.get(TUTORIAL_STORAGE_KEY) !== '0';
  } catch {
    return true;
  }
}

/** 写「不再提示」偏好；存储异常不影响本局流程 */
export function setTutorialDontShow(storage: TutorialStorage | null | undefined, dontShow: boolean): void {
  try {
    storage?.set(TUTORIAL_STORAGE_KEY, dontShow ? '1' : '0');
  } catch {
    /* 忽略：无存储时引导下次仍会出现 */
  }
}

export function markTutorialDone(storage?: TutorialStorage | null): void {
  setTutorialDontShow(storage, true);
}
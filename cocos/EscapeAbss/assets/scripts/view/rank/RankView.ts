/**
 * T43：最小排行榜页。
 * 当前服务端仅开放 D1 通关时长榜（clear_time_d1），因此这里只展示系统编号、用时和排名；
 * 不展示昵称、头像、微信号等身份信息。
 */
import { Color, Graphics, Label, Layers, Node, UITransform, view } from 'cc';
import { getSafeInsets } from '../uiSafeArea';

const W = 720;
const BOARD_ID = 'clear_time_d1';
const LIMIT = 10;

/**
 * 榜单条目：view 只按本地结构消费，不从 platform/ 取类型（§8.1 A2：view 不得依赖 platform）。
 * 字段与 platform/types 的 RankEntry 保持一致，由 game 装配根把 IRankPort 注入进来时自然结构兼容。
 */
export interface RankEntryLike {
  rank: number;
  code: string;
  metric: number;
  difficulty: number;
  node: number;
}

/** 排行榜端口在 view 侧的最小结构：只用 list / self，返回字段也只声明用到的部分。 */
export interface RankPortLike {
  list(boardId: string, limit?: number, cursor?: string): Promise<{ items: RankEntryLike[]; total: number }>;
  self(boardId: string): Promise<{ rank: number | null; total: number }>;
}

export interface OpenRankOptions {
  localOnly?: boolean;
  onClose?: () => void;
}

export interface RankViewerHandle {
  close: () => void;
}

function makeNode(parent: Node, name: string, x: number, y: number, w: number, h: number): Node {
  const n = new Node(name);
  n.layer = Layers.Enum.UI_2D;
  parent.addChild(n);
  n.addComponent(UITransform).setContentSize(w, h);
  n.setPosition(x, y);
  return n;
}

function makePanel(parent: Node, name: string, x: number, y: number, w: number, h: number, fill: Color): Node {
  const n = makeNode(parent, name, x, y, w, h);
  const g = n.addComponent(Graphics);
  g.fillColor = fill;
  g.rect(-w / 2, -h / 2, w, h);
  g.fill();
  return n;
}

function makeLabel(
  parent: Node,
  name: string,
  x: number,
  y: number,
  w: number,
  h: number,
  size: number,
  color = new Color(226, 232, 242, 255),
): Label {
  const n = makeNode(parent, name, x, y, w, h);
  const l = n.addComponent(Label);
  l.fontSize = size;
  l.lineHeight = size + 6;
  l.color = color;
  l.horizontalAlign = Label.HorizontalAlign.LEFT;
  l.verticalAlign = Label.VerticalAlign.TOP;
  l.overflow = Label.Overflow.SHRINK;
  l.enableWrapText = true;
  return l;
}

function formatDuration(ms: number): string {
  const total = Math.max(0, Math.floor(Number(ms) / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function rankLine(item: RankEntryLike): string {
  return `${item.rank}. ${item.code}    ${formatDuration(item.metric)}`;
}

export function openRank(parent: Node, rank: RankPortLike | null, options: OpenRankOptions = {}): RankViewerHandle {
  const bgH = Math.max(1599, view.getVisibleSize().height);
  const safe = getSafeInsets();
  const cardH = Math.min(1180, bgH - safe.top - safe.bottom - 20);
  const cardY = (safe.bottom - safe.top) / 2;

  const root = makePanel(parent, 'RankCover', 0, 0, W, bgH, new Color(6, 9, 14, 255));
  const card = makePanel(root, 'RankCard', 0, cardY, 660, cardH, new Color(24, 32, 46, 255));

  const title = makeLabel(card, 'RankTitle', 0, cardH / 2 - 62, 600, 52, 32, new Color(245, 205, 120, 255));
  title.horizontalAlign = Label.HorizontalAlign.CENTER;
  title.verticalAlign = Label.VerticalAlign.CENTER;
  title.string = 'D1 通关时长榜';

  const subtitle = makeLabel(card, 'RankSubtitle', 0, cardH / 2 - 112, 600, 36, 20, new Color(150, 164, 184, 255));
  subtitle.horizontalAlign = Label.HorizontalAlign.CENTER;
  subtitle.verticalAlign = Label.VerticalAlign.CENTER;
  subtitle.string = '仅展示系统编号与通关用时';

  const selfLabel = makeLabel(card, 'RankSelf', 0, cardH / 2 - 168, 600, 42, 21, new Color(150, 205, 184, 255));
  selfLabel.horizontalAlign = Label.HorizontalAlign.CENTER;
  selfLabel.verticalAlign = Label.VerticalAlign.CENTER;
  selfLabel.string = options.localOnly ? '当前为仅本地模式，云端榜单不可用' : '正在读取榜单…';

  const bodyTop = cardH / 2 - 212;
  const bodyBottom = -cardH / 2 + 118;
  const body = makeLabel(card, 'RankBody', 0, (bodyTop + bodyBottom) / 2, 600, bodyTop - bodyBottom, 24, new Color(214, 224, 238, 255));
  body.lineHeight = 34;
  body.horizontalAlign = Label.HorizontalAlign.LEFT;
  body.verticalAlign = Label.VerticalAlign.TOP;

  const closeBtn = makePanel(card, 'RankClose', 0, -cardH / 2 + 60, 220, 60, new Color(74, 82, 98, 255));
  const closeL = makeLabel(closeBtn, 'Text', 0, 0, 200, 50, 22, new Color(232, 238, 248, 255));
  closeL.horizontalAlign = Label.HorizontalAlign.CENTER;
  closeL.verticalAlign = Label.VerticalAlign.CENTER;
  closeL.string = '关闭';

  let destroyed = false;

  const close = () => {
    if (destroyed) return;
    destroyed = true;
    root.destroy();
    options.onClose?.();
  };
  closeBtn.on(Node.EventType.TOUCH_END, close);

  const renderLocal = () => {
    if (destroyed) return;
    selfLabel.string = '仅本地模式';
    body.string = '未同意隐私政策时不初始化云开发，\n榜单与成绩提交不可用。\n\n同意并联网后可查看 D1 通关时长榜。';
  };

  const renderEmpty = (total: number) => {
    if (destroyed) return;
    selfLabel.string = total > 0 ? `本季共 ${total} 条记录` : '本季暂无记录';
    body.string = '暂无通关记录。\n\n完成 D1 通关后，成绩将按通关用时进入榜单。';
  };

  const renderError = (message: string) => {
    if (destroyed) return;
    selfLabel.string = '榜单加载失败';
    body.string = message || '网络或云服务暂不可用，请稍后重试。';
  };

  const renderList = (
    items: RankEntryLike[],
    total: number,
    selfRank: number | null,
    selfTotal: number,
    selfError = '',
  ) => {
    if (destroyed) return;
    if (selfError) {
      selfLabel.string = `个人排名读取失败：${selfError}`;
    } else if (selfRank !== null) {
      selfLabel.string = `我的排名：第 ${selfRank} 名 / 共 ${selfTotal || total} 人`;
    } else {
      selfLabel.string = total > 0 ? `本季共 ${total} 条记录` : '本季暂无记录';
    }
    if (!items.length) {
      renderEmpty(total);
      if (selfError) selfLabel.string = `个人排名读取失败：${selfError}`;
      return;
    }
    const lines = items.map(rankLine);
    body.string = lines.join('\n') + (total > items.length ? `\n\n仅展示前 ${items.length} 名` : '');
  };

  if (options.localOnly || !rank) {
    renderLocal();
    return { close };
  }

  void (async () => {
    let items: RankEntryLike[] = [];
    let total = 0;
    let listError = '';
    try {
      const res = await rank.list(BOARD_ID, LIMIT);
      if (destroyed) return;
      items = res.items ?? [];
      total = res.total ?? items.length;
      console.log(`[rank] list ok board=${BOARD_ID} count=${items.length} total=${total}`);
    } catch (e: any) {
      listError = String(e?.message || e || '榜单读取失败');
      console.error(`[rank] list failed board=${BOARD_ID}`, e);
    }

    let selfRank: number | null = null;
    let selfTotal = 0;
    let selfError = '';
    try {
      const self = await rank.self(BOARD_ID);
      if (destroyed) return;
      selfRank = self.rank ?? null;
      selfTotal = self.total ?? 0;
      console.log(`[rank] self ok board=${BOARD_ID} rank=${selfRank} total=${selfTotal}`);
    } catch (e: any) {
      // 个人排名失败不影响榜单列表展示，但必须在页面和日志里保留原因。
      selfError = String(e?.message || e || '个人排名读取失败');
      console.error(`[rank] self failed board=${BOARD_ID}`, e);
    }

    if (listError) {
      renderError(listError);
      return;
    }
    renderList(items, total, selfRank, selfTotal, selfError);
  })();

  return { close };
}

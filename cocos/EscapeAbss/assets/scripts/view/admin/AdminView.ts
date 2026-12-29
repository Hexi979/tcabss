/**
 * 隐藏运营管理面板（仅 ADMIN_OPENIDS 可见；入口由 GameEntry 调 admin.whoami 后决定是否挂出）。
 * 纯代码 UI，不依赖美术资源；view 层不 import platform，端口/弹窗都按本地结构接口消费，
 * 由 GameEntry 把 CloudAdapter 的 IAdminPort 与 createDialogPort() 注进来。
 * 服务端仍是最终裁判：非管理员调用管理动作一律 1002「非管理员」。
 */
import { Color, Graphics, Label, Layers, Node, UITransform, view } from 'cc';
import { getSafeInsets } from '../uiSafeArea';

const W = 720;
const CARD_W = 664;
const CARD_H = 800;

const C_TEXT = new Color(238, 244, 252, 255);
const C_SUB = new Color(150, 164, 184, 255);
const C_GOLD = new Color(245, 205, 120, 255);
const C_INFO = new Color(214, 224, 238, 255);
const C_OK = new Color(160, 226, 190, 255);
const C_ERR = new Color(255, 164, 152, 255);

/** 配置版本（与 platform/types 的 AdminConfigVersion 结构一致） */
export interface AdminVersionLike {
  version: string;
  status: string;
  hash: string;
  payload: string;
  publishedAt: number;
  rolloutPercent?: number;
  note?: string;
}

/** 管理端口在 view 侧的最小结构：只声明本面板用到的动作 */
export interface AdminPortLike {
  whoami(): Promise<{ isAdmin: boolean; openid?: string }>;
  schemaStatus(): Promise<{ status: Record<string, number | 'missing'> }>;
  configList(): Promise<{ versions: AdminVersionLike[] }>;
  configPublish(input: {
    payload: string;
    expectedVersion?: string;
    rolloutPercent?: number;
    note?: string;
  }): Promise<{ version: string; hash: string; publishedAt: number }>;
  configRollback(version: string): Promise<{ version: string; publishedAt: number }>;
  seasonReset(seasonId?: string): Promise<{ seasonId: string; previousSeasonId: string; archivedCount: number }>;
  banPlayer(input: { openid: string; days?: number; reason?: string }): Promise<{ bannedUntil: number }>;
}

export interface AdminDialogLike {
  alert(title: string, content: string): Promise<void>;
  confirm(title: string, content: string, confirmText?: string): Promise<boolean>;
  prompt(title: string, options?: { placeholder?: string; defaultValue?: string; confirmText?: string }): Promise<string | null>;
}

export interface OpenAdminOptions {
  admin: AdminPortLike;
  dialog: AdminDialogLike;
  onClose?: () => void;
}

export interface AdminHandle {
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

function makeLabel(
  parent: Node,
  name: string,
  x: number,
  y: number,
  w: number,
  h: number,
  size: number,
  color: Color,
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

function fillRound(g: Graphics, w: number, h: number, r: number, fill: Color, border: Color, lineWidth = 2): void {
  g.clear();
  const rr = Math.min(r, w / 2, h / 2);
  g.roundRect(-w / 2, -h / 2, w, h, rr);
  g.fillColor = fill;
  g.fill();
  g.lineWidth = lineWidth;
  g.strokeColor = border;
  g.stroke();
}

function shortHash(hash: string): string {
  const s = String(hash || '');
  return s ? s.slice(0, 10) : '-';
}

function clip(text: string, max: number): string {
  const s = String(text ?? '');
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

function fmtTime(ms: number): string {
  const d = new Date(Number(ms) || 0);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** 云函数调用错误文案：CloudError 结构（code/message）按鸭子类型读取，不 import platform */
function errText(e: any): string {
  const code = e && e.code;
  const msg = String((e && (e.message || e.msg)) || e || '未知错误');
  return code !== undefined && code !== null && typeof code === 'number' ? `${msg}（${code}）` : msg;
}

/** where 0..2 行摘要，多行也够放 */
interface ButtonTone {
  fill: Color;
  border: Color;
  text: Color;
}

const TONE_BASE: ButtonTone = {
  fill: new Color(42, 56, 80, 255),
  border: new Color(86, 108, 146, 255),
  text: new Color(224, 234, 248, 255),
};
const TONE_PRIMARY: ButtonTone = {
  fill: new Color(46, 82, 150, 255),
  border: new Color(104, 148, 224, 255),
  text: new Color(240, 246, 255, 255),
};
const TONE_WARN: ButtonTone = {
  fill: new Color(104, 70, 42, 255),
  border: new Color(190, 138, 84, 255),
  text: new Color(255, 238, 210, 255),
};
const TONE_DANGER: ButtonTone = {
  fill: new Color(102, 52, 52, 255),
  border: new Color(184, 100, 96, 255),
  text: new Color(255, 226, 222, 255),
};
const TONE_CLOSE: ButtonTone = {
  fill: new Color(66, 74, 92, 255),
  border: new Color(112, 122, 142, 255),
  text: new Color(230, 236, 246, 255),
};

export function openAdmin(parent: Node, options: OpenAdminOptions): AdminHandle {
  const admin = options.admin;
  const dialog = options.dialog;
  const bgH = Math.max(1599, view.getVisibleSize().height);
  const safe = getSafeInsets();
  const cardH = Math.min(CARD_H, bgH - safe.top - safe.bottom - 20);
  const cardY = (safe.bottom - safe.top) / 2;
  const top = cardH / 2;

  const root = makeNode(parent, 'AdminCover', 0, 0, W, bgH);
  const coverG = root.addComponent(Graphics);
  coverG.fillColor = new Color(4, 7, 12, 214);
  coverG.rect(-W / 2, -bgH / 2, W, bgH);
  coverG.fill();
  // 吞掉点击，避免穿透到底下标题页按钮
  root.on(Node.EventType.TOUCH_START, (e: any) => {
    if (e && typeof e.propagationStopped !== 'undefined') e.propagationStopped = true;
  });
  root.on(Node.EventType.TOUCH_END, (e: any) => {
    if (e && typeof e.propagationStopped !== 'undefined') e.propagationStopped = true;
  });

  const card = makeNode(root, 'AdminCard', 0, cardY, CARD_W, cardH);
  const cardG = card.addComponent(Graphics);
  fillRound(cardG, CARD_W, cardH, 26, new Color(22, 30, 44, 255), new Color(72, 90, 120, 255), 2);

  const title = makeLabel(card, 'AdminTitle', 0, top - 48, 600, 46, 32, C_GOLD);
  title.horizontalAlign = Label.HorizontalAlign.CENTER;
  title.verticalAlign = Label.VerticalAlign.CENTER;
  title.isBold = true;
  title.string = '管理控制台';

  const subtitle = makeLabel(card, 'AdminSubtitle', 0, top - 88, 600, 26, 18, C_SUB);
  subtitle.horizontalAlign = Label.HorizontalAlign.CENTER;
  subtitle.verticalAlign = Label.VerticalAlign.CENTER;
  subtitle.string = '仅 ADMIN_OPENIDS 可见 · 操作即时生效，请谨慎';

  // ---- 线上状态区 ----
  const infoH = 272;
  const infoY = top - 104 - infoH / 2;
  const infoBg = makeNode(card, 'AdminInfoBg', 0, infoY, 612, infoH);
  const infoBgG = infoBg.addComponent(Graphics);
  fillRound(infoBgG, 612, infoH, 16, new Color(14, 20, 32, 255), new Color(52, 68, 94, 255), 2);
  const infoLabel = makeLabel(infoBg, 'AdminInfo', 0, 0, 580, infoH - 28, 19, C_INFO);
  infoLabel.lineHeight = 27;
  infoLabel.horizontalAlign = Label.HorizontalAlign.LEFT;
  infoLabel.verticalAlign = Label.VerticalAlign.TOP;
  infoLabel.string = '正在读取线上状态…';

  // ---- 日志区 ----
  const logH = 112;
  const logY = top - 686;
  const logBg = makeNode(card, 'AdminLogBg', 0, logY, 612, logH);
  const logBgG = logBg.addComponent(Graphics);
  fillRound(logBgG, 612, logH, 16, new Color(12, 17, 28, 255), new Color(44, 58, 82, 255), 2);
  const logLabel = makeLabel(logBg, 'AdminLog', 0, 0, 580, logH - 26, 18, C_SUB);
  logLabel.lineHeight = 25;
  logLabel.horizontalAlign = Label.HorizontalAlign.LEFT;
  logLabel.verticalAlign = Label.VerticalAlign.TOP;
  logLabel.string = '点击「刷新状态」读取线上版本与集合条数';

  let destroyed = false;
  let busy = false;
  let versions: AdminVersionLike[] = [];
  let status: Record<string, number | 'missing'> = {};
  let currentVersion = '';

  const setLog = (text: string, tone: 'ok' | 'err' | 'info' = 'ok'): void => {
    if (destroyed) return;
    logLabel.color = tone === 'err' ? C_ERR : tone === 'info' ? C_SUB : C_OK;
    logLabel.string = text;
  };

  const renderInfo = (): void => {
    if (destroyed) return;
    const cur = versions.find((v) => v.status === 'published');
    const lines: string[] = [];
    lines.push(`线上版本：${cur ? cur.version : '无'}${cur ? ` · hash ${shortHash(cur.hash)}` : ''}`);
    lines.push(`payload：${cur ? clip(cur.payload, 54) : '-'}`);
    if (versions.length) {
      lines.push('版本：' + versions.map((v) => `${v.version}${v.status === 'published' ? ' 已发布' : ' 归档'}`).join(' · '));
    } else {
      lines.push('版本：暂无');
    }
    const keys = Object.keys(status);
    if (keys.length) {
      lines.push('');
      lines.push('集合条数：');
      let line = '';
      for (const k of keys) {
        const piece = `${k} ${status[k]}`;
        if (line && line.length + piece.length + 3 > 36) {
          lines.push(line);
          line = '';
        }
        line = line ? `${line} · ${piece}` : piece;
      }
      if (line) lines.push(line);
    } else {
      lines.push('');
      lines.push('集合条数：读取中…');
    }
    infoLabel.string = lines.join('\n');
  };

  const loadState = async (): Promise<void> => {
    const [st, list] = await Promise.all([admin.schemaStatus(), admin.configList()]);
    if (destroyed) return;
    status = st?.status ?? {};
    versions = list?.versions ?? [];
    const cur = versions.find((v) => v.status === 'published');
    currentVersion = cur ? cur.version : '';
    renderInfo();
  };

  // ---- 操作 ----

  const onRefresh = async (): Promise<void> => {
    if (busy || destroyed) return;
    busy = true;
    setLog('正在读取线上状态…', 'info');
    try {
      await loadState();
      if (!destroyed) setLog(`已刷新：线上版本 ${currentVersion || '无'}`);
    } catch (e: any) {
      if (!destroyed) setLog(`读取失败：${errText(e)}`, 'err');
    } finally {
      busy = false;
    }
  };

  const onPublish = async (): Promise<void> => {
    if (busy || destroyed) return;
    busy = true;
    try {
      const cur = versions.find((v) => v.status === 'published');
      const payload = await dialog.prompt('发布新配置 · payload（JSON）', {
        placeholder: '{"season":"20261202","tiers":1}',
        defaultValue: cur?.payload ?? '',
      });
      if (payload === null || destroyed) return;
      const text = payload.trim();
      if (!text) {
        await dialog.alert('payload 为空', 'payload 不能为空，已取消发布。');
        return;
      }
      try {
        JSON.parse(text);
      } catch (e) {
        await dialog.alert('payload 不是合法 JSON', clip(text, 90));
        return;
      }
      const note = await dialog.prompt('发布备注（可留空）', { placeholder: '例：调整赛季 tiers', defaultValue: '' });
      if (note === null || destroyed) return;
      const okay = await dialog.confirm(
        '确认发布新配置？',
        `当前线上 ${cur?.version ?? '无'}；发布后生成新版本并自动归档旧版本。`,
        '发布',
      );
      if (!okay || destroyed) return;
      setLog('正在发布…', 'info');
      const res = await admin.configPublish({
        payload: text,
        expectedVersion: cur?.version ?? '',
        rolloutPercent: 100,
        note: note.trim(),
      });
      if (destroyed) return;
      await loadState().catch(() => undefined);
      setLog(`发布成功：${res.version}（hash ${shortHash(res.hash)}）`);
    } catch (e: any) {
      if (!destroyed) setLog(`发布失败：${errText(e)}`, 'err');
    } finally {
      busy = false;
    }
  };

  const onRollback = async (): Promise<void> => {
    if (busy || destroyed) return;
    busy = true;
    try {
      const archived = versions.filter((v) => v.status !== 'published').map((v) => v.version);
      if (!archived.length) {
        await dialog.alert('回滚版本', `当前没有已归档的历史版本可回滚。\n线上版本：${currentVersion || '无'}`);
        return;
      }
      const ver = await dialog.prompt('回滚 · 输入目标版本号', {
        placeholder: archived[0],
        defaultValue: archived[0],
        confirmText: '下一步',
      });
      if (ver === null || destroyed) return;
      const target = ver.trim().toLowerCase();
      if (archived.indexOf(target) === -1) {
        await dialog.alert('版本不可回滚', `可回滚：${archived.join(' / ')}\n当前线上：${currentVersion || '无'}`);
        return;
      }
      const okay = await dialog.confirm('确认回滚？', `线上版本将从 ${currentVersion || '无'} 切换为 ${target}。`, '回滚');
      if (!okay || destroyed) return;
      setLog(`正在回滚到 ${target}…`, 'info');
      const res = await admin.configRollback(target);
      if (destroyed) return;
      await loadState().catch(() => undefined);
      setLog(`回滚成功：线上版本 ${res.version}`);
    } catch (e: any) {
      if (!destroyed) setLog(`回滚失败：${errText(e)}`, 'err');
    } finally {
      busy = false;
    }
  };

  const onSeasonReset = async (): Promise<void> => {
    if (busy || destroyed) return;
    busy = true;
    try {
      const okay = await dialog.confirm(
        '确认重置赛季？',
        '将开启新赛季：当前赛季榜单归档（不删除），新提交记入新赛季。影响线上所有玩家。',
        '继续',
      );
      if (!okay || destroyed) return;
      const seasonId = await dialog.prompt('新赛季 ID（可留空，自动生成）', {
        placeholder: '如 20261230',
        defaultValue: '',
      });
      if (seasonId === null || destroyed) return;
      setLog('正在重置赛季…', 'info');
      const res = await admin.seasonReset(seasonId.trim() || undefined);
      if (destroyed) return;
      setLog(`赛季已重置：${res.previousSeasonId} → ${res.seasonId}（归档 ${res.archivedCount} 条）`);
    } catch (e: any) {
      if (!destroyed) setLog(`赛季重置失败：${errText(e)}`, 'err');
    } finally {
      busy = false;
    }
  };

  const onBan = async (): Promise<void> => {
    if (busy || destroyed) return;
    busy = true;
    try {
      const openid = await dialog.prompt('封禁玩家 · 输入玩家 openid', {
        placeholder: '玩家 openid（players 记录 _id）',
        confirmText: '下一步',
      });
      if (openid === null || destroyed) return;
      const target = openid.trim();
      if (!target) {
        await dialog.alert('openid 为空', 'openid 不能为空，已取消封禁。');
        return;
      }
      const daysText = await dialog.prompt('封禁天数（默认 7，最多 3650）', { placeholder: '7', defaultValue: '7' });
      if (daysText === null || destroyed) return;
      const days = parseInt(daysText.trim() || '7', 10);
      if (!Number.isFinite(days) || days <= 0) {
        await dialog.alert('天数不合法', '请输入大于 0 的整数天数。');
        return;
      }
      const reason = await dialog.prompt('封禁原因（可留空）', { placeholder: '如 刷榜作弊' });
      if (reason === null || destroyed) return;
      setLog('正在封禁…', 'info');
      const res = await admin.banPlayer({ openid: target, days, reason: reason.trim() });
      if (destroyed) return;
      setLog(`封禁成功：${clip(target, 16)}… 解封时间 ${fmtTime(res.bannedUntil)}`);
    } catch (e: any) {
      if (!destroyed) setLog(`封禁失败：${errText(e)}`, 'err');
    } finally {
      busy = false;
    }
  };

  const close = (): void => {
    if (destroyed) return;
    destroyed = true;
    root.destroy();
    options.onClose?.();
  };

  // ---- 按钮：2 列 × 3 行 ----
  const btnW = 292;
  const btnH = 64;
  const colX = 152;
  const rowY = [top - 430, top - 506, top - 582];

  const addButton = (name: string, x: number, y: number, text: string, tone: ButtonTone, onTap: () => void): Node => {
    const b = makeNode(card, name, x, y, btnW, btnH);
    const g = b.addComponent(Graphics);
    fillRound(g, btnW, btnH, 16, tone.fill, tone.border, 2);
    const l = makeLabel(b, `${name}Text`, 0, 0, btnW - 24, btnH - 10, 23, tone.text);
    l.horizontalAlign = Label.HorizontalAlign.CENTER;
    l.verticalAlign = Label.VerticalAlign.CENTER;
    l.string = text;
    b.on(Node.EventType.TOUCH_END, () => {
      onTap();
    });
    return b;
  };

  addButton('AdminRefreshBtn', -colX, rowY[0], '刷新状态', TONE_BASE, () => void onRefresh());
  addButton('AdminPublishBtn', colX, rowY[0], '发布新配置', TONE_PRIMARY, () => void onPublish());
  addButton('AdminRollbackBtn', -colX, rowY[1], '回滚版本', TONE_WARN, () => void onRollback());
  addButton('AdminSeasonBtn', colX, rowY[1], '赛季重置', TONE_DANGER, () => void onSeasonReset());
  addButton('AdminBanBtn', -colX, rowY[2], '封禁玩家', TONE_DANGER, () => void onBan());
  addButton('AdminCloseBtn', colX, rowY[2], '关闭', TONE_CLOSE, close);

  // 打开即静默拉一次状态
  void onRefresh();

  return { close };
}
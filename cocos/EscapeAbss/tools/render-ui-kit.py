# -*- coding: utf-8 -*-
"""程序化渲染 UI 切图（6 张图集的 126 件 + 12 张小图标），严格按 art-pack.json 的尺寸与九宫格边距出图。"""
import io, json, math, os, random
from PIL import Image, ImageDraw, ImageFont, ImageFilter

ART = r"G:\Xcx\cocos\EscapeAbss\assets\art"
PACK = os.path.join(ART, "art-pack.json")
FONT = r"C:\Windows\Fonts\msyh.ttc"
FONTB = r"C:\Windows\Fonts\msyhbd.ttc"
S = 4  # 超采样

# 色板
INK = (11, 15, 18)
BG0 = (27, 34, 40)
PANEL = (42, 58, 70)
PANEL_D = (30, 41, 50)
BODY = (55, 72, 86)
GREEN = (74, 91, 58)
RED = (140, 59, 46)
RED_L = (185, 85, 65)
GOLD = (201, 162, 74)
BONE = (230, 223, 208)
ACC = (102, 217, 200)
HOT = (217, 88, 74)


def rr(d, box, r, fill=None, outline=None, width=1):
    d.rounded_rectangle([int(v) for v in box], radius=int(r), fill=fill, outline=outline, width=width)


def vgrad(w, h, top, bottom):
    img = Image.new("RGBA", (w, h))
    d = ImageDraw.Draw(img)
    for y in range(h):
        t = y / max(1, h - 1)
        d.line([(0, y), (w, y)], fill=tuple(int(top[i] * (1 - t) + bottom[i] * t) for i in range(3)) + (255,))
    return img


def paste_rrect(img, size, radius, top, bottom, border=None, bw=2):
    """竖直渐变 + 圆角 + 描边。"""
    (w, h) = size
    base = vgrad(w, h, top, bottom)
    mask = Image.new("L", (w, h), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, w - 1, h - 1], radius=radius, fill=255)
    img.paste(base, (0, 0), mask)
    d = ImageDraw.Draw(img)
    if border:
        rr(d, [bw // 2, bw // 2, w - 1 - bw // 2, h - 1 - bw // 2], max(1, radius - bw // 2),
           outline=border, width=bw)
    return img


def new(size, alpha=True):
    return Image.new("RGBA", (size[0] * S, size[1] * S), (0, 0, 0, 0))


def save(img, path, size):
    img = img.resize(size, Image.LANCZOS)
    img.save(path, optimize=True)


def draw_text(img, size, text, font_size, fill, bold=False, y=0):
    f = ImageFont.truetype(FONTB if bold else FONT, int(font_size * S))
    d = ImageDraw.Draw(img)
    tw = d.textlength(text, font=f)
    d.text(((size[0] * S - tw) / 2, (size[1] * S - font_size * S) / 2 + y * S), text, font=f, fill=fill)


def glyph(d, name, box, color, accent=None, w=3):
    """极简矢量化图标，box 为 (x0,y0,x1,y1) 超采样坐标。"""
    x0, y0, x1, y1 = box
    w_, h_ = x1 - x0, y1 - y0
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    c = color
    a = accent or color
    if name in ("sword", "attack", "blade", "双刃", "刀"):
        d.line([(cx - w_ * .28, y1 - h_ * .12), (cx + w_ * .3, y0 + h_ * .1)], fill=c, width=int(w_ * .12))
        d.line([(cx - w_ * .3, y1 - h_ * .2), (cx + w_ * .18, y1 - h_ * .02)], fill=a, width=int(w_ * .1))
        d.line([(cx - w_ * .34, y1 - h_ * .1), (cx - w_ * .16, y1 - h_ * .3)], fill=a, width=int(w_ * .09))
    elif name in ("shield", "defend", "armor", "护甲", "盾", "铁壁", "应急"):
        pts = [(cx, y0 + h_ * .08), (x1 - w_ * .18, y0 + h_ * .22), (x1 - w_ * .24, y1 - h_ * .3),
               (cx, y1 - h_ * .05), (x0 + w_ * .24, y1 - h_ * .3), (x0 + w_ * .18, y0 + h_ * .22)]
        d.polygon(pts, fill=c)
        d.line(pts + [pts[0]], fill=INK, width=int(w_ * .05))
    elif name in ("coin", "gold", "金币"):
        d.ellipse([cx - w_ * .3, cy - w_ * .3, cx + w_ * .3, cy + w_ * .3], fill=c, outline=INK, width=int(w_ * .04))
        d.ellipse([cx - w_ * .18, cy - w_ * .18, cx + w_ * .18, cy + w_ * .18], fill=a)
    elif name in ("lock", "锁"):
        d.rounded_rectangle([cx - w_ * .25, cy - h_ * .05, cx + w_ * .25, y1 - h_ * .12], radius=int(w_ * .06),
                            fill=c, outline=INK, width=int(w_ * .04))
        d.arc([cx - w_ * .17, y0 + h_ * .2, cx + w_ * .17, cy + h_ * .1], 180, 360, fill=c, width=int(w_ * .07))
    elif name in ("check", "对勾"):
        d.line([(x0 + w_ * .2, cy), (cx + w_ * .02, y1 - h_ * .22)], fill=c, width=int(w_ * .12))
        d.line([(cx + w_ * .02, y1 - h_ * .22), (x1 - w_ * .18, y0 + h_ * .2)], fill=c, width=int(w_ * .12))
    elif name in ("cross", "叉号", "close", "关闭"):
        d.line([(x0 + w_ * .24, y0 + h_ * .24), (x1 - w_ * .24, y1 - h_ * .24)], fill=c, width=int(w_ * .11))
        d.line([(x1 - w_ * .24, y0 + h_ * .24), (x0 + w_ * .24, y1 - h_ * .24)], fill=c, width=int(w_ * .11))
    elif name in ("question", "unknown", "未知", "问号"):
        d.arc([cx - w_ * .22, y0 + h_ * .18, cx + w_ * .22, y0 + h_ * .62], 150, 20, fill=c, width=int(w_ * .1))
        d.line([(cx + w_ * .1, cy + h_ * .02), (cx, cy + h_ * .18)], fill=c, width=int(w_ * .1))
        d.ellipse([cx - w_ * .06, y1 - h_ * .24, cx + w_ * .06, y1 - h_ * .12], fill=c)
    elif name in ("flame", "磷火", "fire", "篝火"):
        d.polygon([(cx, y0 + h_ * .06), (cx + w_ * .24, cy + h_ * .05), (cx + w_ * .1, y1 - h_ * .16),
                   (cx - w_ * .14, y1 - h_ * .18), (cx - w_ * .24, cy + h_ * .02)], fill=c)
        d.ellipse([cx - w_ * .12, cy + h_ * .02, cx + w_ * .12, y1 - h_ * .16], fill=a)
    elif name in ("chest", "宝箱"):
        d.rounded_rectangle([x0 + w_ * .16, cy - h_ * .02, x1 - w_ * .16, y1 - h_ * .16], radius=int(w_ * .05),
                            fill=c, outline=INK, width=int(w_ * .04))
        d.arc([x0 + w_ * .16, y0 + h_ * .2, x1 - w_ * .16, cy + h_ * .16], 180, 360, fill=c, width=int(w_ * .14))
        d.rectangle([cx - w_ * .06, cy + h_ * .06, cx + w_ * .06, cy + h_ * .18], fill=GOLD)
    elif name in ("skull", "boss", "首领"):
        d.ellipse([cx - w_ * .26, y0 + h_ * .1, cx + w_ * .26, cy + h_ * .14], fill=c, outline=INK, width=int(w_ * .04))
        d.rounded_rectangle([cx - w_ * .14, cy + h_ * .08, cx + w_ * .14, y1 - h_ * .18], radius=int(w_ * .05), fill=c)
        d.ellipse([cx - w_ * .16, cy - h_ * .12, cx - w_ * .04, cy + h_ * .02], fill=INK)
        d.ellipse([cx + w_ * .04, cy - h_ * .12, cx + w_ * .16, cy + h_ * .02], fill=INK)
    elif name in ("star", "elite", "精英", "星"):
        pts = []
        for i in range(10):
            ang = -math.pi / 2 + i * math.pi / 5
            r = w_ * (.34 if i % 2 == 0 else .16)
            pts.append((cx + r * math.cos(ang), cy + r * math.sin(ang)))
        d.polygon(pts, fill=c, outline=INK)
    elif name in ("crown", "冠"):
        d.polygon([(x0 + w_ * .18, y1 - h_ * .26), (x0 + w_ * .18, y0 + h_ * .28), (cx, cy - h_ * .02),
                   (x1 - w_ * .18, y0 + h_ * .28), (x1 - w_ * .18, y1 - h_ * .26)], fill=GOLD, outline=INK)
        d.rectangle([x0 + w_ * .18, y1 - h_ * .3, x1 - w_ * .18, y1 - h_ * .16], fill=GOLD, outline=INK)
    elif name in ("arrow", "right", "前进", "箭头"):
        d.polygon([(x0 + w_ * .28, y0 + h_ * .3), (x1 - w_ * .26, cy), (x0 + w_ * .28, y1 - h_ * .3)], fill=c)
    elif name in ("bag", "shop", "商店", "布袋"):
        d.rounded_rectangle([x0 + w_ * .24, y0 + h_ * .34, x1 - w_ * .24, y1 - h_ * .16], radius=int(w_ * .16),
                            fill=c, outline=INK, width=int(w_ * .04))
        d.arc([cx - w_ * .16, y0 + h_ * .16, cx + w_ * .16, y0 + h_ * .52], 180, 360, fill=a, width=int(w_ * .08))
    elif name in ("hammer", "锤", "upgrade", "强化", "打铁"):
        d.line([(cx - w_ * .18, y1 - h_ * .16), (cx + w_ * .2, y0 + h_ * .22)], fill=c, width=int(w_ * .1))
        d.polygon([(cx + w_ * .02, y0 + h_ * .16), (x1 - w_ * .14, y0 + h_ * .04),
                   (cx + w_ * .28, y0 + h_ * .44), (cx + w_ * .14, y0 + h_ * .5)], fill=a, outline=INK)
    elif name in ("lantern", "灯"):
        d.rounded_rectangle([cx - w_ * .16, cy - h_ * .1, cx + w_ * .16, y1 - h_ * .18], radius=int(w_ * .05),
                            fill=c, outline=INK, width=int(w_ * .04))
        d.ellipse([cx - w_ * .07, cy + h_ * .02, cx + w_ * .07, cy + h_ * .18], fill=GOLD)
    elif name in ("eye", "眼", "观察"):
        d.ellipse([x0 + w_ * .14, cy - h_ * .16, x1 - w_ * .14, cy + h_ * .16], fill=c, outline=INK)
        d.ellipse([cx - w_ * .09, cy - h_ * .09, cx + w_ * .09, cy + h_ * .09], fill=INK)
    elif name in ("feather", "羽毛"):
        d.polygon([(cx, y0 + h_ * .1), (cx + w_ * .2, cy), (cx, y1 - h_ * .14), (cx - w_ * .2, cy)], fill=c)
    elif name in ("scales", "防御", "debuff", "盲目", "down"):
        d.polygon([(cx, y1 - h_ * .2), (x1 - w_ * .2, y0 + h_ * .24), (x0 + w_ * .2, y0 + h_ * .24)], fill=c)
    elif name in ("stun", "击晕"):
        for i, rr_ in enumerate((.1, .22, .34)):
            d.arc([cx - w_ * rr_, cy - h_ * rr_, cx + w_ * rr_, cy + h_ * rr_], 20 + i * 90, 300 + i * 90,
                  fill=c, width=int(w_ * .08))
    else:
        d.ellipse([cx - w_ * .22, cy - w_ * .22, cx + w_ * .22, cy + w_ * .22], fill=c, outline=INK, width=int(w_ * .05))


def panel(size, nine, tone=PANEL, alpha=True, glow=False):
    w, h = size
    img = new(size)
    if nine and nine != "—":
        bw = max(3, int(min(int(v) for v in nine.split(",")) * .5))
    else:
        bw = 3
    paste_rrect(img, (w * S, h * S), 10 * S, tuple(int(c * 1.12) for c in tone), tone, border=INK, bw=bw)
    d = ImageDraw.Draw(img)
    # 顶部一缕高光
    d.line([(bw + 6 * S, bw + 1), (w * S - bw - 6 * S, bw + 1)], fill=(255, 255, 255, 40), width=S)
    if not alpha:
        base = Image.new("RGBA", (w * S, h * S), tuple(tone) + (255,))
        base.alpha_composite(img)
        img = base
    return img


def button(size, nine, fill=RED, pressed=False, disabled=False):
    w, h = size
    img = new(size)
    tone = fill if not disabled else (95, 100, 104)
    if pressed:
        tone = tuple(int(c * .85) for c in tone)
    top = tuple(min(255, int(c * 1.18)) for c in tone)
    paste_rrect(img, (w * S, h * S), max(6, h * S // 5), top, tone, border=INK, bw=5 * S // 4)
    d = ImageDraw.Draw(img)
    d.line([(10 * S, 3 * S), (w * S - 10 * S, 3 * S)], fill=(255, 255, 255, 55), width=2 * S)
    return img


def bar(size, kind, tone=GREEN):
    w, h = size
    img = new(size)
    if kind == "bg":
        paste_rrect(img, (w * S, h * S), h * S // 2, (14, 18, 21), (26, 32, 37), border=INK, bw=S)
    elif kind == "fill":
        img.paste(vgrad(w * S, h * S, tuple(min(255, c * 1.35) for c in tone), tone), (0, 0))
        mask = Image.new("L", (w * S, h * S), 0)
        ImageDraw.Draw(mask).rounded_rectangle([0, 0, w * S - 1, h * S - 1], radius=h * S // 2, fill=255)
        out = Image.new("RGBA", (w * S, h * S), (0, 0, 0, 0))
        out.paste(img, (0, 0), mask)
        img = out
    else:  # frame
        d = ImageDraw.Draw(img)
        rr(d, [S, S, w * S - S, h * S - S], h * S // 2, outline=GOLD, width=2 * S)
    return img


def icon_piece(size, name, tone=ACC, bg=None):
    w, h = size
    img = new(size)
    d = ImageDraw.Draw(img)
    if bg:
        rr(d, [0, 0, w * S - 1, h * S - 1], min(w, h) * S // 5, fill=bg, outline=INK, width=S)
    m = 0.12
    glyph(d, name, (w * S * m, h * S * m, w * S * (1 - m), h * S * (1 - m)), tone, GOLD)
    return img


def render(asset):
    """按 id 或模块返回一张 RGBA 图（超采样后）。"""
    aid = asset["id"]
    w, h = asset["size"]
    nine = asset.get("nine")
    mod = asset.get("module", "")

    if aid.startswith("card_frame"):
        tier = "start" if "start" in aid else ("normal" if "normal" in aid else "special")
        col = {"start": (120, 92, 58), "normal": (98, 108, 118), "special": (168, 130, 62)}[tier]
        img = new((w, h))
        bw = (10 if tier == "start" else 12 if tier == "normal" else 16) * S
        paste_rrect(img, (w * S, h * S), 26 * S, tuple(min(255, int(c * 1.25)) for c in col), col, border=INK, bw=bw)
        d = ImageDraw.Draw(img)
        # 内框
        rr(d, [bw + 6 * S, bw + 6 * S, w * S - bw - 6 * S, h * S - bw - 6 * S], 18 * S, outline=INK, width=3 * S)
        rr(d, [bw + 12 * S, bw + 12 * S, w * S - bw - 12 * S, h * S - bw - 12 * S], 16 * S,
           outline=(255, 255, 255, 45), width=2 * S)
        if tier == "special":
            for k in range(4):
                d.line([(bw + 20 * S + k * 14 * S, h * S - bw - 26 * S),
                        (bw + 30 * S + k * 14 * S, h * S - bw - 18 * S)], fill=GOLD, width=2 * S)
        return img

    if aid == "card_back_9s":
        img = new((w, h))
        paste_rrect(img, (w * S, h * S), 24 * S, (58, 44, 46), (40, 30, 32), border=INK, bw=10 * S)
        d = ImageDraw.Draw(img)
        for i in range(1, 4):
            rr(d, [10 * S * i, 10 * S * i, w * S - 10 * S * i, h * S - 10 * S * i], 18 * S,
               outline=(GOLD[0], GOLD[1], GOLD[2], 90), width=2 * S)
        glyph(d, "eye", (w * S * .26, h * S * .38, w * S * .74, h * S * .62), GOLD)
        return img

    if aid.startswith("card_cost_gem"):
        tone = {"0": (86, 96, 108), "1": (74, 91, 58), "2": (86, 108, 122), "3": (150, 108, 52),
                "na": (72, 74, 78)}[aid.rsplit("_", 1)[1]]
        img = new((w, h))
        d = ImageDraw.Draw(img)
        pts = [(w * S / 2, h * S * .06), (w * S * .9, h * S * .38), (w * S / 2, h * S * .94), (w * S * .1, h * S * .38)]
        d.polygon(pts, fill=tone, outline=INK)
        d.polygon([(w * S / 2, h * S * .18), (w * S * .76, h * S * .4), (w * S / 2, h * S * .82),
                   (w * S * .26, h * S * .4)], fill=tuple(min(255, c + 46) for c in tone), outline=INK)
        if aid.endswith("na"):
            d.line([(w * S * .18, h * S * .18), (w * S * .82, h * S * .82)], fill=HOT, width=4 * S)
        return img

    if aid == "card_face_mask":
        img = new((w, h))
        d = ImageDraw.Draw(img)
        rr(d, [0, 0, w * S - 1, h * S - 1], 31 * S, fill=(255, 255, 255, 255))
        return img

    if aid == "card_select_outline":
        img = new((w, h))
        d = ImageDraw.Draw(img)
        rr(d, [2 * S, 2 * S, w * S - 2 * S, h * S - 2 * S], 30 * S, outline=ACC + (230,), width=6 * S)
        return img

    if aid.startswith("card_glow") or aid == "ui_glow_radial" or aid == "reward_pick_glow":
        img = new((w, h))
        d = ImageDraw.Draw(img)
        cx, cy = w * S / 2, h * S / 2
        for i in range(60, 0, -1):
            t = i / 60
            rw, rh = w * S * .5 * t, h * S * .5 * t
            alpha = int(120 * (1 - t) ** 2)
            d.ellipse([cx - rw, cy - rh, cx + rw, cy + rh], fill=(255, 235, 190, alpha))
        return img

    if aid == "ui_divider_h":
        img = new((w, h))
        d = ImageDraw.Draw(img)
        d.line([(0, h * S // 2), (w * S, h * S // 2)], fill=GOLD + (150,), width=2 * S)
        return img

    if aid == "ui_corner_deco":
        img = new((w, h))
        d = ImageDraw.Draw(img)
        d.line([(4 * S, h * S - 4 * S), (4 * S, 4 * S), (w * S - 4 * S, 4 * S)], fill=GOLD, width=3 * S)
        d.arc([10 * S, 10 * S, w * S - 10 * S, w * S - 10 * S], -12, 78, fill=GOLD, width=2 * S)
        return img

    if aid == "ui_arrow_right":
        img = new((w, h))
        d = ImageDraw.Draw(img)
        d.polygon([(w * S * .28, h * S * .3), (w * S * .72, h * S / 2), (w * S * .28, h * S * .7)], fill=ACC)
        return img

    if aid in ("ui_toggle_on", "ui_toggle_off"):
        img = new((w, h))
        d = ImageDraw.Draw(img)
        on = aid.endswith("on")
        rr(d, [0, 0, w * S - 1, h * S - 1], h * S // 2, fill=GREEN if on else (66, 74, 80), outline=INK, width=2 * S)
        cx = w * S * (.72 if on else .28)
        d.ellipse([cx - h * S * .38, h * S * .11, cx + h * S * .38, h * S * .89], fill=BONE, outline=INK)
        return img

    if aid == "ui_slider_track":
        img = new((w, h))
        d = ImageDraw.Draw(img)
        rr(d, [0, 1 * S, w * S, h * S - 1 * S], h * S // 2, fill=(30, 40, 48), outline=INK, width=S)
        return img

    if aid == "ui_slider_thumb":
        img = new((w, h))
        d = ImageDraw.Draw(img)
        d.ellipse([S, S, w * S - S, h * S - S], fill=GOLD, outline=INK, width=2 * S)
        return img

    if aid in ("ui_checkbox_on", "ui_checkbox_off"):
        img = new((w, h))
        d = ImageDraw.Draw(img)
        rr(d, [0, 0, w * S - 1, h * S - 1], 8 * S, fill=(34, 46, 56), outline=GOLD if aid.endswith("on") else INK,
           width=3 * S)
        if aid.endswith("on"):
            glyph(d, "check", (w * S * .18, h * S * .18, w * S * .82, h * S * .82), ACC)
        return img

    if aid.startswith("ui_tab_"):
        img = new((w, h))
        sel = aid.endswith("selected_9s")
        paste_rrect(img, (w * S, h * S), 10 * S, (56, 72, 86) if not sel else (74, 96, 112),
                    (38, 50, 62) if not sel else (52, 70, 84), border=INK, bw=3 * S)
        d = ImageDraw.Draw(img)
        if sel:
            d.line([(8 * S, 3 * S), (w * S - 8 * S, 3 * S)], fill=ACC, width=3 * S)
        return img

    if aid.startswith("ui_scroll_"):
        img = new((w, h))
        d = ImageDraw.Draw(img)
        if "track" in aid:
            rr(d, [0, 0, w * S - 1, h * S - 1], w * S // 2, fill=(28, 36, 43), outline=INK, width=S)
        else:
            rr(d, [S, S, w * S - S, h * S - S], w * S // 2, fill=(84, 100, 112), outline=INK, width=2 * S)
        return img

    if aid.startswith("ui_bar_"):
        return bar((w, h), "bg" if "bg" in aid else ("fill" if "fill" in aid else "frame"))

    if aid.startswith("ui_btn_") or aid in ("shop_btn_buy_main", "shop_btn_refresh", "res_btn_again",
                                            "res_btn_share", "reward_skip_btn", "res_ad_double",
                                            "btn_start_main", "shop_btn_refresh"):
        pressed = "pressed" in aid
        disabled = "disabled" in aid
        tone = RED if "primary" in aid or "main" in aid or "again" in aid or "ad_double" in aid else (72, 88, 104)
        if "secondary" in aid or "share" in aid or "skip" in aid:
            tone = (58, 72, 86)
        if aid == "ui_btn_icon_9s":
            tone = (56, 72, 86)
        return button((w, h), nine, tone, pressed, disabled)

    if aid in ("hud_player_hp_frame_9s", "hud_player_hp_fill_9s", "hud_status_bar_9s",
               "hud_player_armor_plate_9s", "hud_pile_count_plate_9s", "card_name_plate_9s",
               "shop_price_plate_9s", "res_stat_row_9s", "rank_row_bg_9s"):
        tone = (34, 46, 56)
        if "hp_fill" in aid:
            img = bar((w, h), "fill", (150, 62, 52))
            return img
        if "hp_frame" in aid:
            img = new((w, h))
            paste_rrect(img, (w * S, h * S), 8 * S, (44, 58, 70), (28, 38, 46), border=INK, bw=3 * S)
            return img
        return panel((w, h), nine, tone)

    if aid.startswith("hud_energy_orb"):
        img = new((w, h))
        d = ImageDraw.Draw(img)
        if aid.endswith("full"):
            for i in range(40):
                t = i / 40
                d.ellipse([w * S * (.5 - .5 * t), h * S * (.5 - .5 * t),
                           w * S * (.5 + .5 * t), h * S * (.5 + .5 * t)], fill=(255, 226, 160, int(120 * (1 - t) ** 2)))
        d.ellipse([w * S * .08, h * S * .08, w * S * .92, h * S * .92], outline=GOLD, width=3 * S)
        if "bg" in aid:
            d.ellipse([w * S * .14, h * S * .14, w * S * .86, h * S * .86], fill=(22, 28, 33))
        else:
            d.ellipse([w * S * .14, h * S * .14, w * S * .86, h * S * .86], fill=(210, 168, 74, 220))
            d.ellipse([w * S * .26, h * S * .3, w * S * .62, h * S * .5], fill=(255, 236, 190, 200))
        return img

    if aid.startswith("hud_energy_pip"):
        img = new((w, h))
        d = ImageDraw.Draw(img)
        d.ellipse([S, S, w * S - S, h * S - S], fill=(GOLD if "full" in aid else (30, 38, 44)), outline=INK, width=2 * S)
        return img

    if aid in ("hud_pile_draw", "hud_pile_discard"):
        img = new((w, h))
        d = ImageDraw.Draw(img)
        for k in range(2, -1, -1):
            off = k * 5 * S
            rr(d, [8 * S + off, 10 * S + off, w * S - 16 * S + off, h * S - 18 * S + off], 6 * S,
               fill=(38, 30, 32), outline=INK, width=2 * S)
        glyph(d, "eye" if "draw" in aid else "sword", (w * S * .3, h * S * .3, w * S * .7, h * S * .62), GOLD)
        return img

    if aid.startswith("hud_intent_"):
        kind = aid.replace("hud_intent_", "")
        mapping = {"attack": "sword", "defend": "shield", "buff": "up", "debuff": "scales",
                   "stun": "stun", "unknown": "question"}
        tone = {"attack": HOT, "defend": ACC, "buff": GOLD, "debuff": (150, 120, 200),
                "stun": BONE, "unknown": (150, 158, 162)}[kind]
        return icon_piece((w, h), mapping[kind], tone)

    if aid == "hud_target_arrow":
        img = new((w, h))
        d = ImageDraw.Draw(img)
        d.polygon([(w * S / 2, h * S * .1), (w * S * .82, h * S * .34), (w * S * .62, h * S * .34),
                   (w * S * .62, h * S * .9), (w * S * .38, h * S * .9), (w * S * .38, h * S * .34),
                   (w * S * .18, h * S * .34)], fill=ACC)
        return img

    if aid in ("hud_player_armor_icon",):
        return icon_piece((w, h), "shield", ACC)

    # A5 地图 / 商店 / 篝火 / 宝箱
    if aid.startswith("map_node_"):
        kind = aid.replace("map_node_", "")
        m = {"battle": "sword", "elite": "star", "shop": "bag", "camp": "flame", "chest": "chest",
             "boss": "skull", "unknown": "question"}.get(kind, "sword")
        tone = {"battle": HOT, "elite": GOLD, "shop": ACC, "camp": GOLD, "chest": GOLD,
                "boss": (190, 90, 80), "unknown": (150, 158, 162)}.get(kind, ACC)
        img = icon_piece((w, h), m, tone, bg=(34, 46, 56))
        return img

    if aid == "map_node_ring_9s":
        img = new((w, h))
        d = ImageDraw.Draw(img)
        rr(d, [2 * S, 2 * S, w * S - 2 * S, h * S - 2 * S], 36 * S, outline=GOLD + (220,), width=4 * S)
        return img

    if aid == "map_path_line":
        img = new((w, h))
        d = ImageDraw.Draw(img)
        d.rectangle([w * S * .35, 0, w * S * .65, h * S], fill=(GOLD[0], GOLD[1], GOLD[2], 120))
        d.line([(w * S * .5, 0), (w * S * .5, h * S)], fill=(GOLD[0], GOLD[1], GOLD[2], 200), width=S)
        return img

    if aid == "map_path_dot":
        img = new((w, h))
        d = ImageDraw.Draw(img)
        d.ellipse([0, 0, w * S - 1, h * S - 1], fill=GOLD + (220,))
        return img

    if aid == "map_player_marker":
        img = icon_piece((w, h), "arrow", ACC)
        return img

    if aid == "map_fog_9s":
        img = new((w, h))
        d = ImageDraw.Draw(img)
        for i in range(30):
            t = i / 30
            d.ellipse([w * S * (.5 - .5 * t), h * S * (.5 - .5 * t), w * S * (.5 + .5 * t), h * S * (.5 + .5 * t)],
                      fill=(8, 10, 12, int(170 * (1 - t))))
        return img

    if aid == "shop_slot_card_9s":
        return panel((w, h), nine, (30, 40, 48))

    if aid in ("shop_gold_icon", "ico_res_gold"):
        return icon_piece((w, h), "coin", GOLD)

    if aid == "shop_soldout_stamp":
        img = new((w, h))
        d = ImageDraw.Draw(img)
        rr(d, [4 * S, 4 * S, w * S - 4 * S, h * S - 4 * S], 6 * S, outline=(200, 60, 50, 220), width=5 * S)
        draw_text(img, (w, h), "售罄", h / 3.2, (214, 70, 58, 235), bold=True)
        return img

    if aid == "shop_discount_badge":
        img = new((w, h))
        d = ImageDraw.Draw(img)
        pts = [(w * S * .1, h * S * .1), (w * S * .9, h * S * .1), (w * S * .9, h * S * .62), (w * S * .5, h * S * .92),
               (w * S * .1, h * S * .62)]
        d.polygon(pts, fill=RED, outline=INK)
        draw_text(img, (w, h), "%", h / 2.6, BONE, bold=True, y=-h * .06)
        return img

    if aid.startswith("camp_opt_"):
        m = {"rest": "flame", "upgrade": "hammer", "remove": "cross"}[aid.replace("camp_opt_", "")]
        return icon_piece((w, h), m, GOLD if m != "cross" else (190, 90, 80), bg=(34, 46, 56))

    if aid == "chest_open":
        img = new((w, h))
        d = ImageDraw.Draw(img)
        d.rounded_rectangle([w * S * .18, h * S * .42, w * S * .82, h * S * .86], radius=8 * S, fill=(96, 74, 44),
                            outline=INK, width=3 * S)
        d.pieslice([w * S * .18, h * S * .1, w * S * .82, h * S * .62], 180, 360, fill=(120, 92, 52), outline=INK,
                   width=3 * S)
        d.rectangle([w * S * .46, h * S * .52, w * S * .54, h * S * .66], fill=GOLD)
        return img

    if aid in ("reward_panel_9s", "res_panel_9s", "card_tooltip_plate_9s", "ui_panel_dialog_main_9s",
               "ui_panel_inner_9s", "ui_panel_list_9s", "ui_toast_bg_9s", "ui_tooltip_bg_9s",
               "dl_countdown_plate_9s", "title_logo"):
        tone = PANEL_D if "inner" in aid else PANEL
        return panel((w, h), nine, tone)

    if aid in ("res_title_win", "res_title_lose"):
        img = new((w, h))
        d = ImageDraw.Draw(img)
        win = "win" in aid
        draw_text(img, (w, h), "胜利" if win else "失败", h / 2.6,
                  (240, 214, 150) if win else (190, 84, 72), bold=True)
        return img

    if aid in ("res_ad_badge", "ui_icon_ad_badge"):
        img = new((w, h))
        d = ImageDraw.Draw(img)
        rr(d, [0, 0, w * S - 1, h * S - 1], 6 * S, fill=(196, 74, 60), outline=INK, width=2 * S)
        draw_text(img, (w, h), "广告", min(w, h) / 3.0, BONE, bold=True)
        return img

    if aid == "dl_ad_placeholder":
        img = new((w, h))
        d = ImageDraw.Draw(img)
        rr(d, [0, 0, w * S - 1, h * S - 1], 6 * S, fill=(34, 46, 56), outline=INK, width=2 * S)
        draw_text(img, (w, h), "广告加载中", min(w, h) / 3.4, BONE)
        return img

    if aid in ("res_star", "res_badge", "res_newbest", "rank_crown"):
        m = {"res_star": "star", "res_badge": "shield", "res_newbest": "star", "rank_crown": "crown"}[aid]
        return icon_piece((w, h), m, GOLD)

    if aid == "res_newbest":
        return icon_piece((w, h), "star", GOLD)

    if aid in ("set_icon_audio", "set_icon_music", "set_icon_vibrate", "set_icon_privacy", "set_icon_help",
               "ico_status_heavy", "ico_status_strength", "ico_status_vigor", "ico_status_thorn",
               "ico_status_double", "ico_status_stun", "ico_res_hp", "ico_res_energy",
               "ico_ui_check", "ico_ui_cross", "ico_ui_question", "icon_card_type_attack",
               "icon_card_type_skill", "card_badge_upgraded", "icon_deck_pile", "dl_reward_icon",
               "dl_fail_icon"):
        MAP = {
            "set_icon_audio": "flame", "set_icon_music": "star", "set_icon_vibrate": "stun",
            "set_icon_privacy": "lock", "set_icon_help": "question",
            "ico_status_heavy": "scales", "ico_status_strength": "hammer", "ico_status_vigor": "flame",
            "ico_status_thorn": "star", "ico_status_double": "sword", "ico_status_stun": "stun",
            "ico_res_hp": "shield", "ico_res_energy": "flame",
            "ico_ui_check": "check", "ico_ui_cross": "cross", "ico_ui_question": "question",
            "icon_card_type_attack": "sword", "icon_card_type_skill": "star",
            "card_badge_upgraded": "check", "icon_deck_pile": "eye",
            "dl_reward_icon": "coin", "dl_fail_icon": "cross",
        }
        return icon_piece((w, h), MAP[aid], GOLD if aid.startswith("dl_reward") else ACC)

    if aid == "ui_icon_lock":
        return icon_piece((w, h), "lock", (150, 158, 162))

    if aid == "ui_btn_close":
        return icon_piece((w, h), "close", BONE, bg=(56, 72, 86))

    if aid in ("load_bar_frame_9s", "ui_bar_seg_frame_9s"):
        return bar((w, h), "frame")

    if aid in ("load_bar_fill_9s", "ui_bar_fill_9s"):
        return bar((w, h), "fill", (86, 120, 100))

    return panel((w, h), nine, (40, 52, 62))


# ---------- 落位 ----------
cfg = json.load(io.open(PACK, encoding="utf-8"))
count = 0
for a in cfg["assets"]:
    if a["kind"] not in ("ui",):
        continue
    if a.get("atlas") is None and not a["id"].startswith("ico_"):
        pass
    img = render(a)
    out = os.path.join(ART, a["dir"], a["file"])
    save(img, out, tuple(a["size"]))
    count += 1
print("UI 切图渲染完成:", count)

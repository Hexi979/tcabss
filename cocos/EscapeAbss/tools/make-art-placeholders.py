# -*- coding: utf-8 -*-
"""按 art-pack.json 生成/刷新占位切图（真实美术到位前用于占位与验证）。"""
import io, json, os
from PIL import Image, ImageDraw, ImageFont

ART = r"G:\Xcx\cocos\EscapeAbss\assets\art"
PACK = os.path.join(ART, "art-pack.json")
FONT = r"C:\Windows\Fonts\msyh.ttc"
cfg = json.load(io.open(PACK, encoding="utf-8"))

PKG_FILL = {"main": (51, 70, 90, 90), "p1": (140, 59, 46, 90), "p2": (74, 91, 58, 90), "remote": (87, 75, 110, 90)}
EDGE = (230, 223, 208, 200)

def f(sz):
    return ImageFont.truetype(FONT, sz)

made = skipped = 0
for a in cfg["assets"]:
    w, h = a["size"]
    out = os.path.join(ART, a["dir"], a["file"])
    fmt = a.get("format") or a.get("fmt") or ""
    alpha = fmt.startswith("PNG·带透明") or ((a.get("nine") or "—") != "—" and a["kind"] == "ui")
    mode = "RGBA"
    img = Image.new(mode, (w, h), (0, 0, 0, 0) if alpha else PKG_FILL[a["pkg"]])
    d = ImageDraw.Draw(img)
    if not alpha:
        d.rectangle([0, 0, w - 1, h - 1], outline=EDGE, width=2)
    else:
        d.rectangle([0, 0, w - 1, h - 1], outline=EDGE, width=1)
    nine = a.get("nine")
    if nine and nine != "—" and a["kind"] == "ui":
        t, r, b, l = [int(v) for v in nine.split(",")]
        if w - l - r > 2 and h - t - b > 2:
            d.line([(l, 0), (l, h)], fill=(102, 217, 200, 220), width=1)
            d.line([(w - r, 0), (w - r, h)], fill=(102, 217, 200, 220), width=1)
            d.line([(0, t), (w, t)], fill=(102, 217, 200, 220), width=1)
            d.line([(0, h - b), (w, h - b)], fill=(102, 217, 200, 220), width=1)
    label = f"{a['id']}\n{w}×{h}"
    for sz in (18, 14, 11, 9, 7):
        if sz * 2.2 > h:
            continue
        lines = [a["id"], f"{w}×{h}"]
        wid = max(d.textlength(x, font=f(sz)) for x in lines)
        if wid <= w - 6:
            d.multiline_text((w / 2, h / 2), "\n".join(lines), font=f(sz),
                             fill=(230, 223, 208, 235), anchor="mm", align="center")
            break
    img.save(out)
    made += 1

print("占位切图已刷新:", made, "目录:", ART)

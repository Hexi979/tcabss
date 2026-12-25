# -*- coding: utf-8 -*-
"""美术验收：透明度 / 边距(九宫格) / 压缩后画质（纯 Pillow，无 numpy）"""
import io, json, os
from PIL import Image, ImageChops, ImageStat

ROOT = r"G:\Xcx\cocos\EscapeAbss\assets\art"
D = json.load(io.open(os.path.join(ROOT, "art-pack.json"), encoding="utf-8"))


def meta_borders(p):
    m = json.load(io.open(p + ".meta", encoding="utf-8"))
    for v in m["subMetas"].values():
        if v.get("importer") == "sprite-frame":
            u = v["userData"]
            return (u["borderTop"], u["borderRight"], u["borderBottom"], u["borderLeft"])
    return None


def hist_ratio(im, lo, hi):
    h = im.getchannel("A").histogram()
    tot = sum(h)
    return sum(h[lo:hi + 1]) / tot


def block_psnr(im, bs=8):
    w, h = im.size
    cw, ch = w // bs, h // bs
    if cw == 0 or ch == 0:
        return 99.0
    small = im.convert("RGB").crop((0, 0, cw * bs, ch * bs)).resize((cw, ch), Image.BOX)
    up = small.resize((cw * bs, ch * bs), Image.NEAREST)
    diff = ImageChops.difference(im.convert("RGB").crop((0, 0, cw * bs, ch * bs)), up)
    st = ImageStat.Stat(diff)
    mse = sum(s ** 2 for s in st.rms) / len(st.rms)
    import math
    return 99.0 if mse < 1e-6 else 48.13 - 10 * math.log10(mse)


rows = []
for a in D["assets"]:
    rel = os.path.join(a["dir"], a["file"]).replace("/", os.sep)
    p = os.path.join(ROOT, rel)
    if not os.path.exists(p):
        rows.append({"id": a["id"], "kind": "MISSING"})
        continue
    im = Image.open(p).convert("RGBA")
    w, h = im.size
    rec = {"id": a["id"], "kind": a["kind"], "size": [w, h], "alpha": im.getchannel("A")}
    rec["a_full"] = hist_ratio(im, 251, 255)
    rec["a_clear"] = hist_ratio(im, 0, 4)
    rec["a_part"] = hist_ratio(im, 5, 250)
    nine = a.get("nine") or ""
    rec["nine"] = nine
    if nine.count(",") == 3:
        t, r, b, l = [int(v) for v in nine.split(",")]
        mb = meta_borders(p)
        rec["nine_meta"] = "一致" if mb == (t, r, b, l) else "不符%s" % (mb,)
        rec["nine_fit"] = "通过" if (l + r) < w and (t + b) < h else "越界"
        cy0, cy1, cx0, cx1 = t, h - b, l, w - r
        if cy1 - cy0 > 6 and cx1 - cx0 > 6:
            band = im.convert("RGB").crop((cx0 + 2, cy0 + 2, cx1 - 2, cy1 - 2))
            st = ImageStat.Stat(band)
            rec["stretch_std"] = round(max(st.stddev), 2)
    rec["blk6"] = (w % 6 == 0 and h % 6 == 0)
    rec["blk8"] = (w % 8 == 0 and h % 8 == 0)
    rec["psnr8"] = round(block_psnr(im), 1)
    rows.append(rec)

print("== 敌人 12 张：主体比例 / 基线 / 透明角 / 边缘光晕 ==")
for a in D["assets"]:
    if a["kind"] != "enemy":
        continue
    im = Image.open(os.path.join(ROOT, os.path.join(a["dir"], a["file"]).replace("/", os.sep))).convert("RGBA")
    al = im.getchannel("A")
    bbox = al.point(lambda x: 255 if x > 8 else 0).getbbox()
    top, left, bot, right = bbox[1], bbox[0], bbox[3], bbox[2]
    corners = [al.getpixel((x, y)) for x, y in ((0, 0), (1023, 0), (0, 1023), (1023, 1023))]
    bands = [im.crop((2, 0, 1022, 4)), im.crop((2, 1020, 1022, 1024)), im.crop((0, 2, 4, 1022)), im.crop((1020, 2, 1024, 1022))]
    lum = []
    for b in bands:
        g = b.convert("L")
        mask = b.getchannel("A").point(lambda x: 255 if x > 8 else 0)
        st = ImageStat.Stat(g, mask)
        if st.count[0]:
            lum.append(st.mean[0])
    glow = round(max(lum), 1) if lum else 0
    print("%-14s 主体高%4d 底y=%4d 左%4d 右%4d 角alpha=%s 边缘亮度%.1f 半透%.1f%%" % (
        a["file"], bot - top + 1, bot, left, right, corners, glow, hist_ratio(im, 5, 250) * 100))

print("\n== 压缩块对齐：尺寸不被 6 或 8 整除的件 ==")
n6 = n8 = 0
for r in rows:
    if "blk8" not in r:
        continue
    if not r["blk8"]:
        n8 += 1
    if not r["blk6"]:
        n6 += 1
    if not (r["blk6"] and r["blk8"]):
        print("  %-30s %-11s 6x6:%-6s 8x8:%s" % (r["id"], "%dx%d" % tuple(r["size"]),
                                                 "OK" if r["blk6"] else "需补边", "OK" if r["blk8"] else "需补边"))
print("  不被 8 整除 %d 件；不被 6 整除 %d 件（共 %d 件）" % (n8, n6, len(rows)))

print("\n== 模拟 8×8 块压缩画质最差 8 件（PSNR dB 越低越糊）==")
for r in sorted([x for x in rows if "psnr8" in x], key=lambda x: x["psnr8"])[:8]:
    print("  %-30s %-11s PSNR %.1f" % (r["id"], "%dx%d" % tuple(r["size"]), r["psnr8"]))
avg = sum(x["psnr8"] for x in rows if "psnr8" in x) / max(1, len([x for x in rows if "psnr8" in x]))
print("  全体均值 %.1f dB" % avg)

print("\n== 九宫格：拉伸带标准差最大 5 件（越大越容易拉出渐变）==")
for r in sorted([x for x in rows if x.get("stretch_std") is not None], key=lambda x: -x["stretch_std"])[:5]:
    print("  %-30s std %6.2f  nine=%s meta=%s" % (r["id"], r["stretch_std"], r["nine"], r["nine_meta"]))

bad = [r["id"] for r in rows if r.get("nine_meta", "一致") != "一致" or r.get("nine_fit") == "越界"]
print("\n九宫格异常：", bad or "无")
print("MISSING：", [r["id"] for r in rows if r["kind"] == "MISSING"] or "无")

# 分类统计
from collections import Counter
c = Counter(r["kind"] for r in rows if r.get("size"))
print("分类：", dict(c), "合计", sum(c.values()))

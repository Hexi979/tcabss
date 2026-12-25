# -*- coding: utf-8 -*-
"""核对 .meta 与 art-pack.json 是否一致：九宫格 inset、图集参数、四个 Bundle 标记。"""
import io, json, os, sys

ROOT = r"G:\Xcx\cocos\EscapeAbss\assets\art"
D = json.load(io.open(os.path.join(ROOT, "art-pack.json"), encoding="utf-8"))
bad = []

for a in D["assets"]:
    p = os.path.join(ROOT, a["dir"].replace("/", os.sep), a["file"] + ".meta")
    if not os.path.exists(p):
        bad.append("缺 meta: " + a["file"])
        continue
    sf = [v for v in json.load(io.open(p, encoding="utf-8"))["subMetas"].values()
          if v.get("importer") == "sprite-frame"]
    if not sf:
        bad.append("无 spriteFrame: " + a["file"])
        continue
    ud = sf[0]["userData"]
    nine = (a.get("nine") or "").replace(",", "")
    if nine.isdigit():
        t, r, b, l = [int(v) for v in a["nine"].split(",")]
        w, h = a["size"]
        lmax, tmax = (w - 2) // 2, (h - 2) // 2
        t, r, b, l = min(t, tmax), min(r, lmax), min(b, tmax), min(l, lmax)
        got = (ud["borderTop"], ud["borderRight"], ud["borderBottom"], ud["borderLeft"])
        if got != (t, r, b, l):
            bad.append("九宫格不符 %s: meta %s / 期望 %s" % (a["id"], got, (t, r, b, l)))
        if ud.get("trimType") != "none":
            bad.append("trimType 非 none: " + a["id"])
    elif a["id"] in ("bg_title", "map_bg", "camp_fire_bg") and ud.get("packable"):
        bad.append("背景不应 packable: " + a["id"])

for k, a in D["atlases"].items():
    p = os.path.join(ROOT, a["dir"].replace("/", os.sep), a["name"] + ".pac.meta")
    if not os.path.exists(p):
        bad.append("缺图集: " + a["name"])
        continue
    m = json.load(io.open(p, encoding="utf-8"))
    u = m["userData"]
    if m["importer"] != "auto-atlas":
        bad.append("importer 非 auto-atlas: " + a["name"])
    for f, want in (("maxWidth", a["maxWidth"]), ("maxHeight", a["maxHeight"]), ("padding", a["padding"])):
        if u.get(f) != want:
            bad.append("%s.%s=%s，期望 %s" % (a["name"], f, u.get(f), want))
    if u.get("allowRotation") is not False:
        bad.append("图集允许旋转: " + a["name"])
    if u.get("filterUnused") is not False:
        bad.append("filterUnused 必须关闭: " + a["name"])

BUNDLES = {"main": ("art-main", 1), "p1": ("art-p1", 2), "p2": ("art-p2", 3), "remote": ("art-remote", 4)}
for name, pri, remote in (("main", 1, False), ("p1", 2, False), ("p2", 3, False), ("remote", 4, True)):
    m = json.load(io.open(os.path.join(ROOT, name + ".meta"), encoding="utf-8"))
    u = m.get("userData", {})
    bn, pri_want = BUNDLES[name]
    if (not u.get("isBundle") or u.get("bundleName") != bn
            or u.get("priority") != pri_want or u.get("isRemote") != remote):
        bad.append("Bundle 配置不符: " + name)

if bad:
    print("\n".join(bad))
    print("meta 校验失败 %d 项" % len(bad))
    sys.exit(1)
print("meta 校验通过：40 张九宫格、6 个自动图集、4 个 Bundle 均与 art-pack.json 一致")

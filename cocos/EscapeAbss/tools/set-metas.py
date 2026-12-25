# -*- coding: utf-8 -*-
"""按 art-pack.json 批量写 Cocos Creator 3.8.8 的 .meta：
1) 所有 _9s 切图写入九宫格 inset（上,右,下,左）并关闭 trim；
2) 三张散背景关闭 packable；
3) 四个包目录写成 Asset Bundle。
"""
import io, json, os, sys

ROOT = r"G:\Xcx\cocos\EscapeAbss\assets\art"
PACK = os.path.join(ROOT, "art-pack.json")


def load(p):
    return json.load(io.open(p, encoding="utf-8"))


def dump(p, obj):
    with io.open(p, "w", encoding="utf-8", newline="\n") as f:
        json.dump(obj, f, ensure_ascii=False, indent=2)
        f.write("\n")


def sf_meta(meta):
    for k, v in meta.get("subMetas", {}).items():
        if v.get("importer") == "sprite-frame":
            return k, v
    return None, None


cfg = load(PACK)
nine_ok = pack_off = 0
for a in cfg["assets"]:
    png = os.path.join(ROOT, a["dir"], a["id"] + ".png")
    mpath = png + ".meta"
    if not os.path.exists(mpath):
        print("缺 meta:", a["id"])
        continue
    meta = load(mpath)
    _, sf = sf_meta(meta)
    if not sf:
        continue
    ud = sf["userData"]
    if a.get("nine"):
        t, r, b, l = [int(v) for v in a["nine"].split(",")]
        w, h = a["size"]
        assert t + b <= h and l + r <= w, (a["id"], a["nine"], a["size"])
        ud["borderTop"], ud["borderRight"] = t, r
        ud["borderBottom"], ud["borderLeft"] = b, l
        ud["trimType"] = "none"
        nine_ok += 1
    elif a["id"] in ("bg_title", "map_bg", "camp_fire_bg"):
        ud["packable"] = False
        pack_off += 1
    else:
        ud["packable"] = True
    dump(mpath, meta)

BUNDLES = {"main": (1, False), "p1": (2, False), "p2": (3, False), "remote": (4, True)}
for name, (pri, remote) in BUNDLES.items():
    mpath = os.path.join(ROOT, name + ".meta")
    meta = load(mpath)
    meta["userData"] = {
        "isBundle": True,
        "bundleName": name,
        "priority": pri,
        "compressionType": "merge_dep",
        "isRemote": remote,
    }
    dump(mpath, meta)

print("九宫格写入 %d 张，背景关闭 packable %d 张，Bundle 目录 4 个" % (nine_ok, pack_off))

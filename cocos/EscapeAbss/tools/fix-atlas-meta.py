# -*- coding: utf-8 -*-
"""把自动图集 .pac.meta 的 userData 校正为本工程的打包口径（3.8.8 的真实字段）。"""
import io, json, os

ROOT = r"G:\Xcx\cocos\EscapeAbss\assets\art"
D = json.load(io.open(os.path.join(ROOT, "art-pack.json"), encoding="utf-8"))

for key, a in D["atlases"].items():
    p = os.path.join(ROOT, a["dir"].replace("/", os.sep), a["name"] + ".pac.meta")
    m = json.load(io.open(p, encoding="utf-8"))
    ud = m["userData"]
    ud.update({
        "allowRotation": False,          # 禁旋转，图集内 UV 不可旋转，否则九宫格会错
        "algorithm": "MaxRects",
        "maxWidth": a["maxWidth"],
        "maxHeight": a["maxHeight"],
        "padding": a["padding"],
        "forceSquared": False,
        "powerOfTwo": a["maxWidth"] % 1 == 0 and (a["maxWidth"] & (a["maxWidth"] - 1)) == 0,
        "format": "png",
        "quality": 80,
        "contourBleed": True,
        "paddingBleed": True,
        "filterUnused": False,           # 关掉：本项目 UI 尚未接进预制体，开了会被裁掉未引用的帧
        # 图集就在 Bundle 目录里，原始小图默认会被一并打包，必须剔除，否则双份体积
        "removeTextureInBundle": True,
        "removeImageInBundle": True,
        "removeSpriteAtlasInBundle": False,
        "textureSetting": {
            "wrapModeS": "clamp-to-edge",
            "wrapModeT": "clamp-to-edge",
            "minfilter": "linear",
            "magfilter": "linear",
            "mipfilter": "none",
            "anisotropy": 0,
        },
    })
    with io.open(p, "w", encoding="utf-8", newline="\n") as f:
        json.dump(m, f, ensure_ascii=False, indent=2)
        f.write("\n")
    print(key, a["name"], "max", a["maxWidth"], "pot", ud["powerOfTwo"], "filterUnused", ud["filterUnused"])

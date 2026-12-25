# -*- coding: utf-8 -*-
"""按 art-pack.json 的 atlases 段生成 Cocos Creator 3.8 的自动图集资源（.pac + .pac.meta）。"""
import io, json, os, uuid

ROOT = r"G:\Xcx\cocos\EscapeAbss\assets\art"
D = json.load(io.open(os.path.join(ROOT, "art-pack.json"), encoding="utf-8"))


def dump(p, obj):
    with io.open(p, "w", encoding="utf-8", newline="\n") as f:
        json.dump(obj, f, ensure_ascii=False, indent=2)
        f.write("\n")


for key, a in D["atlases"].items():
    folder = os.path.join(ROOT, a["dir"].replace("/", os.sep))
    base = os.path.join(folder, a["name"])
    pac = {
        "packSettings": {
            "padding": a["padding"],
            "allowRotation": a["rotate"],
            "forceSemiTransparent": False,
            "maxWidth": a["maxWidth"],
            "maxHeight": a["maxHeight"],
            "powerOfTwo": True,
            "packable": True,
            "bleed": a["extrude"],
            "removeBorders": False,
            "filterUnpackables": False,
            "removeTextureOption": False,
        },
        "spriteFrames": {},
    }
    dump(base + ".pac", pac)
    if not os.path.exists(base + ".pac.meta"):
        dump(base + ".pac.meta", {
            "ver": "1.0.1",
            "importer": "auto-atlas",
            "imported": True,
            "uuid": str(uuid.uuid4()),
            "files": [".json"],
            "subMetas": {},
            "userData": {},
        })
    print("图集", key, a["name"], a["maxWidth"], "padding", a["padding"])

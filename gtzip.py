"""Import the static composition of a vMix GT title."""
import io
import json
import math
import os
import re
import tempfile
import uuid
import zipfile
from pathlib import Path
from xml.etree import ElementTree as ET

import fsutil

MAX_UPLOAD = 24 * 1024 * 1024
MAX_CONTENT = 64 * 1024 * 1024
FORMATS = {
    b"\x89PNG\r\n\x1a\n": ".png",
    b"\xff\xd8\xff": ".jpg",
}
ID = re.compile(r"[0-9a-f]{32}")


def tag(node):
    return node.tag.rsplit("}", 1)[-1]


def parse_xml(data):
    if data.startswith((b"\xff\xfe", b"\xfe\xff")) or b"\x00" in data[:16]:
        codec = "utf-16" if data.startswith((b"\xff\xfe", b"\xfe\xff")) else (
            "utf-16-be" if data.startswith(b"\x00") else "utf-16-le")
    else:
        codec = "utf-8-sig"
    text = data.decode(codec)
    if re.search(r"<!\s*(?:doctype|entity)", text, re.I):
        raise ValueError("DTD и сущности в GTZIP не поддерживаются")
    return ET.fromstring(re.sub(r"^\s*<\?xml[^?]*\?>", "", text, count=1))


def number(value, default=0):
    if value is None:
        return default
    result = float(value)
    if not math.isfinite(result) or abs(result) > 100000:
        raise ValueError("Недопустимый размер или координата слоя")
    return result


def pair(node, key, defaults=(0, 0)):
    if key not in node.attrib:
        return defaults
    parts = node.get(key).split(",")
    return number(parts[0]), number(parts[1]) if len(parts) > 1 else 0


def write_json(folder, doc):
    tmp = None
    try:
        with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=folder,
                                         delete=False) as stream:
            tmp = Path(stream.name)
            json.dump(doc, stream, ensure_ascii=False, allow_nan=False)
        fsutil.replace(tmp, folder / "template.json")
    finally:
        if tmp is not None:
            tmp.unlink(missing_ok=True)


def read_template(root, template_id):
    if not isinstance(template_id, str) or not ID.fullmatch(template_id):
        raise ValueError("Некорректный идентификатор шаблона")
    return json.loads((Path(root) / template_id / "template.json").read_text(encoding="utf-8"))


def library(root):
    return [
        {k: doc[k] for k in ("id", "name", "width", "height")}
        for path in sorted(Path(root).glob("*/template.json"))
        if ID.fullmatch(path.parent.name)
        for doc in [read_template(root, path.parent.name)]
    ]


def read_animations(composition, layers, warnings):
    result = {"in": [], "out": []}
    targets = {}
    for layer in layers:
        for name in layer.pop("targets"):
            if name:
                targets.setdefault(name, []).append(layer["id"])
    for board in (node for node in composition.iter() if tag(node) == "Storyboard"):
        kind = board.get("Type", "TransitionIn")
        if kind not in ("TransitionIn", "TransitionOut"):
            warnings.add("Пропущена раскадровка: " + kind)
            continue
        cues = result["out" if kind == "TransitionOut" else "in"]
        animations = board.find("Storyboard.Animations")
        if animations is None:
            continue
        for anim in animations:
            effect = tag(anim)
            target = anim.get("Object")
            if effect not in ("Reveal", "Expand", "ZoomFade", "Fade") or target not in targets or len(cues) >= 64:
                warnings.add("Пропущен переход: " + effect + (" · " + target if target else ""))
                continue
            cues.append({
                "effect": effect, "layers": list(dict.fromkeys(targets[target])),
                "delay": max(0, min(60, number(anim.get("Delay")))),
                "duration": max(0, min(60, number(anim.get("Duration"), 1))),
                "easing": anim.get("Interpolation", ""),
                "direction": anim.get("Direction", ""),
                "axis": anim.get("CenterAxis", "X"),
            })
    # Bound browser work even if an archive targets a large group repeatedly.
    if sum(len(cue["layers"]) for cues in result.values() for cue in cues) > 1200:
        warnings.add("Пропущены переходы: слишком много целей")
        return {"in": [], "out": []}
    return result


def import_template(root, name, data):
    if not name.lower().endswith(".gtzip") or len(data) > MAX_UPLOAD:
        raise ValueError("Выберите GTZIP размером до 24 МБ")
    template_id = uuid.uuid4().hex
    layers, assets, warnings = [], {}, set()
    asset_names = {}
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        entries = archive.infolist()
        if len(entries) > 300 or sum(e.file_size for e in entries) > MAX_CONTENT:
            raise ValueError("Слишком большой распакованный GTZIP")
        for xml_file in ("document.xml", "resources.xml"):
            if archive.getinfo(xml_file).file_size > 2 * 1024 * 1024:
                raise ValueError("Слишком большой XML в GTZIP")
        composition = parse_xml(archive.read("document.xml"))
        resources = parse_xml(archive.read("resources.xml"))
        sources = {node.get("filename", "").replace("\\", "/"): node.find("source").get("guid")
                   for node in resources.findall("resource") if node.find("source") is not None}
        width, height = int(composition.get("Width")), int(composition.get("Height"))
        if tag(composition) != "Composition" or not (1 <= width <= 8192 and 1 <= height <= 8192):
            raise ValueError("Неподдерживаемый холст GTZIP")

        def walk(parent, x=0, y=0, visible=True, depth=0, parents=()):
            if depth > 24:
                raise ValueError("Слишком глубокая вложенность GTZIP")
            for node in parent:
                kind = tag(node)
                dx, dy = pair(node, "Location")
                shown = visible and node.get("Visible", "True").lower() != "false"
                if kind in ("Layer", "Layer.Composition", "Composition"):
                    walk(node, x + dx, y + dy, shown, depth + 1, parents + (node.get("Name"),))
                    continue
                if kind == "Storyboard":
                    continue
                if kind not in ("TextBlock", "Image", "Rectangle"):
                    warnings.add("Пропущен тип слоя: " + kind)
                    continue
                w, h = pair(node, "Dimensions")
                if len(layers) >= 200:
                    raise ValueError("В шаблоне больше 200 слоёв")
                brush = node.find(f"{kind}.Fill/Brush")
                color = brush.get("Color", "#FFFFFFFF") if brush is not None else "#FFFFFFFF"
                if re.fullmatch(r"#[a-fA-F0-9]{8}", color):
                    color = "#" + color[3:] + color[1:3]
                if not re.fullmatch(r"#[a-fA-F0-9]{6}(?:[a-fA-F0-9]{2})?", color):
                    color = "#ffffff"
                layer = dict(id=str(len(layers)), kind=kind, name=node.get("Name", kind),
                             x=x+dx, y=y+dy, w=w, h=h, visible=shown, color=color, bind="",
                             targets=parents + (node.get("Name"),))
                if node.find(f"{kind}.Mask") is not None:
                    warnings.add("Маски vMix пропущены")
                if kind == "TextBlock":
                    layer.update(text=node.get("Text", ""), font=node.get("FontFamily", "Arial"),
                                 size=max(1, number(node.get("FontSize"), 24)),
                                 bold=node.get("FontWeight") == "Bold",
                                 align=node.get("TextAlign", "Left").lower(),
                                 vertical=node.get("VerticalAlign", "Top").lower(),
                                 uppercase=node.get("TextEffect") == "Uppercase")
                if kind == "Image":
                    bitmap = node.find("Image.Bitmap/Bitmap")
                    source = bitmap.get("Source", "").replace("\\", "/") if bitmap is not None else ""
                    guid = sources.get(source)
                    if guid not in archive.namelist():
                        warnings.add("Пропущено изображение: " + layer["name"])
                        continue
                    if guid not in asset_names:
                        blob = archive.read(guid)
                        suffix = next((ext for magic, ext in FORMATS.items() if blob.startswith(magic)), None)
                        if not suffix:
                            warnings.add("Неподдерживаемый формат изображения: " + layer["name"])
                            continue
                        asset = f"image-{len(assets)}{suffix}"
                        assets[asset] = blob
                        asset_names[guid] = asset
                    asset = asset_names[guid]
                    layer["src"] = f"/uploads/gtzip/{template_id}/{asset}"
                layers.append(layer)

        walk(composition)
        animations = read_animations(composition, layers, warnings)
    if not layers:
        raise ValueError("В GTZIP нет поддерживаемых слоёв")
    doc = dict(id=template_id, name=Path(name).stem[:100], width=width, height=height,
               layers=layers, animations=animations, warnings=sorted(warnings))
    folder = Path(root) / template_id
    folder.mkdir(parents=True)
    for asset, blob in assets.items():
        (folder / asset).write_bytes(blob)
    write_json(folder, doc)
    return doc


def save_template(root, template_id, edits):
    doc = read_template(root, template_id)
    if not isinstance(edits, dict) or len(edits) > len(doc["layers"]):
        raise ValueError("Недопустимые изменения слоёв")
    for layer in doc["layers"]:
        patch = edits.get(layer["id"])
        if patch is None:
            continue
        for k in ("x", "y", "w", "h"):
            if k in patch:
                layer[k] = number(patch[k])
                if k in ("w", "h") and layer[k] < 0:
                    raise ValueError("Размер слоя должен быть неотрицательным")
        if "bind" in patch:
            bind = patch["bind"]
            if not isinstance(bind, str) or (bind and not re.fullmatch(r"[\w.]{1,60}", bind, re.ASCII)):
                raise ValueError("Некорректная привязка")
            layer["bind"] = bind
        if "visible" in patch:
            layer["visible"] = patch["visible"] is True
    write_json(Path(root) / template_id, doc)
    return doc


def delete_template(root, template_id):
    read_template(root, template_id)
    folder = Path(root) / template_id
    # Keep assets accessible while a browser already on air finishes its exit.
    (folder / "template.json").replace(folder / "deleted.json")

"""Check a native PowerPoint export against model-provided slide text, read only."""
import hashlib
import io
import json
import posixpath
import sys
import unicodedata
import xml.etree.ElementTree as ET
import zipfile
import zlib
from collections import Counter
from pathlib import Path


class Mismatch(ValueError):
    pass


def normalized(value):
    if not isinstance(value, str):
        raise Mismatch("invalid expected text")
    return "".join(unicodedata.normalize("NFKC", value).split())


def slide_order(presentation, relationships):
    """Resolve sldIdLst in presentation order, independent of ZIP entry names."""
    targets = {}
    for rel in relationships.findall("{*}Relationship"):
        if not rel.get("Type", "").endswith("/slide"):
            continue
        rid = rel.get("Id")
        target = rel.get("Target")
        if (not target or not rid or rid in targets or
                rel.get("TargetMode", "Internal") != "Internal"):
            raise Mismatch("invalid slide relationship")
        part = posixpath.normpath(posixpath.join("ppt", target)).lstrip("/")
        if not part.startswith("ppt/slides/") or not part.endswith(".xml"):
            raise Mismatch("unexpected slide part")
        targets[rid] = part
    order = []
    for entry in presentation.findall("./{*}sldIdLst/{*}sldId"):
        rid = next((v for k, v in entry.attrib.items() if k.endswith("}id")), None)
        if rid not in targets or targets[rid] in order:
            raise Mismatch("missing or duplicate slide")
        order.append(targets[rid])
    return order


def check_slide(slide, expected, number):
    tree = slide.find("./{*}cSld/{*}spTree")
    if tree is None or not isinstance(expected, dict):
        raise Mismatch(f"slide {number}: invalid slide or expectation")
    texts = Counter()
    visuals = 0
    # Grouping preserves native text boxes. Do not match alt text, speaker
    # notes, images, slide masters, or text spread across unrelated shapes.
    for node in tree.iter():
        kind = node.tag.rsplit("}", 1)[-1]
        if kind in ("pic", "cxnSp", "graphicFrame"):
            visuals += 1
        if kind != "sp":
            continue
        attrs = node.find("./{*}nvSpPr/{*}cNvPr")
        if attrs is not None and attrs.get("hidden") in ("true", "1"):
            continue
        runs = node.findall("./{*}txBody/{*}p/{*}r/{*}t")
        text = normalized("".join(t.text or "" for t in runs))
        if text:
            texts[text] += 1
        elif node.find("./{*}spPr/{*}prstGeom") is not None or node.find("./{*}spPr/{*}custGeom") is not None:
            visuals += 1
    fields = {"title": expected.get("title"), "body": expected.get("body")}
    if expected.get("cover") is True:
        # Only an explicit cover has five separate body boxes. A pipe in the
        # ordinary two-box layout remains a literal part of its body.
        body = fields.pop("body")
        parts = body.replace("｜", "|").split("|") if isinstance(body, str) else []
        if len(parts) != 5:
            raise Mismatch(f"slide {number}: expected five cover fields")
        fields.update({f"body[{i}]": part for i, part in enumerate(parts)})
    for key, text in fields.items():
        value = normalized(text)
        if not value or not texts[value]:
            raise Mismatch(f"slide {number}: {key} missing or changed")
        texts[value] -= 1
    extra = sum(texts.values())
    if expected.get("cover") is True and extra:
        raise Mismatch(f"slide {number}: unexpected cover text")
    return Counter(editable_texts=len(fields), extra_texts=extra, visuals=visuals)


def verify(data, expected):
    if not isinstance(expected, list) or not expected:
        raise Mismatch("expected a nonempty list of slides")
    counts = Counter()
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        names = archive.namelist()
        if len(names) != len(set(names)) or archive.testzip() is not None:
            raise Mismatch("ZIP integrity check failed")
        order = slide_order(ET.fromstring(archive.read("ppt/presentation.xml")),
                            ET.fromstring(archive.read("ppt/_rels/presentation.xml.rels")))
        if len(order) != len(expected):
            raise Mismatch("slide count mismatch")
        for number, (name, page) in enumerate(zip(order, expected), 1):
            counts.update(check_slide(ET.fromstring(archive.read(name)), page, number))
    return dict(ok=True, pages=len(order), bytes=len(data),
                sha256=hashlib.sha256(data).hexdigest(), **counts)


def main():
    try:
        if len(sys.argv) != 2:
            raise Mismatch("expected one PPTX path")
        result = verify(Path(sys.argv[1]).read_bytes(), json.load(sys.stdin))
    except Mismatch as error:
        result = dict(ok=False, error=str(error))
    except (OSError, KeyError, ValueError, RuntimeError, ET.ParseError,
            zipfile.BadZipFile, zlib.error, EOFError) as error:
        result = dict(ok=False, error=type(error).__name__)
    print(json.dumps(result, separators=(",", ":")))
    return 0 if result["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())

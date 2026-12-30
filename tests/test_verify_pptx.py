"""In-memory XML fragments only. No presentation or desktop app required."""
import unittest
from unittest.mock import patch
from xml.etree.ElementTree import fromstring

from FlagDive.plugins.keynote.verify_pptx import Mismatch, check_slide, slide_order, verify


IDS = """<p:presentation xmlns:p="p" xmlns:r="r"><p:sldIdLst>
<p:sldId id="7" r:id="z"/><p:sldId id="9" r:id="y"/>
</p:sldIdLst></p:presentation>"""
RELS = """<Relationships xmlns="r">
<Relationship Id="y" Type="r/slide" Target="slides/slide1.xml"/>
<Relationship Id="z" Type="r/slide" Target="/ppt/slides/slide2.xml"/>
</Relationships>"""
TREE = """<p:sld xmlns:p="p" xmlns:a="a"><p:cSld><p:spTree>
<p:grpSp><p:sp><p:txBody><a:p><a:r><a:t>Ａ</a:t></a:r><a:br/>
<a:r><a:t> &amp; </a:t></a:r></a:p><a:p><a:r><a:t>β</a:t></a:r></a:p>
</p:txBody></p:sp></p:grpSp>
<p:sp><p:txBody><a:p><a:r><a:t>Ω</a:t></a:r></a:p></p:txBody></p:sp>
<p:sp><p:spPr><a:prstGeom/></p:spPr></p:sp><p:pic descr="γ"/>
</p:spTree></p:cSld></p:sld>"""
PAIR = {"title": "A &\nβ", "body": "Ω"}


class NativeExportTest(unittest.TestCase):
    def test_relationship_order(self):
        self.assertEqual(slide_order(fromstring(IDS), fromstring(RELS)),
                         ["ppt/slides/slide2.xml", "ppt/slides/slide1.xml"])
        for bad in [IDS.replace('"z"', '"y"'), IDS.replace('"z"', '"x"')]:
            with self.assertRaises(Mismatch):
                slide_order(fromstring(bad), fromstring(RELS))

    def test_shapes(self):
        counts = check_slide(fromstring(TREE), PAIR, 1)
        self.assertEqual(counts, {"editable_texts": 2, "extra_texts": 0, "visuals": 2})
        for body in ["γ", PAIR["title"], "Ω!", " ", None]:
            with self.subTest(body=body), self.assertRaises(Mismatch):
                check_slide(fromstring(TREE), dict(PAIR, body=body), 1)

    def test_cover_requires_six_independent_text_boxes_and_no_extra_text(self):
        def boxes(*parts):
            xml = "".join(f"<sp><txBody><p><r><t>{p}</t></r></p></txBody></sp>" for p in parts)
            return fromstring(f"<sld><cSld><spTree>{xml}</spTree></cSld></sld>")

        expected = dict(cover=True, title="T", body="A ｜ B|C|D|D")
        slide = boxes("T", "A", "B", "C", "D", "D")
        self.assertEqual(check_slide(slide, expected, 1), {"editable_texts": 6, "extra_texts": 0, "visuals": 0})
        for invalid in [boxes("T", "A|B|C|D|D"), boxes("T", "A", "B", "C", "D"),
                        boxes("T", "A", "B", "C", "D", "E"), boxes("T", "A", "B", "C", "D", "D", "E")]:
            with self.assertRaises(Mismatch):
                check_slide(invalid, expected, 1)
        for body in ["A||C|D|D", "A|B|C|D", "A|B|C|D|D|E", None]:
            with self.assertRaises(Mismatch):
                check_slide(slide, dict(expected, body=body), 1)
        ordinary = dict(title="T", body="A|B|C|D|D")
        self.assertEqual(check_slide(boxes("T", ordinary["body"]), ordinary, 1)["editable_texts"], 2)
        with self.assertRaises(Mismatch):
            check_slide(slide, ordinary, 1)

    @patch("FlagDive.plugins.keynote.verify_pptx.zipfile.ZipFile")
    def test_file_checks(self, reader):
        archive = reader.return_value.__enter__.return_value
        parts = {"ppt/presentation.xml": IDS, "ppt/_rels/presentation.xml.rels": RELS,
                 "ppt/slides/slide1.xml": TREE, "ppt/slides/slide2.xml": TREE.replace("Ω", "ψ")}
        archive.read.side_effect = parts.__getitem__
        archive.namelist.return_value = list(parts)
        archive.testzip.return_value = None
        pages = [dict(PAIR, body="ψ"), PAIR]
        result = verify(b"?", pages)
        self.assertTrue(result["ok"])
        self.assertEqual((result["pages"], result["editable_texts"]), (2, 4))
        for invalid in (pages[::-1], pages[:1], []):
            with self.assertRaises(Mismatch):
                verify(b"?", invalid)
        archive.testzip.return_value = "?"
        with self.assertRaisesRegex(Mismatch, "integrity"):
            verify(b"?", pages)

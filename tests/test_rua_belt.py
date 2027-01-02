import io
import unittest

from PIL import Image

from scripts.rua.innata_belt import PointGrammar, belt_image


class CharacterTokenizer:
    eos_token_id = 0

    @staticmethod
    def encode(text, add_special_tokens=False):
        return list(map(ord, text))

    @staticmethod
    def decode(tokens):
        return ''.join(map(chr, tokens))


class BeltTest(unittest.TestCase):
    def test_fixed_crop_preserves_width_and_removes_bins(self):
        frame = Image.new("RGB", (1024, 512), "red")
        frame.paste("gray", (0, 160, 1024, 352))
        frame.paste("blue", (0, 240, 32, 272))
        frame.paste("blue", (992, 240, 1024, 272))
        output = io.BytesIO()
        frame.save(output, "JPEG", quality=95)
        crop = belt_image(output.getvalue())
        self.assertEqual(crop.size, (1024, 192))
        for x in (8, 1016):
            self.assertGreater(crop.getpixel((x, 96))[2], 230)
        # Compare decoded pixels since JPEG subsampling blends color at the boundary.
        with Image.open(io.BytesIO(output.getvalue())) as original:
            for y in (0, 191):
                self.assertEqual(crop.getpixel((512, y)), original.getpixel((512, y + 160)))

    def test_uncalibrated_image_rejected(self):
        for size, fmt in [((1024, 511), "JPEG"), ((512, 1024), "JPEG"), ((1024, 512), "PNG")]:
            output = io.BytesIO()
            Image.new("RGB", size).save(output, fmt)
            with self.assertRaises(ValueError):
                belt_image(output.getvalue())

    def test_decoder_permits_only_canonical_coordinate_pairs(self):
        tokenizer = CharacterTokenizer()
        grammar = PointGrammar(tokenizer)

        def accepts(text):
            prefix = []
            for token in tokenizer.encode(text) + [tokenizer.eos_token_id]:
                if token not in grammar.allowed(prefix):
                    return False
                prefix.append(token)
            return True

        for x in range(1001):
            self.assertTrue(accepts('{"x":%d,"y":%d}' % (x, 1000 - x)))
        for text in ['{"x":168,500}', '{"x":170,500}', '{"x":1,"y":1001}', '{"y":0,"x":0}',
                     '{"x":-1,"y":0}', '{"x":0,"y":01}', '{"x":1.5,"y":3}', '{"x":true,"y":2}',
                     '{"x":0,"y":3,"z":4}', '{"x":0,"y":3}extra', '{"x":0,"y":3', '{}']:
            self.assertFalse(accepts(text), text)


if __name__ == "__main__":
    unittest.main()

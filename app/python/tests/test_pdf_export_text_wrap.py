"""Régressions : retours à la ligne et décalage vertical du texte exporté."""

import os
import sys
import tempfile
import unittest

sys.path.append(os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from pypdf import PdfReader, PdfWriter
from reportlab.pdfbase.pdfmetrics import stringWidth

from pdf_ops import apply_annotations

TEXT = "Production de documents de formation"
FONT_SIZE = 20.0
PADDING = 6.0


def _export_lines(box_width: float, text: str = TEXT, html: str | None = None):
    """Exporte une zone de texte et retourne [(ligne, ordonnée)] lus dans le PDF."""
    with tempfile.TemporaryDirectory() as tmp:
        src = os.path.join(tmp, "src.pdf")
        out = os.path.join(tmp, "out.pdf")
        writer = PdfWriter()
        writer.add_blank_page(width=600, height=800)
        with open(src, "wb") as f:
            writer.write(f)
        anno = {
            "type": "text",
            "x": 50,
            "y": 100,
            "w": box_width,
            "h": 41,
            "text": text,
            "textHtml": html or text,
            "fontFamily": "Arial",
            "fontSize": FONT_SIZE,
            "padding": PADDING,
        }
        apply_annotations(src, out, {"1": {"w": 600, "h": 800, "rotation": 0}}, {"1": [anno]})
        lines = []

        def visit(chunk, _cm, tm, _font, _size):
            if chunk.strip():
                lines.append((chunk.strip(), round(_cm[5] + tm[5], 1)))

        PdfReader(out).pages[0].extract_text(visitor_text=visit)
        return lines


class TestPdfExportTextWrap(unittest.TestCase):
    def test_rounding_overflow_keeps_one_line(self):
        exact = stringWidth(TEXT, "Helvetica", FONT_SIZE) + 2 * PADDING
        for shortfall in (0.3, 1.2, 1.9):
            with self.subTest(shortfall=shortfall):
                self.assertEqual([t for t, _ in _export_lines(exact - shortfall)], [TEXT])

    def test_rounding_overflow_keeps_frozen_lines(self):
        longest = stringWidth(TEXT, "Helvetica", FONT_SIZE) + 2 * PADDING
        lines = _export_lines(longest - 1.2, f"{TEXT}\nfin", f"{TEXT}<br>fin")
        self.assertEqual([t for t, _ in lines], [TEXT, "fin"])

    def test_real_wrap_grows_downward(self):
        wide = _export_lines(500)
        narrow = _export_lines(200)
        self.assertGreater(len(narrow), 1)
        # La première ligne reste à sa place ; les suivantes descendent.
        self.assertAlmostEqual(narrow[0][1], wide[0][1], delta=1.0)
        self.assertLess(narrow[1][1], narrow[0][1])


if __name__ == "__main__":
    unittest.main()

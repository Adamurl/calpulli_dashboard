# /// script
# dependencies = ["reportlab==4.4.10"]
# ///
"""Generate the separate bilingual booth pricing attachment."""

import json

from build import (
    BOLD,
    FONT_DIR,
    REGULAR,
    ROOT,
    booth_diagrams,
    page_footer,
    page_header,
)
from reportlab.lib.pagesizes import letter
from reportlab.lib.utils import simpleSplit
from reportlab.pdfbase.pdfmetrics import registerFont
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen.canvas import Canvas

OUTPUT = ROOT / "backend/app/modules/mny/vendor-pricing-2027.pdf"
RATE_FILE = ROOT / "frontend/src/modules/vendors/utils/boothPricing2027.json"
RATES = tuple(
    (row["width"], row["depth"], row["december"], row["january"], row["february"])
    for row in json.loads(RATE_FILE.read_text(encoding="utf-8"))
)


def price_table(pdf: Canvas, spanish: bool, y: float) -> float:
    headers = (
        (
            "Frente × fondo (pies)",
            "Hasta el 31 dic 2026",
            "1 al 31 ene 2027",
            "Desde el 1 feb 2027",
        )
        if spanish
        else (
            "Width × depth (ft)",
            "By Dec 31, 2026",
            "Jan 1–31, 2027",
            "From Feb 1, 2027",
        )
    )
    pdf.setFont(BOLD, 10)
    pdf.drawString(54, y, headers[0])
    columns = (286, 416, 558)
    for x, label in zip(columns, headers[1:], strict=True):
        pdf.drawRightString(x, y, label)
    row_height = 18
    y -= 6
    pdf.setStrokeGray(0.75)
    pdf.setLineWidth(0.4)
    pdf.line(54, y, columns[-1], y)
    for width, depth, *prices in RATES:
        y -= row_height
        pdf.setFont(BOLD, 10)
        pdf.drawString(54, y + 5, f"{width} × {depth}")
        pdf.setFont(REGULAR, 10.5)
        for x, price in zip(columns, prices, strict=True):
            pdf.drawRightString(x, y + 5, f"${price:,.2f}")
        pdf.line(54, y, columns[-1], y)
    return y


def pricing_page(pdf: Canvas, spanish: bool) -> None:
    page_header(pdf, spanish, "PRECIOS DE LOS PUESTOS" if spanish else "BOOTH PRICING")
    pdf.setFont(BOLD, 11)
    pdf.drawString(54, 615, "1.  MEDIDAS DEL PUESTO" if spanish else "1.  BOOTH SIZE")
    body = (
        "La primera medida indica el frente de tu puesto y la segunda, el fondo. "
        "La línea negra marca el lado que da al pasillo del público. "
        "Todo tu puesto debe caber en el espacio que pagues."
        if spanish
        else "The first number is the width of your booth along the aisle. The second is the depth "
        "from front to back. The black line marks the side that faces customers. "
        "Your entire display must fit in the space you pay for."
    )
    pdf.setFont(REGULAR, 10.5)
    for i, line in enumerate(simpleSplit(body, REGULAR, 10.5, 504)):
        pdf.drawString(54, 598 - 14 * i, line)
    booth_diagrams(pdf, 523, spanish, tuple((w, d) for w, d, *_ in RATES))
    pdf.setFont(BOLD, 11)
    pdf.drawString(
        54,
        455,
        "2.  PRECIOS POR FECHA DE PAGO" if spanish else "2.  PRICES BY PAYMENT DATE",
    )
    y = price_table(pdf, spanish, 433)
    pdf.setFont(REGULAR, 10.5)
    note = (
        "Paga el precio que corresponde a las medidas que quieres y a la fecha de pago. "
        "En la nota de Zelle, escribe el nombre de tu negocio tal como aparece en la "
        "solicitud y las medidas (frente × fondo). Guarda tu comprobante."
        if spanish
        else "Pay the rate for your chosen layout and payment date. In your Zelle note, "
        "include your business name exactly as it appears on your application and the "
        "booth size you want (width × depth). Save your receipt."
    )
    for i, line in enumerate(simpleSplit(note, REGULAR, 10.5, 504)):
        pdf.drawString(54, y - 24 - 14 * i, line)
    page_footer(pdf, spanish)


if __name__ == "__main__":
    for font in (REGULAR, BOLD):
        registerFont(TTFont(font, str(FONT_DIR / f"{font}.ttf")))
    document = Canvas(
        str(OUTPUT), pagesize=letter, invariant=1, initialFontName=REGULAR
    )
    document.setTitle("Mexica New Year 2027 | Booth pricing / Precios de los puestos")
    document.setAuthor("Calpulli Tonalehqueh")
    pricing_page(document, spanish=False)
    pricing_page(document, spanish=True)
    document.save()

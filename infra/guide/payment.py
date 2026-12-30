# /// script
# dependencies = ["reportlab==4.4.10"]
# ///
"""Build the bilingual handout for accepted vendors who have yet to pay."""

from build import (
    BOLD,
    FONT_DIR,
    ITALIC,
    REGULAR,
    ROOT,
    ZELLE_EMAIL,
    booth_diagrams,
    page_footer,
    page_header,
)
from pricing import RATES, price_table
from reportlab.lib.pagesizes import letter
from reportlab.lib.utils import simpleSplit
from reportlab.pdfbase.pdfmetrics import registerFont
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen.canvas import Canvas

OUTPUT = ROOT / "backend/app/modules/mny/vendor-payment-guide-2027.pdf"


def paragraph(pdf: Canvas, y: float, text: str, width: int = 504) -> float:
    pdf.setFont(REGULAR, 10.5)
    for line in simpleSplit(text, REGULAR, 10.5, width):
        pdf.drawString(54, y, line)
        y -= 14
    return y


def payment_page(pdf: Canvas, spanish: bool) -> None:
    page_header(
        pdf,
        spanish,
        "GUÍA DE PRECIOS Y PAGOS" if spanish else "VENDOR PRICING & PAYMENT GUIDE",
    )
    pdf.setFont(BOLD, 11)
    pdf.drawString(
        54,
        615,
        "1.  ¿QUÉ TAMAÑO DE PUESTO TE GUSTARÍA?"
        if spanish
        else "1.  WHAT SIZE BOOTH WOULD YOU LIKE?",
    )
    y = paragraph(
        pdf,
        598,
        "Elige el frente que da al público (la línea negra) y el fondo que necesitas. "
        "Todo tu puesto debe caber en el espacio que pagues."
        if spanish
        else "Choose the width facing customers (the black line) and the depth you need. "
        "Your entire display must fit in the space you pay for.",
    )
    booth_diagrams(pdf, y - 32, spanish, tuple((w, d) for w, d, *_ in RATES))

    y -= 87
    pdf.setFont(BOLD, 11)
    pdf.drawString(
        54,
        y,
        "2.  PRECIOS Y FECHAS DE PAGO" if spanish else "2.  BOOTH PRICES & PAYMENT DATES",
    )
    y = paragraph(
        pdf,
        y - 17,
        "El precio depende del tamaño de tu puesto y de la fecha en que pagues."
        if spanish
        else "Your price depends on your booth size and when you pay.",
    )
    y = price_table(pdf, spanish, y - 7)
    y -= 22
    pdf.setFont(BOLD, 11)
    pdf.drawString(54, y, "3.  PAGA POR ZELLE" if spanish else "3.  PAY BY ZELLE")
    y -= 17
    prefix = "Envía el monto por Zelle a " if spanish else "Send the amount via Zelle to "
    pdf.setFont(REGULAR, 10.5)
    pdf.drawString(54, y, prefix)
    pdf.setFont(BOLD, 10.5)
    pdf.drawString(54 + pdf.stringWidth(prefix, REGULAR, 10.5), y, ZELLE_EMAIL)
    y = paragraph(
        pdf,
        y - 17,
        "En la nota de pago de Zelle, incluye:"
        if spanish
        else "In your zelle payment note, include:",
    )
    items = (
        (
            ("El nombre de tu negocio", " tal como aparece en la solicitud."),
            ("Las medidas de tu puesto", " en pies (frente × fondo)."),
        )
        if spanish
        else (
            ("Your business name", " exactly as it appears on your application."),
            ("Your booth size", " in feet (width × depth)."),
        )
    )
    for label, detail in items:
        pdf.drawString(62, y, "•")
        pdf.setFont(BOLD, 10.5)
        pdf.drawString(74, y, label)
        pdf.setFont(REGULAR, 10.5)
        pdf.drawString(74 + pdf.stringWidth(label, BOLD, 10.5), y, detail)
        y -= 14
    pdf.setFont(ITALIC, 10.5)
    pdf.drawString(
        54, y - 4, "Ejemplo: James' Crafts, 10x20" if spanish else "Example: James' Crafts, 10x20"
    )
    y -= 36
    pdf.setFont(BOLD, 11)
    pdf.drawString(
        54,
        y,
        "4.  ELIGE LA UBICACIÓN DE TU PUESTO" if spanish else "4.  CHOOSE YOUR BOOTH LOCATION",
    )
    y = paragraph(
        pdf,
        y - 17,
        "Una vez que recibamos tu pago, te enviaremos un correo con instrucciones "
        "para confirmar el lugar de tu puesto."
        if spanish
        else "Once we have received your payment, we will send you an email with instructions "
        "to confirm your booth space.",
    )
    if y < 62:
        raise ValueError("Payment guide exceeds one page per language")
    page_footer(pdf, spanish)


if __name__ == "__main__":
    for font in (REGULAR, BOLD, ITALIC):
        registerFont(TTFont(font, str(FONT_DIR / f"{font}.ttf")))
    document = Canvas(str(OUTPUT), pagesize=letter, invariant=1, initialFontName=REGULAR)
    document.setTitle(
        "Mexica New Year 2027 | Vendor Pricing & Payment Guide / Guía de precios y pagos"
    )
    document.setAuthor("Calpulli Tonalehqueh")
    payment_page(document, spanish=False)
    payment_page(document, spanish=True)
    document.save()

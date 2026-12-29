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
    VENDOR_MAP,
    ZELLE_EMAIL,
    booth_diagrams,
    page_footer,
    page_header,
    sample_map,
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
    label = "Mapa de vendedores" if spanish else "Vendor Map"
    url = VENDOR_MAP + ("?lang=es" if spanish else "")
    heading = "1.  CONSULTA EL MAPA" if spanish else "1.  VIEW THE MAP"
    pdf.setFont(BOLD, 11)
    pdf.drawString(54, 615, heading)
    x = 54 + pdf.stringWidth(heading, BOLD, 11) + 14
    end = x + pdf.stringWidth(label, BOLD, 10.5)
    pdf.setFont(BOLD, 10.5)
    pdf.drawString(x, 615, label)
    pdf.linkURL(url, (x, 611, end, 626))
    pdf.line(x, 613, end, 613)
    paragraph(
        pdf,
        598,
        "Usa el mapa para ver dónde cabe tu puesto. Un borde rojo indica que no "
        "puedes ampliar hacia atrás. Para tener 20 pies de fondo, todos los lugares "
        "que ocupes deben permitir esa ampliación."
        if spanish
        else "Check where your booth will fit. For a booth 20 feet deep, you need room "
        "behind every spot. A red outline means no rear extension.",
        355,
    )
    pdf.saveState()
    pdf.translate(558, 622)
    pdf.scale(0.78, 0.78)
    pdf.translate(-558, -622)
    sample_map(pdf)
    pdf.restoreState()
    pdf.setFont(ITALIC, 9)
    pdf.drawCentredString(508, 568, "Ejemplo del mapa" if spanish else "Sample map")

    pdf.setFont(BOLD, 11)
    pdf.drawString(54, 548, "2.  TAMAÑOS DE PUESTO" if spanish else "2.  BOOTH SIZES")
    y = paragraph(
        pdf,
        531,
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
        "3.  PRECIOS Y FECHAS DE PAGO"
        if spanish
        else "3.  BOOTH PRICES & PAYMENT DATES",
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
    pdf.drawString(54, y, "4.  PAGA POR ZELLE" if spanish else "4.  PAY BY ZELLE")
    y -= 17
    prefix = (
        "Envía el monto de la tabla a "
        if spanish
        else "Send the amount from the table to "
    )
    pdf.setFont(REGULAR, 10.5)
    pdf.drawString(54, y, prefix)
    pdf.setFont(BOLD, 10.5)
    pdf.drawString(54 + pdf.stringWidth(prefix, REGULAR, 10.5), y, ZELLE_EMAIL)
    y = paragraph(
        pdf,
        y - 17,
        "En la nota de Zelle, escribe el nombre de tu negocio tal como aparece en la solicitud "
        "y las medidas que quieres (frente × fondo)."
        if spanish
        else "In the Zelle note, include your business name exactly as it appears on your "
        "application and the booth size you want (width × depth).",
    )
    y -= 10
    pdf.setFont(BOLD, 11)
    pdf.drawString(54, y, "TU UBICACIÓN" if spanish else "YOUR BOOTH LOCATION")
    y = paragraph(
        pdf,
        y - 17,
        "Si regresas y pagas el total a más tardar el 31 de diciembre de 2026, puedes "
        "conservar tu lugar de 2026 o elegir otro. Si amplías o giras tu puesto, quizá "
        "necesites otro lugar."
        if spanish
        else "Returning vendors who pay in full by December 31, 2026, can keep their 2026 "
        "spot or choose a new one. A larger booth or a different layout may require a move.",
    )
    y = paragraph(
        pdf,
        y - 3,
        "Si es tu primera vez en Mexica New Year, pagar pronto te da más oportunidades "
        "de elegir un buen lugar antes de que otros vendedores lo ocupen."
        if spanish
        else "If you’re new to Mexica New Year, paying early gives you a better chance to choose "
        "a prime spot before other vendors claim it.",
    )
    y = paragraph(
        pdf,
        y - 3,
        "Más adelante te enviaremos un correo sobre cómo elegir tu lugar."
        if spanish
        else "We will email you at a later date about spot selection.",
    )
    if y < 54:
        raise ValueError("Payment guide exceeds one page per language")
    page_footer(pdf, spanish, center_link=(label, url))


if __name__ == "__main__":
    for font in (REGULAR, BOLD, ITALIC):
        registerFont(TTFont(font, str(FONT_DIR / f"{font}.ttf")))
    document = Canvas(
        str(OUTPUT), pagesize=letter, invariant=1, initialFontName=REGULAR
    )
    document.setTitle(
        "Mexica New Year 2027 | Vendor Pricing & Payment Guide / Guía de precios y pagos"
    )
    document.setAuthor("Calpulli Tonalehqueh")
    payment_page(document, spanish=False)
    payment_page(document, spanish=True)
    document.save()

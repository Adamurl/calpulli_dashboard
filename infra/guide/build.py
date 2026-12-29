# /// script
# dependencies = ["reportlab==4.4.10"]
# ///
"""Run uv run infra/guide/build.py with Arial installed or set ARIAL_FONT_DIR."""

import os
from pathlib import Path

from reportlab.lib.pagesizes import letter
from reportlab.lib.utils import simpleSplit
from reportlab.pdfbase.pdfmetrics import registerFont
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen.canvas import Canvas

ROOT = Path(__file__).resolve().parents[2]
OUTPUT = ROOT / "frontend/public/vendor-guide-2027.pdf"
APPLICATION = (
    "https://docs.google.com/forms/d/e/"
    "1FAIpQLSfMZNVW8MyMdqqMggFk1OZFKprxpzIj0EohiOcg4Rs7SZRiTQ/viewform"
)
CONTACT = "vendors@aztecadancers.com"
FONT_DIR = Path(os.getenv("ARIAL_FONT_DIR", "/System/Library/Fonts/Supplemental"))
REGULAR = "Arial"
BOLD = "Arial Bold"
ITALIC = "Arial Italic"

ENGLISH = [
    (
        "Read the map",
        (
            "White spots are available. A red outline means no rear extension. Faded spots are "
            "unavailable. Availability can change. Viewing the map does not reserve a spot."
        ),
    ),
    (
        "Measure your booth",
        (
            "Each 10 feet along the aisle takes one numbered spot. For a 20-foot depth, each "
            "spot needs room behind it. Your entire display must fit in the space you pay "
            "for."
        ),
    ),
    (
        "Apply before you pay",
        (
            "Once accepted, send us your booth width and depth. Ask us to confirm the "
            "price and fit before you pay. If you already paid, check the measurements "
            "in our email and tell us about any errors."
        ),
    ),
    (
        "Returning vendors",
        (
            "Reply to our email to request last year’s spot or a change. For priority, "
            "pay in full by December 31, 2026. Partial payments do not qualify. We review "
            "each request. A larger booth may need a new location."
        ),
    ),
    (
        "Watch your email",
        (
            "We assign spots after registration and full payment. If you keep your spot, "
            "we’ll email confirmation. You won’t need a link. After reviewing returning "
            "vendors’ requests, we send private links in groups for new locations."
        ),
    ),
    (
        "If you receive a private link",
        (
            "Open it, enter the code from your email and check your booth size. Choose "
            "the approved number of adjacent spots in one row. Place a hold and confirm "
            "before the timers expire. Save your receipt."
        ),
    ),
]

SPANISH = [
    (
        "Cómo leer el mapa",
        (
            "Los lugares blancos están disponibles. Un borde rojo indica que no puedes "
            "ampliar hacia atrás. Los atenuados no están disponibles. La disponibilidad puede "
            "cambiar. Ver el mapa no reserva un lugar."
        ),
    ),
    (
        "Mide tu puesto",
        (
            "Cada 10 pies de frente al pasillo ocupan un lugar numerado. Para tener 20 pies "
            "de fondo, cada lugar debe permitir una ampliación trasera. Todo tu puesto debe "
            "caber en el espacio que pagues."
        ),
    ),
    (
        "Envía tu solicitud antes de pagar",
        (
            "Cuando te aceptemos, dinos cuántos pies de frente y de fondo necesitas. "
            "Pídenos que confirmemos el precio y el espacio antes de pagar. Si ya pagaste, "
            "revisa las medidas en nuestro correo y avísanos si hay algún error."
        ),
    ),
    (
        "Si vendiste el año pasado",
        (
            "Responde a nuestro correo para pedir el mismo lugar o un cambio. Para tener "
            "prioridad, paga el total a más tardar el 31 de diciembre de 2026. Un pago "
            "parcial no da prioridad. Revisamos cada solicitud. Si necesitas más espacio, "
            "quizá debamos reubicarte."
        ),
    ),
    (
        "Revisa tu correo",
        (
            "Asignamos lugares cuando completes el registro y el pago total. Si conservas "
            "tu lugar, te enviaremos la confirmación por correo. No necesitarás un enlace. "
            "Tras revisar las solicitudes de quienes regresan, enviamos los enlaces privados "
            "por grupos para elegir nuevos lugares."
        ),
    ),
    (
        "Si recibes un enlace privado",
        (
            "Ábrelo, ingresa el código del correo y revisa las medidas. Elige la cantidad "
            "autorizada de lugares contiguos en una misma fila. Aparta y confirma antes de "
            "que se agote el tiempo de cada paso. Guarda tu comprobante."
        ),
    ),
]


GUIDE_SIZES = ((10, 10), (10, 20), (20, 10), (20, 20), (30, 10), (30, 20))


def booth_diagrams(
    pdf: Canvas,
    y: float,
    spanish: bool,
    sizes: tuple[tuple[int, int], ...] = GUIDE_SIZES,
) -> None:
    pdf.saveState()
    spacing = 504 / len(sizes)
    for index, (width, depth) in enumerate(sizes):
        center = 54 + spacing * (index + 0.5)
        left = center - width * 0.9
        # A 15-foot frontage has no whole-number spot count.
        if width == 15:
            pdf.setStrokeGray(0.38)
            pdf.setLineWidth(0.7)
            pdf.setFillGray(1)
            pdf.roundRect(left + 1, y, 25, 16, 3, fill=1)
            pdf.setFillGray(0.1)
        columns = width // 10 if width % 10 == 0 else 0
        for col in range(columns):
            for row in range(depth // 10):
                x = left + col * 18
                bottom = y + row * 18
                pdf.setStrokeGray(0.38)
                pdf.setLineWidth(0.7)
                pdf.setFillGray(0.91 if row else 1)
                pdf.roundRect(x + 1, bottom, 16, 16, 3, fill=1)
                pdf.setFillGray(0.1)
                pdf.setFont(BOLD, 10)
                pdf.drawCentredString(x + 9, bottom + 4.5, "+" if row else str(col + 1))
        pdf.setStrokeGray(0.1)
        pdf.setLineWidth(2)
        pdf.line(left, y - 3, left + 1.8 * width, y - 3)
        pdf.setFont(BOLD, 10)
        pdf.drawCentredString(center, y - 16, f"{width} × {depth}")
    pdf.setFont(REGULAR, 10)
    pdf.drawString(
        54, y - 34, "Frente × fondo (pies)" if spanish else "Width × depth (ft)"
    )
    pdf.line(235, y - 31, 251, y - 31)
    pdf.drawString(257, y - 34, "Pasillo del público" if spanish else "Public aisle")
    pdf.drawRightString(
        558, y - 34, "+   Ampliación trasera" if spanish else "+   Rear extension"
    )
    pdf.restoreState()


def page_header(pdf: Canvas, spanish: bool, title: str) -> None:
    header = Path(__file__).with_name("document-header.jpg")
    pdf.drawImage(str(header), 54, 666, width=504, height=94.5)
    pdf.setFont(BOLD, 14)
    pdf.drawString(54, 642, title)
    pdf.setFont(REGULAR, 10)
    pdf.drawRightString(
        558,
        642,
        "San José, 12 al 14 de marzo de 2027" if spanish else "Español en la página 2",
    )


def handout(pdf: Canvas, spanish: bool) -> None:
    page_header(pdf, spanish, "GUÍA PARA VENDEDORES" if spanish else "VENDOR GUIDE")
    y = 615
    for step, (heading, body) in enumerate(SPANISH if spanish else ENGLISH, 1):
        pdf.setFont(BOLD, 11)
        pdf.drawString(54, y, f"{step}.  {heading.upper()}")
        y -= 17
        pdf.setFont(REGULAR, 10.5)
        for line in simpleSplit(body, REGULAR, 10.5, 355 if step == 1 else 504):
            pdf.drawString(54, y, line)
            y -= 14
        if step == 1:
            pdf.saveState()
            clip = pdf.beginPath()
            clip.roundRect(430, 567, 128, 55, 6)
            pdf.clipPath(clip, stroke=0)
            pdf.drawImage(
                str(Path(__file__).with_name("map-example.jpg")), 425, 558, 214, 85.6
            )
            pdf.restoreState()
            pdf.setFont(ITALIC, 9)
            pdf.drawCentredString(
                494, 555, "Ejemplo del mapa" if spanish else "Sample map"
            )
            y = 545
        if step == 2:
            booth_diagrams(pdf, y - 32, spanish)
            y -= 79
        y -= 16

    if y < 54:
        raise ValueError("Vendor guide exceeds one page per language")
    page_footer(pdf, spanish)


def page_footer(pdf: Canvas, spanish: bool) -> None:
    pdf.setStrokeGray(0.75)
    pdf.setLineWidth(0.6)
    pdf.line(54, 53, 558, 53)
    pdf.setStrokeGray(0)
    pdf.setFont(BOLD, 10.5)
    y = 33
    for x, text, link in (
        (54, "Solicitud de 2027" if spanish else "2027 Application", APPLICATION),
        (558 - pdf.stringWidth(CONTACT, BOLD, 10.5), CONTACT, f"mailto:{CONTACT}"),
    ):
        end = x + pdf.stringWidth(text, BOLD, 10.5)
        pdf.drawString(x, y, text)
        pdf.linkURL(link, (x, y - 4, end, y + 11))
        pdf.line(x, y - 2, end, y - 2)
    pdf.showPage()


if __name__ == "__main__":
    for font in (REGULAR, BOLD, ITALIC):
        registerFont(TTFont(font, str(FONT_DIR / f"{font}.ttf")))
    document = Canvas(
        str(OUTPUT), pagesize=letter, invariant=1, initialFontName=REGULAR
    )
    document.setTitle("Mexica New Year 2027 | Vendor guide / Guía para vendedores")
    document.setAuthor("Calpulli Tonalehqueh")
    handout(document, spanish=False)
    handout(document, spanish=True)
    document.save()
    (ROOT / "backend/app/modules/mny" / OUTPUT.name).write_bytes(OUTPUT.read_bytes())

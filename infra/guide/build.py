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
VENDOR_MAP = "https://www.calpullitonalehqueh.org/vendor-map"
CONTACT = "vendors@aztecadancers.com"
ZELLE_EMAIL = "aztecadancers@gmail.com"
FONT_DIR = Path(os.getenv("ARIAL_FONT_DIR", "/System/Library/Fonts/Supplemental"))
REGULAR = "Arial"
BOLD = "Arial Bold"
ITALIC = "Arial Italic"

ENGLISH = [
    (
        "Read the map",
        (
            "A red outline means no rear extension. All other numbered spots allow "
            "a rear extension. The public map does not show which spots are available "
            "or let you reserve a spot."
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
        "Pay for the booth you want",
        (
            "Once accepted, check the Vendor Map to see which spots allow a rear extension. "
            "Choose your layout on the Booth Pricing sheet. Pay the rate for your layout "
            f"and payment date via Zelle to {ZELLE_EMAIL}. In the payment note, "
            "include your business name exactly as it appears on your application and the "
            "size you want (width × depth)."
        ),
    ),
    (
        "Keep or change last year’s spot",
        (
            "Pay in full by December 31, 2026, for priority. Watch for a separate email asking "
            "if you want to stay or move. If you expand or change your booth’s orientation, "
            "we may not be able to offer you the same spot you had last year."
        ),
    ),
    (
        "Choose a new spot",
        (
            "If you need a new spot, we’ll email you a private link to choose from the "
            "available spots that fit your booth once you’ve paid in full and we’ve "
            "confirmed returning vendors’ locations."
        ),
    ),
    (
        "Follow the selection guide",
        (
            "The email with your private link will include step-by-step instructions for "
            "choosing and confirming your spot."
        ),
    ),
]

SPANISH = [
    (
        "Cómo leer el mapa",
        (
            "Un borde rojo indica que no puedes ampliar hacia atrás. Los demás lugares "
            "numerados sí permiten esa ampliación. El mapa público no muestra qué "
            "lugares están disponibles ni permite reservarlos."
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
        "Paga por el puesto que quieres",
        (
            "Cuando te aceptemos, consulta el Mapa de vendedores para ver qué lugares "
            "permiten ampliar tu puesto hacia atrás. Elige las medidas en la hoja de precios. "
            f"Paga por Zelle a {ZELLE_EMAIL} según las medidas y la fecha de pago. "
            "En la nota, escribe el nombre de tu negocio tal como aparece en la solicitud "
            "y las medidas que quieres (frente × fondo)."
        ),
    ),
    (
        "Conserva o cambia tu lugar del año pasado",
        (
            "Para tener prioridad, paga el total a más tardar el 31 de diciembre de 2026. "
            "En otro correo te preguntaremos si quieres quedarte o cambiarte. Si amplías "
            "tu puesto o cambias su orientación, quizá no podamos ofrecerte el mismo lugar "
            "del año pasado."
        ),
    ),
    (
        "Elige un nuevo lugar",
        (
            "Si necesitas otro lugar, te enviaremos un enlace privado por correo para "
            "elegir entre los lugares disponibles donde quepa tu puesto. Lo recibirás una "
            "vez que hayas pagado el total y confirmemos los lugares de quienes regresan."
        ),
    ),
    (
        "Sigue la guía de selección",
        (
            "En el mismo correo que contiene tu enlace privado, te enviaremos una guía "
            "paso a paso para elegir y confirmar tu lugar."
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


def sample_map(pdf: Canvas) -> None:
    pdf.saveState()
    clip = pdf.beginPath()
    clip.roundRect(430, 567, 128, 55, 6)
    pdf.clipPath(clip, stroke=0)
    # Use the clear strip above the original markers as the map background.
    pdf.drawImage(str(Path(__file__).with_name("map-example.jpg")), 315, 414, 525, 210)
    pdf.setFont(BOLD, 18)
    for number, x, y in ((51, 439, 581), (52, 478, 578), (53, 517, 575)):
        pdf.setFillGray(1)
        pdf.setFillAlpha(0.45 if number == 53 else 1)
        pdf.setStrokeColorRGB(0.8, 0.12, 0.08)
        pdf.setLineWidth(3.5)
        pdf.roundRect(x, y, 32, 32, 5, fill=1, stroke=int(number == 52))
        pdf.setFillGray(0.09)
        pdf.drawCentredString(x + 16, y + 9.5, str(number))
    pdf.restoreState()


def handout(pdf: Canvas, spanish: bool) -> None:
    page_header(pdf, spanish, "GUÍA PARA VENDEDORES" if spanish else "VENDOR GUIDE")
    label = "Mapa de vendedores" if spanish else "Vendor Map"
    url = VENDOR_MAP + ("?lang=es" if spanish else "")
    y = 615
    for step, (heading, body) in enumerate(SPANISH if spanish else ENGLISH, 1):
        pdf.setFont(BOLD, 11)
        title = f"{step}.  {heading.upper()}"
        pdf.drawString(54, y, title)
        if step == 1:
            x = 54 + pdf.stringWidth(title, BOLD, 11) + 14
            end = x + pdf.stringWidth(label, BOLD, 10.5)
            pdf.setFont(BOLD, 10.5)
            pdf.drawString(x, y, label)
            pdf.linkURL(url, (x, y - 4, end, y + 11))
            pdf.line(x, y - 2, end, y - 2)
        y -= 17
        pdf.setFont(REGULAR, 10.5)
        width = 355 if step == 1 else 504
        if ZELLE_EMAIL in body:
            width -= pdf.stringWidth(ZELLE_EMAIL, BOLD, 10.5) - pdf.stringWidth(
                ZELLE_EMAIL, REGULAR, 10.5
            )
        for line in simpleSplit(body, REGULAR, 10.5, width):
            before, email, after = line.partition(ZELLE_EMAIL)
            pdf.drawString(54, y, before)
            if email:
                x = 54 + pdf.stringWidth(before, REGULAR, 10.5)
                pdf.setFont(BOLD, 10.5)
                pdf.drawString(x, y, email)
                pdf.setFont(REGULAR, 10.5)
                pdf.drawString(x + pdf.stringWidth(email, BOLD, 10.5), y, after)
            y -= 14
        if step == 1:
            sample_map(pdf)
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
    page_footer(pdf, spanish, center_link=(label, url))


def page_footer(
    pdf: Canvas, spanish: bool, *, center_link: tuple[str, str] | None = None
) -> None:
    pdf.setStrokeGray(0.75)
    pdf.setLineWidth(0.6)
    pdf.line(54, 53, 558, 53)
    pdf.setStrokeGray(0)
    pdf.setFont(BOLD, 10.5)
    y = 33
    links = [
        (54, "Solicitud de 2027" if spanish else "2027 Application", APPLICATION),
        (558 - pdf.stringWidth(CONTACT, BOLD, 10.5), CONTACT, f"mailto:{CONTACT}"),
    ]
    if center_link:
        label, url = center_link
        x = (letter[0] - pdf.stringWidth(label, BOLD, 10.5)) / 2
        links.insert(1, (x, label, url))
    for x, text, link in links:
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

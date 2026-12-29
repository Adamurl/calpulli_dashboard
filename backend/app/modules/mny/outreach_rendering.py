import re
from dataclasses import dataclass, field
from html import escape
from html.parser import HTMLParser

from pydantic import AnyHttpUrl
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.email_address import valid_recipient
from app.modules.mny.models import VendorApplication
from app.modules.mny.spot_inventory import Spot, VendorSpot

SUPPORTED_FIELDS = (
    "contact_name",
    "vendor_name",
    "recipient_email",
    "money_owed",
    "spot_assignment",
)
TOKEN = re.compile(r"\{([a-z_]+)\}")
TAGS = {"strong", "em", "u", "br", "div", "p", "ul", "ol", "li", "blockquote"}


@dataclass
class _Element:
    tag: str
    children: list["_Element | str"] = field(default_factory=list)
    href: str | None = None


@dataclass(frozen=True)
class RenderedTemplate:
    subject: str
    body_html: str
    body_text: str


def _tokens(text: str) -> set[str]:
    found = set(TOKEN.findall(text))
    if found.difference(SUPPORTED_FIELDS) or any(c in TOKEN.sub("", text) for c in "{}"):
        raise ValueError("Use supported complete variables within a single formatting node")
    return found


def _link_url(attrs: list[tuple[str, str | None]]) -> str:
    if len(attrs) != 1 or attrs[0][0] != "href" or not (href := attrs[0][1]):
        raise ValueError("A link requires exactly one href attribute")
    authority = re.match(r"https?://([^/?#]+)", href, re.IGNORECASE)
    if (
        not authority
        or any(char in authority[1] for char in "@<>\"'")
        or not href.isprintable()
        or any(char.isspace() or char in "\\{}" for char in href)
    ):
        raise ValueError("Use an absolute HTTP or HTTPS link without credentials or fields")
    try:
        AnyHttpUrl(href)
    except ValueError:
        raise ValueError("Invalid HTTP or HTTPS link") from None
    return href


class _EditorMarkup(HTMLParser):
    def __init__(self, *, variables: bool = True) -> None:
        super().__init__(convert_charrefs=True)
        self.root = _Element("")
        self.stack = [self.root]
        self.variables = variables

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        tag = {"b": "strong", "i": "em"}.get(tag, tag)
        href = None
        if tag == "a":
            if any(parent.href for parent in self.stack):
                raise ValueError("Links cannot be nested")
            href = _link_url(attrs)
        elif tag not in TAGS or attrs:
            raise ValueError("Only editor formatting without attributes is supported")
        if len(self.stack) >= 32:
            raise ValueError("Editor formatting is nested too deeply")
        element = _Element(tag, href=href)
        self.stack[-1].children.append(element)
        if tag != "br":
            self.stack.append(element)

    def handle_startendtag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag != "br":
            raise ValueError("Editor formatting must have matching closing tags")
        self.handle_starttag(tag, attrs)

    def handle_endtag(self, tag: str) -> None:
        tag = {"b": "strong", "i": "em"}.get(tag, tag)
        if len(self.stack) == 1 or self.stack[-1].tag != tag:
            raise ValueError("Editor formatting must have matching closing tags")
        element = self.stack.pop()
        if element.href and not any(_plain(child, {}).strip() for child in element.children):
            raise ValueError("A link requires visible text")

    def handle_data(self, data: str) -> None:
        if self.variables:
            _tokens(data)
        if any(
            field in data
            for field in (
                "{selection_link}",
                "{verification_code}",
                "{guide_link}",
                "{map_link}",
                "{application_link}",
            )
        ) and any(parent.href for parent in self.stack):
            raise ValueError("Keep generated links and verification codes outside links")
        self.stack[-1].children.append(data)

    def handle_comment(self, data: str) -> None:
        raise ValueError("Comments are not supported in editor formatting")

    def handle_decl(self, decl: str) -> None:
        raise ValueError("Declarations are not supported in editor formatting")

    def handle_pi(self, data: str) -> None:
        raise ValueError("Processing instructions are not supported in editor formatting")

    def unknown_decl(self, data: str) -> None:
        raise ValueError("Declarations are not supported in editor formatting")


def _parse(body_html: str, *, variables: bool = True) -> _Element:
    if not body_html or len(body_html) > 60000 or "\x00" in body_html:
        raise ValueError("Message body must contain at most 60000 characters")
    parser = _EditorMarkup(variables=variables)
    parser.feed(body_html)
    parser.close()
    if len(parser.stack) != 1:
        raise ValueError("Editor formatting must have matching closing tags")
    return parser.root


def _html(node: _Element | str, values: dict[str, str] | None = None) -> str:
    if isinstance(node, str):
        return escape(TOKEN.sub(lambda token: values[token[1]], node) if values else node)
    children = "".join(_html(child, values) for child in node.children)
    if node.href:
        return f'<a href="{escape(node.href)}">{children}</a>'
    if not node.tag:
        return children
    return "<br>" if node.tag == "br" else f"<{node.tag}>{children}</{node.tag}>"


def _plain(node: _Element | str, values: dict[str, str], indent: int = 0) -> str:
    if isinstance(node, str):
        return TOKEN.sub(lambda token: values.get(token[1], token[0]), node)
    if node.tag == "br":
        return "\n"
    if node.tag in {"ul", "ol"}:
        lines = []
        count = 0
        for child in node.children:
            if isinstance(child, _Element) and child.tag == "li":
                count += 1
                prefix = f"{count}. " if node.tag == "ol" else "- "
                text = "".join(_plain(part, values, indent + 1) for part in child.children)
                lines.append("  " * indent + prefix + text.strip() + "\n")
            else:
                lines.append(_plain(child, values, indent))
        return "\n" + "".join(lines)
    text = "".join(_plain(child, values, indent) for child in node.children)
    if node.href:
        return text if text.strip() == node.href else f"{text} ({node.href})"
    if node.tag == "blockquote":
        return "\n" + "\n".join("  " + line for line in text.strip().splitlines()) + "\n"
    return text + "\n" if node.tag in {"p", "div", "li"} else text


def validate_template(subject: str, body_html: str) -> str:
    if not subject.strip() or len(subject) > 500 or any(c in subject for c in "\r\n\x00"):
        raise ValueError("Subject must be a nonblank single line of at most 500 characters")
    _tokens(subject)
    root = _parse(body_html)
    if not _plain(root, {}).strip():
        raise ValueError("Message body is required")
    return _html(root)


def plain_text(body_html: str) -> str:
    """Convert already rendered markup without interpreting literal vendor text as tokens."""
    return re.sub(r"\n{3,}", "\n\n", _plain(_parse(body_html, variables=False), {})).strip()


def canonical_markup(body_html: str) -> str:
    return _html(_parse(body_html, variables=False))


def _money_owed(vendor: VendorApplication) -> str | None:
    staff = vendor.responses.get("staff_details")
    if not isinstance(staff, dict):
        return None
    amounts = [
        staff.get(name)
        for name in ("payment_subtotal_cents", "payment_discount_cents", "payment_paid_cents")
    ]
    if any(type(value) is not int or value < 0 or value > 2147483647 for value in amounts):
        return None
    subtotal, discount, paid = amounts
    owed = max(0, subtotal - discount - paid)
    return f"${owed // 100:,}.{owed % 100:02d}"


def _spot_assignment(vendor: VendorApplication, session: Session | None) -> str | None:
    if session is None:
        return None
    labels = list(
        session.scalars(
            select(Spot.label)
            .join(
                VendorSpot,
                (VendorSpot.event_year == Spot.event_year) & (VendorSpot.spot_id == Spot.id),
            )
            .where(VendorSpot.event_year == vendor.event_year, VendorSpot.vendor_id == vendor.id)
            .order_by(Spot.label, Spot.id)
        )
    )
    if not labels or any(not label or not label.strip() for label in labels):
        return None
    return ", ".join(labels)


def render_template(
    subject: str,
    body_html: str,
    vendor: VendorApplication,
    session: Session | None = None,
    *,
    event_year: int | None = None,
) -> RenderedTemplate:
    canonical = validate_template(subject, body_html)
    available = {
        "contact_name": vendor.contact_name,
        "vendor_name": vendor.business_name,
        "recipient_email": vendor.email.strip() if vendor.email else None,
        "money_owed": _money_owed(vendor) if vendor.event_year == event_year else None,
        "spot_assignment": None,
    }
    referenced = _tokens(subject)
    root = _parse(canonical)

    def collect(node: _Element | str) -> None:
        if isinstance(node, str):
            referenced.update(_tokens(node))
        else:
            for child in node.children:
                collect(child)

    collect(root)
    if "spot_assignment" in referenced and vendor.event_year == event_year:
        available["spot_assignment"] = _spot_assignment(vendor, session)
    if any(not available[name] or not available[name].strip() for name in referenced):
        raise ValueError("A selected vendor has unavailable values required by this template")
    if "recipient_email" in referenced and not valid_recipient(available["recipient_email"]):
        raise ValueError("A selected vendor has no valid recipient address")
    values = {name: value for name, value in available.items() if value is not None}
    rendered_subject = TOKEN.sub(lambda token: values[token[1]], subject)
    if len(rendered_subject) > 500 or any(c in rendered_subject for c in "\r\n\x00"):
        raise ValueError("Rendered subject must be a single line of at most 500 characters")
    rendered_html = _html(root, values)
    text = re.sub(r"\n{3,}", "\n\n", _plain(root, values)).strip()
    if len(rendered_html) > 60000 or len(text) > 30000:
        raise ValueError("Rendered message exceeds the delivery size limit")
    return RenderedTemplate(rendered_subject, rendered_html, text)

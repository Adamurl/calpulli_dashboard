import re

VENDOR_CATEGORIES = {
    "FOOD": "Food",
    "ARTS_CRAFTS": "Arts & Crafts",
    "DANZANTE": "Danzante",
    "NON_PROFIT": "Non-Profit",
    "SCHOOL": "School",
    "CORP": "Corporation",
    "TRIBAL": "Tribal",
    "GOVT": "Government",
}


def category_key(value: str) -> str:
    return re.sub(r"[^a-z0-9]", "", value.casefold())


CATEGORY_ALIASES = {
    category_key(alias): code
    for code, label in VENDOR_CATEGORIES.items()
    for alias in (code, label)
} | {
    "ac": "ARTS_CRAFTS",
    "artsandcrafts": "ARTS_CRAFTS",
    "craft": "ARTS_CRAFTS",
    "danzantes": "DANZANTE",
}


def validate_category(value: str | None) -> str | None:
    if value is None or not value.strip():
        return None
    code = CATEGORY_ALIASES.get(category_key(value))
    if code is None:
        raise ValueError("Choose a supported vendor category")
    return code


def imported_category(value: str | None) -> tuple[str | None, bool]:
    key = category_key(value or "")
    if key in {"foodhold", "hold"}:
        return ("FOOD" if key == "foodhold" else None), True
    return CATEGORY_ALIASES.get(key), False

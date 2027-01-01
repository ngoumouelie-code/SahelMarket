"""Unit normalization, standard Cameroonian retail units, and decimal-quantity rules."""

from decimal import Decimal
import unicodedata

# Canonical unit definitions: (canonical_label, allow_decimal_quantity, aliases)
_UNIT_SPECS: list[tuple[str, bool, tuple[str, ...]]] = [
    # Discrete units (strictly whole numbers)
    ("unité", False, ("unite", "unites", "unité", "unités", "u")),
    ("pièce", False, ("piece", "pieces", "pièce", "pièces", "pcs", "pc")),
    ("sac", False, ("sac", "sacs")),
    ("carton", False, ("carton", "cartons", "ctn")),
    ("paquet", False, ("paquet", "paquets", "pkt")),
    ("bouteille", False, ("bouteille", "bouteilles", "btl")),
    ("bidon", False, ("bidon", "bidons")),
    ("casier", False, ("casier", "casiers")),
    ("boîte", False, ("boite", "boites", "boîte", "boîtes")),
    ("sachet", False, ("sachet", "sachets")),
    ("lot", False, ("lot", "lots")),
    ("tas", False, ("tas",)),
    ("bol", False, ("bol", "bols")),
    ("seau", False, ("seau", "seaux")),
    ("pot", False, ("pot", "pots")),
    ("paire", False, ("paire", "paires")),
    ("rouleau", False, ("rouleau", "rouleaux")),
    ("tête", False, ("tete", "tetes", "tête", "têtes")),
    # Weight & volume units (decimals allowed up to 3 places)
    ("kg", True, ("kg", "kilo", "kilos", "kilogramme", "kilogrammes")),
    ("g", True, ("g", "gr", "gramme", "grammes")),
    ("tonne", True, ("t", "tonne", "tonnes")),
    ("litre", True, ("l", "lt", "litre", "litres")),
    ("cl", True, ("cl", "centilitre", "centilitres")),
    ("ml", True, ("ml", "millilitre", "millilitres")),
]


def _fold(text: str) -> str:
    decomposed = unicodedata.normalize("NFKD", text.strip().casefold())
    return "".join(ch for ch in decomposed if not unicodedata.combining(ch))


_ALIAS_MAP: dict[str, tuple[str, bool]] = {}
for canonical, allow_dec, aliases in _UNIT_SPECS:
    _ALIAS_MAP[_fold(canonical)] = (canonical, allow_dec)
    for alias in aliases:
        _ALIAS_MAP[_fold(alias)] = (canonical, allow_dec)


STANDARD_UNITS: list[dict[str, str | bool]] = [
    {"unit": canonical, "allow_decimal_quantity": allow_dec}
    for canonical, allow_dec, _ in _UNIT_SPECS
]

ALL_UNIT_ALIASES: set[str] = set(_ALIAS_MAP.keys())


def normalize_unit(raw_unit: str | None) -> str:
    """Normalize a unit label to its canonical spelling when recognized."""
    if not raw_unit or not raw_unit.strip():
        return "unité"
    cleaned = raw_unit.strip()
    folded = _fold(cleaned)
    if folded in _ALIAS_MAP:
        return _ALIAS_MAP[folded][0]
    return cleaned


def is_decimal_unit(raw_unit: str | None) -> bool:
    """Return True when the unit represents a weight or volume allowing decimal quantities."""
    if not raw_unit:
        return False
    folded = _fold(raw_unit)
    entry = _ALIAS_MAP.get(folded)
    return entry[1] if entry else False


def resolve_unit_and_precision(
    raw_unit: str | None,
    explicit_allow_decimal: bool | None = None,
) -> tuple[str, bool]:
    canonical = normalize_unit(raw_unit)
    if explicit_allow_decimal is not None:
        return canonical, explicit_allow_decimal
    return canonical, is_decimal_unit(canonical)


def validate_quantity_for_unit(
    quantity: Decimal | int | float,
    unit: str,
    allow_decimal: bool,
    *,
    field_label: str = "La quantité",
) -> Decimal:
    """Validate quantity precision against product unit rules.

    Discrete units must be whole numbers; weight/volume units allow up to 3 decimal places.
    """
    value = quantity if isinstance(quantity, Decimal) else Decimal(str(quantity))
    if not value.is_finite():
        raise ValueError(f"{field_label} doit être un nombre valide.")
    if not allow_decimal:
        if value != value.to_integral_value():
            raise ValueError(
                f"{field_label} pour l'unité « {unit} » doit être un nombre entier (pas de virgule)."
            )
        return value.to_integral_value()

    quantized = value.normalize()
    exponent = quantized.as_tuple().exponent
    if isinstance(exponent, int) and exponent < -3:
        raise ValueError(f"{field_label} pour l'unité « {unit} » accepte au maximum 3 décimales.")
    return value.quantize(Decimal("0.001")).normalize()


def format_quantity(value: Decimal | int | float) -> str:
    dec = value if isinstance(value, Decimal) else Decimal(str(value))
    if dec == dec.to_integral_value():
        return str(int(dec))
    return format(dec.quantize(Decimal("0.001")).normalize(), "f")

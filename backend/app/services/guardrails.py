"""Pure-Python deterministic guardrails for math verification and duplicate detection."""

import re
from datetime import date, datetime, timezone
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from difflib import SequenceMatcher
from typing import Any, Iterable, List, Optional, Tuple

from sqlalchemy.orm import Session

from app.config import Settings
from app.models import Invoice, TrustedHistory
from app.schemas import DuplicateMatch, GuardrailResults, MathCheckResult

TWO_PLACES = Decimal("0.01")

# Common corporate suffixes stripped during fuzzy vendor comparison
_LEGAL_SUFFIX_RE = re.compile(
    r"\b(pty|ltd|limited|inc|incorporated|llc|llp|corp|corporation|co|company|plc|group)\b\.?",
    re.IGNORECASE,
)
_NON_ALNUM_RE = re.compile(r"[^a-z0-9]+")


def to_decimal(value: Any) -> Optional[Decimal]:
    """Safely convert numeric/string input to quantized Decimal(0.01)."""
    if value is None or value == "":
        return None
    try:
        return Decimal(str(value)).quantize(TWO_PLACES, rounding=ROUND_HALF_UP)
    except (InvalidOperation, ValueError, TypeError):
        return None


def normalize_text(value: Optional[str]) -> str:
    """Strict lowercase alphanumeric normalization for exact matching."""
    if not value:
        return ""
    return _NON_ALNUM_RE.sub(" ", value.lower()).strip()


def normalize_invoice_number(value: Optional[str]) -> str:
    """Remove punctuation/spaces and lowercase for exact invoice number comparison."""
    if not value:
        return ""
    return re.sub(r"[^a-z0-9]", "", value.lower())


def normalize_vendor_for_fuzzy(value: Optional[str]) -> str:
    """Normalize vendor name and remove common legal suffixes for fuzzy matching."""
    if not value:
        return ""
    cleaned = _LEGAL_SUFFIX_RE.sub(" ", value.lower())
    return _NON_ALNUM_RE.sub(" ", cleaned).strip()


def vendor_similarity(a: Optional[str], b: Optional[str]) -> float:
    """Compute similarity score [0.0, 1.0] combining SequenceMatcher and token Jaccard."""
    na = normalize_vendor_for_fuzzy(a)
    nb = normalize_vendor_for_fuzzy(b)
    if not na or not nb:
        return 0.0
    if na == nb:
        return 1.0

    seq_ratio = SequenceMatcher(None, na, nb).ratio()

    tokens_a = set(na.split())
    tokens_b = set(nb.split())
    jaccard = (
        len(tokens_a & tokens_b) / len(tokens_a | tokens_b)
        if tokens_a and tokens_b
        else 0.0
    )

    return round(max(seq_ratio, 0.55 * seq_ratio + 0.45 * jaccard), 4)


def parse_iso_date(value: Optional[str]) -> Optional[date]:
    """Parse YYYY-MM-DD (or common slash formats) into a Python date."""
    if not value:
        return None
    raw = str(value).strip()
    for fmt in ("%Y-%m-%d", "%Y/%m/%d", "%d/%m/%Y", "%d-%m-%Y"):
        try:
            return datetime.strptime(raw[:10], fmt).date()
        except ValueError:
            continue
    return None


def run_math_checks(
    line_items: Iterable[dict[str, Any]],
    subtotal: Any,
    tax_amount: Any,
    total_amount: Any,
    tolerance_float: float = 0.01,
) -> MathCheckResult:
    """
    Verify:
      1) sum(line_totals) == subtotal (tolerance: 0.01)
      2) subtotal + tax_amount == total_amount (tolerance: 0.01)
    Also emits advisory warnings if an individual line item's qty * unit_price != line_total.
    """
    tol = Decimal(str(tolerance_float))
    items = list(line_items or [])

    line_sum = Decimal("0.00")
    line_item_warnings: List[str] = []

    for idx, item in enumerate(items, start=1):
        qty = to_decimal(item.get("qty"))
        unit_price = to_decimal(item.get("unit_price"))
        line_total = to_decimal(item.get("line_total"))

        if line_total is not None:
            line_sum += line_total
        else:
            line_item_warnings.append(f"Line {idx}: missing line_total.")

        if qty is not None and unit_price is not None and line_total is not None:
            expected_line = (qty * unit_price).quantize(TWO_PLACES, rounding=ROUND_HALF_UP)
            if abs(expected_line - line_total) > tol:
                line_item_warnings.append(
                    f"Line {idx} ({item.get('description', 'item')[:40]}): "
                    f"qty({qty}) × unit_price({unit_price}) = {expected_line}, printed line_total = {line_total}."
                )

    sub_dec = to_decimal(subtotal)
    tax_dec = to_decimal(tax_amount) if tax_amount is not None else Decimal("0.00")
    tot_dec = to_decimal(total_amount)

    # Check 1: sum(line_totals) == subtotal
    if sub_dec is None:
        line_sum_ok = False
        sub_diff: Optional[float] = None
    elif not items:
        # No itemized lines extracted — treat as unable to verify unless subtotal == total
        line_sum_ok = False
        sub_diff = float(sub_dec)
        line_item_warnings.append("No line items extracted to verify against subtotal.")
    else:
        diff_sub = (line_sum - sub_dec).quantize(TWO_PLACES, rounding=ROUND_HALF_UP)
        sub_diff = float(diff_sub)
        line_sum_ok = abs(diff_sub) <= tol

    # Check 2: subtotal + tax_amount == total_amount
    if sub_dec is None or tot_dec is None:
        total_ok = False
        computed_total: Optional[float] = None
        tot_diff: Optional[float] = None
    else:
        comp = (sub_dec + tax_dec).quantize(TWO_PLACES, rounding=ROUND_HALF_UP)
        computed_total = float(comp)
        diff_tot = (comp - tot_dec).quantize(TWO_PLACES, rounding=ROUND_HALF_UP)
        tot_diff = float(diff_tot)
        total_ok = abs(diff_tot) <= tol

    passed = line_sum_ok and total_ok

    return MathCheckResult(
        line_items_sum=float(line_sum.quantize(TWO_PLACES, rounding=ROUND_HALF_UP)),
        subtotal=float(sub_dec) if sub_dec is not None else None,
        subtotal_diff=sub_diff,
        line_sum_matches_subtotal=line_sum_ok,
        tax_amount=float(tax_dec) if tax_amount is not None else None,
        computed_total=computed_total,
        total_amount=float(tot_dec) if tot_dec is not None else None,
        total_diff=tot_diff,
        subtotal_plus_tax_matches_total=total_ok,
        line_item_warnings=line_item_warnings,
        passed=passed,
        tolerance=tolerance_float,
    )


def _check_candidate(
    *,
    source: str,
    record_id: str,
    cand_vendor: str,
    cand_vendor_norm: str,
    cand_inv_num: Optional[str],
    cand_inv_num_norm: str,
    cand_date_str: Optional[str],
    cand_total: Optional[Decimal],
    cur_vendor: str,
    cur_vendor_norm: str,
    cur_inv_num_norm: str,
    cur_date: Optional[date],
    cur_total: Optional[Decimal],
    tol: Decimal,
    fuzzy_threshold: float,
    date_window_days: int,
) -> Tuple[Optional[DuplicateMatch], Optional[DuplicateMatch]]:
    """Return (exact_match, fuzzy_match) for a single historical or active record."""
    # Exact match: normalized (vendor_name, invoice_number)
    if (
        cur_vendor_norm
        and cur_inv_num_norm
        and cand_vendor_norm == cur_vendor_norm
        and cand_inv_num_norm == cur_inv_num_norm
    ):
        exact = DuplicateMatch(
            source=source,  # type: ignore[arg-type]
            match_type="EXACT",
            record_id=record_id,
            vendor_name=cand_vendor,
            invoice_number=cand_inv_num,
            invoice_date=cand_date_str,
            total_amount=float(cand_total) if cand_total is not None else None,
            similarity_score=1.0,
            days_apart=None,
            detail=(
                f"Exact match on vendor '{cand_vendor}' and invoice #{cand_inv_num} "
                f"in {source}."
            ),
        )
        return exact, None

    # Fuzzy match: same total_amount (within tolerance) + similar vendor_name + within ±14 days
    if cur_total is not None and cand_total is not None and abs(cur_total - cand_total) <= tol:
        cand_date = parse_iso_date(cand_date_str)
        if cur_date is not None and cand_date is not None:
            days_apart = abs((cur_date - cand_date).days)
            if days_apart <= date_window_days:
                sim = vendor_similarity(cur_vendor, cand_vendor)
                if sim >= fuzzy_threshold:
                    fuzzy = DuplicateMatch(
                        source=source,  # type: ignore[arg-type]
                        match_type="FUZZY",
                        record_id=record_id,
                        vendor_name=cand_vendor,
                        invoice_number=cand_inv_num,
                        invoice_date=cand_date_str,
                        total_amount=float(cand_total),
                        similarity_score=sim,
                        days_apart=days_apart,
                        detail=(
                            f"Fuzzy duplicate in {source}: matching amount {cand_total:.2f}, "
                            f"vendor similarity {sim:.0%} ('{cand_vendor}'), "
                            f"{days_apart} day(s) apart (invoice #{cand_inv_num or 'N/A'})."
                        ),
                    )
                    return None, fuzzy

    return None, None


def run_duplicate_checks(
    db: Session,
    *,
    exclude_invoice_id: Optional[str],
    vendor_name: Optional[str],
    invoice_number: Optional[str],
    invoice_date: Optional[str],
    total_amount: Any,
    settings: Settings,
) -> Tuple[List[DuplicateMatch], List[DuplicateMatch]]:
    """Query both trusted_history and invoices for exact and fuzzy duplicate matches."""
    cur_vendor = (vendor_name or "").strip()
    cur_vendor_norm = normalize_text(vendor_name)
    cur_inv_num_norm = normalize_invoice_number(invoice_number)
    cur_date = parse_iso_date(invoice_date)
    cur_total = to_decimal(total_amount)
    tol = Decimal(str(settings.math_tolerance))

    exact_matches: List[DuplicateMatch] = []
    fuzzy_matches: List[DuplicateMatch] = []

    # 1. Check trusted_history ledger
    history_rows = db.query(TrustedHistory).all()
    for row in history_rows:
        exact, fuzzy = _check_candidate(
            source="trusted_history",
            record_id=row.id,
            cand_vendor=row.vendor_name,
            cand_vendor_norm=row.vendor_name_normalized,
            cand_inv_num=row.invoice_number,
            cand_inv_num_norm=row.invoice_number_normalized,
            cand_date_str=row.invoice_date,
            cand_total=to_decimal(row.total_amount),
            cur_vendor=cur_vendor,
            cur_vendor_norm=cur_vendor_norm,
            cur_inv_num_norm=cur_inv_num_norm,
            cur_date=cur_date,
            cur_total=cur_total,
            tol=tol,
            fuzzy_threshold=settings.fuzzy_vendor_threshold,
            date_window_days=settings.fuzzy_date_window_days,
        )
        if exact:
            exact_matches.append(exact)
        elif fuzzy:
            fuzzy_matches.append(fuzzy)

    # 2. Check active/processed invoices (excluding rejected & self)
    invoice_query = db.query(Invoice).filter(Invoice.status != "REJECTED")
    if exclude_invoice_id:
        invoice_query = invoice_query.filter(Invoice.id != exclude_invoice_id)

    for inv in invoice_query.all():
        # Avoid double-reporting an invoice that already created an exact trusted_history row
        if any(m.source == "trusted_history" and m.match_type == "EXACT" for m in exact_matches):
            # Still allow showing active-session invoice duplicates unless same source_invoice_id
            pass
        exact, fuzzy = _check_candidate(
            source="invoices",
            record_id=inv.id,
            cand_vendor=inv.vendor_name or "",
            cand_vendor_norm=inv.vendor_name_normalized or "",
            cand_inv_num=inv.invoice_number,
            cand_inv_num_norm=inv.invoice_number_normalized or "",
            cand_date_str=inv.invoice_date,
            cand_total=to_decimal(inv.total_amount),
            cur_vendor=cur_vendor,
            cur_vendor_norm=cur_vendor_norm,
            cur_inv_num_norm=cur_inv_num_norm,
            cur_date=cur_date,
            cur_total=cur_total,
            tol=tol,
            fuzzy_threshold=settings.fuzzy_vendor_threshold,
            date_window_days=settings.fuzzy_date_window_days,
        )
        if exact:
            exact_matches.append(exact)
        elif fuzzy:
            fuzzy_matches.append(fuzzy)

    return exact_matches, fuzzy_matches


def evaluate_guardrails(
    db: Session,
    *,
    exclude_invoice_id: Optional[str],
    vendor_name: Optional[str],
    invoice_number: Optional[str],
    invoice_date: Optional[str],
    line_items: Iterable[dict[str, Any]],
    subtotal: Any,
    tax_amount: Any,
    total_amount: Any,
    low_confidence_count: int,
    settings: Settings,
) -> GuardrailResults:
    """Run all deterministic math and duplicate guardrails and compute aggregate risk."""
    math_result = run_math_checks(
        line_items=line_items,
        subtotal=subtotal,
        tax_amount=tax_amount,
        total_amount=total_amount,
        tolerance_float=settings.math_tolerance,
    )

    exact_dups, fuzzy_dups = run_duplicate_checks(
        db,
        exclude_invoice_id=exclude_invoice_id,
        vendor_name=vendor_name,
        invoice_number=invoice_number,
        invoice_date=invoice_date,
        total_amount=total_amount,
        settings=settings,
    )

    risk_flags: List[str] = []
    if not math_result.line_sum_matches_subtotal:
        risk_flags.append(
            f"MATH_SUBTOTAL_MISMATCH: sum(line_items)={math_result.line_items_sum:.2f} "
            f"vs subtotal={math_result.subtotal if math_result.subtotal is not None else 'MISSING'}."
        )
    if not math_result.subtotal_plus_tax_matches_total:
        risk_flags.append(
            f"MATH_TOTAL_MISMATCH: subtotal+tax={math_result.computed_total if math_result.computed_total is not None else 'MISSING'} "
            f"vs total_amount={math_result.total_amount if math_result.total_amount is not None else 'MISSING'}."
        )
    for m in exact_dups:
        risk_flags.append(f"EXACT_DUPLICATE: {m.detail}")
    for m in fuzzy_dups:
        risk_flags.append(f"FUZZY_DUPLICATE: {m.detail}")

    duplicate_passed = len(exact_dups) == 0 and len(fuzzy_dups) == 0
    requires_override = (not math_result.passed) or (not duplicate_passed)

    if requires_override:
        risk_level = "HIGH"
    elif low_confidence_count > 0 or math_result.line_item_warnings:
        risk_level = "MEDIUM"
    else:
        risk_level = "LOW"

    return GuardrailResults(
        math_check=math_result,
        exact_duplicates=exact_dups,
        fuzzy_duplicates=fuzzy_dups,
        risk_flags=risk_flags,
        risk_level=risk_level,  # type: ignore[arg-type]
        requires_override=requires_override,
        math_check_passed=math_result.passed,
        duplicate_check_passed=duplicate_passed,
        checked_at=datetime.now(timezone.utc).isoformat(),
    )

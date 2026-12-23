"""Generate realistic, clean PDF 1.4 sample invoices with zero external dependencies."""

from pathlib import Path

OUT_DIR = Path(r"c:\Users\Manish\OneDrive\Desktop\smartdocs,ai-2\sample_test_data")
OUT_DIR.mkdir(parents=True, exist_ok=True)


def pdf_escape(text: str) -> str:
    return text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def build_invoice_pdf(
    *,
    filename: str,
    vendor_name: str,
    vendor_address: str,
    abn: str,
    invoice_number: str,
    invoice_date: str,
    due_date: str,
    bill_to: str,
    line_items: list[tuple[str, str, str, str]],  # (desc, qty, unit_price, line_total)
    subtotal: str,
    tax_label: str,
    tax_amount: str,
    total_amount: str,
    bank_bsb: str,
    bank_account: str,
    notes: str = "",
):
    commands: list[str] = []

    def rect_fill(x, y, w, h, r, g, b):
        commands.append(f"{r:.3f} {g:.3f} {b:.3f} rg {x} {y} {w} {h} re f")

    def rect_stroke(x, y, w, h, r, g, b, lw=0.6):
        commands.append(f"{lw} w {r:.3f} {g:.3f} {b:.3f} RG {x} {y} {w} {h} re S")

    def line(x1, y1, x2, y2, r=0.80, g=0.84, b=0.88, lw=0.6):
        commands.append(f"{lw} w {r:.3f} {g:.3f} {b:.3f} RG {x1} {y1} m {x2} {y2} l S")

    def text(x, y, s, size=10, bold=False, r=0.10, g=0.14, b=0.20):
        font = "/F2" if bold else "/F1"
        commands.append(
            f"{r:.3f} {g:.3f} {b:.3f} rg BT {font} {size} Tf {x} {y} Td ({pdf_escape(s)}) Tj ET"
        )

    # Top navy header banner (A4: 595 x 842 pt)
    rect_fill(0, 742, 595, 100, 0.063, 0.145, 0.247)
    text(40, 800, vendor_name, size=19, bold=True, r=1, g=1, b=1)
    text(40, 780, vendor_address, size=9, r=0.82, g=0.87, b=0.93)
    text(40, 765, f"ABN / Tax ID: {abn}", size=9, r=0.82, g=0.87, b=0.93)
    text(430, 796, "TAX INVOICE", size=18, bold=True, r=0.98, g=0.80, b=0.35)
    text(430, 774, f"Invoice #: {invoice_number}", size=10, bold=True, r=1, g=1, b=1)

    # Meta boxes
    rect_fill(40, 648, 250, 72, 0.96, 0.97, 0.98)
    rect_stroke(40, 648, 250, 72, 0.82, 0.86, 0.90)
    text(52, 703, "BILL TO", size=8, bold=True, r=0.35, g=0.42, b=0.50)
    text(52, 686, bill_to, size=10, bold=True)
    text(52, 670, "Accounts Payable Department", size=9, r=0.30, g=0.36, b=0.42)
    text(52, 657, "1 Civic Plaza, Metro City NSW 2000", size=9, r=0.30, g=0.36, b=0.42)

    rect_fill(315, 648, 240, 72, 0.96, 0.97, 0.98)
    rect_stroke(315, 648, 240, 72, 0.82, 0.86, 0.90)
    text(327, 703, "INVOICE DETAILS", size=8, bold=True, r=0.35, g=0.42, b=0.50)
    text(327, 685, "Invoice Number:", size=9, r=0.30, g=0.36, b=0.42)
    text(430, 685, invoice_number, size=9, bold=True)
    text(327, 670, "Invoice Date:", size=9, r=0.30, g=0.36, b=0.42)
    text(430, 670, invoice_date, size=9, bold=True)
    text(327, 655, "Due Date:", size=9, r=0.30, g=0.36, b=0.42)
    text(430, 655, due_date, size=9, bold=True)

    # Line items table header
    y_top = 615
    rect_fill(40, y_top - 22, 515, 24, 0.13, 0.27, 0.45)
    text(50, y_top - 14, "DESCRIPTION", size=9, bold=True, r=1, g=1, b=1)
    text(340, y_top - 14, "QTY", size=9, bold=True, r=1, g=1, b=1)
    text(395, y_top - 14, "UNIT PRICE", size=9, bold=True, r=1, g=1, b=1)
    text(480, y_top - 14, "LINE TOTAL", size=9, bold=True, r=1, g=1, b=1)

    y = y_top - 22
    for i, (desc, qty, unit, ltot) in enumerate(line_items):
        row_h = 28
        y -= row_h
        if i % 2 == 1:
            rect_fill(40, y, 515, row_h, 0.97, 0.98, 0.99)
        line(40, y, 555, y)
        text(50, y + 10, desc, size=9.5)
        text(344, y + 10, qty, size=9.5)
        text(397, y + 10, unit, size=9.5)
        text(482, y + 10, ltot, size=9.5, bold=True)

    rect_stroke(40, y, 515, (y_top + 2) - y, 0.80, 0.84, 0.88)

    # Totals panel
    ty = y - 24
    text(355, ty, "Subtotal:", size=10, r=0.25, g=0.31, b=0.38)
    text(478, ty, subtotal, size=10, bold=True)
    line(345, ty - 8, 555, ty - 8)

    ty -= 24
    text(355, ty, tax_label, size=10, r=0.25, g=0.31, b=0.38)
    text(478, ty, tax_amount, size=10, bold=True)

    ty -= 30
    rect_fill(345, ty - 8, 210, 28, 0.063, 0.145, 0.247)
    text(355, ty + 2, "TOTAL PAYABLE:", size=10.5, bold=True, r=1, g=1, b=1)
    text(474, ty + 2, total_amount, size=11, bold=True, r=0.98, g=0.80, b=0.35)

    # Bank Payment Details box
    by = ty - 90
    rect_fill(40, by, 285, 76, 0.96, 0.97, 0.98)
    rect_stroke(40, by, 285, 76, 0.82, 0.86, 0.90)
    text(52, by + 58, "ELECTRONIC FUNDS TRANSFER (EFT) DETAILS", size=8, bold=True, r=0.13, g=0.27, b=0.45)
    text(52, by + 40, f"Account Name: {vendor_name}", size=9)
    text(52, by + 25, f"BSB / Routing: {bank_bsb}", size=9, bold=True)
    text(52, by + 10, f"Account Number: {bank_account}", size=9, bold=True)

    if notes:
        text(40, by - 28, f"Notes: {notes}", size=9, r=0.35, g=0.40, b=0.46)

    text(40, 46, "All amounts are in AUD. Please quote the invoice number on remittance advice.", size=8, r=0.45, g=0.50, b=0.56)

    stream_bytes = "\n".join(commands).encode("latin-1")

    objects: list[bytes] = []
    objects.append(b"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n")
    objects.append(b"2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n")
    objects.append(
        b"3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] "
        b"/Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>\nendobj\n"
    )
    objects.append(b"4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n")
    objects.append(b"5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n")
    objects.append(
        f"6 0 obj\n<< /Length {len(stream_bytes)} >>\nstream\n".encode("ascii")
        + stream_bytes
        + b"\nendstream\nendobj\n"
    )

    out = bytearray(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
    offsets = [0]
    for obj in objects:
        offsets.append(len(out))
        out.extend(obj)

    xref_pos = len(out)
    out.extend(f"xref\n0 {len(offsets)}\n".encode("ascii"))
    out.extend(b"0000000000 65535 f \n")
    for off in offsets[1:]:
        out.extend(f"{off:010d} 00000 n \n".encode("ascii"))
    out.extend(
        f"trailer\n<< /Size {len(offsets)} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode("ascii")
    )

    dest = OUT_DIR / filename
    dest.write_bytes(bytes(out))
    print(f"Created {dest}")


# 1. Clean valid invoice (passes math & duplicate checks)
build_invoice_pdf(
    filename="01_clean_invoice.pdf",
    vendor_name="Coastal Electrical Group",
    vendor_address="44 Harbour Road, Wollongong NSW 2500",
    abn="12 345 678 901",
    invoice_number="CEG-2026-501",
    invoice_date="2026-12-10",
    due_date="2027-01-09",
    bill_to="City Council",
    line_items=[
        ("LED streetlight fixture replacement - North Ward", "2", "$150.00", "$300.00"),
        ("After-hours electrical callout fee", "1", "$100.00", "$100.00"),
    ],
    subtotal="$400.00",
    tax_label="GST (10%):",
    tax_amount="$40.00",
    total_amount="$440.00",
    bank_bsb="062-000",
    bank_account="12345678",
    notes="Work order #WO-7731 completed.",
)

# 2. Math mismatch invoice (line items sum = $450.00, printed subtotal = $480.00)
build_invoice_pdf(
    filename="02_math_mismatch_invoice.pdf",
    vendor_name="Northside Plumbing Services",
    vendor_address="19 Industrial Drive, Newcastle NSW 2300",
    abn="54 902 118 430",
    invoice_number="NPS-2026-884",
    invoice_date="2026-12-12",
    due_date="2027-01-11",
    bill_to="City Council",
    line_items=[
        ("Emergency stormwater pipe clearing (hours)", "3", "$120.00", "$360.00"),
        ("High-pressure jetting equipment hire", "1", "$90.00", "$90.00"),
    ],
    subtotal="$480.00",
    tax_label="GST (10%):",
    tax_amount="$48.00",
    total_amount="$528.00",
    bank_bsb="032-551",
    bank_account="88994411",
    notes="Depot maintenance ticket #DM-409.",
)

# 3. Fuzzy duplicate vs trusted_history_template.csv row 1
#    (Metro Civil Works Pty Ltd, INV-2026-0412, 2026-10-14, $18,450.00)
build_invoice_pdf(
    filename="03_fuzzy_duplicate_invoice.pdf",
    vendor_name="Metro Civil Works",
    vendor_address="88 Quarry Avenue, Parramatta NSW 2150",
    abn="77 401 882 119",
    invoice_number="INV-2026-0412-B",
    invoice_date="2026-10-20",
    due_date="2026-11-19",
    bill_to="City Council",
    line_items=[
        ("Asphalt resealing & kerb restoration - Stage 2", "1", "$16,772.73", "$16,772.73"),
    ],
    subtotal="$16,772.73",
    tax_label="GST (10%):",
    tax_amount="$1,677.27",
    total_amount="$18,450.00",
    bank_bsb="082-001",
    bank_account="55443322",
    notes="Roadworks contract #RC-2026-11.",
)

# 4. Exact duplicate vs trusted_history_template.csv row 2
#    (CivicFleet Maintenance Services, CF-88219, 2026-10-28, $4,290.50)
build_invoice_pdf(
    filename="04_exact_duplicate_of_history.pdf",
    vendor_name="CivicFleet Maintenance Services",
    vendor_address="5 Fleetway Crescent, Penrith NSW 2750",
    abn="61 210 993 008",
    invoice_number="CF-88219",
    invoice_date="2026-10-28",
    due_date="2026-11-27",
    bill_to="City Council",
    line_items=[
        ("Scheduled hydraulic service - Refuse Truck #14", "1", "$3,900.45", "$3,900.45"),
    ],
    subtotal="$3,900.45",
    tax_label="GST (10%):",
    tax_amount="$390.05",
    total_amount="$4,290.50",
    bank_bsb="063-112",
    bank_account="77112233",
    notes="Duplicate invoice resubmitted by vendor email.",
)

# 5. Intentionally invalid CSV for testing Admin validation error catching
bad_csv = (
    "vendor_name,invoice_number,invoice_date,total_amount\n"
    "Bad Vendor Co,,2026-11-01,500.00\n"
    "Date Error Ltd,DE-100,not-a-date,250.00\n"
    "Negative Total Co,NT-200,2026-11-05,-99.00\n"
    "Dup Row Co,DR-300,2026-11-10,100.00\n"
    "Dup Row Co,DR-300,2026-11-10,100.00\n"
)
(OUT_DIR / "05_invalid_history_sample.csv").write_text(bad_csv, encoding="utf-8")
print(f"Created {OUT_DIR / '05_invalid_history_sample.csv'}")

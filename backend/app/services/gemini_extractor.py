"""Structured invoice extraction using the google-genai Interactions API."""

import base64
import logging
from typing import Tuple

from fastapi import HTTPException, status
from google import genai

from app.config import Settings
from app.schemas import InvoiceExtractionSchema

logger = logging.getLogger(__name__)

SYSTEM_INSTRUCTION = """You are a meticulous municipal accounts payable invoice extraction engine.
Your job is to extract structured billing information from the attached PDF or image invoice with maximum accuracy.

Rules:
1. Extract ONLY what is visibly printed on the invoice. Do NOT invent or guess missing values; use null if absent.
2. Do NOT silently alter totals to make the math work! Report the exact subtotal, tax_amount, total_amount, and line_total values printed on the document so downstream deterministic math checks can catch genuine invoice errors.
3. Normalize dates (invoice_date, due_date) to ISO 8601 format YYYY-MM-DD whenever unambiguous.
4. For tax_amount: use 0.0 only if the document explicitly states tax-exempt/no tax/0% GST/VAT; otherwise leave null if genuinely unclear or unreadable.
5. Extract bank payment details exactly as printed (bank_bsb_or_routing, bank_account_number).
6. For any field that is blurry, faint, smudged, handwritten, partially cut off, missing, or ambiguous, add an entry to low_confidence_fields with the exact schema field name and a concise reason.
7. Summarize overall legibility and extraction caveats in confidence_notes.
"""

USER_PROMPT = (
    "Extract all structured invoice fields from this document according to the provided JSON schema. "
    "Preserve the exact printed numbers (do not recalculate or fix errors) and flag any low-confidence fields."
)


def extract_invoice_with_gemini(
    file_bytes: bytes,
    mime_type: str,
    settings: Settings,
) -> Tuple[InvoiceExtractionSchema, str]:
    """
    Send the PDF/image document to Gemini via the Interactions API using
    Pydantic-derived JSON Schema Structured Outputs.

    Note: Per current Gemini API guidance, deprecated `gemini-2.5-flash` is
    replaced by `gemini-helium` (configurable via GEMINI_MODEL env var).
    """
    if not settings.gemini_api_key:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=(
                "GEMINI_API_KEY is not configured on the backend. "
                "Set GEMINI_API_KEY in backend/.env and restart the API server."
            ),
        )

    client = genai.Client(
        api_key=settings.gemini_api_key,
        http_options={"timeout": 120_000},
    )
    model_name = settings.gemini_model

    b64_payload = base64.b64encode(file_bytes).decode("utf-8")
    part_type = "document" if mime_type == "application/pdf" else "image"

    try:
        interaction = client.interactions.create(
            model=model_name,
            system_instruction=SYSTEM_INSTRUCTION,
            generation_config={"thinking_level": "minimal"},
            input=[
                {"type": "text", "text": USER_PROMPT},
                {
                    "type": part_type,
                    "data": b64_payload,
                    "mime_type": mime_type,
                },
            ],
            response_format={
                "type": "text",
                "mime_type": "application/json",
                "schema": InvoiceExtractionSchema.model_json_schema(),
            },
        )
    except Exception as exc:
        logger.exception("Gemini extraction request failed")
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"AI extraction failed using model '{model_name}': {exc}",
        ) from exc

    raw_text = interaction.output_text
    if not raw_text:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="AI extraction returned an empty response.",
        )

    try:
        extracted = InvoiceExtractionSchema.model_validate_json(raw_text)
    except Exception as exc:
        logger.exception("Failed to validate Gemini structured output JSON: %s", raw_text[:500])
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"AI extraction response did not match the required schema: {exc}",
        ) from exc

    return extracted, model_name

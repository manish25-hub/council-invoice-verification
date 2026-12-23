"""Audit logging helper for immutable compliance trail."""

from typing import Any, Optional

from sqlalchemy.orm import Session

from app.models import AuditLog


def log_audit_event(
    db: Session,
    *,
    event_type: str,
    summary: str,
    actor: str = "system",
    invoice_id: Optional[str] = None,
    details: Optional[dict[str, Any]] = None,
) -> AuditLog:
    """Append an audit log record to the current SQLAlchemy session."""
    entry = AuditLog(
        invoice_id=invoice_id,
        event_type=event_type,
        actor=actor,
        summary=summary[:500],
        details_json=details or {},
    )
    db.add(entry)
    return entry

import re
from datetime import date, datetime


MAX_LOG_TEXT = 2400
_EMAIL = re.compile(r"\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b", re.IGNORECASE)
_PHONE = re.compile(r"\+?\d[\d\s().-]{7,}\d")
_BEARER = re.compile(r"\bBearer\s+[A-Za-z0-9._~+/-]+=*", re.IGNORECASE)
_SECRET = re.compile(
    r"\b(api[_-]?key|token|password|secret)([\"'\s:=]+)[^&\s,}]+",
    re.IGNORECASE,
)
_QUERY_VALUE = re.compile(r"([?&][^=&#\s]+)=([^&#\s]*)")


def sanitize_log_text(value, limit=MAX_LOG_TEXT):
    text = str(value or "")
    text = _BEARER.sub("Bearer [redacted]", text)
    text = _QUERY_VALUE.sub(r"\1=[redacted]", text)
    text = _EMAIL.sub("[email]", text)
    text = _PHONE.sub("[phone]", text)
    text = _SECRET.sub(r"\1\2[redacted]", text)
    return text[:limit]


def is_verified_owner(claims, owner_email):
    if not isinstance(claims, dict) or not isinstance(owner_email, str):
        return False
    expected = owner_email.strip().casefold()
    email = claims.get("email")
    return bool(
        expected
        and isinstance(email, str)
        and email.strip().casefold() == expected
        and claims.get("email_verified") is True
    )


def normalize_error_log(document_id, data, include_resolved=False):
    if not isinstance(document_id, str) or not isinstance(data, dict):
        return None
    status = data.get("status")
    allowed_statuses = {"Unresolved"}
    if include_resolved:
        allowed_statuses.update({"Resolved", "Resolved by AI"})
    if status not in allowed_statuses:
        return None
    title = sanitize_log_text(data.get("title") or data.get("error") or "Vortex error", 240)
    description = sanitize_log_text(
        data.get("description") or data.get("message") or "", MAX_LOG_TEXT
    )
    raw_timestamp = data.get("timestamp") or data.get("createdAt")
    if isinstance(raw_timestamp, datetime):
        timestamp = raw_timestamp.isoformat()
    elif isinstance(raw_timestamp, date):
        timestamp = raw_timestamp.isoformat()
    elif isinstance(raw_timestamp, str):
        timestamp = sanitize_log_text(raw_timestamp, 64)
    else:
        timestamp = ""
    raw_line = data.get("line")
    line = raw_line if isinstance(raw_line, int) and not isinstance(raw_line, bool) and raw_line > 0 else None
    raw_file = data.get("filePath") or data.get("file")
    file_path = sanitize_log_text(raw_file, 240) if isinstance(raw_file, str) else ""
    return {
        "id": document_id[:150],
        "title": title or "Vortex error",
        "description": description,
        "status": status,
        "timestamp": timestamp,
        "filePath": file_path,
        "line": line,
    }

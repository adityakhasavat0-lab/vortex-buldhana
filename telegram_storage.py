import json
import os
from pathlib import Path
import re
import urllib.error
import urllib.parse
import urllib.request
import uuid


MAX_TELEGRAM_DOWNLOAD_BYTES = 20 * 1024 * 1024
MAX_TELEGRAM_LOCAL_API_BYTES = 2_000_000_000
TELEGRAM_BOT_API_BASE_URL = "https://api.telegram.org"
TELEGRAM_API_TIMEOUT_SECONDS = 60
TELEGRAM_UPLOAD_TIMEOUT_SECONDS = 6 * 60 * 60
TELEGRAM_UPLOAD_CHUNK_BYTES = 1024 * 1024


class TelegramStorageError(Exception):
    pass


def _api_base_url():
    base_url = os.environ.get("TELEGRAM_API_BASE_URL", TELEGRAM_BOT_API_BASE_URL).strip().rstrip("/")
    try:
        parsed = urllib.parse.urlsplit(base_url)
        port = parsed.port
    except ValueError as error:
        raise TelegramStorageError("Telegram API base URL is invalid.") from error
    if (
        parsed.scheme not in ("http", "https")
        or not parsed.hostname
        or parsed.username
        or parsed.password
        or parsed.query
        or parsed.fragment
        or parsed.path not in ("", "/")
    ):
        raise TelegramStorageError("Telegram API base URL is invalid.")
    if base_url == TELEGRAM_BOT_API_BASE_URL:
        return TELEGRAM_BOT_API_BASE_URL
    if (
        parsed.scheme != "http"
        or port != 8081
        or not (
            parsed.hostname in ("127.0.0.1", "localhost")
            or parsed.hostname.endswith(".railway.internal")
        )
    ):
        raise TelegramStorageError(
            "A custom Telegram API URL must use the private Railway network or the local Bot API server."
        )
    return base_url


def uses_local_api():
    return _api_base_url() != TELEGRAM_BOT_API_BASE_URL


def max_media_size_bytes():
    return MAX_TELEGRAM_LOCAL_API_BYTES if uses_local_api() else MAX_TELEGRAM_DOWNLOAD_BYTES


def _local_api_file_path(file_path):
    api_url = urllib.parse.urlsplit(_api_base_url())
    if api_url.hostname not in ("127.0.0.1", "localhost") or api_url.port != 8081:
        return None

    source = Path(file_path)
    if not source.is_absolute():
        return None

    database_path = Path(os.environ.get("AADI_DB_PATH", "./data/aadi.sqlite3")).expanduser()
    if not database_path.is_absolute():
        database_path = Path.cwd() / database_path
    data_directory = database_path.resolve().parent / "telegram-bot-api"
    try:
        resolved_directory = data_directory.resolve(strict=True)
        resolved_source = source.resolve(strict=True)
        resolved_source.relative_to(resolved_directory)
    except (OSError, RuntimeError, ValueError):
        raise TelegramStorageError(
            "Telegram Local Bot API returned a file outside Vortex's configured Telegram data directory."
        ) from None
    if not resolved_source.is_file():
        raise TelegramStorageError("Telegram Local Bot API media file is unavailable on this device.")
    return resolved_source


def _configuration():
    token = os.environ.get("TELEGRAM_BOT_TOKEN", "").strip()
    chat_id = os.environ.get("TELEGRAM_STORAGE_CHAT_ID", "").strip()
    if not re.fullmatch(r"[0-9]{6,12}:[A-Za-z0-9_-]{30,}", token):
        raise TelegramStorageError("Telegram storage is not configured with a valid bot token.")
    if not (
        re.fullmatch(r"-100[0-9]{5,17}", chat_id)
        or re.fullmatch(r"@[A-Za-z0-9_]{5,32}", chat_id)
    ):
        raise TelegramStorageError(
            "Telegram storage needs a channel ID such as -1001234567890 "
            "or a public channel username such as @VortexStorage."
        )
    return token, chat_id


def _http_error_message(method, error):
    description = ""
    try:
        payload = json.loads(error.read(64 * 1024))
    except (OSError, json.JSONDecodeError, UnicodeDecodeError):
        payload = None
    finally:
        error.close()
    if isinstance(payload, dict) and isinstance(payload.get("description"), str):
        description = re.sub(r"\s+", " ", payload["description"]).strip()
        token = os.environ.get("TELEGRAM_BOT_TOKEN", "").strip()
        if token:
            description = description.replace(token, "[redacted]")
        description = description[:300]
    detail = f": {description}" if description else ""
    return f"Telegram {method} request failed with HTTP {error.code}{detail}."


def validate_configuration():
    _configuration()
    _api_base_url()


def forward_message(source_chat_id, source_message_id):
    source = str(source_chat_id or "").strip()
    if not (
        re.fullmatch(r"-100[0-9]{5,17}", source)
        or re.fullmatch(r"@[A-Za-z0-9_]{5,32}", source)
    ):
        raise TelegramStorageError(
            "The source must be a channel ID or public channel username."
        )
    if (
        isinstance(source_message_id, bool)
        or not isinstance(source_message_id, int)
        or source_message_id < 1
    ):
        raise TelegramStorageError("The source message ID must be a positive integer.")
    _, destination = _configuration()
    if source == destination:
        raise TelegramStorageError("The source and destination channels must be different.")
    return _api_request(
        "forwardMessage",
        {
            "chat_id": destination,
            "from_chat_id": source,
            "message_id": source_message_id,
        },
    )


def _api_request(method, payload):
    token, _ = _configuration()
    url = f"{_api_base_url()}/bot{token}/{method}"
    request = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=TELEGRAM_API_TIMEOUT_SECONDS) as response:
            result = json.loads(response.read(1024 * 1024))
    except urllib.error.HTTPError as error:
        raise TelegramStorageError(_http_error_message(method, error)) from None
    except (urllib.error.URLError, TimeoutError, OSError) as error:
        reason = "timed out" if isinstance(error, TimeoutError) else "could not connect"
        raise TelegramStorageError(f"Telegram {method} request {reason}.") from None
    except (json.JSONDecodeError, UnicodeDecodeError) as error:
        raise TelegramStorageError(f"Telegram {method} returned invalid JSON.") from error
    if not isinstance(result, dict) or result.get("ok") is not True:
        error_code = result.get("error_code") if isinstance(result, dict) else None
        suffix = f" (error {error_code})" if isinstance(error_code, int) else ""
        raise TelegramStorageError(f"Telegram {method} request was rejected{suffix}.")
    return result.get("result")


def _multipart_body(paths, prefix, suffix):
    yield prefix
    for path in paths:
        with Path(path).open("rb") as source:
            while True:
                chunk = source.read(TELEGRAM_UPLOAD_CHUNK_BYTES)
                if not chunk:
                    break
                yield chunk
    yield suffix


def upload_document(file_path, file_name, content_type, upload_id):
    path = Path(file_path)
    return upload_document_chunks([path], path.stat().st_size, file_name, content_type, upload_id)


def upload_document_chunks(chunk_paths, expected_size, file_name, content_type, upload_id):
    token, chat_id = _configuration()
    paths = [Path(path) for path in chunk_paths]
    size = sum(path.stat().st_size for path in paths)
    if size != expected_size:
        raise TelegramStorageError("The staged Telegram upload chunks do not match the declared media size.")
    max_size = max_media_size_bytes()
    if size < 1 or size > max_size:
        limit = "2,000 MB" if uses_local_api() else "20 MiB"
        raise TelegramStorageError(f"Telegram media must be between 1 byte and {limit}.")
    boundary = f"vortex-{uuid.uuid4().hex}"
    safe_name = re.sub(r"[^A-Za-z0-9._-]", "_", Path(file_name).name)[:160] or "media"
    fields = (
        ("chat_id", chat_id),
        ("caption", f"Vortex media {upload_id}"),
    )
    parts = []
    for name, value in fields:
        parts.append(
            f"--{boundary}\r\n"
            f'Content-Disposition: form-data; name="{name}"\r\n\r\n'
            f"{value}\r\n"
        .encode("utf-8"))
    parts.append(
        f"--{boundary}\r\n"
        f'Content-Disposition: form-data; name="document"; filename="{safe_name}"\r\n'
        f"Content-Type: {content_type}\r\n\r\n"
    .encode("utf-8"))
    prefix = b"".join(parts)
    suffix = f"\r\n--{boundary}--\r\n".encode("ascii")
    body_length = len(prefix) + size + len(suffix)
    request = urllib.request.Request(
        f"{_api_base_url()}/bot{token}/sendDocument",
        data=_multipart_body(paths, prefix, suffix),
        headers={
            "Content-Type": f"multipart/form-data; boundary={boundary}",
            "Content-Length": str(body_length),
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=TELEGRAM_UPLOAD_TIMEOUT_SECONDS) as response:
            result = json.loads(response.read(1024 * 1024))
    except urllib.error.HTTPError as error:
        raise TelegramStorageError(_http_error_message("sendDocument", error)) from None
    except (urllib.error.URLError, TimeoutError, OSError) as error:
        reason = "timed out" if isinstance(error, TimeoutError) else "could not connect"
        raise TelegramStorageError(f"Telegram sendDocument request {reason}.") from None
    except (json.JSONDecodeError, UnicodeDecodeError) as error:
        raise TelegramStorageError("Telegram sendDocument returned invalid JSON.") from error
    if not isinstance(result, dict) or result.get("ok") is not True:
        error_code = result.get("error_code") if isinstance(result, dict) else None
        suffix_text = f" (error {error_code})" if isinstance(error_code, int) else ""
        raise TelegramStorageError(f"Telegram rejected the media upload{suffix_text}.")
    message = result.get("result")
    document = message.get("document") if isinstance(message, dict) else None
    chat = message.get("chat") if isinstance(message, dict) else None
    message_id = message.get("message_id") if isinstance(message, dict) else None
    returned_size = document.get("file_size") if isinstance(document, dict) else None
    if not isinstance(document, dict) or not isinstance(document.get("file_id"), str):
        raise TelegramStorageError("Telegram accepted the request without returning a document ID.")
    if not isinstance(chat, dict) or str(chat.get("id")) != chat_id:
        raise TelegramStorageError("Telegram stored media in a different channel than the configured private channel.")
    if isinstance(message_id, bool) or not isinstance(message_id, int):
        raise TelegramStorageError("Telegram did not return a valid stored message ID.")
    if returned_size is not None and returned_size != size:
        raise TelegramStorageError("Telegram stored media with an unexpected file size.")
    return {
        "chatId": chat_id,
        "messageId": message_id,
        "fileId": document["file_id"],
        "fileUniqueId": document.get("file_unique_id", ""),
        "fileSize": returned_size or size,
    }


def download_document(file_id, expected_size, destination):
    token, _ = _configuration()
    if not isinstance(file_id, str) or not file_id or len(file_id) > 1024:
        raise TelegramStorageError("The saved Telegram media ID is invalid.")
    if (
        isinstance(expected_size, bool)
        or not isinstance(expected_size, int)
        or expected_size < 1
        or expected_size > max_media_size_bytes()
    ):
        raise TelegramStorageError("The saved Telegram media size exceeds the supported download limit.")
    file_info = _api_request("getFile", {"file_id": file_id})
    file_path = file_info.get("file_path") if isinstance(file_info, dict) else None
    file_size = file_info.get("file_size") if isinstance(file_info, dict) else None
    if not isinstance(file_path, str) or not file_path or len(file_path) > 1024:
        raise TelegramStorageError("Telegram did not return a valid media file path.")
    if file_size is not None and (
        isinstance(file_size, bool) or not isinstance(file_size, int) or file_size != expected_size
    ):
        raise TelegramStorageError("The Telegram media size does not match the saved upload metadata.")
    local_file = _local_api_file_path(file_path)
    request = None
    if local_file is None:
        encoded_path = urllib.parse.quote(file_path, safe="/")
        url = f"{_api_base_url()}/file/bot{token}/{encoded_path}"
        request = urllib.request.Request(url, method="GET")
    target = Path(destination)
    target.parent.mkdir(parents=True, exist_ok=True)
    temporary = target.with_name(f".{target.name}.{uuid.uuid4().hex}.tmp")
    received = 0
    try:
        response_context = (
            local_file.open("rb")
            if local_file is not None
            else urllib.request.urlopen(request, timeout=TELEGRAM_API_TIMEOUT_SECONDS)
        )
        with response_context as response:
            with temporary.open("wb") as output:
                while True:
                    chunk = response.read(64 * 1024)
                    if not chunk:
                        break
                    received += len(chunk)
                    if received > max_media_size_bytes():
                        raise TelegramStorageError("Telegram media exceeded the supported download limit.")
                    output.write(chunk)
        if received != expected_size:
            raise TelegramStorageError("Telegram returned an incomplete media file.")
        temporary.replace(target)
    except urllib.error.HTTPError as error:
        error.close()
        temporary.unlink(missing_ok=True)
        raise TelegramStorageError(f"Telegram media download failed with HTTP {error.code}.") from None
    except (urllib.error.URLError, TimeoutError, OSError) as error:
        temporary.unlink(missing_ok=True)
        if local_file is not None:
            raise TelegramStorageError("Telegram Local Bot API media file could not be read.") from None
        reason = "timed out" if isinstance(error, TimeoutError) else "could not connect"
        raise TelegramStorageError(f"Telegram media download {reason}.") from None
    except TelegramStorageError:
        temporary.unlink(missing_ok=True)
        raise
    return target

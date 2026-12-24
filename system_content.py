import ipaddress
import urllib.parse


SYSTEM_USER_IDS = frozenset({
    "instagram_reel",
    "youtube_short",
    "ads",
    "free_fire_video",
    "game_short",
    "music_video",
    "trending_popular_music",
    "dance_show",
    "cricket_matches",
    "live_session",
    "kuku_fm_all_shows",
    "regional_tv_show",
})


class SystemContentError(ValueError):
    pass


def validate_playback_url(value):
    if not isinstance(value, str) or not value or len(value) > 2048:
        raise SystemContentError("Playback URL is invalid.")
    try:
        parsed = urllib.parse.urlsplit(value)
        port = parsed.port
    except ValueError as error:
        raise SystemContentError("Playback URL is invalid.") from error
    try:
        address = ipaddress.ip_address(parsed.hostname) if parsed.hostname else None
    except ValueError:
        address = None
    if (
        parsed.scheme != "https"
        or not parsed.hostname
        or parsed.username is not None
        or parsed.password is not None
        or port not in (None, 443)
        or (address and (address.is_private or address.is_loopback or address.is_link_local
                         or address.is_multicast or address.is_reserved or address.is_unspecified))
    ):
        raise SystemContentError("Playback URL must use a public HTTPS host.")
    return value


def read_published_system_content(
    client,
    system_user_id=None,
    destination=None,
    limit=100,
    descending=2,
):
    if system_user_id is not None and (
        not isinstance(system_user_id, str) or system_user_id not in SYSTEM_USER_IDS
    ):
        raise SystemContentError("Unknown Vortex system-user feed.")
    if system_user_id is None and destination is None:
        raise SystemContentError("Select a system-user feed or content destination.")
    if destination is not None and destination not in {"v_streams", "live", "audio"}:
        raise SystemContentError("Unknown system-content destination.")
    if isinstance(limit, bool) or not isinstance(limit, int) or not 1 <= limit <= 100:
        raise SystemContentError("System-content page size must be from 1 to 100.")

    query = client.collection("SystemContent")
    if system_user_id is not None:
        query = query.where("systemUserIds", "array_contains", system_user_id)
    query = (
        query.where("isPublished", "==", True)
        .where("moderationStatus", "==", "approved")
        .where("processingStatus", "==", "ready")
        .where("rightsAttested", "==", True)
        .where("isAdult", "==", False)
    )
    if destination is not None:
        query = query.where("destination", "==", destination)
    snapshots = query.order_by("createdAt", direction=descending).limit(limit).stream()
    result = []
    for snapshot in snapshots:
        record = snapshot.to_dict()
        if not isinstance(record, dict):
            continue
        timestamp = record.get("createdAt")
        if hasattr(timestamp, "isoformat"):
            timestamp = timestamp.isoformat()
        item = {
            "id": snapshot.id,
            "title": record.get("title", ""),
            "description": record.get("description", ""),
            "thumbnailUrl": record.get("thumbnailUrl", ""),
            "playbackUrl": record.get("playbackUrl", ""),
            "sourceUrl": record.get("sourceUrl", ""),
            "mediaKind": record.get("mediaKind", ""),
            "destination": record.get("destination", ""),
            "durationSeconds": record.get("durationSeconds"),
            "genres": record.get("genres", []),
            "systemUserIds": record.get("systemUserIds", []),
            "createdAt": timestamp,
            "isAdult": record.get("isAdult", False),
        }
        try:
            validate_playback_url(item["playbackUrl"])
        except SystemContentError:
            continue
        if (
            not isinstance(item["title"], str)
            or not item["title"].strip()
            or not isinstance(item["systemUserIds"], list)
            or (
                system_user_id is not None
                and system_user_id not in item["systemUserIds"]
            )
            or item["destination"] not in {"v_streams", "live", "audio"}
            or (destination is not None and item["destination"] != destination)
            or item["isAdult"] is not False
        ):
            continue
        result.append(item)
    return result

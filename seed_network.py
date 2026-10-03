"""Read-only catalog of explicitly simulated demo creators and posts."""

import json
from pathlib import Path


SEED_NETWORK_PATH = Path(__file__).resolve().parent / "static" / "seed_network.json"


def load_seed_network():
    """Load the reviewed local seed catalog; seeds never bypass security checks."""
    with SEED_NETWORK_PATH.open("r", encoding="utf-8") as source:
        network = json.load(source)
    if not isinstance(network, dict) or network.get("version") != 1:
        raise ValueError("Seed network catalog has an unsupported format.")

    profiles = network.get("profiles")
    posts = network.get("posts")
    if not isinstance(profiles, list) or not isinstance(posts, list):
        raise ValueError("Seed network catalog must contain profile and post lists.")

    profile_names = set()
    for profile in profiles:
        if not isinstance(profile, dict) or profile.get("is_system_seed") is not True:
            raise ValueError("Every demo profile must be explicitly marked as a system seed.")
        username = profile.get("username")
        if not isinstance(username, str) or not username or username in profile_names:
            raise ValueError("Demo profile usernames must be unique and non-empty.")
        profile_names.add(username)
        if not all(isinstance(profile.get(key), str) for key in ("id", "display_name", "avatar", "bio")):
            raise ValueError("Demo profile metadata is incomplete.")
        if not isinstance(profile.get("niche_tags"), list) or not all(isinstance(tag, str) for tag in profile["niche_tags"]):
            raise ValueError("Demo profile niche tags are invalid.")
        if not isinstance(profile.get("followers"), int) or profile["followers"] < 0:
            raise ValueError("Demo profile follower counts must be non-negative integers.")

    post_ids = set()
    for post in posts:
        if not isinstance(post, dict) or post.get("is_system_seed") is not True:
            raise ValueError("Every demo post must be explicitly marked as a system seed.")
        if post.get("username") not in profile_names or post.get("type") not in ("post", "reel"):
            raise ValueError("Demo post creator or type is invalid.")
        post_id = post.get("id")
        if not isinstance(post_id, str) or not post_id or post_id in post_ids:
            raise ValueError("Demo post IDs must be unique and non-empty.")
        post_ids.add(post_id)

    return network

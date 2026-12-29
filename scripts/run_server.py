import os
from pathlib import Path
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import time


LOCAL_API_URL = "http://127.0.0.1:8081"
LOCAL_API_BINARY = "/usr/local/bin/telegram-bot-api"
LOCAL_API_BINARY_NAME = "telegram-bot-api"


def _stop(process):
    if process and process.poll() is None:
        process.terminate()
        try:
            process.wait(timeout=10)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()


def _wait_for_local_api(process):
    deadline = time.monotonic() + 120
    while time.monotonic() < deadline:
        exit_code = process.poll()
        if exit_code is not None:
            raise RuntimeError(f"Telegram Local Bot API server exited during startup ({exit_code}).")
        try:
            with socket.create_connection(("127.0.0.1", 8081), timeout=1):
                return
        except OSError:
            time.sleep(0.25)
    raise RuntimeError("Telegram Local Bot API server did not start listening within 120 seconds.")


def _local_api_binary():
    configured = os.environ.get("TELEGRAM_LOCAL_API_BINARY", "").strip()
    if configured:
        resolved = shutil.which(configured)
        if resolved:
            return resolved
        if Path(configured).is_file():
            return str(Path(configured).resolve())
        raise SystemExit(
            "TELEGRAM_LOCAL_API_BINARY must point to an installed Telegram Local Bot API executable."
        )

    default_path = Path(LOCAL_API_BINARY)
    if default_path.is_file():
        return str(default_path)
    resolved = shutil.which(LOCAL_API_BINARY_NAME)
    if resolved:
        return resolved
    raise SystemExit(
        "Telegram uploads over 20 MiB require the Telegram Local Bot API. "
        "Install its executable, add it to PATH, or set TELEGRAM_LOCAL_API_BINARY."
    )


def main():
    configured_database = os.environ.get("AADI_DB_PATH", "").strip()
    if configured_database:
        data_path = Path(configured_database).expanduser().resolve()
    else:
        data_directory = (
            os.environ.get("VORTEX_DATA_DIR", "").strip()
            or os.environ.get("RAILWAY_VOLUME_MOUNT_PATH", "").strip()
            or "./data"
        )
        data_path = Path(data_directory).expanduser().resolve() / "aadi.sqlite3"
    if os.environ.get("VORTEX_UPLOAD_STORAGE", "local").strip().lower() != "telegram":
        os.execv(sys.executable, [sys.executable, "agent.py"])

    api_id = os.environ.get("TELEGRAM_API_ID", "").strip()
    api_hash = os.environ.get("TELEGRAM_API_HASH", "").strip()
    if not re.fullmatch(r"[1-9][0-9]{0,11}", api_id):
        raise SystemExit("TELEGRAM_API_ID must be set to the API ID from my.telegram.org.")
    if not re.fullmatch(r"[A-Fa-f0-9]{32}", api_hash):
        raise SystemExit("TELEGRAM_API_HASH must be set to the API hash from my.telegram.org.")

    api_url = os.environ.get("TELEGRAM_API_BASE_URL", LOCAL_API_URL).strip().rstrip("/")
    if api_url != LOCAL_API_URL:
        raise SystemExit("The container's Telegram API URL must remain set to its local Bot API server.")
    os.environ["TELEGRAM_API_BASE_URL"] = LOCAL_API_URL

    api_data = data_path.parent / "telegram-bot-api"
    api_temp = Path(tempfile.gettempdir()) / "telegram-bot-api"
    api_data.mkdir(parents=True, exist_ok=True)
    api_temp.mkdir(parents=True, exist_ok=True)
    api_command = [
        _local_api_binary(),
        f"--api-id={api_id}",
        f"--api-hash={api_hash}",
        f"--dir={api_data}",
        f"--temp-dir={api_temp}",
        "--local",
        "--http-port=8081",
        "--http-ip-address=127.0.0.1",
    ]

    try:
        api_process = subprocess.Popen(api_command)
    except OSError as error:
        raise SystemExit(f"Could not start the Telegram Local Bot API server: {error}") from error
    app_process = None
    try:
        _wait_for_local_api(api_process)
        app_environment = os.environ.copy()
        app_environment["VORTEX_LOCAL_API_STARTED"] = "1"
        app_process = subprocess.Popen(
            [sys.executable, "agent.py"],
            env=app_environment,
        )
        while True:
            api_exit = api_process.poll()
            app_exit = app_process.poll()
            if api_exit is not None:
                print(f"[Vortex] Telegram Local Bot API server stopped ({api_exit}).", file=sys.stderr)
                return api_exit or 1
            if app_exit is not None:
                return app_exit
            time.sleep(0.5)
    finally:
        _stop(app_process)
        _stop(api_process)


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except KeyboardInterrupt:
        raise SystemExit(130)

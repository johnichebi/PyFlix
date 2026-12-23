"""Provision PyFlix-owned local service credentials on Windows.

The qBittorrent profile is private to PyFlix; an existing personal
qBittorrent profile is never modified.
"""

from __future__ import annotations

import base64
import hashlib
import json
import os
import secrets
import socket
import sys
import time
from pathlib import Path


LOCAL_APP_DATA = Path(os.environ.get("LOCALAPPDATA", Path.home() / "AppData/Local"))
PYFLIX_DIR = LOCAL_APP_DATA / "PyFlix"
CONNECTIONS_FILE = PYFLIX_DIR / "connections.json"
QBIT_PROFILE = PYFLIX_DIR / "qBittorrent-profile"
QBIT_CONFIG = QBIT_PROFILE / "qBittorrent.ini"
QBIT_USERNAME = "pyflix"


def _read_connections() -> dict:
    try:
        data = json.loads(CONNECTIONS_FILE.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def _jackett_config_paths() -> list[Path]:
    paths = []
    for root in (
        Path(os.environ.get("ProgramData", r"C:\ProgramData")) / "Jackett",
        LOCAL_APP_DATA / "Jackett",
    ):
        paths.extend((root / "ServerConfig.json", root / "api_key.txt"))
    return paths


def _find_api_key(value) -> str | None:
    if isinstance(value, dict):
        for key, item in value.items():
            if str(key).replace("_", "").lower() in {"apikey", "jackettapikey"}:
                if isinstance(item, str) and item.strip():
                    return item.strip()
        for item in value.values():
            found = _find_api_key(item)
            if found:
                return found
    elif isinstance(value, list):
        for item in value:
            found = _find_api_key(item)
            if found:
                return found
    return None


def _read_jackett_key() -> str | None:
    for path in _jackett_config_paths():
        try:
            raw = path.read_text(encoding="utf-8").strip()
        except OSError:
            continue
        if path.name.lower() == "api_key.txt":
            if raw:
                return raw
            continue
        try:
            key = _find_api_key(json.loads(raw))
        except ValueError:
            key = None
        if key:
            return key
    return None


def _choose_available_port(address: str, protocols: tuple[int, ...], exclude: set[int] | None = None) -> int:
    # Keep ports stable after first setup. Bind checks respect Windows
    # excluded ranges and existing listeners for the selected interfaces.
    exclude = exclude or set()
    candidates = list(range(20000, 49000))
    secrets.SystemRandom().shuffle(candidates)
    for port in candidates:
        if port in exclude:
            continue
        sockets = []
        try:
            for kind in protocols:
                sock = socket.socket(socket.AF_INET, kind)
                sock.bind((address, port))
                sockets.append(sock)
            return port
        except OSError:
            pass
        finally:
            for sock in sockets:
                sock.close()
    raise RuntimeError("Could not find an available qBittorrent peer port")


def _qbit_password_hash(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac("sha512", password.encode("utf-8"), salt, 100_000, dklen=64)
    return "@ByteArray({}:{})".format(
        base64.b64encode(salt).decode("ascii"),
        base64.b64encode(digest).decode("ascii"),
    )


def _write_qbit_profile(connections: dict) -> dict:
    profile_exists = QBIT_CONFIG.exists()
    existing_password = connections.get("QB_PASSWORD") if profile_exists else None
    if profile_exists and existing_password:
        return connections

    password = existing_password or secrets.token_urlsafe(32)
    if profile_exists:
        port = int(connections.get("QB_LISTEN_PORT") or _choose_available_port("0.0.0.0", (socket.SOCK_STREAM, socket.SOCK_DGRAM)))
        web_port = int(connections.get("QB_WEB_PORT") or _choose_available_port("127.0.0.1", (socket.SOCK_STREAM,), {port}))
    else:
        port = _choose_available_port("0.0.0.0", (socket.SOCK_STREAM, socket.SOCK_DGRAM))
        web_port = _choose_available_port("127.0.0.1", (socket.SOCK_STREAM,), {port})
    QBIT_PROFILE.mkdir(parents=True, exist_ok=True)
    entries = {
        "Connection\\PortRangeMin": str(port),
        "Connection\\UPnP": "true",
        "WebUI\\Address": "127.0.0.1",
        "WebUI\\Port": str(web_port),
        "WebUI\\Username": QBIT_USERNAME,
        "WebUI\\Password_PBKDF2": _qbit_password_hash(password),
        "WebUI\\LocalHostAuth": "true",
        "WebUI\\CSRFProtection": "true",
        "WebUI\\HostHeaderValidation": "true",
        "General\\StartMinimized": "true",
        "General\\MinimizeToTray": "true",
        "General\\CloseToTray": "true",
    }
    QBIT_CONFIG.write_text(
        "[Preferences]\n" + "".join(f"{key}={value}\n" for key, value in entries.items()),
        encoding="utf-8",
    )
    connections.update({
        "QB_HOST": f"http://127.0.0.1:{web_port}",
        "QB_USERNAME": QBIT_USERNAME,
        "QB_PASSWORD": password,
        "QB_LISTEN_PORT": port,
        "QB_WEB_PORT": web_port,
    })
    return connections


def provision(wait_for_jackett: bool = True) -> dict:
    PYFLIX_DIR.mkdir(parents=True, exist_ok=True)
    connections = _read_connections()
    connections = _write_qbit_profile(connections)

    jackett_key = _read_jackett_key()
    if not jackett_key and wait_for_jackett:
        for _ in range(20):
            time.sleep(0.5)
            jackett_key = _read_jackett_key()
            if jackett_key:
                break
    if jackett_key:
        connections["JACKETT_API_KEY"] = jackett_key
    connections["JACKETT_URL"] = "http://127.0.0.1:9117"
    connections.setdefault("QB_HOST", f"http://127.0.0.1:{connections.get('QB_WEB_PORT', 8080)}")
    CONNECTIONS_FILE.write_text(json.dumps(connections, indent=2), encoding="utf-8")
    return {
        "jackett_key_found": bool(jackett_key),
        "qbit_profile": str(QBIT_PROFILE),
        "qbit_webui": connections["QB_HOST"],
        "qbit_peer_port": connections.get("QB_LISTEN_PORT"),
    }


if __name__ == "__main__":
    try:
        result = provision()
    except Exception as exc:
        print(f"PyFlix service setup failed: {exc}", file=sys.stderr)
        raise SystemExit(1)
    print(json.dumps(result))

"""Provision PyFlix-owned local service credentials on Windows.

The qBittorrent profile is private to PyFlix; an existing personal
qBittorrent profile is never modified.
"""

from __future__ import annotations

import base64
import hashlib
import http.cookiejar
import json
import os
import secrets
import socket
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path


LOCAL_APP_DATA = Path(os.environ.get("LOCALAPPDATA", Path.home() / "AppData/Local"))
PYFLIX_DIR = LOCAL_APP_DATA / "PyFlix"
CONNECTIONS_FILE = PYFLIX_DIR / "connections.json"
QBIT_PROFILE = PYFLIX_DIR / "qBittorrent-profile"
# With --profile=<dir>, qBittorrent stores its active settings in this nested
# path. Writing to <dir>/qBittorrent.ini silently leaves the Web UI disabled.
QBIT_CONFIG = QBIT_PROFILE / "qBittorrent" / "config" / "qBittorrent.ini"
QBIT_USERNAME = "pyflix"
JACKETT_URL = "http://127.0.0.1:9117"
JACKETT_INDEXERS = (
    "limetorrents",
    "nyaasi",
    "thepiratebay",
    "torrentdownloads",
    "torrentdownload",
    "torrentgalaxyclone",
)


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


def _write_qbit_preferences(entries: dict[str, str]) -> None:
    """Update only PyFlix-managed preferences in qBittorrent's active INI."""
    QBIT_CONFIG.parent.mkdir(parents=True, exist_ok=True)
    try:
        lines = QBIT_CONFIG.read_text(encoding="utf-8").splitlines()
    except OSError:
        lines = []

    section_start = next((i for i, line in enumerate(lines) if line.strip().casefold() == "[preferences]"), None)
    if section_start is None:
        lines.extend(["", "[Preferences]"])
        section_start = len(lines) - 1
        section_end = len(lines)
    else:
        section_end = next(
            (i for i in range(section_start + 1, len(lines)) if lines[i].lstrip().startswith("[")),
            len(lines),
        )

    for key, value in entries.items():
        prefix = f"{key}=".casefold()
        match = next((i for i in range(section_start + 1, section_end) if lines[i].casefold().startswith(prefix)), None)
        if match is None:
            lines.insert(section_end, f"{key}={value}")
            section_end += 1
        else:
            lines[match] = f"{key}={value}"

    QBIT_CONFIG.write_text("\n".join(lines).rstrip() + "\n", encoding="utf-8")


def _write_qbit_profile(connections: dict) -> dict:
    password = connections.get("QB_PASSWORD") or secrets.token_urlsafe(32)
    port = int(connections.get("QB_LISTEN_PORT") or _choose_available_port("0.0.0.0", (socket.SOCK_STREAM, socket.SOCK_DGRAM)))
    web_port = int(connections.get("QB_WEB_PORT") or _choose_available_port("127.0.0.1", (socket.SOCK_STREAM,), {port}))
    entries = {
        "Connection\\PortRangeMin": str(port),
        "Connection\\UPnP": "true",
        "WebUI\\Enabled": "true",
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
    _write_qbit_preferences(entries)
    connections.update({
        "QB_HOST": f"http://127.0.0.1:{web_port}",
        "QB_USERNAME": QBIT_USERNAME,
        "QB_PASSWORD": password,
        "QB_LISTEN_PORT": port,
        "QB_WEB_PORT": web_port,
    })
    return connections


def _jackett_json(opener, url: str, method: str = "GET", body=None, timeout: float = 4.0):
    data = None if body is None else json.dumps(body).encode("utf-8")
    request = urllib.request.Request(
        url,
        data=data,
        method=method,
        headers={"Accept": "application/json", "Content-Type": "application/json"},
    )
    with opener.open(request, timeout=timeout) as response:
        content_type = response.headers.get("Content-Type", "")
        payload = response.read()
    if "json" not in content_type.lower():
        raise RuntimeError("Jackett returned its sign-in page instead of indexer setup data")
    return json.loads(payload.decode("utf-8")) if payload else None


def configure_pyflix_indexers(wait_for_jackett: bool = True) -> dict:
    """Enable PyFlix's public indexer set through Jackett's dashboard API."""
    endpoint = f"{JACKETT_URL}/api/v2.0/indexers"
    # Jackett's normal dashboard sign-in establishes a session when its
    # administrator password is unset. A password-protected dashboard is
    # left for the user to configure through Jackett.
    opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
    last_error = "Jackett is still starting"
    indexers = None
    attempts = 20 if wait_for_jackett else 1
    for attempt in range(attempts):
        try:
            with opener.open(f"{JACKETT_URL}/UI/Login", timeout=1.5) as response:
                response.read()
            indexers = _jackett_json(opener, endpoint, timeout=1.5)
            if isinstance(indexers, list):
                break
            last_error = "Jackett returned an unexpected indexer list"
        except (OSError, ValueError, RuntimeError, urllib.error.URLError) as exc:
            last_error = str(exc)
        if attempt + 1 < attempts:
            time.sleep(0.5)
    if not isinstance(indexers, list):
        return {"configured": [], "unavailable": list(JACKETT_INDEXERS), "error": last_error}

    by_id = {
        item.get("id", "").casefold(): item
        for item in indexers
        if isinstance(item, dict) and isinstance(item.get("id"), str)
    }
    configured, unavailable = [], []
    for indexer_id in JACKETT_INDEXERS:
        indexer = by_id.get(indexer_id.casefold())
        if indexer is None:
            unavailable.append(indexer_id)
            continue
        if bool(indexer.get("configured", indexer.get("Configured", False))):
            configured.append(indexer_id)
            continue
        try:
            encoded_id = urllib.parse.quote(indexer_id, safe="")
            config_url = f"{endpoint}/{encoded_id}/config"
            config = _jackett_json(opener, config_url, timeout=3.0)
            if not isinstance(config, list):
                unavailable.append(indexer_id)
                continue
            request = urllib.request.Request(
                config_url,
                data=json.dumps(config).encode("utf-8"),
                method="POST",
                headers={"Accept": "application/json", "Content-Type": "application/json"},
            )
            with opener.open(request, timeout=4.0) as response:
                if response.status not in (200, 204):
                    unavailable.append(indexer_id)
                    continue
            configured.append(indexer_id)
        except (OSError, ValueError, RuntimeError, urllib.error.URLError):
            unavailable.append(indexer_id)
    return {"configured": configured, "unavailable": unavailable}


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
    connections["JACKETT_URL"] = JACKETT_URL
    connections.setdefault("QB_HOST", f"http://127.0.0.1:{connections.get('QB_WEB_PORT', 8080)}")
    indexer_setup = configure_pyflix_indexers(wait_for_jackett=wait_for_jackett)
    CONNECTIONS_FILE.write_text(json.dumps(connections, indent=2), encoding="utf-8")
    return {
        "jackett_key_found": bool(jackett_key),
        "indexers_configured": indexer_setup["configured"],
        "indexers_unavailable": indexer_setup["unavailable"],
        "indexer_setup_error": indexer_setup.get("error"),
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

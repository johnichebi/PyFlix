"""Start and verify PyFlix's local services, with a persistent diagnostic log."""

from __future__ import annotations

import logging
from logging.handlers import RotatingFileHandler
import os
from pathlib import Path
import subprocess
import time
import urllib.error
import urllib.request

from scripts.bootstrap_local_services import provision


LOCAL_APP_DATA = Path(os.environ.get("LOCALAPPDATA", Path.home() / "AppData/Local"))
LOG_DIR = LOCAL_APP_DATA / "PyFlix" / "logs"
LOG_PATH = LOG_DIR / "startup.log"
JACKETT_URL = "http://127.0.0.1:9117"


def configure_logging() -> logging.Logger:
    LOG_DIR.mkdir(parents=True, exist_ok=True)
    logger = logging.getLogger("pyflix.startup")
    logger.setLevel(logging.INFO)
    logger.propagate = False
    if not logger.handlers:
        handler = RotatingFileHandler(LOG_PATH, maxBytes=2_000_000, backupCount=3, encoding="utf-8")
        handler.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(message)s"))
        logger.addHandler(handler)
    return logger


def _request_ok(url: str, timeout: float = 1.0) -> bool:
    try:
        request = urllib.request.Request(url, headers={"User-Agent": "PyFlix startup check"})
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return 200 <= response.status < 400
    except urllib.error.HTTPError as exc:
        # Jackett can answer with 400 while its dashboard redirects without a
        # browser session. An HTTP response still proves the service is up.
        return 400 <= exc.code < 500
    except (OSError, urllib.error.URLError, TimeoutError):
        return False


def _wait_for_jackett(logger: logging.Logger, timeout: int = 35) -> bool:
    dashboard = f"{JACKETT_URL}/UI/Dashboard"
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if _request_ok(dashboard):
            logger.info("Jackett HTTP endpoint is ready")
            return True
        time.sleep(1)
    logger.error("Jackett did not become ready within %s seconds", timeout)
    return False


def _jackett_executable() -> Path | None:
    roots = [
        Path(os.environ.get("ProgramData", r"C:\ProgramData")) / "Jackett",
        Path(os.environ.get("ProgramFiles", r"C:\Program Files")) / "Jackett",
        Path(os.environ.get("ProgramFiles(x86)", r"C:\Program Files (x86)")) / "Jackett",
    ]
    return next((root / "JackettConsole.exe" for root in roots if (root / "JackettConsole.exe").is_file()), None)


def _qbit_executable() -> Path | None:
    roots = [
        Path(os.environ.get("ProgramFiles", r"C:\Program Files")) / "qBittorrent" / "qbittorrent.exe",
        Path(os.environ.get("ProgramFiles(x86)", r"C:\Program Files (x86)")) / "qBittorrent" / "qbittorrent.exe",
    ]
    return next((path for path in roots if path.is_file()), None)


def _start_hidden(executable: Path, arguments: list[str], logger: logging.Logger) -> subprocess.Popen | None:
    try:
        creation_flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
        startupinfo = subprocess.STARTUPINFO()
        startupinfo.dwFlags |= subprocess.STARTF_USESHOWWINDOW
        startupinfo.wShowWindow = subprocess.SW_HIDE
        process = subprocess.Popen(
            [str(executable), *arguments],
            cwd=str(executable.parent),
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            creationflags=creation_flags,
            startupinfo=startupinfo,
        )
        logger.info("Started %s (pid=%s)", executable.name, process.pid)
        return process
    except OSError as exc:
        logger.error("Could not start %s (%s)", executable.name, type(exc).__name__)
        return None


def _wait_for_qbittorrent(logger: logging.Logger, timeout: int = 35) -> bool:
    # Import after credential provisioning so Settings reads the fresh file.
    from app.services.qbittorrent import get_client

    deadline = time.monotonic() + timeout
    last_error = "not ready yet"
    while time.monotonic() < deadline:
        try:
            client = get_client()
            try:
                client.auth_log_out()
            except Exception:
                pass
            logger.info("qBittorrent Web UI accepted PyFlix credentials")
            return True
        except Exception as exc:
            last_error = type(exc).__name__
            time.sleep(1)
    logger.error("qBittorrent did not accept PyFlix credentials within %s seconds (%s)", timeout, last_error)
    return False


def ensure_local_services() -> dict:
    logger = configure_logging()
    logger.info("Starting local service setup")

    jackett_ready = _request_ok(f"{JACKETT_URL}/UI/Dashboard")
    jackett_process = None
    if not jackett_ready:
        executable = _jackett_executable()
        if executable is None:
            logger.error("Jackett executable was not found in the standard install folders")
        else:
            jackett_process = _start_hidden(executable, [], logger)
            jackett_ready = _wait_for_jackett(logger)
    else:
        logger.info("Jackett is already running")

    try:
        setup = provision(wait_for_jackett=jackett_ready)
        logger.info(
            "Credential setup finished (jackett_key_found=%s, indexers_configured=%s, indexers_unavailable=%s)",
            setup["jackett_key_found"],
            ",".join(setup["indexers_configured"]) or "none",
            ",".join(setup["indexers_unavailable"]) or "none",
        )
        if setup.get("indexer_setup_error"):
            logger.warning("Jackett indexer setup returned an error; check Jackett and the selected indexers")
    except Exception as exc:
        setup = {"jackett_key_found": False, "indexers_configured": [], "indexers_unavailable": []}
        logger.error("Credential and indexer setup failed (%s)", type(exc).__name__)

    qbit_ready = False
    qbit_process = None
    executable = _qbit_executable()
    if executable is None:
        logger.error("qBittorrent executable was not found in the standard install folders")
    else:
        profile = LOCAL_APP_DATA / "PyFlix" / "qBittorrent-profile"
        # 5.2.x displays a modal legal notice on a fresh profile unless this
        # documented flag is supplied. A hidden launch without it can wait
        # forever before opening the Web UI.
        qbit_process = _start_hidden(
            executable,
            [f"--profile={profile}", "--confirm-legal-notice", "--no-splash"],
            logger,
        )
        qbit_ready = _wait_for_qbittorrent(logger)

    logger.info(
        "Local service setup summary (jackett_ready=%s, qbit_ready=%s, indexers_configured=%s)",
        jackett_ready,
        qbit_ready,
        len(setup["indexers_configured"]),
    )
    return {
        "jackett_ready": jackett_ready,
        "qbit_ready": qbit_ready,
        "indexers_configured": setup["indexers_configured"],
        "indexers_unavailable": setup["indexers_unavailable"],
        "jackett_process_started": jackett_process is not None,
        "qbit_process_started": qbit_process is not None,
        "log_path": str(LOG_PATH),
    }

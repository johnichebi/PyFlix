"""Frozen Windows entry point for backend serving and first-run bootstrap."""

from __future__ import annotations

import json
import logging
from logging.handlers import RotatingFileHandler
import os
from pathlib import Path
import sys


def configure_runtime_logging() -> Path:
    log_dir = Path(os.environ.get("LOCALAPPDATA", Path.home() / "AppData/Local")) / "PyFlix" / "logs"
    log_dir.mkdir(parents=True, exist_ok=True)
    log_path = log_dir / "startup.log"
    handler = RotatingFileHandler(log_path, maxBytes=2_000_000, backupCount=3, encoding="utf-8")
    handler.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(name)s %(message)s"))
    root = logging.getLogger()
    root.setLevel(logging.INFO)
    if not any(isinstance(existing, RotatingFileHandler) and getattr(existing, "baseFilename", None) == str(log_path) for existing in root.handlers):
        root.addHandler(handler)
    logging.getLogger("uvicorn.access").disabled = True
    return log_path


def main() -> int:
    if "--startup" in sys.argv or "--ensure-services" in sys.argv:
        configure_runtime_logging()
        from scripts.local_startup import ensure_local_services

        try:
            result = ensure_local_services()
        except Exception as exc:
            logging.getLogger("pyflix.startup").error("Local service startup failed (%s)", type(exc).__name__)
            return 1
        if "--ensure-services" in sys.argv:
            return 0 if result["jackett_ready"] and result["qbit_ready"] else 1

    if "--bootstrap" in sys.argv:
        from scripts.bootstrap_local_services import provision

        try:
            print(json.dumps(provision()))
            return 0
        except Exception as exc:
            print(f"PyFlix local setup failed: {exc}", file=sys.stderr)
            return 1

    from app.config import settings
    from app.main import app
    import uvicorn

    logging.getLogger("pyflix.startup").info("Starting API server on 127.0.0.1:%s", settings.APP_PORT)
    try:
        uvicorn.run(app, host="127.0.0.1", port=settings.APP_PORT, reload=False, log_config=None, access_log=False)
    except Exception as exc:
        logging.getLogger("pyflix.startup").error("API server stopped (%s)", type(exc).__name__)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

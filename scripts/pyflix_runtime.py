"""Frozen Windows entry point for backend serving and first-run bootstrap."""

from __future__ import annotations

import json
import sys


def main() -> int:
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

    uvicorn.run(app, host="127.0.0.1", port=settings.APP_PORT, reload=False)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

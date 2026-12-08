"""Vercel ASGI entry point for the Tri-Core FastAPI application."""

from __future__ import annotations

from urllib.parse import parse_qs, urlencode

from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from main import app as fastapi_app  # noqa: E402


class VercelPathMiddleware:
    """Restore the original API path after Vercel's function rewrite."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http":
            query = parse_qs(scope.get("query_string", b"").decode("ascii", errors="ignore"))
            original_path = query.pop("__vercel_path", [None])[0]
            if original_path:
                scope = dict(scope)
                scope["path"] = original_path
                scope["raw_path"] = original_path.encode("utf-8")
                scope["query_string"] = urlencode(query, doseq=True).encode("ascii")
        await self.app(scope, receive, send)


app = VercelPathMiddleware(fastapi_app)

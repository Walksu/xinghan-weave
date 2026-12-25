"""Headless REST adapter for OpenHands Agent Server (SDK v1.69.0).

Strictly talks to the FastAPI backend with zero modifications to SDK source
and zero dependency on OpenHands' frontend UI.
"""

from __future__ import annotations

import json
import logging
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass
from typing import Any

logger = logging.getLogger("weave_kernel.adapter")


class OpenHandsApiError(RuntimeError):
    def __init__(self, message: str, status: int | None = None, body: str | None = None):
        super().__init__(message)
        self.status = status
        self.body = body


@dataclass(frozen=True)
class LLMConfig:
    model: str
    base_url: str | None = None
    api_key: str | None = None

    def to_payload(self) -> dict[str, Any]:
        payload: dict[str, Any] = {"model": self.model}
        if self.base_url:
            payload["base_url"] = self.base_url
        if self.api_key:
            payload["api_key"] = self.api_key
        return payload


class OpenHandsAdapter:
    """Thin client mirroring OpenHands-main's verified Agent Server contracts."""

    def __init__(self, base_url: str, session_api_key: str, timeout_sec: float = 30.0):
        self.base_url = base_url.rstrip("/")
        self.session_api_key = session_api_key
        self.timeout_sec = timeout_sec

    def _request(
        self,
        method: str,
        path: str,
        body: dict[str, Any] | None = None,
        *,
        auth: bool = True,
        timeout: float | None = None,
    ) -> Any:
        url = f"{self.base_url}{path}"
        headers: dict[str, str] = {"Accept": "application/json"}
        if auth and self.session_api_key:
            headers["X-Session-API-Key"] = self.session_api_key
        data = None
        if body is not None:
            headers["Content-Type"] = "application/json"
            data = json.dumps(body).encode("utf-8")

        req = urllib.request.Request(url, data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=timeout or self.timeout_sec) as resp:
                raw = resp.read().decode("utf-8")
                return json.loads(raw) if raw else {}
        except urllib.error.HTTPError as e:
            raw = e.read().decode("utf-8", errors="ignore")
            raise OpenHandsApiError(
                f"OpenHands {method} {path} failed with HTTP {e.code}: {raw[:300]}",
                status=e.code,
                body=raw,
            ) from e
        except urllib.error.URLError as e:
            raise OpenHandsApiError(f"OpenHands connection error ({method} {path}): {e}") from e

    # --- Health & Auth ---

    def server_info(self) -> dict[str, Any]:
        return self._request("GET", "/server_info", auth=False, timeout=5.0)

    def check_auth(self) -> bool:
        try:
            self._request("GET", "/api/settings", auth=True, timeout=5.0)
            return True
        except OpenHandsApiError as e:
            if e.status == 401:
                return False
            raise

    # --- Conversations ---

    def start_conversation(
        self,
        *,
        working_dir: str,
        prompt: str,
        llm: LLMConfig,
        max_iterations: int = 120,
        worktree: bool = False,
        tags: dict[str, str] | None = None,
        image_urls: list[str] | None = None,
    ) -> dict[str, Any]:
        # Note: Agent Server enforces tag keys match ^[a-z0-9]+$
        clean_tags = {"clientsource": "weavekernel"}
        if tags:
            for k, v in tags.items():
                key = "".join(ch for ch in k.lower() if ch.isalnum())
                if key:
                    clean_tags[key] = str(v)[:256]

        initial_content: list[dict[str, Any]] = [{"type": "text", "text": prompt}]
        clean_images = [u for u in (image_urls or []) if isinstance(u, str) and u.strip()]
        if clean_images:
            initial_content.append({"type": "image", "image_urls": clean_images})

        payload: dict[str, Any] = {
            "workspace": {
                "kind": "LocalWorkspace",
                "working_dir": working_dir,
            },
            "agent": {
                "kind": "Agent",
                "llm": llm.to_payload(),
                "tools": [
                    {"name": "terminal"},
                    {"name": "file_editor"},
                    {"name": "task_tracker"},
                ],
            },
            "initial_message": {
                "role": "user",
                "content": initial_content,
                "run": True,
            },
            "confirmation_policy": {"kind": "NeverConfirm"},
            "max_iterations": max_iterations,
            "stuck_detection": True,
            "autotitle": True,
            "worktree": worktree,
            "tags": clean_tags,
        }
        return self._request("POST", "/api/conversations", payload, timeout=120.0)

    def get_conversation(self, conversation_id: str) -> dict[str, Any]:
        return self._request("GET", f"/api/conversations/{conversation_id}")

    def get_final_response(self, conversation_id: str) -> str:
        res = self._request("GET", f"/api/conversations/{conversation_id}/agent_final_response")
        return str(res.get("response") or "") if isinstance(res, dict) else ""

    def send_message(
        self,
        conversation_id: str,
        text: str,
        *,
        image_urls: list[str] | None = None,
        run: bool = True,
    ) -> dict[str, Any]:
        clean_images = [u for u in (image_urls or []) if isinstance(u, str) and u.strip()]
        content: list[dict[str, Any]] = [
            {"type": "text", "text": text},
            *([{"type": "image", "image_urls": clean_images}] if clean_images else []),
        ]
        return self._request(
            "POST",
            f"/api/conversations/{conversation_id}/events",
            {
                "role": "user",
                "content": content,
                "run": run,
            },
        )

    def pause(self, conversation_id: str) -> dict[str, Any]:
        return self._request("POST", f"/api/conversations/{conversation_id}/pause")

    def interrupt(self, conversation_id: str) -> dict[str, Any]:
        return self._request("POST", f"/api/conversations/{conversation_id}/interrupt")

    def resume(self, conversation_id: str) -> dict[str, Any]:
        # Agent Server uses /run (there is no /resume endpoint)
        return self._request("POST", f"/api/conversations/{conversation_id}/run")

    def delete_conversation(self, conversation_id: str) -> dict[str, Any]:
        return self._request("DELETE", f"/api/conversations/{conversation_id}")

    def unload_conversations(self, timeout_seconds: float = 5.0) -> dict[str, Any]:
        return self._request(
            "POST",
            "/api/conversations/unload",
            {"timeout_seconds": timeout_seconds},
            timeout=max(5.0, timeout_seconds + 2.0),
        )

    # --- Events & Git ---

    def _search_events_page(
        self,
        conversation_id: str,
        *,
        limit: int = 100,
        page_id: str | None = None,
        timestamp_gte: str | None = None,
    ) -> dict[str, Any]:
        page_limit = max(1, min(100, int(limit)))
        params: dict[str, str | int] = {"limit": page_limit, "sort_order": "TIMESTAMP"}
        if page_id:
            params["page_id"] = page_id
        if timestamp_gte:
            params["timestamp__gte"] = timestamp_gte
        qs = urllib.parse.urlencode(params)
        res = self._request("GET", f"/api/conversations/{conversation_id}/events/search?{qs}")
        return res if isinstance(res, dict) else {"items": [], "next_page_id": None}

    def search_events(
        self,
        conversation_id: str,
        *,
        limit: int = 100,
        page_id: str | None = None,
        timestamp_gte: str | None = None,
        paginate: bool = True,
        max_pages: int = 200,
    ) -> dict[str, Any]:
        if page_id is not None or not paginate:
            return self._search_events_page(
                conversation_id,
                limit=limit,
                page_id=page_id,
                timestamp_gte=timestamp_gte,
            )

        all_items: list[dict[str, Any]] = []
        seen_pages: set[str] = set()
        current_page: str | None = None
        next_page: str | None = None

        for _ in range(max(1, max_pages)):
            page = self._search_events_page(
                conversation_id,
                limit=limit,
                page_id=current_page,
                timestamp_gte=timestamp_gte,
            )
            items = page.get("items") or []
            if isinstance(items, list):
                all_items.extend(items)
            next_page = page.get("next_page_id")
            if not next_page or not isinstance(next_page, str) or next_page in seen_pages:
                break
            seen_pages.add(next_page)
            current_page = next_page

        return {"items": all_items, "next_page_id": next_page}

    def git_changes(self, abs_repo_path: str) -> list[dict[str, Any]]:
        qs = urllib.parse.urlencode({"path": abs_repo_path})
        try:
            res = self._request("GET", f"/api/git/changes?{qs}")
            return res if isinstance(res, list) else []
        except OpenHandsApiError as e:
            if e.status is not None and e.status >= 400:
                logger.warning("git_changes failed (HTTP %s) for %s: %s", e.status, abs_repo_path, e)
                return []
            raise

    def git_diff(self, abs_file_path: str) -> dict[str, Any]:
        qs = urllib.parse.urlencode({"path": abs_file_path})
        try:
            res = self._request("GET", f"/api/git/diff?{qs}")
            return res if isinstance(res, dict) else {}
        except OpenHandsApiError as e:
            if e.status is not None and e.status >= 400:
                logger.debug("git_diff failed (HTTP %s) for %s: %s", e.status, abs_file_path, e)
                return {"original": None, "modified": None, "error": str(e)}
            raise

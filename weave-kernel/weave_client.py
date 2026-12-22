"""Minimal HTTP client for the WEAVE cloud backend (/api/weave/*)."""

from __future__ import annotations

import json
import threading
import urllib.error
import urllib.request
from typing import Any


class WeaveApiError(RuntimeError):
    def __init__(self, message: str, status: int | None = None):
        super().__init__(message)
        self.status = status


class WeaveCloudClient:
    def __init__(self, base_url: str, access_token: str, refresh_token: str | None = None):
        self.base_url = base_url.rstrip("/")
        self._lock = threading.RLock()
        self.access_token = access_token
        self.refresh_token = refresh_token

    def _raw(self, method: str, path: str, body: dict[str, Any] | None, token: str) -> Any:
        headers = {"Authorization": f"Bearer {token}", "Accept": "application/json"}
        data = None
        if body is not None:
            headers["Content-Type"] = "application/json"
            data = json.dumps(body).encode("utf-8")
        req = urllib.request.Request(f"{self.base_url}{path}", data=data, headers=headers, method=method)
        with urllib.request.urlopen(req, timeout=20) as resp:
            return json.loads(resp.read().decode("utf-8"))

    def _refresh_access_token(self, failed_token: str) -> str:
        with self._lock:
            # Another thread may have already rotated the token while we waited for the lock.
            if self.access_token != failed_token and self.access_token:
                return self.access_token
            if not self.refresh_token:
                raise WeaveApiError("WEAVE access token expired and no refresh token is available", status=401)
            try:
                ref = self._raw("POST", "/api/weave/oauth/refresh", None, self.refresh_token)
            except urllib.error.HTTPError as e:
                raw = e.read().decode("utf-8", errors="ignore")
                raise WeaveApiError(
                    f"WEAVE token refresh failed with HTTP {e.code}: {raw[:300]}",
                    status=e.code,
                ) from e
            data = ref.get("data") or {}
            new_access = str(data.get("access_token") or "").strip()
            new_refresh = str(data.get("refresh_token") or "").strip() or self.refresh_token
            if not new_access:
                raise WeaveApiError("WEAVE token refresh response missing access_token", status=401)
            self.access_token = new_access
            self.refresh_token = new_refresh
            return new_access

    def _request(self, method: str, path: str, body: dict[str, Any] | None = None) -> Any:
        with self._lock:
            token_used = self.access_token
        try:
            payload = self._raw(method, path, body, token_used)
            return payload.get("data")
        except urllib.error.HTTPError as e:
            if e.code in (401, 422):
                with self._lock:
                    can_refresh = bool(self.refresh_token) or (self.access_token != token_used)
                if can_refresh:
                    new_token = self._refresh_access_token(token_used)
                    try:
                        payload = self._raw(method, path, body, new_token)
                        return payload.get("data")
                    except urllib.error.HTTPError as e2:
                        raw2 = e2.read().decode("utf-8", errors="ignore")
                        raise WeaveApiError(
                            f"WEAVE API {method} {path} HTTP {e2.code}: {raw2[:300]}",
                            status=e2.code,
                        ) from e2
            raw = e.read().decode("utf-8", errors="ignore")
            raise WeaveApiError(
                f"WEAVE API {method} {path} HTTP {e.code}: {raw[:300]}",
                status=e.code,
            ) from e
        except urllib.error.URLError as e:
            raise WeaveApiError(f"WEAVE API {method} {path} connection error: {e}") from e

    def get_me(self) -> dict[str, Any]:
        return self._request("GET", "/api/weave/me") or {}

    def list_tasks(self) -> list[dict[str, Any]]:
        return self._request("GET", "/api/weave/tasks") or []

    def get_task(self, task_id: str) -> dict[str, Any]:
        return self._request("GET", f"/api/weave/tasks/{task_id}") or {}

    def patch_task(self, task_id: str, patch: dict[str, Any]) -> dict[str, Any]:
        return self._request("PATCH", f"/api/weave/tasks/{task_id}", patch)

    def upsert_phase(self, task_id: str, phase: dict[str, Any]) -> dict[str, Any]:
        return self._request("POST", f"/api/weave/tasks/{task_id}/phases", phase)

    def add_feedback(self, task_id: str, text: str, model: str = "auto") -> dict[str, Any]:
        return self._request(
            "POST",
            f"/api/weave/tasks/{task_id}/feedback",
            {"text": text, "model": model},
        )

    def create_final_approval(
        self,
        task_id: str,
        *,
        summary: str,
        evidence: list[str],
        approver_id: str | None = None,
    ) -> dict[str, Any]:
        return self._request(
            "POST",
            f"/api/weave/tasks/{task_id}/approvals",
            {
                "gateType": "final",
                "requester": "OpenHands Kernel",
                "summary": summary,
                "evidence": evidence,
                **({"approverId": approver_id} if approver_id else {}),
            },
        )

"""Minimal HTTP client for the WEAVE cloud backend (/api/weave/*)."""

from __future__ import annotations

import http.client
import json
import logging
import select
import socket
import ssl
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Any, Callable

logger = logging.getLogger("weave_kernel.weave_client")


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

    def list_messages(self, task_id: str, after_id: int | None = None, limit: int = 200) -> dict[str, Any]:
        params = [f"limit={int(limit)}"]
        if after_id is not None and int(after_id) > 0:
            params.append(f"after_id={int(after_id)}")
        qs = "&".join(params)
        return self._request("GET", f"/api/weave/tasks/{task_id}/messages?{qs}") or {"items": []}

    def post_message(
        self,
        task_id: str,
        *,
        role: str,
        content: str,
        sender_name: str | None = None,
        metadata: dict[str, Any] | None = None,
        source_event_id: str | None = None,
    ) -> dict[str, Any]:
        body: dict[str, Any] = {
            "role": role,
            "content": content,
            "metadata": metadata or {},
        }
        if sender_name:
            body["senderName"] = sender_name
        if source_event_id:
            body["sourceEventId"] = source_event_id[:128]
        return self._request("POST", f"/api/weave/tasks/{task_id}/messages", body) or {}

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


class _ChunkedDecoder:
    """Incremental HTTP/1.1 Transfer-Encoding: chunked decoder."""

    def __init__(self) -> None:
        self._buf = bytearray()
        self._state = "SIZE"
        self._chunk_rem = 0

    def feed(self, data: bytes) -> tuple[bytes, bool]:
        if self._state == "DONE":
            return b"", True
        if data:
            self._buf.extend(data)
        out = bytearray()
        while self._buf:
            if self._state == "SIZE":
                nl = self._buf.find(b"\n")
                if nl == -1:
                    break
                line = bytes(self._buf[: nl + 1])
                del self._buf[: nl + 1]
                size_part = line.split(b";", 1)[0].strip()
                if not size_part:
                    continue
                try:
                    size = int(size_part, 16)
                except ValueError as e:
                    raise http.client.IncompleteRead(bytes(out)) from e
                if size == 0:
                    self._state = "DONE"
                    return bytes(out), True
                self._chunk_rem = size
                self._state = "DATA"
            elif self._state == "DATA":
                take = min(len(self._buf), self._chunk_rem)
                if take <= 0:
                    break
                out.extend(self._buf[:take])
                del self._buf[:take]
                self._chunk_rem -= take
                if self._chunk_rem == 0:
                    self._state = "DATA_CRLF"
            elif self._state == "DATA_CRLF":
                if self._buf[0:1] == b"\r":
                    if len(self._buf) < 2:
                        break
                    if self._buf[1:2] == b"\n":
                        del self._buf[:2]
                    else:
                        del self._buf[:1]
                    self._state = "SIZE"
                elif self._buf[0:1] == b"\n":
                    del self._buf[:1]
                    self._state = "SIZE"
                else:
                    self._state = "SIZE"
        return bytes(out), self._state == "DONE"


class WeaveSseClient:
    """Persistent SSE stream client for GET /api/weave/events/stream."""

    WAKE_EVENT_TYPES = frozenset({"task", "approval", "feedback", "deletion"})
    IGNORED_EVENT_TYPES = frozenset({"phase", "dept_plugin", "message"})
    _BACKOFF_STEPS = (1.0, 2.0, 4.0, 8.0, 15.0, 30.0)
    _AUTH_BACKOFF_STEPS = (1.0, 2.0, 4.0, 8.0, 15.0, 30.0, 60.0)

    def __init__(
        self,
        get_cloud: Callable[[], WeaveCloudClient | None],
        on_event: Callable[[dict[str, Any]], None],
        on_connected: Callable[[], None],
        stop_event: threading.Event,
        socket_timeout: float = 35.0,
    ):
        self.get_cloud = get_cloud
        self.on_event = on_event
        self.on_connected = on_connected
        self._stop_event = stop_event
        self.socket_timeout = float(socket_timeout)
        self.retry_ms: int | None = None

        self._reconnect_event = threading.Event()
        self._conn_lock = threading.Lock()
        self._active_conn: http.client.HTTPConnection | None = None
        self._active_sock: socket.socket | None = None
        self._thread_lock = threading.Lock()
        self._thread: threading.Thread | None = None

    def start(self) -> threading.Thread | None:
        with self._thread_lock:
            if self._stop_event.is_set():
                return None
            if self._thread is not None and self._thread.is_alive():
                return self._thread
            self._thread = threading.Thread(
                target=self._run,
                name="weave-sse-client",
                daemon=True,
            )
            self._thread.start()
            return self._thread

    def reconnect(self) -> None:
        """Abort current SSE stream/sleep and reconnect immediately (e.g. on /configure)."""
        self._reconnect_event.set()
        self._abort_active_connection()

    def stop(self) -> None:
        """Permanently stop SSE client and unblock any active socket read."""
        self._stop_event.set()
        self._reconnect_event.set()
        self._abort_active_connection()

    def join(self, timeout: float = 1.5) -> None:
        with self._thread_lock:
            t = self._thread
        if t is not None and t.is_alive() and t is not threading.current_thread():
            t.join(timeout=timeout)

    def _abort_active_connection(self) -> None:
        with self._conn_lock:
            sock = self._active_sock
            conn = self._active_conn
            self._active_sock = None
            self._active_conn = None
        if sock is not None:
            try:
                sock.shutdown(socket.SHUT_RDWR)
            except (OSError, ValueError):
                pass
            try:
                sock.close()
            except (OSError, ValueError):
                pass
        if conn is not None:
            try:
                conn.close()
            except Exception:
                pass

    def _clear_active_connection(self, conn: http.client.HTTPConnection | None) -> None:
        with self._conn_lock:
            if self._active_conn is conn:
                self._active_conn = None
                self._active_sock = None
        if conn is not None:
            try:
                conn.close()
            except Exception:
                pass

    def _wait_interruptible(self, seconds: float) -> bool:
        """Wait up to `seconds`; returns True if interrupted by stop or reconnect."""
        deadline = seconds
        while deadline > 0.0:
            if self._stop_event.is_set() or self._reconnect_event.is_set():
                return True
            slice_sec = min(deadline, 0.25)
            if self._reconnect_event.wait(slice_sec):
                return True
            if self._stop_event.is_set():
                return True
            deadline -= slice_sec
        return self._stop_event.is_set() or self._reconnect_event.is_set()

    def _open_connection(self, base_url: str) -> tuple[http.client.HTTPConnection, str] | None:
        parsed = urllib.parse.urlsplit(base_url.strip())
        scheme = (parsed.scheme or "https").lower()
        host = parsed.hostname
        if not host:
            raise ValueError(f"Invalid WEAVE base URL for SSE: {base_url!r}")
        port = parsed.port
        base_path = parsed.path.rstrip("/")
        stream_path = f"{base_path}/api/weave/events/stream"

        conn_cls: type[http.client.HTTPConnection]
        if scheme == "https":
            conn_cls = http.client.HTTPSConnection
        elif scheme == "http":
            conn_cls = http.client.HTTPConnection
        else:
            raise ValueError(f"Unsupported SSE URL scheme: {scheme!r}")

        conn = conn_cls(host, port=port, timeout=self.socket_timeout)
        with self._conn_lock:
            if self._stop_event.is_set() or self._reconnect_event.is_set():
                try:
                    conn.close()
                except Exception:
                    pass
                return None
            self._active_conn = conn

        conn.connect()
        with self._conn_lock:
            self._active_sock = conn.sock
            aborted = self._stop_event.is_set() or self._reconnect_event.is_set()
        if aborted:
            self._abort_active_connection()
            return None
        return conn, stream_path

    def _dispatch_frame(self, event_name: str, data_lines: list[str], _event_id: str | None) -> None:
        if not data_lines or self._stop_event.is_set():
            return
        raw_data = "\n".join(data_lines)
        try:
            payload = json.loads(raw_data)
        except Exception as e:
            logger.debug("Ignoring malformed SSE JSON payload: %s", e)
            return
        if not isinstance(payload, dict):
            return
        ev_type = str(payload.get("type") or event_name or "").strip()
        if not ev_type or ev_type in self.IGNORED_EVENT_TYPES:
            return
        if ev_type not in self.WAKE_EVENT_TYPES:
            return
        try:
            self.on_event(payload)
        except Exception as e:
            logger.warning("SSE on_event handler failed for %s: %s", ev_type, e)

    def _process_sse_line(self, line: str, frame: dict[str, Any]) -> None:
        if line == "":
            self._dispatch_frame(
                frame["event_name"],
                frame["data_lines"],
                frame["event_id"],
            )
            frame["event_name"] = ""
            frame["data_lines"] = []
            frame["event_id"] = None
            return
        if line.startswith(":"):
            # Heartbeat / keepalive comment (e.g. ": ping", ": connected")
            return
        field, sep, value = line.partition(":")
        if not sep:
            field = line
            value = ""
        elif value.startswith(" "):
            value = value[1:]

        if field == "event":
            frame["event_name"] = value.strip()
        elif field == "data":
            frame["data_lines"].append(value)
        elif field == "id":
            frame["event_id"] = value
        elif field == "retry":
            try:
                ms = int(value.strip())
                if ms >= 0:
                    self.retry_ms = ms
            except ValueError:
                pass

    def _read_stream_nonblocking(self, resp: http.client.HTTPResponse, sock: socket.socket) -> None:
        sock.settimeout(0.0)
        fp = resp.fp
        chunked = bool(getattr(resp, "chunked", False))
        chunk_decoder = _ChunkedDecoder() if chunked else None
        line_buf = bytearray()
        frame: dict[str, Any] = {"event_name": "", "data_lines": [], "event_id": None}
        last_activity = time.monotonic()

        while not self._stop_event.is_set() and not self._reconnect_event.is_set():
            if fp is None:
                break

            chunk: bytes | None = None
            eof = False

            # Step 1: drain BufferedReader buffer (or perform a single non-blocking raw read)
            try:
                buf_chunk = fp.read1(8192) if hasattr(fp, "read1") else b""
            except (BlockingIOError, ssl.SSLWantReadError):
                buf_chunk = b""
            if buf_chunk:
                chunk = buf_chunk
            else:
                # Step 2: BufferedReader buffer is empty; use single-shot raw.read(8192) (or fp.read(1))
                # to distinguish EWOULDBLOCK/SSLWantReadError vs EOF without BufferedReader.read(n>1)
                # looping and discarding a partial TLS record on a subsequent SSLWantReadError.
                raw_stream = getattr(fp, "raw", None)
                try:
                    raw_chunk = raw_stream.read(8192) if raw_stream is not None else fp.read(1)
                except (BlockingIOError, ssl.SSLWantReadError):
                    raw_chunk = None

                if raw_chunk == b"":
                    eof = True
                elif raw_chunk:
                    chunk = raw_chunk

            if chunk:
                last_activity = time.monotonic()
                if chunk_decoder is not None:
                    decoded, chunk_eof = chunk_decoder.feed(chunk)
                    if decoded:
                        line_buf.extend(decoded)
                    if chunk_eof:
                        eof = True
                else:
                    line_buf.extend(chunk)

                while True:
                    nl = line_buf.find(b"\n")
                    if nl == -1:
                        break
                    raw_line = bytes(line_buf[: nl + 1])
                    del line_buf[: nl + 1]
                    line = raw_line.decode("utf-8", errors="replace").rstrip("\r\n")
                    self._process_sse_line(line, frame)
                    if self._stop_event.is_set() or self._reconnect_event.is_set():
                        return

                if eof:
                    break
                continue

            if eof:
                break

            # Step 3: wait briefly via select() so stop()/reconnect() exits within <= 0.1s on Windows
            if isinstance(sock, ssl.SSLSocket) and sock.pending() > 0:
                continue

            remaining = self.socket_timeout - (time.monotonic() - last_activity)
            if remaining <= 0.0:
                raise TimeoutError("SSE stream idle timeout")

            slice_sec = min(0.1, remaining)
            try:
                readable, _, _ = select.select([sock], [], [], slice_sec)
            except (OSError, ValueError):
                if self._stop_event.is_set() or self._reconnect_event.is_set():
                    break
                raise

            if not readable and (time.monotonic() - last_activity) >= self.socket_timeout:
                raise TimeoutError("SSE stream idle timeout")

    def _read_stream(self, resp: http.client.HTTPResponse, sock: socket.socket | None = None) -> None:
        if sock is not None and getattr(resp, "fp", None) is not None:
            try:
                fileno = sock.fileno()
            except (OSError, ValueError):
                fileno = -1
            if fileno >= 0:
                self._read_stream_nonblocking(resp, sock)
                return

        frame: dict[str, Any] = {"event_name": "", "data_lines": [], "event_id": None}
        while not self._stop_event.is_set() and not self._reconnect_event.is_set():
            raw_line = resp.readline()
            if not raw_line:
                break
            line = raw_line.decode("utf-8", errors="replace").rstrip("\r\n")
            self._process_sse_line(line, frame)

    def _run(self) -> None:
        backoff_idx = 0
        auth_backoff_idx = 0

        while not self._stop_event.is_set():
            self._reconnect_event.clear()
            cloud = self.get_cloud()
            if cloud is None:
                self._wait_interruptible(60.0)
                continue

            with cloud._lock:
                base_url = cloud.base_url
                token_used = (cloud.access_token or "").strip()

            if not token_used:
                self._wait_interruptible(60.0)
                continue

            conn: http.client.HTTPConnection | None = None
            resp: http.client.HTTPResponse | None = None
            skip_backoff = False

            try:
                opened = self._open_connection(base_url)
                if opened is None:
                    continue
                conn, stream_path = opened
                headers = {
                    "Authorization": f"Bearer {token_used}",
                    "Accept": "text/event-stream",
                    "Cache-Control": "no-cache",
                    "Connection": "keep-alive",
                }
                conn.request("GET", stream_path, headers=headers)
                resp = conn.getresponse()

                if resp.status == 200:
                    backoff_idx = 0
                    auth_backoff_idx = 0
                    if not self._stop_event.is_set() and not self._reconnect_event.is_set():
                        try:
                            self.on_connected()
                        except Exception as e:
                            logger.warning("SSE on_connected handler failed: %s", e)
                    with self._conn_lock:
                        active_sock = self._active_sock
                    self._read_stream(resp, active_sock)
                elif resp.status in (401, 422):
                    status_code = resp.status
                    try:
                        resp.close()
                    except Exception:
                        pass
                    resp = None
                    self._clear_active_connection(conn)
                    conn = None

                    with cloud._lock:
                        can_refresh = bool(cloud.refresh_token) or (
                            bool(cloud.access_token) and cloud.access_token != token_used
                        )
                    refreshed = False
                    if can_refresh:
                        try:
                            new_tok = cloud._refresh_access_token(token_used)
                            refreshed = bool(new_tok)
                        except Exception as e:
                            logger.warning("WEAVE SSE token refresh failed after HTTP %s: %s", status_code, e)
                    else:
                        logger.warning(
                            "WEAVE SSE unauthorized (HTTP %s) without refresh token; backing off.",
                            status_code,
                        )

                    if refreshed:
                        auth_backoff_idx = 0
                        skip_backoff = True
                    else:
                        delay = self._AUTH_BACKOFF_STEPS[min(auth_backoff_idx, len(self._AUTH_BACKOFF_STEPS) - 1)]
                        auth_backoff_idx += 1
                        self._wait_interruptible(delay)
                        skip_backoff = True
                elif resp.status == 403:
                    logger.warning("WEAVE SSE forbidden (HTTP 403); backing off.")
                    delay = self._AUTH_BACKOFF_STEPS[min(auth_backoff_idx, len(self._AUTH_BACKOFF_STEPS) - 1)]
                    auth_backoff_idx += 1
                    self._wait_interruptible(delay)
                    skip_backoff = True
                else:
                    logger.warning("WEAVE SSE unexpected HTTP %s; will retry.", resp.status)
            except (OSError, http.client.HTTPException, ValueError, TimeoutError) as e:
                if not self._stop_event.is_set() and not self._reconnect_event.is_set():
                    logger.warning("WEAVE SSE connection error: %s", e)
            except Exception as e:
                if not self._stop_event.is_set() and not self._reconnect_event.is_set():
                    logger.warning("WEAVE SSE unexpected error: %s", e)
            finally:
                if resp is not None:
                    try:
                        resp.close()
                    except Exception:
                        pass
                self._clear_active_connection(conn)

            if self._stop_event.is_set():
                break
            if self._reconnect_event.is_set() or skip_backoff:
                continue

            delay = self._BACKOFF_STEPS[min(backoff_idx, len(self._BACKOFF_STEPS) - 1)]
            backoff_idx += 1
            self._wait_interruptible(delay)

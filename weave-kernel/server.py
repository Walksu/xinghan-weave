"""Embedded loopback HTTP control server for WEAVE auto-managed kernel.

Allows the WEAVE Tauri desktop app to spawn weave-kernel silently on startup,
push live auth tokens + LLM settings via POST /configure, lazily start/stop
the headless openhands-agent-server engine, and pause/resume/interrupt/followup tasks.
"""

from __future__ import annotations

import json
import logging
import os
import secrets
import signal
import threading
import time
import urllib.parse
from dataclasses import replace
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

from adapters.openhands import OpenHandsAdapter
from config import KernelConfig, load_kernel_config
from process_manager import AgentServerProcess
from weave_client import WeaveCloudClient, WeaveSseClient
from worker import KernelWorker, is_coding_task_owned_by, sanitize_image_urls

logger = logging.getLogger("weave_kernel.server")


class KernelRuntime:
    def __init__(self, cfg: KernelConfig, control_token: str):
        self.cfg = cfg
        self.control_token = control_token
        self.lock = threading.RLock()
        self._proc_lock = threading.Lock()
        self.proc = AgentServerProcess(cfg)
        self.adapter: OpenHandsAdapter | None = None
        self.cloud: WeaveCloudClient | None = None
        self.worker: KernelWorker | None = None
        self.engine_info: dict[str, Any] | None = None
        self.engine_starting = False
        self.last_error: str | None = None
        self.stop_event = threading.Event()
        self._wake_event = threading.Event()

        init_access = os.getenv("WEAVE_ACCESS_TOKEN", "").strip()
        init_refresh = os.getenv("WEAVE_REFRESH_TOKEN", "").strip() or None
        if init_access:
            self.cloud = WeaveCloudClient(cfg.weave_api_base, init_access, init_refresh)

        self.sse_client = WeaveSseClient(
            get_cloud=self._get_cloud_for_sse,
            on_event=self._on_sse_event,
            on_connected=self._on_sse_connected,
            stop_event=self.stop_event,
        )

    def _get_cloud_for_sse(self) -> WeaveCloudClient | None:
        with self.lock:
            return self.cloud

    def _on_sse_connected(self) -> None:
        self.wake("sse_connected")

    def _on_sse_event(self, payload: dict[str, Any]) -> None:
        ev_type = str(payload.get("type") or "unknown")
        self.wake(f"sse:{ev_type}")

    def wake(self, reason: str = "manual") -> None:
        logger.debug("Kernel wake requested (%s)", reason)
        self._wake_event.set()

    def status(self) -> dict[str, Any]:
        with self.lock:
            running = self.proc.is_running()
            worker = self.worker
            port = self.proc.port
            base_url = self.proc.base_url if running and port else None
            sdk_version = (self.engine_info or {}).get("sdk_version")
            has_auth = self.cloud is not None
            has_llm_key = bool(self.cfg.llm_api_key)
            llm_model = self.cfg.llm_model
            repo_lock = self.cfg.repo_concurrency_lock
            last_error = self.last_error
            engine_starting = self.engine_starting

        active_ids = worker.active_task_ids() if worker else []
        return {
            "kernelOnline": True,
            "engineRunning": running,
            "engineStarting": engine_starting,
            "agentServerUrl": base_url,
            "sdkVersion": sdk_version,
            "hasAuthToken": has_auth,
            "hasLlmKey": has_llm_key,
            "llmModel": llm_model,
            "repoConcurrencyLock": repo_lock,
            "activeTaskIds": active_ids,
            "lastError": last_error,
        }

    def configure(self, data: dict[str, Any]) -> dict[str, Any]:
        old_worker_to_shutdown: KernelWorker | None = None
        url_changed = False
        auth_changed = False
        got_access_token = False

        with self.lock:
            old_base = self.cfg.weave_api_base
            updates: dict[str, Any] = {}
            if data.get("weaveApiBase"):
                new_base = str(data["weaveApiBase"]).rstrip("/")
                updates["weave_api_base"] = new_base
                if new_base != old_base:
                    url_changed = True
            if data.get("llmModel"):
                updates["llm_model"] = str(data["llmModel"]).strip()
            if "llmBaseUrl" in data:
                val = str(data.get("llmBaseUrl") or "").strip()
                updates["llm_base_url"] = val or None
            if data.get("clearLlmApiKey"):
                updates["llm_api_key"] = None
            elif "llmApiKey" in data and str(data.get("llmApiKey") or "").strip():
                updates["llm_api_key"] = str(data["llmApiKey"]).strip()
            if "repoConcurrencyLock" in data:
                updates["repo_concurrency_lock"] = bool(data["repoConcurrencyLock"])
            if data.get("sdkPath"):
                p = Path(str(data["sdkPath"]).strip())
                if p.is_dir():
                    updates["sdk_path"] = p

            if updates:
                self.cfg = replace(self.cfg, **updates)
                self.proc.cfg = self.cfg
                if self.worker:
                    self.worker.cfg = self.cfg

            access = str(data.get("accessToken") or "").strip()
            refresh = str(data.get("refreshToken") or "").strip() or None
            if access:
                self.cloud = WeaveCloudClient(self.cfg.weave_api_base, access, refresh)
                auth_changed = True
                got_access_token = True
                if self.worker:
                    self.worker.set_cloud(self.cloud)
                elif self.adapter and self.proc.is_running():
                    self.worker = KernelWorker(self.cfg, self.cloud, self.adapter)
            elif data.get("clearAuth"):
                self.cloud = None
                old_worker_to_shutdown = self.worker
                self.worker = None
                auth_changed = True
            elif url_changed and self.cloud is not None:
                with self.cloud._lock:
                    self.cloud.base_url = self.cfg.weave_api_base

            self.last_error = None

        if old_worker_to_shutdown is not None:
            try:
                old_worker_to_shutdown.shutdown()
            except Exception as e:
                logger.warning("Failed shutting down worker on clearAuth: %s", e)

        if auth_changed or url_changed:
            self.sse_client.reconnect()
        if got_access_token:
            self.wake("configure")

        return self.status()

    def start_engine(self) -> dict[str, Any]:
        with self.lock:
            if self.stop_event.is_set() or self.proc.is_running() or self.engine_starting:
                return self.status()
            self.engine_starting = True
            self.last_error = None

        try:
            with self._proc_lock:
                if self.stop_event.is_set():
                    return self.status()
                info = self.proc.start()
            with self.lock:
                if self.stop_event.is_set():
                    pass
                else:
                    self.engine_info = info
                    self.adapter = OpenHandsAdapter(self.proc.base_url, self.cfg.session_api_key)
                    if self.cloud and not self.worker:
                        self.worker = KernelWorker(self.cfg, self.cloud, self.adapter)
                    elif self.cloud and self.worker:
                        self.worker.adapter = self.adapter
        except Exception as e:
            logger.exception("Failed starting openhands-agent-server")
            with self.lock:
                self.last_error = str(e)[:500]
        finally:
            with self.lock:
                self.engine_starting = False
        return self.status()

    def stop_engine(self) -> dict[str, Any]:
        with self.lock:
            worker = self.worker
            self.worker = None
            self.adapter = None
            self.engine_info = None

        if worker is not None:
            try:
                worker.shutdown()
            except Exception as e:
                logger.warning("Worker shutdown error: %s", e)

        with self._proc_lock:
            self.proc.stop()
        return self.status()

    def task_action(self, action: str, task_id: str) -> bool:
        with self.lock:
            worker = self.worker
        if not worker:
            return False
        if action == "pause":
            return worker.pause_task(task_id)
        if action == "resume":
            return worker.resume_task(task_id)
        if action == "interrupt":
            return worker.interrupt_task(task_id)
        return False

    def task_followup(
        self,
        task_id: str,
        message: str,
        image_urls: list[str] | None = None,
    ) -> bool:
        text = (message or "").strip()
        if not text:
            return False
        clean_images = sanitize_image_urls(image_urls)
        with self.lock:
            worker = self.worker
            cloud = self.cloud
            running = self.proc.is_running()
            stopping = self.stop_event.is_set()

        if worker is None and cloud is not None and not running and not stopping:
            try:
                me = cloud.get_me()
                me_id = str(me.get("id") or "").strip() if isinstance(me, dict) else ""
                task_obj = cloud.get_task(task_id)
                if (
                    me_id
                    and isinstance(task_obj, dict)
                    and is_coding_task_owned_by(task_obj, me_id)
                    and str(task_obj.get("ohConversationId") or "").strip()
                ):
                    self.start_engine()
                    with self.lock:
                        worker = self.worker
            except Exception as e:
                logger.warning("Follow-up engine lazy-start check failed for %s: %s", task_id, e)

        if not worker:
            return False
        if clean_images:
            return worker.send_followup(task_id, text, image_urls=clean_images)
        return worker.send_followup(task_id, text)

    def worker_loop(self) -> None:
        pending_cloud_sync = True
        last_cloud_sync_at = 0.0

        while not self.stop_event.is_set():
            run_cloud_sync = pending_cloud_sync or self._wake_event.is_set()
            if run_cloud_sync:
                self._wake_event.clear()
                pending_cloud_sync = False

            try:
                with self.lock:
                    cloud = self.cloud
                    worker = self.worker
                    running = self.proc.is_running()
                    starting = self.engine_starting

                if run_cloud_sync:
                    # Lazy-start Agent Server only when an owned coding task is queued or in-flight
                    if cloud and not running and not starting:
                        me = cloud.get_me()
                        me_id = str(me.get("id") or "").strip() if isinstance(me, dict) else ""
                        if me_id:
                            tasks = cloud.list_tasks()
                            has_actionable = any(
                                is_coding_task_owned_by(t, me_id)
                                and (
                                    (t.get("status") == "running" and t.get("executionState") == "queued")
                                    or (
                                        t.get("executionState") in ("running", "paused")
                                        and str(t.get("ohConversationId") or "").strip()
                                    )
                                )
                                for t in tasks
                                if isinstance(t, dict)
                            )
                            if has_actionable:
                                logger.info("Detected actionable coding task for user %s; lazy-starting openhands-agent-server...", me_id)
                                self.start_engine()
                                with self.lock:
                                    worker = self.worker

                    if worker and self.proc.is_running():
                        worker.sync_cloud_tasks()
                    last_cloud_sync_at = time.monotonic()
                elif worker and self.proc.is_running() and worker.active_task_ids():
                    worker.poll_active()
            except Exception as e:
                logger.warning("Kernel loop tick error: %s", e)
                with self.lock:
                    self.last_error = str(e)[:400]
                if run_cloud_sync:
                    last_cloud_sync_at = time.monotonic()

            if self.stop_event.wait(0) or self.stop_event.is_set():
                break

            with self.lock:
                active_worker = self.worker
                engine_up = self.proc.is_running()
            has_active = bool(active_worker and engine_up and active_worker.active_task_ids())
            wait_timeout = self.cfg.poll_interval_sec if has_active else self.cfg.idle_sync_interval_sec

            woken = self._wake_event.wait(wait_timeout)
            if self.stop_event.is_set():
                break
            if woken:
                pending_cloud_sync = True
            elif not has_active:
                pending_cloud_sync = True
            elif (time.monotonic() - last_cloud_sync_at) >= self.cfg.idle_sync_interval_sec:
                pending_cloud_sync = True

    def shutdown(self) -> None:
        self.stop_event.set()
        self._wake_event.set()
        self.sse_client.stop()
        self.sse_client.join(timeout=1.5)
        self.stop_engine()


def make_handler(runtime: KernelRuntime):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, format: str, *args) -> None:  # noqa: A002
            return  # Keep stdout/stderr quiet

        def _send_json(self, code: int, payload: dict[str, Any]) -> None:
            raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            self.send_response(code)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(raw)))
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Access-Control-Allow-Headers", "Content-Type, X-Weave-Kernel-Token")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.end_headers()
            self.wfile.write(raw)

        def _authorized(self) -> bool:
            token = self.headers.get("X-Weave-Kernel-Token", "")
            return bool(token) and secrets.compare_digest(token, runtime.control_token)

        def _read_json(self) -> dict[str, Any]:
            length = int(self.headers.get("Content-Length", "0") or "0")
            if length <= 0:
                return {}
            try:
                parsed = json.loads(self.rfile.read(length).decode("utf-8"))
                return parsed if isinstance(parsed, dict) else {}
            except Exception:
                return {}

        def _clean_path(self) -> str:
            return urllib.parse.urlsplit(self.path).path

        def do_OPTIONS(self) -> None:  # noqa: N802
            self._send_json(204, {})

        def do_GET(self) -> None:  # noqa: N802
            path = self._clean_path()
            if path == "/status":
                if not self._authorized():
                    self._send_json(401, {"success": False, "message": "Unauthorized"})
                    return
                self._send_json(200, {"success": True, "data": runtime.status()})
                return
            if path == "/health":
                self._send_json(200, {"success": True, "status": "ok", "pid": os.getpid()})
                return
            self._send_json(404, {"success": False, "message": "Not Found"})

        def do_POST(self) -> None:  # noqa: N802
            if not self._authorized():
                self._send_json(401, {"success": False, "message": "Unauthorized"})
                return

            path = self._clean_path()
            if path == "/configure":
                status = runtime.configure(self._read_json())
                self._send_json(200, {"success": True, "data": status})
                return

            if path == "/wake":
                runtime.wake("local_api")
                self._send_json(200, {"success": True, "data": runtime.status()})
                return

            if path == "/start-engine":
                threading.Thread(target=runtime.start_engine, daemon=True).start()
                time.sleep(0.05)
                self._send_json(202, {"success": True, "data": runtime.status()})
                return

            if path == "/stop-engine":
                status = runtime.stop_engine()
                self._send_json(200, {"success": True, "data": status})
                return

            if path == "/shutdown":
                self._send_json(200, {"success": True})

                def _stop():
                    runtime.shutdown()
                    httpd_ref = getattr(self.server, "shutdown", None)
                    if callable(httpd_ref):
                        httpd_ref()

                threading.Thread(target=_stop, daemon=True).start()
                return

            if path.startswith("/tasks/followup/"):
                task_id = urllib.parse.unquote(path[len("/tasks/followup/"):].strip("/"))
                body = self._read_json()
                message = str(body.get("message") or body.get("text") or "").strip()
                raw_images = body.get("imageUrls") if "imageUrls" in body else body.get("image_urls")
                image_urls = sanitize_image_urls(raw_images)
                if not task_id or not message:
                    self._send_json(400, {"success": False, "message": "Missing task_id or message"})
                    return
                try:
                    ok = runtime.task_followup(task_id, message, image_urls=image_urls)
                except Exception as e:
                    logger.warning("task_followup failed for %s: %s", task_id, e)
                    self._send_json(502, {"success": False, "message": str(e)[:400], "data": runtime.status()})
                    return
                runtime.wake("followup")
                self._send_json(200 if ok else 404, {"success": ok, "data": runtime.status()})
                return

            for prefix, act in (
                ("/tasks/pause/", "pause"),
                ("/tasks/resume/", "resume"),
                ("/tasks/interrupt/", "interrupt"),
            ):
                if path.startswith(prefix):
                    task_id = urllib.parse.unquote(path[len(prefix):].strip("/"))
                    try:
                        ok = runtime.task_action(act, task_id)
                    except Exception as e:
                        logger.warning("task_action %s failed for %s: %s", act, task_id, e)
                        self._send_json(502, {"success": False, "message": str(e)[:400], "data": runtime.status()})
                        return
                    self._send_json(200 if ok else 404, {"success": ok, "data": runtime.status()})
                    return

            self._send_json(404, {"success": False, "message": "Not Found"})

    return Handler


def run_control_server() -> int:
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    )
    cfg = load_kernel_config()
    control_token = os.getenv("WEAVE_KERNEL_CONTROL_TOKEN", "").strip() or secrets.token_urlsafe(24)
    port = int(os.getenv("WEAVE_KERNEL_PORT", str(cfg.local_control_port)))

    runtime = KernelRuntime(cfg, control_token)
    httpd = ThreadingHTTPServer(("127.0.0.1", port), make_handler(runtime))

    def _handle_sig(_sig, _frame):
        runtime.stop_event.set()
        runtime.wake("signal")
        runtime.sse_client.stop()
        threading.Thread(target=httpd.shutdown, daemon=True).start()

    signal.signal(signal.SIGINT, _handle_sig)
    signal.signal(signal.SIGTERM, _handle_sig)

    runtime.sse_client.start()
    worker_thread = threading.Thread(target=runtime.worker_loop, daemon=True)
    worker_thread.start()
    logger.info("WEAVE Kernel control server listening on http://127.0.0.1:%d", port)

    try:
        httpd.serve_forever(poll_interval=0.4)
    finally:
        runtime.shutdown()
        httpd.server_close()
        logger.info("WEAVE Kernel control server exited cleanly.")
    return 0


if __name__ == "__main__":
    raise SystemExit(run_control_server())

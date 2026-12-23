"""CLI entrypoint for WEAVE headless OpenHands kernel."""

from __future__ import annotations

import logging
import os
import signal
import sys
import threading
import time

from adapters.openhands import OpenHandsAdapter
from config import load_kernel_config
from process_manager import AgentServerProcess
from weave_client import WeaveCloudClient, WeaveSseClient
from worker import KernelWorker


def main() -> int:
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    )
    cfg = load_kernel_config()
    access_token = os.getenv("WEAVE_ACCESS_TOKEN", "").strip()
    refresh_token = os.getenv("WEAVE_REFRESH_TOKEN", "").strip() or None
    if not access_token:
        print("Missing WEAVE_ACCESS_TOKEN env var.", file=sys.stderr)
        return 1

    proc = AgentServerProcess(cfg)
    stop_event = threading.Event()
    wake_event = threading.Event()

    def _stop(_sig, _frame):
        stop_event.set()
        wake_event.set()

    signal.signal(signal.SIGINT, _stop)
    signal.signal(signal.SIGTERM, _stop)

    info = proc.start()
    logging.info(
        "Headless openhands-agent-server ready at %s (sdk=%s)",
        proc.base_url,
        info.get("sdk_version"),
    )

    worker: KernelWorker | None = None
    sse_client: WeaveSseClient | None = None
    try:
        adapter = OpenHandsAdapter(proc.base_url, cfg.session_api_key)
        cloud = WeaveCloudClient(cfg.weave_api_base, access_token, refresh_token)
        worker = KernelWorker(cfg, cloud, adapter)
        sse_client = WeaveSseClient(
            get_cloud=lambda: cloud,
            on_event=lambda _ev: wake_event.set(),
            on_connected=lambda: wake_event.set(),
            stop_event=stop_event,
        )
        sse_client.start()

        pending_cloud_sync = True
        last_cloud_sync_at = 0.0
        while not stop_event.is_set():
            run_cloud_sync = pending_cloud_sync or wake_event.is_set()
            if run_cloud_sync:
                wake_event.clear()
                pending_cloud_sync = False

            try:
                if run_cloud_sync:
                    worker.sync_cloud_tasks()
                    last_cloud_sync_at = time.monotonic()
                elif worker.active_task_ids():
                    worker.poll_active()
            except Exception as e:
                logging.warning("CLI kernel loop error: %s", e)
                if run_cloud_sync:
                    last_cloud_sync_at = time.monotonic()

            if stop_event.is_set():
                break

            has_active = bool(worker.active_task_ids())
            wait_timeout = cfg.poll_interval_sec if has_active else cfg.idle_sync_interval_sec
            woken = wake_event.wait(wait_timeout)
            if stop_event.is_set():
                break
            if woken or not has_active or (time.monotonic() - last_cloud_sync_at) >= cfg.idle_sync_interval_sec:
                pending_cloud_sync = True
    finally:
        stop_event.set()
        wake_event.set()
        if sse_client is not None:
            sse_client.stop()
            sse_client.join(timeout=1.5)
        if worker is not None:
            try:
                worker.shutdown()
            except Exception:
                pass
        proc.stop()
        logging.info("openhands-agent-server stopped cleanly.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

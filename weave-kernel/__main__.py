"""CLI entrypoint for WEAVE headless OpenHands kernel."""

from __future__ import annotations

import logging
import os
import signal
import sys
import time

from adapters.openhands import OpenHandsAdapter
from config import load_kernel_config
from process_manager import AgentServerProcess
from weave_client import WeaveCloudClient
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
    stopping = False

    def _stop(_sig, _frame):
        nonlocal stopping
        stopping = True

    signal.signal(signal.SIGINT, _stop)
    signal.signal(signal.SIGTERM, _stop)

    info = proc.start()
    logging.info(
        "Headless openhands-agent-server ready at %s (sdk=%s)",
        proc.base_url,
        info.get("sdk_version"),
    )

    worker: KernelWorker | None = None
    try:
        adapter = OpenHandsAdapter(proc.base_url, cfg.session_api_key)
        cloud = WeaveCloudClient(cfg.weave_api_base, access_token, refresh_token)
        worker = KernelWorker(cfg, cloud, adapter)
        while not stopping:
            worker.tick()
            time.sleep(cfg.poll_interval_sec)
    finally:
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

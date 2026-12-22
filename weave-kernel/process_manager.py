"""Managed headless subprocess lifecycle for openhands-agent-server.

Mirrors WEAVE/OpenHands-main/scripts/dev-safe.mjs & dev-with-automation.mjs:
- Allocates a free loopback port on 127.0.0.1
- Injects PYTHONUTF8=1 (critical on Windows to avoid cp1252 JSON crashes)
- Passes OH_SESSION_API_KEYS_0 + local editable SDK workspace paths
- Uses taskkill /pid /t /f on Windows so no zombie python children remain
"""

from __future__ import annotations

import json
import os
import shutil
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import BinaryIO

from config import KernelConfig


def find_free_loopback_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def validate_sdk_path(sdk_path: Path) -> None:
    required = (
        "openhands-agent-server",
        "openhands-sdk",
        "openhands-tools",
        "openhands-workspace",
    )
    if not sdk_path.is_dir():
        raise FileNotFoundError(f"OpenHands SDK path does not exist: {sdk_path}")
    missing = [sub for sub in required if not (sdk_path / sub).is_dir()]
    if missing:
        raise FileNotFoundError(f"OpenHands SDK missing subdirectories: {missing}")


def resolve_uvx() -> str:
    env_uvx = (os.getenv("WEAVE_UVX_PATH") or "").strip()
    if env_uvx and Path(env_uvx).is_file():
        return env_uvx

    which_uvx = shutil.which("uvx") or shutil.which("uvx.exe")
    if which_uvx:
        return which_uvx

    exe_dir = Path(sys.executable).resolve().parent
    prefix_dir = Path(sys.prefix).resolve()
    candidates = [
        exe_dir / "uvx.exe",
        exe_dir / "uvx",
        exe_dir / "Scripts" / "uvx.exe",
        prefix_dir / "Scripts" / "uvx.exe",
        prefix_dir / "bin" / "uvx",
        Path(r"D:\python3.11.8\Scripts\uvx.exe"),
        Path.home() / ".local" / "bin" / "uvx.exe",
        Path.home() / ".local" / "bin" / "uvx",
        Path.home() / ".cargo" / "bin" / "uvx.exe",
    ]
    for cand in candidates:
        if cand.is_file():
            return str(cand)

    raise FileNotFoundError("uvx executable not found in PATH or Python Scripts directories")


def build_agent_server_command(cfg: KernelConfig, port: int) -> list[str]:
    uvx = resolve_uvx()

    cmd = [uvx]
    if not os.getenv("UV_PYTHON"):
        cmd += ["--python", ">=3.12,<3.15"]

    cmd += [
        "--from", str(cfg.sdk_path / "openhands-agent-server"),
        "--with-editable", str(cfg.sdk_path / "openhands-sdk"),
        "--with-editable", str(cfg.sdk_path / "openhands-tools"),
        "--with-editable", str(cfg.sdk_path / "openhands-workspace"),
        "--with", "posthog>=6,<7",
        "agent-server",
        "--host", "127.0.0.1",
        "--port", str(port),
    ]
    return cmd


def build_agent_server_env(cfg: KernelConfig, port: int) -> dict[str, str]:
    conv_dir = cfg.state_dir / "conversations"
    bash_dir = cfg.state_dir / "bash_events"
    tmux_dir = cfg.state_dir / "tmux"
    for d in (cfg.state_dir, conv_dir, bash_dir, tmux_dir):
        d.mkdir(parents=True, exist_ok=True)

    env = dict(os.environ)
    env.update({
        "PYTHONUTF8": "1",
        "PYTHONIOENCODING": "utf-8",
        "OH_PERSISTENCE_DIR": str(cfg.state_dir),
        "OH_CONVERSATIONS_PATH": str(conv_dir),
        "OH_BASH_EVENTS_DIR": str(bash_dir),
        "TMUX_TMPDIR": env.get("TMUX_TMPDIR") or str(tmux_dir),
        "OH_SECRET_KEY": cfg.secret_key,
        "OH_SESSION_API_KEYS_0": cfg.session_api_key,
        "AGENT_SERVER_URL": f"http://127.0.0.1:{port}",
        "OPENHANDS_REMOTE_WS_READY_REQUIRED": env.get("OPENHANDS_REMOTE_WS_READY_REQUIRED", "false"),
        "LOG_LEVEL": env.get("LOG_LEVEL") or "WARNING",
    })
    return env


def _release_stale_leases(conversations_dir: Path) -> None:
    if not conversations_dir.is_dir():
        return
    for lease_file in conversations_dir.glob("*/owner_lease.json"):
        try:
            lease_file.unlink(missing_ok=True)
        except OSError:
            pass


class AgentServerProcess:
    def __init__(self, cfg: KernelConfig):
        self.cfg = cfg
        self.port: int | None = None
        self.proc: subprocess.Popen[bytes] | None = None
        self._log_fp: BinaryIO | None = None
        self.runtime_file = cfg.state_dir / "agent-server-runtime.json"

    @property
    def base_url(self) -> str:
        if self.port is None:
            raise RuntimeError("Agent Server has not been started")
        return f"http://127.0.0.1:{self.port}"

    def is_running(self) -> bool:
        return self.proc is not None and self.proc.poll() is None

    def _close_log_fp(self) -> None:
        if self._log_fp is not None:
            try:
                self._log_fp.flush()
            except Exception:
                pass
            try:
                self._log_fp.close()
            except Exception:
                pass
            self._log_fp = None

    def _probe_ready(self, port: int, timeout: float = 2.0) -> dict | None:
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/ready", timeout=timeout) as resp:
                if resp.status != 200:
                    return None
        except Exception:
            return None

        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/server_info", timeout=timeout) as resp:
                if resp.status == 200:
                    data = json.loads(resp.read().decode("utf-8"))
                    if isinstance(data, dict):
                        return data
        except Exception:
            pass
        return {"status": "ready"}

    def _best_effort_unload(self, port: int, timeout: float = 3.0) -> None:
        try:
            req = urllib.request.Request(
                f"http://127.0.0.1:{port}/api/conversations/unload",
                data=json.dumps({"timeout_seconds": timeout}).encode("utf-8"),
                headers={
                    "Content-Type": "application/json",
                    "Accept": "application/json",
                    "X-Session-API-Key": self.cfg.session_api_key,
                },
                method="POST",
            )
            with urllib.request.urlopen(req, timeout=timeout):
                pass
        except Exception:
            pass

    def start(self, port: int | None = None) -> dict:
        validate_sdk_path(self.cfg.sdk_path)
        if self.is_running() and self.port is not None:
            info = self._probe_ready(self.port)
            if info:
                return info

        self._close_log_fp()
        self.port = port or find_free_loopback_port()
        _release_stale_leases(self.cfg.state_dir / "conversations")

        cmd = build_agent_server_command(self.cfg, self.port)
        env = build_agent_server_env(self.cfg, self.port)

        log_path = self.cfg.state_dir / "agent-server.log"
        self._log_fp = open(log_path, "ab")

        creationflags = 0x08000000 if sys.platform == "win32" else 0  # CREATE_NO_WINDOW
        try:
            self.proc = subprocess.Popen(
                cmd,
                cwd=str(self.cfg.state_dir),
                env=env,
                stdin=subprocess.DEVNULL,
                stdout=self._log_fp,
                stderr=subprocess.STDOUT,
                shell=False,
                creationflags=creationflags,
            )
        except Exception:
            self._close_log_fp()
            raise

        deadline = time.monotonic() + self.cfg.agent_server_startup_timeout_sec
        while time.monotonic() < deadline:
            if self.proc.poll() is not None:
                rc = self.proc.returncode
                self._close_log_fp()
                self.proc = None
                log_tail = ""
                try:
                    log_tail = log_path.read_text(encoding="utf-8", errors="ignore")[-1500:]
                except OSError:
                    pass
                raise RuntimeError(
                    f"openhands-agent-server exited early (code={rc}).\n{log_tail}"
                )
            info = self._probe_ready(self.port)
            if info:
                self.runtime_file.write_text(
                    json.dumps(
                        {
                            "pid": self.proc.pid,
                            "port": self.port,
                            "url": self.base_url,
                            "version": info.get("version"),
                            "sdk_version": info.get("sdk_version"),
                        },
                        indent=2,
                    ),
                    encoding="utf-8",
                )
                return info
            time.sleep(0.5)

        self.stop()
        raise TimeoutError(
            f"Timed out waiting for openhands-agent-server on port {self.port}. "
            f"Check log: {log_path}"
        )

    def stop(self) -> None:
        if self.proc is not None and self.proc.poll() is None:
            if self.port is not None:
                self._best_effort_unload(self.port)
            pid = self.proc.pid
            if sys.platform == "win32":
                subprocess.run(
                    ["taskkill", "/pid", str(pid), "/t", "/f"],
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                    creationflags=0x08000000,
                )
            else:
                self.proc.terminate()
                try:
                    self.proc.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    self.proc.kill()
        self.proc = None
        self.port = None
        self._close_log_fp()
        try:
            self.runtime_file.unlink(missing_ok=True)
        except OSError:
            pass

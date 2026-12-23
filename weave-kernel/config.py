"""Configuration loader for WEAVE local execution kernel."""

from __future__ import annotations

import os
import secrets
from dataclasses import dataclass
from pathlib import Path


DEFAULT_SDK_PATH = r"D:\万寰\星瀚科技\集团自动agent系统\software-agent-sdk-main"
DEFAULT_WEAVE_API_BASE = "https://122.51.249.16"
DEFAULT_STATE_DIR = Path.home() / ".weave" / "kernel"


def _read_or_create_secret(path: Path) -> str:
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.is_file():
        val = path.read_text(encoding="utf-8").strip()
        if val:
            return val
    val = secrets.token_urlsafe(32)
    path.write_text(val, encoding="utf-8")
    return val


@dataclass(frozen=True)
class KernelConfig:
    sdk_path: Path
    state_dir: Path
    session_api_key: str
    secret_key: str
    weave_api_base: str
    llm_model: str
    llm_base_url: str | None
    llm_api_key: str | None
    poll_interval_sec: float = 3.0
    idle_sync_interval_sec: float = 60.0
    stall_timeout_sec: float = 300.0
    agent_server_startup_timeout_sec: float = 90.0
    max_iterations: int = 120
    repo_concurrency_lock: bool = True
    local_control_host: str = "127.0.0.1"
    local_control_port: int = 18790


def _resolve_sdk_path() -> Path:
    env_sdk = (
        os.getenv("OH_AGENT_SERVER_LOCAL_PATH")
        or os.getenv("WEAVE_OH_SDK_PATH")
        or os.getenv("WEAVE_SDK_PATH")
        or ""
    ).strip()
    if env_sdk:
        return Path(env_sdk).expanduser().resolve()

    here = Path(__file__).resolve().parent
    candidates = (
        here / "software-agent-sdk-main",
        here.parent / "software-agent-sdk-main",
        here.parent.parent / "software-agent-sdk-main",
        Path(DEFAULT_SDK_PATH),
    )
    for cand in candidates:
        if cand.is_dir():
            return cand.resolve()
    return Path(DEFAULT_SDK_PATH).resolve()


def _parse_bool_env(name: str, default: bool) -> bool:
    raw = os.getenv(name)
    if raw is None or not raw.strip():
        return default
    return raw.strip().lower() not in ("0", "false", "no", "off")


def load_kernel_config() -> KernelConfig:
    state_dir = Path(os.getenv("WEAVE_KERNEL_STATE_DIR", str(DEFAULT_STATE_DIR))).expanduser().resolve()
    state_dir.mkdir(parents=True, exist_ok=True)

    session_key = (
        os.getenv("OH_SESSION_API_KEYS_0")
        or os.getenv("WEAVE_OH_SESSION_KEY")
        or _read_or_create_secret(state_dir / "oh-session-key.txt")
    )
    secret_key = os.getenv("OH_SECRET_KEY") or _read_or_create_secret(state_dir / "oh-secret-key.txt")

    return KernelConfig(
        sdk_path=_resolve_sdk_path(),
        state_dir=state_dir,
        session_api_key=session_key,
        secret_key=secret_key,
        weave_api_base=(os.getenv("WEAVE_API_BASE") or DEFAULT_WEAVE_API_BASE).rstrip("/"),
        llm_model=os.getenv("WEAVE_LLM_MODEL") or "openai/deepseek-chat",
        llm_base_url=os.getenv("WEAVE_LLM_BASE_URL") or None,
        llm_api_key=os.getenv("WEAVE_LLM_API_KEY") or os.getenv("OPENAI_API_KEY") or None,
        poll_interval_sec=float(os.getenv("WEAVE_POLL_INTERVAL_SEC", "3.0")),
        idle_sync_interval_sec=float(os.getenv("WEAVE_IDLE_SYNC_INTERVAL_SEC", "60.0")),
        stall_timeout_sec=float(os.getenv("WEAVE_STALL_TIMEOUT_SEC", "300.0")),
        agent_server_startup_timeout_sec=float(os.getenv("WEAVE_OH_STARTUP_TIMEOUT_SEC", "90.0")),
        max_iterations=int(os.getenv("WEAVE_OH_MAX_ITERATIONS", "120")),
        repo_concurrency_lock=_parse_bool_env("WEAVE_REPO_CONCURRENCY_LOCK", True),
        local_control_host="127.0.0.1",
        local_control_port=int(os.getenv("WEAVE_KERNEL_PORT", "18790")),
    )

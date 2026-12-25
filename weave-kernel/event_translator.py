"""Translate raw OpenHands Agent Server events & git diffs into compact WEAVE payloads."""

from __future__ import annotations

import difflib
import hashlib
import subprocess
import sys
from pathlib import Path
from typing import Any

_CREATE_NO_WINDOW = 0x08000000 if sys.platform == "win32" else 0
_GIT_EMPTY_TREE_HASH = "4b825dc642cb6eb9a060e54bf8d69288fbee4904"


def extract_execution_status(conversation_info: dict[str, Any], events: list[dict[str, Any]]) -> str:
    status = conversation_info.get("execution_status")
    if isinstance(status, str) and status:
        return status
    for ev in reversed(events):
        kind = ev.get("kind")
        if kind == "ConversationStateUpdateEvent":
            key = ev.get("key")
            val = ev.get("value")
            if key == "execution_status" and isinstance(val, str):
                return val
            if key == "full_state" and isinstance(val, dict) and isinstance(val.get("execution_status"), str):
                return val["execution_status"]
        elif kind == "ConversationErrorEvent":
            return "error"
    return "running"


def extract_error_summary(events: list[dict[str, Any]]) -> str:
    for ev in reversed(events):
        kind = ev.get("kind") or ""
        if kind in ("ConversationErrorEvent", "ServerErrorEvent", "AgentErrorEvent"):
            err = ev.get("error") or ev.get("detail") or ev.get("message") or ""
            code = ev.get("code") or ev.get("tool_name") or ""
            if err and code:
                return f"[{code}] {err}"[:400]
            if err:
                return str(err)[:400]
    return ""


def _extract_content_text(raw: Any) -> str:
    if isinstance(raw, str):
        return raw.strip()
    if isinstance(raw, list):
        parts: list[str] = []
        for item in raw:
            if isinstance(item, str):
                if item.strip():
                    parts.append(item.strip())
            elif isinstance(item, dict):
                txt = item.get("text")
                if isinstance(txt, str) and txt.strip():
                    parts.append(txt.strip())
        return "\n".join(parts).strip()
    return ""


def _stable_event_id(conv_id: str, ev: dict[str, Any], idx: int, kind: str, content: str) -> str:
    raw_id = str(ev.get("id") or ev.get("event_id") or "").strip()
    if raw_id:
        return f"oh:{conv_id[:16]}:{raw_id}"[:128]
    digest = hashlib.sha1(
        f"{conv_id}|{idx}|{kind}|{ev.get('source') or ''}|{content[:160]}".encode("utf-8", errors="replace")
    ).hexdigest()[:16]
    return f"oh:{conv_id[:16]}:h:{digest}"[:128]


def _cap_str(val: Any, limit: int) -> str | None:
    if isinstance(val, str) and val != "":
        return val[:limit]
    return None


def _sanitize_thinking_blocks(raw: Any, max_blocks: int = 8) -> list[dict[str, Any]] | None:
    if not isinstance(raw, list) or not raw:
        return None
    out: list[dict[str, Any]] = []
    for blk in raw[:max_blocks]:
        if not isinstance(blk, dict):
            continue
        btype = str(blk.get("type") or "thinking")[:32]
        entry: dict[str, Any] = {"type": btype}
        if isinstance(blk.get("thinking"), str):
            entry["thinking"] = blk["thinking"][:4000]
        if isinstance(blk.get("data"), str):
            entry["data"] = blk["data"][:4000]
        if isinstance(blk.get("signature"), str):
            entry["signature"] = blk["signature"][:256]
        out.append(entry)
    return out or None


def _sanitize_task_list(raw: Any, max_items: int = 100) -> list[dict[str, Any]] | None:
    if not isinstance(raw, list):
        return None
    out: list[dict[str, Any]] = []
    for item in raw[:max_items]:
        if not isinstance(item, dict):
            continue
        entry: dict[str, Any] = {}
        if item.get("id") is not None:
            entry["id"] = str(item["id"])[:64]
        if item.get("title") is not None:
            entry["title"] = str(item["title"])[:400]
        if item.get("status") is not None:
            entry["status"] = str(item["status"])[:32]
        if item.get("notes") is not None:
            entry["notes"] = str(item["notes"])[:1000]
        out.append(entry)
    return out


def _common_event_metadata(
    ev: dict[str, Any],
    *,
    action: dict[str, Any] | None = None,
    observation: dict[str, Any] | None = None,
) -> dict[str, Any]:
    meta: dict[str, Any] = {}
    ev_id = _cap_str(ev.get("id") or ev.get("event_id"), 128)
    if ev_id:
        meta["eventId"] = ev_id
    ts = _cap_str(ev.get("timestamp"), 64)
    if ts:
        meta["timestamp"] = ts
    tool_call_id = _cap_str(ev.get("tool_call_id"), 128)
    if tool_call_id:
        meta["toolCallId"] = tool_call_id
    action_id = _cap_str(ev.get("action_id"), 128)
    if action_id:
        meta["actionId"] = action_id
    if isinstance(action, dict):
        ak = _cap_str(action.get("kind"), 64)
        if ak:
            meta["actionKind"] = ak
    if isinstance(observation, dict):
        ok = _cap_str(observation.get("kind"), 64)
        if ok:
            meta["observationKind"] = ok
    reasoning = _cap_str(ev.get("reasoning_content"), 4000)
    if reasoning:
        meta["reasoningContent"] = reasoning
    tblocks = _sanitize_thinking_blocks(ev.get("thinking_blocks"))
    if tblocks:
        meta["thinkingBlocks"] = tblocks
    if ev.get("security_risk") is not None:
        meta["securityRisk"] = ev["security_risk"]
    return meta


def extract_messages_from_events(
    conversation_id: str,
    events: list[dict[str, Any]],
    *,
    max_items: int = 120,
) -> list[dict[str, Any]]:
    """Map OpenHands Agent Server events into idempotent WEAVE message payloads.

    Skips user messages (already persisted by WEAVE cloud endpoints) and state updates.
    Returns payloads keyed by deterministic `sourceEventId` for deduplication.
    """
    out: list[dict[str, Any]] = []
    for idx, ev in enumerate(events):
        if not isinstance(ev, dict):
            continue
        kind = str(ev.get("kind") or "")
        source = str(ev.get("source") or "").lower()

        if kind == "ConversationStateUpdateEvent":
            continue

        # 1. Error events
        if kind in ("AgentErrorEvent", "ConversationErrorEvent", "ServerErrorEvent"):
            err = ev.get("error") or ev.get("detail") or ev.get("message") or "Agent error"
            tool_name = str(ev.get("tool_name") or "").strip()
            code = ev.get("code") or tool_name or ""
            content = f"[{code}] {err}" if code else str(err)
            if not content.strip():
                content = f"[{kind}] Agent error"
            meta_err: dict[str, Any] = {
                "kind": "error",
                "level": "error",
                "eventKind": kind,
                **({"tool": tool_name[:64]} if tool_name else {}),
                **({"code": str(code)[:64]} if code else {}),
                **_common_event_metadata(ev),
            }
            out.append({
                "role": "system",
                "senderName": kind,
                "content": content[:1200],
                "metadata": meta_err,
                "sourceEventId": _stable_event_id(conversation_id, ev, idx, kind, content),
            })
            continue

        # 2. Agent MessageEvent (skip user source; already persisted by WEAVE)
        if kind == "MessageEvent":
            if source == "user":
                continue
            llm_msg = ev.get("llm_message")
            raw_content = llm_msg.get("content") if isinstance(llm_msg, dict) else ev.get("message")
            text = _extract_content_text(raw_content)
            if not text:
                continue
            out.append({
                "role": "assistant",
                "senderName": "OpenHands Agent",
                "content": text[:8000],
                "metadata": {
                    "kind": "message",
                    "eventKind": kind,
                    **_common_event_metadata(ev),
                },
                "sourceEventId": _stable_event_id(conversation_id, ev, idx, kind, text),
            })
            continue

        # 3. UserRejectObservation (confirmation rejection or PreToolUse hook block)
        if kind == "UserRejectObservation" or (source == "environment" and "rejection_reason" in ev):
            tool = str(ev.get("tool_name") or "tool").strip() or "tool"
            rejection_reason = str(ev.get("rejection_reason") or "").strip()
            content = (rejection_reason or f"[{tool}] Action rejected").strip()
            meta_reject: dict[str, Any] = {
                "kind": "user_reject",
                "tool": tool[:64],
                "status": "rejected",
                "isError": True,
                "eventKind": kind or "UserRejectObservation",
                "rejectionReason": rejection_reason[:2000],
                **_common_event_metadata(ev),
            }
            out.append({
                "role": "tool",
                "senderName": tool[:64],
                "content": content[:2000],
                "metadata": meta_reject,
                "sourceEventId": _stable_event_id(conversation_id, ev, idx, f"{kind or 'UserRejectObservation'}:{tool}", content),
            })
            continue

        # 4. Tool ActionEvent (or legacy source=agent with action dict)
        action = ev.get("action")
        if source == "agent" and isinstance(action, dict):
            action_kind = str(action.get("kind") or "").strip()
            tool = str(ev.get("tool_name") or action_kind or "tool").strip() or "tool"
            thought_raw = action.get("thought") or ev.get("thought") or ""
            thought = _extract_content_text(thought_raw)
            common_meta = _common_event_metadata(ev, action=action)

            if tool.lower() in ("finish", "finishaction") or action_kind == "FinishAction":
                msg_text = str(action.get("message") or thought or "").strip()
                if msg_text:
                    out.append({
                        "role": "assistant",
                        "senderName": "OpenHands Agent",
                        "content": msg_text[:8000],
                        "metadata": {
                            "kind": "finish",
                            "eventKind": kind,
                            **common_meta,
                        },
                        "sourceEventId": _stable_event_id(conversation_id, ev, idx, f"{kind}:finish", msg_text),
                    })
                continue

            if action_kind == "ThinkAction" or tool.lower() in ("think", "thinkaction"):
                think_text = _extract_content_text(action.get("thought")) or thought
                content = (think_text or f"[{tool}] Thinking").strip()
                meta_think: dict[str, Any] = {
                    "kind": "think",
                    "actionKind": action_kind or "ThinkAction",
                    "thought": think_text[:4000],
                    "tool": tool[:64],
                    "eventKind": kind,
                    **common_meta,
                }
                out.append({
                    "role": "tool",
                    "senderName": tool[:64],
                    "content": content[:2000],
                    "metadata": meta_think,
                    "sourceEventId": _stable_event_id(conversation_id, ev, idx, f"{kind}:{tool}", content),
                })
                continue

            command = str(action.get("command") or "").strip()
            path = str(action.get("path") or "").strip()
            pattern = str(action.get("pattern") or "").strip()
            ev_summary = str(ev.get("summary") or "").strip()
            if command and path:
                summary = f"{command} {path}".strip()
            else:
                summary = (
                    command
                    or path
                    or pattern
                    or str(action.get("message") or action.get("url") or "").strip()
                    or ev_summary
                    or thought
                    or f"[{tool}] {action_kind or 'action'}"
                )
            meta: dict[str, Any] = {
                "kind": "tool_action",
                "tool": tool[:64],
                "status": "done",
                "eventKind": kind,
                **common_meta,
            }
            if command:
                meta["command"] = command[:800]
            if path:
                meta["path"] = path[:400]
            if thought:
                meta["thought"] = thought[:1200]
            if action.get("timeout") is not None:
                meta["timeout"] = action["timeout"]

            # FileEditor* / StrReplaceEditor* / PlanningFileEditor* fields
            if action_kind in ("FileEditorAction", "StrReplaceEditorAction", "PlanningFileEditorAction") or any(
                k in action for k in ("view_range", "old_str", "new_str", "file_text")
            ):
                if isinstance(action.get("view_range"), list):
                    meta["viewRange"] = action["view_range"][:2]
                if isinstance(action.get("old_str"), str):
                    meta["oldStr"] = action["old_str"][:8000]
                if isinstance(action.get("new_str"), str):
                    meta["newStr"] = action["new_str"][:8000]
                if isinstance(action.get("file_text"), str):
                    meta["fileText"] = action["file_text"][:8000]

            # Grep* / Glob* fields
            if action_kind in ("GrepAction", "GlobAction") or "pattern" in action or "include" in action:
                if isinstance(action.get("pattern"), str) and action["pattern"]:
                    meta["pattern"] = action["pattern"][:400]
                if isinstance(action.get("include"), str) and action["include"]:
                    meta["includePattern"] = action["include"][:400]
                if isinstance(action.get("path"), str) and action["path"]:
                    meta["searchPath"] = action["path"][:400]

            # TaskTracker* fields
            if action_kind == "TaskTrackerAction" or "task_list" in action:
                tl = _sanitize_task_list(action.get("task_list"))
                if tl is not None:
                    meta["taskList"] = tl

            out.append({
                "role": "tool",
                "senderName": tool[:64],
                "content": summary[:2000],
                "metadata": meta,
                "sourceEventId": _stable_event_id(conversation_id, ev, idx, f"{kind}:{tool}", summary),
            })
            continue

        # 5. ObservationEvent (compact output for tool executions)
        observation = ev.get("observation")
        if (kind == "ObservationEvent" or source == "environment") and isinstance(observation, dict):
            obs_kind = str(observation.get("kind") or "").strip()
            tool = str(ev.get("tool_name") or obs_kind or "tool").strip() or "tool"
            raw_out = (
                observation.get("output")
                if observation.get("output") not in (None, "")
                else observation.get("content")
                if observation.get("content") not in (None, "")
                else observation.get("message")
            )
            output_text = _extract_content_text(raw_out)
            exit_code = observation.get("exit_code")
            obs_error = observation.get("error")
            has_error_str = isinstance(obs_error, str) and bool(obs_error.strip())
            is_error = (
                bool(observation.get("is_error"))
                or (isinstance(obs_error, bool) and obs_error)
                or has_error_str
                or (exit_code is not None and exit_code != 0)
            )

            # Build guaranteed non-empty content (XUANSHU rejects 400 EMPTY_CONTENT)
            if output_text:
                content_text = output_text
            elif has_error_str:
                content_text = str(obs_error).strip()
            elif obs_kind in ("FileEditorObservation", "StrReplaceEditorObservation", "PlanningFileEditorObservation"):
                obs_cmd = str(observation.get("command") or "").strip()
                obs_path = str(observation.get("path") or "").strip()
                detail = " ".join(p for p in (obs_cmd, obs_path) if p)
                content_text = f"[{tool}] {detail}" if detail else f"[{tool}] {'error' if is_error else 'ok'}"
            elif obs_kind == "TaskTrackerObservation":
                obs_cmd = str(observation.get("command") or "plan").strip()
                tl_raw = observation.get("task_list")
                cnt = len(tl_raw) if isinstance(tl_raw, list) else 0
                content_text = f"[{tool}] {obs_cmd} ({cnt} tasks)"
            elif obs_kind in ("GrepObservation", "GlobObservation"):
                pat = str(observation.get("pattern") or "").strip()
                content_text = f"[{tool}] {pat}" if pat else f"[{tool}] search"
            elif obs_kind in ("ExecuteBashObservation", "TerminalObservation"):
                obs_cmd = str(observation.get("command") or "").strip()
                state_str = "timeout" if observation.get("timeout") else (f"exit {exit_code}" if exit_code is not None else "ok")
                content_text = f"[{tool}] {obs_cmd} ({state_str})" if obs_cmd else f"[{tool}] {state_str}"
            else:
                content_text = f"[{tool}] {'error' if is_error else 'ok'}"

            meta_obs: dict[str, Any] = {
                "kind": "tool_observation",
                "tool": tool[:64],
                "status": "error" if is_error else "ok",
                "isError": is_error,
                "eventKind": kind or "ObservationEvent",
                "output": (output_text or content_text)[:2500],
                **_common_event_metadata(ev, observation=observation),
            }
            if exit_code is not None:
                meta_obs["exitCode"] = exit_code
            if "timeout" in observation:
                meta_obs["timeout"] = bool(observation.get("timeout"))
            if isinstance(observation.get("command"), str) and observation["command"]:
                meta_obs["command"] = observation["command"][:800]
            if isinstance(observation.get("path"), str) and observation["path"]:
                meta_obs["path"] = observation["path"][:400]

            # FileEditor* / StrReplaceEditor* / PlanningFileEditor* fields
            if obs_kind in ("FileEditorObservation", "StrReplaceEditorObservation", "PlanningFileEditorObservation") or any(
                k in observation for k in ("old_content", "new_content", "prev_exist")
            ):
                if "prev_exist" in observation:
                    meta_obs["prevExist"] = bool(observation.get("prev_exist"))
                if isinstance(observation.get("old_content"), str):
                    meta_obs["oldContent"] = observation["old_content"][:8000]
                if isinstance(observation.get("new_content"), str):
                    meta_obs["newContent"] = observation["new_content"][:8000]
                if has_error_str:
                    meta_obs["error"] = str(obs_error).strip()[:2000]

            # Grep* / Glob* fields
            if obs_kind in ("GrepObservation", "GlobObservation") or any(
                k in observation for k in ("files", "matches", "search_path", "include_pattern")
            ):
                if isinstance(observation.get("pattern"), str) and observation["pattern"]:
                    meta_obs["pattern"] = observation["pattern"][:400]
                if isinstance(observation.get("include_pattern"), str) and observation["include_pattern"]:
                    meta_obs["includePattern"] = observation["include_pattern"][:400]
                if isinstance(observation.get("search_path"), str) and observation["search_path"]:
                    meta_obs["searchPath"] = observation["search_path"][:400]
                if isinstance(observation.get("files"), list):
                    meta_obs["files"] = [str(f)[:400] for f in observation["files"][:100]]
                if isinstance(observation.get("matches"), list):
                    meta_obs["matches"] = [str(m)[:400] for m in observation["matches"][:100]]
                if "truncated" in observation:
                    meta_obs["truncated"] = bool(observation.get("truncated"))

            # TaskTracker* fields
            if obs_kind == "TaskTrackerObservation" or "task_list" in observation:
                tl = _sanitize_task_list(observation.get("task_list"))
                if tl is not None:
                    meta_obs["taskList"] = tl

            out.append({
                "role": "tool",
                "senderName": tool[:64],
                "content": content_text[:2000],
                "metadata": meta_obs,
                "sourceEventId": _stable_event_id(conversation_id, ev, idx, f"{kind or 'ObservationEvent'}:{tool}", content_text),
            })

    return out[-max_items:]


def summarize_events_to_traces(events: list[dict[str, Any]], max_items: int = 12) -> list[dict[str, str]]:
    traces: list[dict[str, str]] = []
    for ev in events:
        source = ev.get("source")
        kind = ev.get("kind") or ""
        if source == "agent" and isinstance(ev.get("action"), dict):
            action = ev["action"]
            tool = str(ev.get("tool_name") or action.get("kind") or "action")
            detail = (
                action.get("command")
                or action.get("path")
                or action.get("message")
                or action.get("thought")
                or str(ev.get("thought") or "")
            )
            traces.append({"tool": tool, "detail": str(detail)[:220], "ms": "-"})
        elif kind in ("AgentErrorEvent", "ConversationErrorEvent", "ServerErrorEvent"):
            err = ev.get("error") or ev.get("detail") or ev.get("message") or "Agent error"
            prefix = ev.get("tool_name") or ev.get("code") or ""
            detail = f"[{prefix}] {err}" if prefix else str(err)
            traces.append({"tool": kind, "detail": detail[:220], "ms": "-"})
    return traces[-max_items:]


def _run_git(repo_root: Path, args: list[str]) -> tuple[int, str]:
    try:
        proc = subprocess.run(
            ["git", "--no-pager", *args],
            cwd=str(repo_root),
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=10,
            creationflags=_CREATE_NO_WINDOW,
        )
        return proc.returncode, proc.stdout
    except Exception:
        return 1, ""


def _rev_parse(repo_root: Path, ref: str) -> str | None:
    rc, out = _run_git(repo_root, ["rev-parse", "--verify", ref])
    val = out.strip()
    return val if rc == 0 and val else None


def _resolve_display_base_ref(repo_root: Path) -> str:
    head_sha = _rev_parse(repo_root, "HEAD")
    rc_b, out_b = _run_git(repo_root, ["rev-parse", "--abbrev-ref", "HEAD"])
    current_branch = out_b.strip() if rc_b == 0 and out_b.strip() != "HEAD" else None

    if current_branch:
        upstream_ref = f"origin/{current_branch}"
        upstream_sha = _rev_parse(repo_root, upstream_ref)
        if upstream_sha:
            rc_s, out_s = _run_git(repo_root, ["status", "--porcelain", "--untracked-files=no"])
            has_tracked = bool(out_s.strip()) if rc_s == 0 else True
            if not (upstream_sha == head_sha and not has_tracked):
                return upstream_sha

    rc_sym, out_sym = _run_git(repo_root, ["rev-parse", "--abbrev-ref", "origin/HEAD"])
    default_branch = None
    if rc_sym == 0 and out_sym.strip().startswith("origin/"):
        default_branch = out_sym.strip()[len("origin/"):]

    if default_branch:
        rc_mb, out_mb = _run_git(repo_root, ["merge-base", "HEAD", f"origin/{default_branch}"])
        if rc_mb == 0 and out_mb.strip():
            return out_mb.strip()
        def_sha = _rev_parse(repo_root, f"origin/{default_branch}")
        if def_sha:
            return def_sha
    else:
        for local_def in ("main", "master"):
            local_sha = _rev_parse(repo_root, local_def)
            if local_sha and local_def != current_branch:
                rc_mb, out_mb = _run_git(repo_root, ["merge-base", "HEAD", local_def])
                if rc_mb == 0 and out_mb.strip() == local_sha:
                    return local_sha
                break

    return head_sha or _GIT_EMPTY_TREE_HASH


def _git_show_posix(repo_root: Path, ref: str, rel_posix: str) -> str | None:
    rc, out = _run_git(repo_root, ["show", f"{ref}:{rel_posix}"])
    if rc == 0:
        return "\n".join(out.splitlines())
    return None


def _local_git_diff_fallback(
    repo_root: Path,
    rel_posix: str,
    change_status: str,
    orig_hint: str | None,
    mod_hint: str | None,
) -> tuple[str, str]:
    orig = orig_hint or ""
    mod = mod_hint or ""

    if not repo_root.is_dir() or not (repo_root / ".git").exists():
        return orig, mod

    if change_status == "ADDED":
        orig = ""
        if not mod:
            target = repo_root / rel_posix
            if target.is_file():
                try:
                    mod = "\n".join(target.read_text(encoding="utf-8", errors="replace").splitlines())
                except OSError:
                    pass
        return orig, mod

    base_ref = _resolve_display_base_ref(repo_root)
    if not orig:
        shown = _git_show_posix(repo_root, base_ref, rel_posix)
        if shown is None and base_ref != "HEAD":
            shown = _git_show_posix(repo_root, "HEAD", rel_posix)
        if shown is not None:
            orig = shown

    if change_status == "DELETED":
        mod = ""
    elif not mod:
        target = repo_root / rel_posix
        if target.is_file():
            try:
                mod = "\n".join(target.read_text(encoding="utf-8", errors="replace").splitlines())
            except OSError:
                pass

    return orig, mod


def build_code_artifact(
    conversation_id: str,
    repo_path: str,
    changes: list[dict[str, Any]],
    diff_fetcher,
    *,
    summary: str = "",
    test_status: str = "已完成执行，待人工复核",
    max_files: int = 8,
    max_lines_per_file: int = 40,
) -> tuple[str, dict[str, Any]]:
    total_add = 0
    total_del = 0
    files_out: list[dict[str, Any]] = []
    repo_root = Path(repo_path)

    for ch in changes[:max_files]:
        raw_rel = str(ch.get("path") or "").strip()
        if not raw_rel:
            continue
        rel_posix = raw_rel.replace("\\", "/").lstrip("/")
        change_status = str(ch.get("status") or "").strip().upper()
        abs_path = str((repo_root / rel_posix).resolve()) if not Path(raw_rel).is_absolute() else raw_rel

        d: dict[str, Any] = {}
        fetch_failed = False
        try:
            res = diff_fetcher(abs_path)
            if isinstance(res, dict):
                d = res
        except Exception:
            fetch_failed = True

        orig_val = d.get("original")
        mod_val = d.get("modified")
        has_error = fetch_failed or bool(d.get("error"))

        # Work around frozen SDK git_diff.py Windows backslash bug (`git show HEAD:sub\file.py`)
        # and HTTP 400/500 errors on deleted or untracked nested files.
        needs_fallback = (
            has_error
            or (change_status == "DELETED" and not orig_val)
            or (change_status in ("UPDATED", "MOVED", "") and (orig_val is None or orig_val == ""))
            or (change_status == "ADDED" and mod_val is None)
        )
        if needs_fallback:
            orig_str, mod_str = _local_git_diff_fallback(
                repo_root,
                rel_posix,
                change_status,
                orig_val if isinstance(orig_val, str) else None,
                mod_val if isinstance(mod_val, str) else None,
            )
        else:
            orig_str = orig_val if isinstance(orig_val, str) else ""
            mod_str = mod_val if isinstance(mod_val, str) else ""

        orig_lines = orig_str.splitlines()
        mod_lines = mod_str.splitlines()
        unified = list(difflib.unified_diff(orig_lines, mod_lines, lineterm="", n=2))

        add_n = 0
        del_n = 0
        rendered_lines: list[dict[str, str]] = []
        for ln in unified:
            if ln.startswith("---") or ln.startswith("+++") or ln.startswith("@@"):
                continue
            if ln.startswith("+"):
                add_n += 1
                if len(rendered_lines) < max_lines_per_file:
                    rendered_lines.append({"type": "add", "text": ln[:220]})
            elif ln.startswith("-"):
                del_n += 1
                if len(rendered_lines) < max_lines_per_file:
                    rendered_lines.append({"type": "del", "text": ln[:220]})
            elif len(rendered_lines) < max_lines_per_file:
                rendered_lines.append({"type": "ctx", "text": ln[:220]})

        if not rendered_lines:
            if change_status == "DELETED":
                del_n = max(del_n, 1)
                rendered_lines.append({"type": "del", "text": f"- [deleted] {rel_posix}"[:220]})
            elif change_status == "ADDED":
                add_n = max(add_n, 1)
                rendered_lines.append({"type": "add", "text": f"+ [added] {rel_posix}"[:220]})
            elif d.get("error"):
                rendered_lines.append({"type": "ctx", "text": f"[diff unavailable: {d['error']}]"[:220]})

        total_add += add_n
        total_del += del_n
        files_out.append({
            "name": rel_posix,
            "stats": f"+{add_n} -{del_n}",
            "lines": rendered_lines,
        })

    diff_stats = f"+{total_add} -{total_del}" if (total_add or total_del) else f"{len(changes)} 文件"
    artifact = {
        "artifactId": f"CodePatch · {conversation_id[:8]}",
        "testStatus": test_status,
        "summary": summary[:400] or f"共修改 {len(changes)} 个文件（{diff_stats}）",
        "files": files_out,
    }
    return diff_stats, artifact

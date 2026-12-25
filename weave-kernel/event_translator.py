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
            code = ev.get("code") or ev.get("tool_name") or ""
            content = f"[{code}] {err}" if code else str(err)
            out.append({
                "role": "system",
                "senderName": kind,
                "content": content[:1200],
                "metadata": {
                    "kind": "error",
                    "level": "error",
                    "eventKind": kind,
                    **({"code": str(code)[:64]} if code else {}),
                },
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
                "metadata": {"kind": "message", "eventKind": kind},
                "sourceEventId": _stable_event_id(conversation_id, ev, idx, kind, text),
            })
            continue

        # 3. Tool ActionEvent (or legacy source=agent with action dict)
        action = ev.get("action")
        if source == "agent" and isinstance(action, dict):
            tool = str(ev.get("tool_name") or action.get("kind") or "tool").strip()
            thought_raw = action.get("thought") or ev.get("thought") or ""
            thought = _extract_content_text(thought_raw)
            if tool.lower() in ("finish", "finishaction"):
                msg_text = str(action.get("message") or thought or "").strip()
                if msg_text:
                    out.append({
                        "role": "assistant",
                        "senderName": "OpenHands Agent",
                        "content": msg_text[:8000],
                        "metadata": {"kind": "finish", "eventKind": kind},
                        "sourceEventId": _stable_event_id(conversation_id, ev, idx, f"{kind}:finish", msg_text),
                    })
                continue

            command = str(action.get("command") or "").strip()
            path = str(action.get("path") or "").strip()
            summary = command or path or str(action.get("message") or action.get("url") or "").strip() or thought
            if not summary:
                continue
            meta: dict[str, Any] = {
                "kind": "tool_action",
                "tool": tool[:64],
                "status": "done",
                "eventKind": kind,
            }
            if command:
                meta["command"] = command[:800]
            if path:
                meta["path"] = path[:400]
            if thought:
                meta["thought"] = thought[:1200]
            out.append({
                "role": "tool",
                "senderName": tool[:64],
                "content": summary[:2000],
                "metadata": meta,
                "sourceEventId": _stable_event_id(conversation_id, ev, idx, f"{kind}:{tool}", summary),
            })
            continue

        # 4. ObservationEvent (compact output for tool executions)
        observation = ev.get("observation")
        if kind == "ObservationEvent" and isinstance(observation, dict):
            tool = str(ev.get("tool_name") or observation.get("kind") or "tool").strip()
            raw_out = (
                observation.get("output")
                if observation.get("output") not in (None, "")
                else observation.get("content")
                if observation.get("content") not in (None, "")
                else observation.get("message")
            )
            output_text = _extract_content_text(raw_out)
            if not output_text:
                continue
            exit_code = observation.get("exit_code")
            is_error = bool(observation.get("is_error")) or (exit_code is not None and exit_code != 0)
            meta_obs: dict[str, Any] = {
                "kind": "tool_observation",
                "tool": tool[:64],
                "status": "error" if is_error else "ok",
                "isError": is_error,
                "eventKind": kind,
                "output": output_text[:2500],
            }
            if exit_code is not None:
                meta_obs["exitCode"] = exit_code
            out.append({
                "role": "tool",
                "senderName": tool[:64],
                "content": output_text[:2000],
                "metadata": meta_obs,
                "sourceEventId": _stable_event_id(conversation_id, ev, idx, f"{kind}:{tool}", output_text),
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

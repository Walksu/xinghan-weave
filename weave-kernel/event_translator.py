"""Translate raw OpenHands Agent Server events & git diffs into compact WEAVE payloads."""

from __future__ import annotations

import difflib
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

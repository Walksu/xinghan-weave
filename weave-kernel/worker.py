"""Background worker orchestrating WEAVE coding tasks against headless OpenHands Agent Server.

Features:
- Multi-user task ownership filtering (only dispatches/adopts tasks owned by authenticated user)
- Per-repository concurrency mutex (configurable via repo_concurrency_lock)
- Dispatches queued coding tasks (`executionState == "queued"`) and resumes existing ohConversationId on rework
- Kernel restart adoption for in-flight `running`/`paused` coding tasks
- Compresses live events into compact WEAVE phases & traces (with >100-event pagination)
- Collects real Git diffs into CodePatchArtifact and submits a final approval card
- Detects stalled/errored runs and marks them `needs_intervention` (without falsely timing out paused tasks)
"""

from __future__ import annotations

import hashlib
import logging
import re
import threading
import time
from pathlib import Path
from typing import Any

from adapters.openhands import LLMConfig, OpenHandsAdapter, OpenHandsApiError
from config import KernelConfig
from event_translator import (
    build_code_artifact,
    extract_error_summary,
    extract_execution_status,
    extract_messages_from_events,
    summarize_events_to_traces,
)
from weave_client import WeaveCloudClient

logger = logging.getLogger("weave_kernel.worker")

_MAX_IMAGE_URLS = 4
_MAX_IMAGE_URL_LEN = 3_000_000
_DATA_IMAGE_URL_RE = re.compile(
    r"^data:image/(png|jpeg|jpg|gif|webp);base64,[A-Za-z0-9+/=]+$",
    re.IGNORECASE,
)


def sanitize_image_urls(raw: Any, *, max_items: int = _MAX_IMAGE_URLS) -> list[str]:
    if not isinstance(raw, list):
        return []
    out: list[str] = []
    for item in raw:
        if not isinstance(item, str):
            continue
        val = item.strip()
        if not val or len(val) > _MAX_IMAGE_URL_LEN:
            continue
        if _DATA_IMAGE_URL_RE.match(val) or val.startswith(("https://", "http://")):
            out.append(val)
            if len(out) >= max_items:
                break
    return out


def is_coding_task_owned_by(task: dict[str, Any], user_id: str | None) -> bool:
    if not isinstance(task, dict):
        return False
    agent_type = str(task.get("agentType") or "manual").strip()
    if agent_type != "openhands_coder":
        return False
    if not (task.get("repoPath") or "").strip():
        return False
    uid = str(user_id or "").strip()
    if not uid:
        return False
    assignee = str(task.get("assigneeId") or "").strip()
    creator = str(task.get("creatorId") or "").strip()
    return (assignee == uid) or (not assignee and creator == uid)


def build_task_prompt(task: dict[str, Any]) -> str:
    return (
        f"任务标题：{task.get('title')}\n\n"
        f"需求说明与验收标准：\n{task.get('description') or ''}\n\n"
        "请在当前工作区直接完成修改并运行相关测试验证。"
        "完成后给出简明中文总结：改了哪些文件、测试是否通过。"
    )


def extract_rework_note(task: dict[str, Any]) -> str:
    phases = task.get("phases")
    if isinstance(phases, list):
        for p in reversed(phases):
            if not isinstance(p, dict):
                continue
            key = str(p.get("key") or "")
            if key.startswith("rejected_") or key.startswith("followup_"):
                summary = str(p.get("summary") or "").strip()
                if summary:
                    return summary
    return "审批未通过或收到新的补充指令，请结合任务目标与最新要求修订并重新验证。"


def build_rework_prompt(task: dict[str, Any]) -> str:
    note = extract_rework_note(task)
    return (
        f"任务《{task.get('title') or ''}》收到最新批注/返修指令：\n"
        f"{note}\n\n"
        "请基于当前工作区已有代码继续修改并运行相关测试验证。"
        "完成后给出简明中文总结：修改了哪些文件、测试是否通过。"
    )


class KernelWorker:
    def __init__(self, cfg: KernelConfig, cloud: WeaveCloudClient, adapter: OpenHandsAdapter):
        self.cfg = cfg
        self.cloud = cloud
        self.adapter = adapter
        self._state_lock = threading.RLock()
        self._active_by_task: dict[str, dict[str, Any]] = {}
        self._locked_repos: dict[str, str] = {}  # normalized_repo -> task_id
        self._me_id: str | None = None
        self._shutting_down = False

    def set_cloud(self, cloud: WeaveCloudClient) -> None:
        with self._state_lock:
            self.cloud = cloud
            self._me_id = None

    def _get_me_id(self) -> str | None:
        with self._state_lock:
            if self._me_id:
                return self._me_id
            cloud = self.cloud
        try:
            me = cloud.get_me()
            if isinstance(me, dict):
                uid = str(me.get("id") or "").strip()
                if uid:
                    with self._state_lock:
                        if self.cloud is cloud:
                            self._me_id = uid
                    return uid
        except Exception as e:
            logger.warning("Failed fetching current WEAVE user (/me): %s", e)
        return None

    def _repo_key(self, repo_path: str) -> str:
        return str(Path(repo_path).resolve()).lower()

    def _release_lock(self, task_id: str) -> None:
        with self._state_lock:
            self._active_by_task.pop(task_id, None)
            for repo, owner in list(self._locked_repos.items()):
                if owner == task_id:
                    self._locked_repos.pop(repo, None)

    def _safe_patch_task(self, task_id: str, patch: dict[str, Any]) -> bool:
        try:
            self.cloud.patch_task(task_id, patch)
            return True
        except Exception as e:
            logger.warning("patch_task failed for %s: %s", task_id, e)
            return False

    def _safe_upsert_phase(self, task_id: str, phase: dict[str, Any]) -> bool:
        try:
            self.cloud.upsert_phase(task_id, phase)
            return True
        except Exception as e:
            logger.warning("upsert_phase failed for %s: %s", task_id, e)
            return False

    def _safe_post_message(
        self,
        task_id: str,
        *,
        role: str,
        content: str,
        sender_name: str | None = None,
        metadata: dict[str, Any] | None = None,
        source_event_id: str | None = None,
    ) -> bool:
        try:
            self.cloud.post_message(
                task_id,
                role=role,
                content=content,
                sender_name=sender_name,
                metadata=metadata,
                source_event_id=source_event_id,
            )
            return True
        except Exception as e:
            logger.warning("post_message failed for %s (%s): %s", task_id, source_event_id or role, e)
            return False

    def _sync_event_messages(self, task_id: str, conv_id: str, events: list[dict[str, Any]]) -> None:
        msgs = extract_messages_from_events(conv_id, events)
        if not msgs:
            return
        for msg in msgs:
            src_id = str(msg.get("sourceEventId") or "")
            if not src_id:
                continue
            with self._state_lock:
                live = self._active_by_task.get(task_id)
                if live is not None:
                    synced: set[str] = live.setdefault("synced_event_ids", set())
                    if src_id in synced:
                        continue
            ok = self._safe_post_message(
                task_id,
                role=str(msg["role"]),
                content=str(msg.get("content") or ""),
                sender_name=msg.get("senderName"),
                metadata=msg.get("metadata"),
                source_event_id=src_id,
            )
            if ok:
                with self._state_lock:
                    live = self._active_by_task.get(task_id)
                    if live is not None:
                        live.setdefault("synced_event_ids", set()).add(src_id)

    def _resume_if_needed(self, conv_id: str) -> None:
        try:
            self.adapter.resume(conv_id)
        except OpenHandsApiError as e:
            # POST /run returns 409 when send_message(..., run=True) already started the run.
            if e.status != 409:
                raise

    def _extract_latest_image_urls(self, task_id: str) -> list[str]:
        items: list[dict[str, Any]] = []
        after_id: int | None = None
        seen_cursors: set[int] = set()
        try:
            for _ in range(10):
                res = self.cloud.list_messages(task_id, after_id=after_id, limit=200)
                if not isinstance(res, dict):
                    break
                page_items = res.get("items")
                if not isinstance(page_items, list) or not page_items:
                    break
                items.extend(m for m in page_items if isinstance(m, dict))
                last_id = res.get("lastId")
                if not res.get("hasMore") or not isinstance(last_id, int) or last_id in seen_cursors:
                    break
                seen_cursors.add(last_id)
                after_id = last_id
        except Exception as e:
            logger.debug("list_messages failed while checking attachments for %s: %s", task_id, e)
            return []

        for msg in reversed(items):
            if str(msg.get("role") or "").lower() != "user":
                continue
            meta = msg.get("metadata")
            kind = str(meta.get("kind") or "") if isinstance(meta, dict) else ""
            src_id = str(msg.get("sourceEventId") or "")
            if kind in ("feedback", "task_intake") or src_id.startswith(("feedback:", "intake_prompt:")):
                if not isinstance(meta, dict):
                    return []
                attachments = meta.get("attachments")
                if not isinstance(attachments, list):
                    return []
                raw_urls = [
                    att.get("dataUrl")
                    for att in attachments
                    if isinstance(att, dict)
                    and not att.get("uploadAsFile")
                    and att.get("isImage") is not False
                    and isinstance(att.get("dataUrl"), str)
                ]
                return sanitize_image_urls(raw_urls)
        return []

    def dispatch_one(self, task: dict[str, Any]) -> bool:
        if not isinstance(task, dict) or str(task.get("agentType") or "manual").strip() != "openhands_coder":
            return False
        task_id = str(task["id"])
        repo_path = (task.get("repoPath") or "").strip()
        if not repo_path or not Path(repo_path).is_dir():
            self._safe_patch_task(task_id, {"executionState": "needs_intervention"})
            self._safe_upsert_phase(
                task_id,
                {
                    "key": "oh_coding",
                    "label": "OpenHands 编码内核",
                    "status": "active",
                    "actorName": "OpenHands Kernel",
                    "summary": f"本地仓库路径不存在或未填写：{repo_path or '(空)'}，请补充有效路径后重试。",
                    "duration": "等待介入",
                    "traces": [],
                },
            )
            return False

        resolved_repo = str(Path(repo_path).resolve())
        rkey = self._repo_key(resolved_repo)
        with self._state_lock:
            if self._shutting_down:
                return False
            if self.cfg.repo_concurrency_lock and rkey in self._locked_repos and self._locked_repos[rkey] != task_id:
                logger.info("Repo %s locked by %s; deferring %s", rkey, self._locked_repos[rkey], task_id)
                return False
            # Reserve repo lock optimistically while starting/resuming conversation
            if self.cfg.repo_concurrency_lock:
                self._locked_repos[rkey] = task_id

        existing_conv_id = str(task.get("ohConversationId") or "").strip()
        conv_id = ""
        resumed_existing = False
        latest_image_urls = self._extract_latest_image_urls(task_id)

        try:
            if existing_conv_id:
                try:
                    info = self.adapter.get_conversation(existing_conv_id)
                    if isinstance(info, dict) and not info.get("archived_at"):
                        rework_prompt = build_rework_prompt(task)
                        if latest_image_urls:
                            self.adapter.send_message(
                                existing_conv_id,
                                rework_prompt,
                                image_urls=latest_image_urls,
                                run=True,
                            )
                        else:
                            self.adapter.send_message(existing_conv_id, rework_prompt, run=True)
                        self._resume_if_needed(existing_conv_id)
                        conv_id = existing_conv_id
                        resumed_existing = True
                except OpenHandsApiError as e:
                    if e.status not in (404, 409, 410):
                        raise
                    logger.info(
                        "Existing conversation %s unavailable (HTTP %s); starting a new one for %s",
                        existing_conv_id,
                        e.status,
                        task_id,
                    )

            if not conv_id:
                llm = LLMConfig(
                    model=self.cfg.llm_model,
                    base_url=self.cfg.llm_base_url,
                    api_key=self.cfg.llm_api_key,
                )
                start_kwargs: dict[str, Any] = {
                    "working_dir": resolved_repo,
                    "prompt": build_task_prompt(task),
                    "llm": llm,
                    "max_iterations": self.cfg.max_iterations,
                    "worktree": False,
                    "tags": {"weavetask": task_id},
                }
                if latest_image_urls:
                    start_kwargs["image_urls"] = latest_image_urls
                conv = self.adapter.start_conversation(**start_kwargs)
                conv_id = str(conv.get("id") or "")
        except Exception:
            with self._state_lock:
                if self._locked_repos.get(rkey) == task_id:
                    self._locked_repos.pop(rkey, None)
            raise

        now = time.monotonic()
        with self._state_lock:
            if self.cfg.repo_concurrency_lock:
                self._locked_repos[rkey] = task_id
            self._active_by_task[task_id] = {
                "conversation_id": conv_id,
                "repo_path": resolved_repo,
                "started_at": now,
                "last_progress_at": now,
                "last_event_count": 0,
                "paused": False,
                "pause_reported": False,
                "followup_seq": 0,
                "approver_id": task.get("assigneeId") or task.get("creatorId"),
            }

        self._safe_patch_task(
            task_id,
            {
                "ohConversationId": conv_id,
                "executionState": "running",
                "diffStats": "执行中",
            },
        )
        phase_summary = (
            f"已基于原有会话 ({conv_id[:8]}) 发送返修指令并恢复执行..."
            if resumed_existing
            else f"已启动无头编码会话 ({conv_id[:8]})，正在仓库 {repo_path} 中分析与修改代码..."
        )
        trace_tool = "openhands.resume_rework" if resumed_existing else "openhands.start_conversation"
        self._safe_upsert_phase(
            task_id,
            {
                "key": "oh_coding",
                "label": "OpenHands 编码执行",
                "status": "active",
                "actorName": "OpenHands Kernel",
                "summary": phase_summary,
                "duration": "执行中",
                "traces": [{"tool": trace_tool, "detail": f"id={conv_id}", "ms": "-"}],
            },
        )
        return True

    def adopt_task(self, task: dict[str, Any]) -> bool:
        if not isinstance(task, dict) or str(task.get("agentType") or "manual").strip() != "openhands_coder":
            return False
        task_id = str(task.get("id") or "").strip()
        conv_id = str(task.get("ohConversationId") or "").strip()
        repo_path = str(task.get("repoPath") or "").strip()
        if not task_id or not conv_id or not repo_path or not Path(repo_path).is_dir():
            return False

        resolved_repo = str(Path(repo_path).resolve())
        rkey = self._repo_key(resolved_repo)
        with self._state_lock:
            if self._shutting_down:
                return False
            if task_id in self._active_by_task:
                return True
            if self.cfg.repo_concurrency_lock and rkey in self._locked_repos and self._locked_repos[rkey] != task_id:
                return False

        try:
            info = self.adapter.get_conversation(conv_id)
        except OpenHandsApiError as e:
            if e.status in (404, 410):
                self._safe_patch_task(task_id, {"executionState": "needs_intervention"})
                self._safe_upsert_phase(
                    task_id,
                    {
                        "key": "oh_coding",
                        "label": "OpenHands 会话未找到",
                        "status": "active",
                        "actorName": "OpenHands Kernel",
                        "summary": f"内核重启后未能找到原编码会话 ({conv_id[:8]})，请人工介入或重新派发。",
                        "duration": "等待介入",
                        "traces": [],
                    },
                )
            else:
                logger.warning("Failed checking conversation %s for adoption: %s", conv_id, e)
            return False
        except Exception as e:
            logger.warning("Failed adopting task %s: %s", task_id, e)
            return False

        if isinstance(info, dict) and info.get("archived_at"):
            self._safe_patch_task(task_id, {"executionState": "needs_intervention"})
            return False

        oh_status = str((info or {}).get("execution_status") or "")
        cloud_state = str(task.get("executionState") or "")
        is_paused = (cloud_state == "paused") or (oh_status == "paused")
        now = time.monotonic()

        with self._state_lock:
            if task_id in self._active_by_task:
                return True
            if self.cfg.repo_concurrency_lock and rkey in self._locked_repos and self._locked_repos[rkey] != task_id:
                return False
            if self.cfg.repo_concurrency_lock:
                self._locked_repos[rkey] = task_id
            self._active_by_task[task_id] = {
                "conversation_id": conv_id,
                "repo_path": resolved_repo,
                "started_at": now,
                "last_progress_at": now,
                "last_event_count": 0,
                "paused": is_paused,
                "pause_reported": is_paused,
                "followup_seq": 0,
                "approver_id": task.get("assigneeId") or task.get("creatorId"),
            }
        logger.info("Adopted in-flight task %s (conv=%s, paused=%s)", task_id, conv_id, is_paused)
        return True

    def _find_owned_task(self, task_id: str) -> dict[str, Any] | None:
        me_id = self._get_me_id()
        task_obj: dict[str, Any] | None = None
        try:
            res = self.cloud.get_task(task_id)
            if isinstance(res, dict) and res.get("id"):
                task_obj = res
        except Exception:
            task_obj = None

        if task_obj is None:
            try:
                for t in self.cloud.list_tasks():
                    if isinstance(t, dict) and str(t.get("id")) == task_id:
                        task_obj = t
                        break
            except Exception:
                task_obj = None

        if task_obj is None:
            return None
        if me_id and not is_coding_task_owned_by(task_obj, me_id):
            return None
        if not me_id:
            return None
        return task_obj

    def _ensure_active_context(self, task_id: str) -> dict[str, Any] | None:
        with self._state_lock:
            ctx = self._active_by_task.get(task_id)
            if ctx:
                return dict(ctx)
        task_obj = self._find_owned_task(task_id)
        if not task_obj:
            return None
        if task_obj.get("executionState") not in ("running", "paused"):
            return None
        if not self.adopt_task(task_obj):
            return None
        with self._state_lock:
            ctx = self._active_by_task.get(task_id)
            return dict(ctx) if ctx else None

    def active_task_ids(self) -> list[str]:
        with self._state_lock:
            return list(self._active_by_task.keys())

    def pause_task(self, task_id: str) -> bool:
        ctx = self._ensure_active_context(task_id)
        if not ctx:
            return False
        self.adapter.pause(ctx["conversation_id"])
        now = time.monotonic()
        with self._state_lock:
            live = self._active_by_task.get(task_id)
            if live:
                live["paused"] = True
                live["pause_reported"] = True
                live["last_progress_at"] = now
        self._safe_patch_task(task_id, {"executionState": "paused"})
        return True

    def resume_task(self, task_id: str) -> bool:
        ctx = self._ensure_active_context(task_id)
        if not ctx:
            return False
        self.adapter.resume(ctx["conversation_id"])
        now = time.monotonic()
        with self._state_lock:
            live = self._active_by_task.get(task_id)
            if live:
                live["paused"] = False
                live["pause_reported"] = False
                live["last_progress_at"] = now
        self._safe_patch_task(task_id, {"executionState": "running"})
        return True

    def interrupt_task(self, task_id: str) -> bool:
        ctx = self._ensure_active_context(task_id)
        if not ctx:
            return False
        with self._state_lock:
            live = self._active_by_task.get(task_id)
            if live:
                live["interrupted"] = True
                live["followup_seq"] = int(live.get("followup_seq") or 0) + 1
        self.adapter.interrupt(ctx["conversation_id"])
        self._safe_patch_task(task_id, {"executionState": "needs_intervention"})
        self._release_lock(task_id)
        return True

    def send_followup(
        self,
        task_id: str,
        message: str,
        *,
        image_urls: list[str] | None = None,
    ) -> bool:
        text = (message or "").strip()
        if not text:
            return False
        clean_images = sanitize_image_urls(image_urls)

        with self._state_lock:
            ctx = self._active_by_task.get(task_id)
            if ctx is not None:
                ctx["paused"] = False
                ctx["pause_reported"] = False
                ctx["interrupted"] = False
                ctx["last_progress_at"] = time.monotonic()
                ctx["followup_seq"] = int(ctx.get("followup_seq") or 0) + 1
                ctx["followup_inflight"] = int(ctx.get("followup_inflight") or 0) + 1
                ctx_copy = dict(ctx)
            else:
                ctx_copy = None

        if ctx_copy:
            conv_id = ctx_copy["conversation_id"]
            try:
                if clean_images:
                    self.adapter.send_message(conv_id, text, image_urls=clean_images, run=True)
                else:
                    self.adapter.send_message(conv_id, text, run=True)
                self._resume_if_needed(conv_id)
            finally:
                now = time.monotonic()
                with self._state_lock:
                    live = self._active_by_task.get(task_id)
                    if live:
                        live["paused"] = False
                        live["pause_reported"] = False
                        live["last_progress_at"] = now
                        live["followup_inflight"] = max(0, int(live.get("followup_inflight") or 0) - 1)
            self._safe_patch_task(task_id, {"status": "running", "executionState": "running"})
            return True

        task_obj = self._find_owned_task(task_id)
        if not task_obj:
            return False
        conv_id = str(task_obj.get("ohConversationId") or "").strip()
        repo_path = str(task_obj.get("repoPath") or "").strip()
        if not conv_id or not repo_path or not Path(repo_path).is_dir():
            return False

        resolved_repo = str(Path(repo_path).resolve())
        rkey = self._repo_key(resolved_repo)
        reserved_lock = False
        with self._state_lock:
            if self._shutting_down:
                return False
            if self.cfg.repo_concurrency_lock and rkey in self._locked_repos and self._locked_repos[rkey] != task_id:
                return False
            if self.cfg.repo_concurrency_lock:
                self._locked_repos[rkey] = task_id
                reserved_lock = True

        try:
            try:
                info = self.adapter.get_conversation(conv_id)
            except OpenHandsApiError as e:
                if e.status in (404, 410):
                    return False
                raise
            if isinstance(info, dict) and info.get("archived_at"):
                return False

            if clean_images:
                self.adapter.send_message(conv_id, text, image_urls=clean_images, run=True)
            else:
                self.adapter.send_message(conv_id, text, run=True)
            self._resume_if_needed(conv_id)

            now = time.monotonic()
            with self._state_lock:
                if self.cfg.repo_concurrency_lock:
                    self._locked_repos[rkey] = task_id
                self._active_by_task[task_id] = {
                    "conversation_id": conv_id,
                    "repo_path": resolved_repo,
                    "started_at": now,
                    "last_progress_at": now,
                    "last_event_count": 0,
                    "paused": False,
                    "pause_reported": False,
                    "interrupted": False,
                    "followup_seq": 0,
                    "approver_id": task_obj.get("assigneeId") or task_obj.get("creatorId"),
                }
            reserved_lock = False
            self._safe_patch_task(task_id, {"status": "running", "executionState": "running"})
            return True
        finally:
            if reserved_lock:
                with self._state_lock:
                    if task_id not in self._active_by_task and self._locked_repos.get(rkey) == task_id:
                        self._locked_repos.pop(rkey, None)

    def shutdown(self) -> None:
        with self._state_lock:
            self._shutting_down = True
            active = list(self._active_by_task.items())
            self._active_by_task.clear()
            self._locked_repos.clear()
        for task_id, ctx in active:
            conv_id = ctx.get("conversation_id")
            if conv_id:
                try:
                    self.adapter.pause(conv_id)
                except Exception as e:
                    logger.debug("Best-effort pause on shutdown for %s (%s) failed: %s", task_id, conv_id, e)

    def poll_active(self, cloud_tasks_by_id: dict[str, dict[str, Any]] | None = None) -> None:
        with self._state_lock:
            items = [(tid, dict(ctx)) for tid, ctx in self._active_by_task.items()]

        for task_id, ctx in items:
            conv_id = ctx["conversation_id"]
            repo_path = ctx["repo_path"]
            elapsed = int(time.monotonic() - ctx["started_at"])
            snapshot_followup_seq = int(ctx.get("followup_seq") or 0)
            if int(ctx.get("followup_inflight") or 0) > 0 or bool(ctx.get("interrupted")):
                continue

            try:
                info = self.adapter.get_conversation(conv_id)
                ev_res = self.adapter.search_events(conv_id, limit=100)
                events = ev_res.get("items") or []
            except Exception as e:
                logger.warning("Failed polling %s: %s", conv_id, e)
                continue

            now = time.monotonic()
            status = extract_execution_status(info, events)
            traces = summarize_events_to_traces(events)
            self._sync_event_messages(task_id, conv_id, events)
            cloud_task = (cloud_tasks_by_id or {}).get(task_id)
            cloud_state = str((cloud_task or {}).get("executionState") or "")

            is_paused = (
                status == "paused"
                or (
                    (ctx.get("paused") or cloud_state == "paused")
                    and status not in ("finished", "error", "stuck", "running")
                )
            )
            if is_paused:
                should_report_pause = False
                with self._state_lock:
                    live = self._active_by_task.get(task_id)
                    if live:
                        live["last_progress_at"] = now
                        live["last_event_count"] = max(live["last_event_count"], len(events))
                        live["paused"] = True
                        if not live.get("pause_reported"):
                            live["pause_reported"] = True
                            should_report_pause = True
                if should_report_pause:
                    self._safe_upsert_phase(
                        task_id,
                        {
                            "key": "oh_coding",
                            "label": "OpenHands 已暂停",
                            "status": "pending",
                            "actorName": "OpenHands Kernel",
                            "summary": f"会话 {conv_id[:8]} 已暂停（已捕获 {len(events)} 条事件），等待恢复执行。",
                            "duration": f"{elapsed}s",
                            "traces": traces,
                        },
                    )
                continue

            last_progress_at = ctx["last_progress_at"]
            with self._state_lock:
                live = self._active_by_task.get(task_id)
                if live:
                    live["paused"] = False
                    live["pause_reported"] = False
                    if len(events) > live["last_event_count"]:
                        live["last_event_count"] = len(events)
                        live["last_progress_at"] = now
                    last_progress_at = live["last_progress_at"]

            if status == "finished":
                final_text = ""
                try:
                    final_text = self.adapter.get_final_response(conv_id)
                except Exception:
                    pass
                changes = self.adapter.git_changes(repo_path)
                diff_stats, artifact = build_code_artifact(
                    conv_id,
                    repo_path,
                    changes,
                    self.adapter.git_diff,
                    summary=final_text,
                )
                with self._state_lock:
                    live = self._active_by_task.get(task_id)
                    superseded = (
                        live is None
                        or bool(live.get("interrupted"))
                        or int(live.get("followup_inflight") or 0) > 0
                        or int(live.get("followup_seq") or 0) != snapshot_followup_seq
                    )
                if superseded:
                    logger.info(
                        "Skipping stale finished transition for %s because a follow-up or interrupt occurred mid-poll",
                        task_id,
                    )
                    continue
                self._safe_patch_task(
                    task_id,
                    {
                        "diffStats": diff_stats,
                        "codeArtifact": artifact,
                        "executionState": "awaiting_review",
                    },
                )
                if final_text and final_text.strip():
                    fin_hash = hashlib.sha1(final_text.strip().encode("utf-8", errors="replace")).hexdigest()[:10]
                    self._safe_post_message(
                        task_id,
                        role="assistant",
                        sender_name="OpenHands Agent",
                        content=final_text.strip()[:8000],
                        metadata={"kind": "final_response", "diffStats": diff_stats},
                        source_event_id=f"oh:{conv_id[:16]}:final:{fin_hash}",
                    )
                if isinstance(artifact, dict) and artifact.get("files"):
                    diff_hash = hashlib.sha1(
                        f"{diff_stats}|{len(artifact.get('files') or [])}|{artifact.get('artifactId')}".encode("utf-8")
                    ).hexdigest()[:10]
                    self._safe_post_message(
                        task_id,
                        role="diff",
                        sender_name="OpenHands Diff",
                        content=artifact.get("summary") or f"共修改 {len(changes)} 个文件（{diff_stats}）",
                        metadata={
                            "kind": "code_patch",
                            "diffStats": diff_stats,
                            **artifact,
                        },
                        source_event_id=f"oh:{conv_id[:16]}:diff:{diff_hash}",
                    )
                self._safe_upsert_phase(
                    task_id,
                    {
                        "key": "oh_coding",
                        "label": "OpenHands 编码完成",
                        "status": "done",
                        "actorName": "OpenHands Kernel",
                        "summary": final_text[:500] or f"已完成修改（{diff_stats}），等待人工终审。",
                        "duration": f"{elapsed}s",
                        "traces": traces,
                    },
                )
                try:
                    self.cloud.create_final_approval(
                        task_id,
                        summary=final_text[:400] or f"共修改 {len(changes)} 个文件（{diff_stats}）",
                        evidence=[diff_stats, f"{len(changes)} 个改动文件"],
                        approver_id=ctx.get("approver_id"),
                    )
                except Exception as e:
                    logger.warning("create_final_approval failed for %s: %s", task_id, e)
                self._release_lock(task_id)
            elif status in ("error", "stuck"):
                with self._state_lock:
                    live = self._active_by_task.get(task_id)
                    superseded = (
                        live is None
                        or bool(live.get("interrupted"))
                        or int(live.get("followup_inflight") or 0) > 0
                        or int(live.get("followup_seq") or 0) != snapshot_followup_seq
                    )
                if superseded:
                    continue
                err_detail = extract_error_summary(events)
                summary = (
                    f"会话 {conv_id[:8]} 状态变为 {status}：{err_detail}"
                    if err_detail
                    else f"会话 {conv_id[:8]} 状态变为 {status}，请查看执行轨迹并介入处理。"
                )
                self._safe_patch_task(task_id, {"executionState": "needs_intervention"})
                self._safe_upsert_phase(
                    task_id,
                    {
                        "key": "oh_coding",
                        "label": f"OpenHands 异常 ({status})",
                        "status": "active",
                        "actorName": "OpenHands Kernel",
                        "summary": summary[:500],
                        "duration": f"{elapsed}s",
                        "traces": traces,
                    },
                )
                self._release_lock(task_id)
            elif now - last_progress_at > self.cfg.stall_timeout_sec:
                with self._state_lock:
                    live = self._active_by_task.get(task_id)
                    superseded = (
                        live is None
                        or bool(live.get("interrupted"))
                        or int(live.get("followup_inflight") or 0) > 0
                        or int(live.get("followup_seq") or 0) != snapshot_followup_seq
                    )
                if superseded:
                    continue
                self._safe_patch_task(task_id, {"executionState": "needs_intervention"})
                self._safe_upsert_phase(
                    task_id,
                    {
                        "key": "oh_coding",
                        "label": "OpenHands 长时间无进展",
                        "status": "active",
                        "actorName": "OpenHands Kernel",
                        "summary": f"超过 {int(self.cfg.stall_timeout_sec)}s 未收到新事件，已标记待人工介入。",
                        "duration": f"{elapsed}s",
                        "traces": traces,
                    },
                )
                self._release_lock(task_id)
            else:
                self._safe_upsert_phase(
                    task_id,
                    {
                        "key": "oh_coding",
                        "label": "OpenHands 编码执行",
                        "status": "active",
                        "actorName": "OpenHands Kernel",
                        "summary": f"会话 {conv_id[:8]} 执行中（状态：{status}，已捕获 {len(events)} 条事件）...",
                        "duration": f"{elapsed}s",
                        "traces": traces,
                    },
                )

    def sync_cloud_tasks(self) -> None:
        me_id = self._get_me_id()
        tasks = self.cloud.list_tasks()
        tasks_by_id: dict[str, dict[str, Any]] = {}

        for t in tasks:
            if not isinstance(t, dict) or not t.get("id"):
                continue
            tid = str(t["id"])
            tasks_by_id[tid] = t
            if not is_coding_task_owned_by(t, me_id):
                continue

            with self._state_lock:
                already_active = tid in self._active_by_task
            if already_active:
                continue

            exec_state = t.get("executionState")
            if t.get("status") == "running" and exec_state == "queued":
                try:
                    self.dispatch_one(t)
                except Exception as e:
                    logger.exception("Dispatch failed for %s", tid)
                    self._safe_patch_task(tid, {"executionState": "needs_intervention"})
                    self._safe_upsert_phase(
                        tid,
                        {
                            "key": "oh_coding",
                            "label": "OpenHands 派发失败",
                            "status": "active",
                            "actorName": "OpenHands Kernel",
                            "summary": str(e)[:400],
                            "duration": "-",
                            "traces": [],
                        },
                    )
            elif exec_state in ("running", "paused") and str(t.get("ohConversationId") or "").strip():
                self.adopt_task(t)

        self.poll_active(cloud_tasks_by_id=tasks_by_id)

    def tick(self) -> None:
        self.sync_cloud_tasks()

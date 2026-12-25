"""Unit & mocked integration tests for WEAVE headless OpenHands kernel."""

from __future__ import annotations

import io
import json
import os
import subprocess
import sys
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from unittest.mock import MagicMock, patch

KERNEL_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if KERNEL_DIR not in sys.path:
    sys.path.insert(0, KERNEL_DIR)

from adapters.openhands import LLMConfig, OpenHandsAdapter, OpenHandsApiError
from config import KernelConfig
from event_translator import (
    build_code_artifact,
    extract_error_summary,
    extract_execution_status,
    extract_messages_from_events,
    summarize_events_to_traces,
)
from process_manager import (
    AgentServerProcess,
    build_agent_server_env,
    resolve_uvx,
)
from server import KernelRuntime, make_handler
from weave_client import WeaveCloudClient, WeaveSseClient
from worker import KernelWorker, is_coding_task_owned_by


def _make_cfg(tmp: str, **overrides) -> KernelConfig:
    defaults = dict(
        sdk_path=Path(tmp),
        state_dir=Path(tmp) / "state",
        session_api_key="k",
        secret_key="s",
        weave_api_base="https://example.test",
        llm_model="openai/deepseek-chat",
        llm_base_url=None,
        llm_api_key=None,
    )
    defaults.update(overrides)
    return KernelConfig(**defaults)


class KernelTestCase(unittest.TestCase):
    def test_start_conversation_includes_tools_and_sanitizes_tags(self):
        adapter = OpenHandsAdapter("http://127.0.0.1:18000", "secret-key")
        captured = {}

        def fake_req(method, path, body=None, **kwargs):
            captured["method"] = method
            captured["path"] = path
            captured["body"] = body
            return {"id": "conv-abc"}

        adapter._request = fake_req  # type: ignore[method-assign]
        res = adapter.start_conversation(
            working_dir=r"D:\temp\demo",
            prompt="Add unit tests",
            llm=LLMConfig(model="openai/deepseek-chat", base_url="https://api.deepseek.com/v1"),
            tags={"weave_task-id": "wt_12345"},
        )
        self.assertEqual(res["id"], "conv-abc")
        self.assertEqual(captured["method"], "POST")
        self.assertEqual(captured["path"], "/api/conversations")
        self.assertEqual(captured["body"]["workspace"]["kind"], "LocalWorkspace")
        self.assertEqual(
            captured["body"]["agent"]["tools"],
            [{"name": "terminal"}, {"name": "file_editor"}, {"name": "task_tracker"}],
        )
        self.assertIn("weavetaskid", captured["body"]["tags"])
        self.assertTrue(all(k.isalnum() and k.islower() for k in captured["body"]["tags"]))

        # Verify get_conversation & send_message schema
        adapter.get_conversation("conv-abc")
        self.assertEqual(captured["method"], "GET")
        self.assertEqual(captured["path"], "/api/conversations/conv-abc")

        adapter.send_message("conv-abc", "Fix edge case", run=True)
        self.assertEqual(captured["method"], "POST")
        self.assertEqual(captured["path"], "/api/conversations/conv-abc/events")
        self.assertEqual(
            captured["body"],
            {"role": "user", "content": [{"type": "text", "text": "Fix edge case"}], "run": True},
        )

    def test_search_events_paginates_over_100_events(self):
        adapter = OpenHandsAdapter("http://127.0.0.1:18000", "secret-key")
        calls: list[str] = []

        def fake_req(method, path, body=None, **kwargs):
            calls.append(path)
            if "page_id=p2" in path:
                return {
                    "items": [{"id": f"e{i}"} for i in range(200, 235)],
                    "next_page_id": None,
                }
            if "page_id=p1" in path:
                return {
                    "items": [{"id": f"e{i}"} for i in range(100, 200)],
                    "next_page_id": "p2",
                }
            return {
                "items": [{"id": f"e{i}"} for i in range(0, 100)],
                "next_page_id": "p1",
            }

        adapter._request = fake_req  # type: ignore[method-assign]
        res = adapter.search_events("conv-big", limit=100)
        self.assertEqual(len(res["items"]), 235)
        self.assertEqual(len(calls), 3)
        self.assertEqual(res["items"][0]["id"], "e0")
        self.assertEqual(res["items"][-1]["id"], "e234")

    def test_git_changes_and_git_diff_handle_http_errors_gracefully(self):
        adapter = OpenHandsAdapter("http://127.0.0.1:18000", "secret-key")

        def fail_400(method, path, body=None, **kwargs):
            raise OpenHandsApiError("bad request", status=400, body="GitPathError")

        adapter._request = fail_400  # type: ignore[method-assign]
        self.assertEqual(adapter.git_changes(r"D:\temp\repo"), [])
        diff = adapter.git_diff(r"D:\temp\repo\deleted.py")
        self.assertIsInstance(diff, dict)
        self.assertIn("error", diff)

    def test_process_manager_env_uvx_ready_probe_and_handle_cleanup(self):
        with tempfile.TemporaryDirectory() as tmp:
            cfg = _make_cfg(tmp)
            env = build_agent_server_env(cfg, 18123)
            self.assertEqual(env["PYTHONUTF8"], "1")
            self.assertEqual(env["PYTHONIOENCODING"], "utf-8")
            self.assertEqual(env["LOG_LEVEL"], "WARNING")

            # resolve_uvx works via WEAVE_UVX_PATH override
            fake_uvx = Path(tmp) / "uvx.exe"
            fake_uvx.write_text("", encoding="utf-8")
            with patch.dict(os.environ, {"WEAVE_UVX_PATH": str(fake_uvx)}):
                self.assertEqual(resolve_uvx(), str(fake_uvx))

            # /ready probe: 503 -> None, 200 -> server_info
            proc_mgr = AgentServerProcess(cfg)

            class _Resp:
                def __init__(self, status: int, body: dict):
                    self.status = status
                    self._raw = json.dumps(body).encode("utf-8")

                def read(self):
                    return self._raw

                def __enter__(self):
                    return self

                def __exit__(self, *args):
                    return False

            def fake_urlopen(req_or_url, timeout=2.0):
                url = req_or_url if isinstance(req_or_url, str) else req_or_url.full_url
                if url.endswith("/ready"):
                    return _Resp(503, {"status": "initializing"})
                return _Resp(200, {"sdk_version": "1.69.0"})

            with patch("process_manager.urllib.request.urlopen", side_effect=fake_urlopen):
                self.assertIsNone(proc_mgr._probe_ready(18123))

            def fake_urlopen_ready(req_or_url, timeout=2.0):
                url = req_or_url if isinstance(req_or_url, str) else req_or_url.full_url
                if url.endswith("/ready"):
                    return _Resp(200, {"status": "ready"})
                return _Resp(200, {"sdk_version": "1.69.0"})

            with patch("process_manager.urllib.request.urlopen", side_effect=fake_urlopen_ready):
                info = proc_mgr._probe_ready(18123)
                self.assertEqual(info, {"sdk_version": "1.69.0"})

            # stop() calls best-effort unload and closes _log_fp
            fake_fp = MagicMock()
            fake_proc = MagicMock()
            fake_proc.poll.return_value = None
            fake_proc.pid = 999999
            proc_mgr.proc = fake_proc
            proc_mgr.port = 18123
            proc_mgr._log_fp = fake_fp
            unloaded_urls: list[str] = []

            def fake_unload(req, timeout=3.0):
                unloaded_urls.append(req.full_url)
                return _Resp(200, {"unloaded": 0})

            with (
                patch("process_manager.urllib.request.urlopen", side_effect=fake_unload),
                patch("process_manager.subprocess.run"),
            ):
                proc_mgr.stop()

            self.assertEqual(unloaded_urls, ["http://127.0.0.1:18123/api/conversations/unload"])
            fake_fp.close.assert_called_once()
            self.assertIsNone(proc_mgr._log_fp)

    def test_extract_status_and_summarize_agent_and_conversation_errors(self):
        events = [
            {
                "source": "agent",
                "action": {"kind": "ExecuteBashAction", "command": "pytest -q"},
                "tool_name": "terminal",
            },
            {
                "kind": "AgentErrorEvent",
                "source": "agent",
                "tool_name": "file_editor",
                "error": "Path not found",
            },
            {
                "kind": "ConversationErrorEvent",
                "source": "environment",
                "code": "LLMAuthError",
                "detail": "Invalid API key",
            },
        ]
        # ConversationInfo execution_status takes precedence
        self.assertEqual(extract_execution_status({"execution_status": "paused"}, events), "paused")
        # Otherwise fallback scans events (ConversationErrorEvent -> error)
        self.assertEqual(extract_execution_status({}, events), "error")
        self.assertIn("Invalid API key", extract_error_summary(events))

        traces = summarize_events_to_traces(events)
        self.assertEqual(len(traces), 3)
        self.assertEqual(traces[0]["tool"], "terminal")
        self.assertEqual(traces[1]["tool"], "AgentErrorEvent")
        self.assertIn("Path not found", traces[1]["detail"])
        self.assertEqual(traces[2]["tool"], "ConversationErrorEvent")

    def test_build_code_artifact_computes_real_unified_diff(self):
        stats, art = build_code_artifact(
            "conv-12345678",
            r"D:\temp\repo",
            [{"status": "UPDATED", "path": "calc.py"}],
            lambda _p: {"original": "def add(a, b):\n    return 0\n", "modified": "def add(a, b):\n    return a + b\n"},
            summary="Fixed add()",
        )
        self.assertEqual(stats, "+1 -1")
        self.assertEqual(art["files"][0]["name"], "calc.py")
        self.assertTrue(any(ln["type"] == "add" for ln in art["files"][0]["lines"]))
        self.assertTrue(any(ln["type"] == "del" for ln in art["files"][0]["lines"]))

    def test_build_code_artifact_windows_nested_and_deleted_git_fallback(self):
        with tempfile.TemporaryDirectory() as tmp:
            repo = Path(tmp) / "repo"
            (repo / "src" / "sub").mkdir(parents=True)
            nested_file = repo / "src" / "sub" / "mod.py"
            old_file = repo / "src" / "old.py"
            nested_file.write_text("a = 1\nb = 2\n", encoding="utf-8")
            old_file.write_text("legacy = True\n", encoding="utf-8")

            cw = 0x08000000 if sys.platform == "win32" else 0
            subprocess.run(["git", "init"], cwd=str(repo), check=True, capture_output=True, creationflags=cw)
            subprocess.run(["git", "config", "user.email", "test@example.com"], cwd=str(repo), check=True, capture_output=True, creationflags=cw)
            subprocess.run(["git", "config", "user.name", "Tester"], cwd=str(repo), check=True, capture_output=True, creationflags=cw)
            subprocess.run(["git", "add", "."], cwd=str(repo), check=True, capture_output=True, creationflags=cw)
            subprocess.run(["git", "commit", "-m", "init"], cwd=str(repo), check=True, capture_output=True, creationflags=cw)

            # Update nested file and delete old file
            nested_file.write_text("a = 1\nb = 99\n", encoding="utf-8")
            old_file.unlink()

            # Simulate frozen SDK Windows bug: empty original on nested path, error on deleted path
            def buggy_diff_fetcher(abs_path: str) -> dict:
                if "mod.py" in abs_path:
                    return {"original": "", "modified": "a = 1\nb = 99\n"}
                return {"original": None, "modified": None, "error": "HTTP 400 GitPathError"}

            stats, art = build_code_artifact(
                "conv-nested-1",
                str(repo),
                [
                    {"status": "UPDATED", "path": r"src\sub\mod.py"},
                    {"status": "DELETED", "path": r"src\old.py"},
                ],
                buggy_diff_fetcher,
            )
            self.assertEqual(stats, "+1 -2")
            files_by_name = {f["name"]: f for f in art["files"]}
            self.assertIn("src/sub/mod.py", files_by_name)
            self.assertIn("src/old.py", files_by_name)
            self.assertEqual(files_by_name["src/sub/mod.py"]["stats"], "+1 -1")
            self.assertTrue(any(ln["type"] == "del" and "b = 2" in ln["text"] for ln in files_by_name["src/sub/mod.py"]["lines"]))
            self.assertEqual(files_by_name["src/old.py"]["stats"], "+0 -1")
            self.assertTrue(any(ln["type"] == "del" and "legacy = True" in ln["text"] for ln in files_by_name["src/old.py"]["lines"]))

    def test_weave_client_get_me_and_thread_safe_refresh(self):
        client = WeaveCloudClient("https://example.test", "tok-expired", "ref-1")
        refresh_calls = 0

        def fake_raw(method, path, body, token):
            nonlocal refresh_calls
            if path == "/api/weave/oauth/refresh":
                time.sleep(0.05)
                refresh_calls += 1
                return {"data": {"access_token": "tok-fresh", "refresh_token": "ref-2"}}
            if token == "tok-expired":
                raise urllib.error.HTTPError(
                    f"https://example.test{path}",
                    401,
                    "Unauthorized",
                    hdrs=None,  # type: ignore[arg-type]
                    fp=io.BytesIO(b'{"error":"expired"}'),
                )
            if path == "/api/weave/me":
                return {"data": {"id": "U_100", "name": "Alice"}}
            return {"data": []}

        client._raw = fake_raw  # type: ignore[method-assign]

        results = []
        errors = []

        def call_me():
            try:
                results.append(client.get_me())
            except Exception as e:
                errors.append(e)

        t1 = threading.Thread(target=call_me)
        t2 = threading.Thread(target=call_me)
        t1.start()
        t2.start()
        t1.join(timeout=3)
        t2.join(timeout=3)

        self.assertEqual(errors, [])
        self.assertEqual(len(results), 2)
        self.assertEqual(refresh_calls, 1)
        self.assertEqual(client.access_token, "tok-fresh")
        self.assertEqual(client.refresh_token, "ref-2")

    def test_worker_enforces_repo_mutex_and_submits_final_approval(self):
        with tempfile.TemporaryDirectory() as tmp:
            repo = Path(tmp) / "repo"
            repo.mkdir()
            (repo / "app.py").write_text("x = 1\n", encoding="utf-8")

            cfg = _make_cfg(tmp)
            cloud = MagicMock()
            cloud.get_me.return_value = {"id": "U1"}
            adapter = MagicMock()
            adapter.start_conversation.return_value = {"id": "conv-9999"}
            adapter.get_conversation.return_value = {"execution_status": "finished"}
            adapter.search_events.return_value = {"items": []}
            adapter.get_final_response.return_value = "已完成修改并通过测试"
            adapter.git_changes.return_value = [{"status": "UPDATED", "path": "app.py"}]
            adapter.git_diff.return_value = {"original": "x = 1\n", "modified": "x = 2\n"}

            worker = KernelWorker(cfg, cloud, adapter)
            t1 = {
                "id": "wt_1",
                "title": "Task 1",
                "deptId": "code_general",
                "agentType": "openhands_coder",
                "status": "running",
                "executionState": "queued",
                "repoPath": str(repo),
                "assigneeId": "U1",
                "description": "Change x",
            }
            t2 = {**t1, "id": "wt_2", "title": "Task 2"}

            self.assertTrue(worker.dispatch_one(t1))
            # Same repo must be blocked while wt_1 holds the mutex
            self.assertFalse(worker.dispatch_one(t2))

            worker.poll_active()
            cloud.create_final_approval.assert_called_once()
            # Lock released after completion, so wt_2 can now proceed
            self.assertTrue(worker.dispatch_one(t2))

    def test_worker_multi_user_ownership_filtering_and_patch_error_isolation(self):
        with tempfile.TemporaryDirectory() as tmp:
            repo = Path(tmp) / "repo"
            repo.mkdir()

            cfg = _make_cfg(tmp)
            cloud = MagicMock()
            cloud.get_me.return_value = {"id": "U_ME"}

            def flaky_patch(task_id, patch):
                if task_id == "wt_bad_perm":
                    raise RuntimeError("WEAVE API PATCH HTTP 403 Forbidden")
                return {}

            cloud.patch_task.side_effect = flaky_patch
            cloud.list_tasks.return_value = [
                # Other user's task (must be ignored completely!)
                {
                    "id": "wt_other",
                    "title": "Other user task",
                    "deptId": "code_general",
                    "agentType": "openhands_coder",
                    "status": "running",
                    "executionState": "queued",
                    "repoPath": r"D:\nonexistent\other\repo",
                    "assigneeId": "U_OTHER",
                    "creatorId": "U_OTHER",
                },
                # Own coding task with empty repoPath (must be ignored by ownership filter)
                {
                    "id": "wt_norepo",
                    "title": "No repo",
                    "deptId": "code_general",
                    "agentType": "openhands_coder",
                    "status": "running",
                    "executionState": "queued",
                    "repoPath": "",
                    "assigneeId": "U_ME",
                },
                # Own task with missing dir & 403 on patch_task (must NOT crash tick)
                {
                    "id": "wt_bad_perm",
                    "title": "Bad path + 403",
                    "deptId": "code_general",
                    "agentType": "openhands_coder",
                    "status": "running",
                    "executionState": "queued",
                    "repoPath": str(Path(tmp) / "missing_dir"),
                    "assigneeId": "",
                    "creatorId": "U_ME",
                },
                # Valid own task (unassigned -> creatorId == U_ME)
                {
                    "id": "wt_mine",
                    "title": "My task",
                    "deptId": "robotics_and_glasses",
                    "agentType": "openhands_coder",
                    "status": "running",
                    "executionState": "queued",
                    "repoPath": str(repo),
                    "assigneeId": "",
                    "creatorId": "U_ME",
                },
            ]

            adapter = MagicMock()
            adapter.start_conversation.return_value = {"id": "conv-mine"}
            adapter.get_conversation.return_value = {"execution_status": "running"}
            adapter.search_events.return_value = {"items": []}

            worker = KernelWorker(cfg, cloud, adapter)
            worker.tick()

            self.assertEqual(worker.active_task_ids(), ["wt_mine"])
            adapter.start_conversation.assert_called_once()
            self.assertFalse(is_coding_task_owned_by({"deptId": "product_writing", "repoPath": str(repo), "assigneeId": "U_ME"}, "U_ME"))

    def test_worker_paused_never_stalls_and_resets_on_resume(self):
        with tempfile.TemporaryDirectory() as tmp:
            repo = Path(tmp) / "repo"
            repo.mkdir()
            cfg = _make_cfg(tmp, stall_timeout_sec=0.01)
            cloud = MagicMock()
            cloud.get_me.return_value = {"id": "U1"}
            adapter = MagicMock()
            adapter.start_conversation.return_value = {"id": "conv-pause"}
            adapter.get_conversation.return_value = {"execution_status": "paused"}
            adapter.search_events.return_value = {"items": []}

            worker = KernelWorker(cfg, cloud, adapter)
            task = {
                "id": "wt_p",
                "title": "Paused task",
                "deptId": "code_general",
                "agentType": "openhands_coder",
                "status": "running",
                "executionState": "queued",
                "repoPath": str(repo),
                "assigneeId": "U1",
            }
            self.assertTrue(worker.dispatch_one(task))
            self.assertTrue(worker.pause_task("wt_p"))

            # Simulate long pause beyond stall_timeout_sec
            worker._active_by_task["wt_p"]["last_progress_at"] = time.monotonic() - 10.0
            cloud.upsert_phase.reset_mock()
            cloud.patch_task.reset_mock()

            worker.poll_active()
            # Must stay active/paused, NOT marked needs_intervention, and NOT overwrite phase to active
            self.assertEqual(worker.active_task_ids(), ["wt_p"])
            for call in cloud.patch_task.call_args_list:
                self.assertNotEqual(call.args[1].get("executionState"), "needs_intervention")
            for call in cloud.upsert_phase.call_args_list:
                self.assertNotEqual(call.args[1].get("status"), "active")

            # Resume resets paused state and progress timer
            adapter.get_conversation.return_value = {"execution_status": "running"}
            self.assertTrue(worker.resume_task("wt_p"))
            self.assertFalse(worker._active_by_task["wt_p"]["paused"])
            worker.poll_active()
            self.assertEqual(worker.active_task_ids(), ["wt_p"])

    def test_worker_rejection_rework_reuses_oh_conversation_and_followup(self):
        with tempfile.TemporaryDirectory() as tmp:
            repo = Path(tmp) / "repo"
            repo.mkdir()
            cfg = _make_cfg(tmp)
            cloud = MagicMock()
            cloud.get_me.return_value = {"id": "U1"}
            adapter = MagicMock()
            adapter.get_conversation.return_value = {"id": "conv-existing", "execution_status": "finished"}

            worker = KernelWorker(cfg, cloud, adapter)
            rework_task = {
                "id": "wt_rework",
                "title": "Rework Task",
                "deptId": "code_general",
                "agentType": "openhands_coder",
                "status": "running",
                "executionState": "queued",
                "repoPath": str(repo),
                "ohConversationId": "conv-existing",
                "assigneeId": "U1",
                "phases": [
                    {"key": "oh_coding", "summary": "done"},
                    {"key": "rejected_ab12", "summary": "Reviewer 已批注打回：请补充边界测试"},
                ],
            }
            self.assertTrue(worker.dispatch_one(rework_task))
            adapter.start_conversation.assert_not_called()
            adapter.send_message.assert_called_once()
            sent_msg = adapter.send_message.call_args.args[1]
            self.assertIn("请补充边界测试", sent_msg)
            adapter.resume.assert_called_once_with("conv-existing")

            # Follow-up while active
            adapter.send_message.reset_mock()
            adapter.resume.reset_mock()
            self.assertTrue(worker.send_followup("wt_rework", "顺便加上日志"))
            adapter.send_message.assert_called_once_with("conv-existing", "顺便加上日志", run=True)

    def test_worker_restart_adoption_and_404_intervention(self):
        with tempfile.TemporaryDirectory() as tmp:
            repo = Path(tmp) / "repo"
            repo.mkdir()
            repo2 = Path(tmp) / "repo2"
            repo2.mkdir()
            cfg = _make_cfg(tmp)
            cloud = MagicMock()
            cloud.get_me.return_value = {"id": "U1"}
            cloud.list_tasks.return_value = [
                {
                    "id": "wt_live",
                    "title": "Live after restart",
                    "deptId": "code_general",
                    "agentType": "openhands_coder",
                    "status": "running",
                    "executionState": "paused",
                    "repoPath": str(repo),
                    "ohConversationId": "conv-live",
                    "assigneeId": "U1",
                },
                {
                    "id": "wt_gone",
                    "title": "Missing after restart",
                    "deptId": "code_general",
                    "agentType": "openhands_coder",
                    "status": "running",
                    "executionState": "running",
                    "repoPath": str(repo2),
                    "ohConversationId": "conv-404",
                    "assigneeId": "U1",
                },
            ]

            adapter = MagicMock()

            def fake_get_conv(cid):
                if cid == "conv-404":
                    raise OpenHandsApiError("Not found", status=404)
                return {"id": cid, "execution_status": "paused"}

            adapter.get_conversation.side_effect = fake_get_conv
            adapter.search_events.return_value = {"items": []}

            worker = KernelWorker(cfg, cloud, adapter)
            worker.tick()

            self.assertEqual(worker.active_task_ids(), ["wt_live"])
            cloud.patch_task.assert_any_call("wt_gone", {"executionState": "needs_intervention"})
            self.assertTrue(worker.resume_task("wt_live"))
            adapter.resume.assert_called_once_with("conv-live")

    def test_control_server_health_pid_clear_auth_clear_llm_key_repo_lock_and_followup(self):
        with tempfile.TemporaryDirectory() as tmp:
            repo = Path(tmp) / "repo"
            repo.mkdir()
            cfg = _make_cfg(tmp)
            runtime = KernelRuntime(cfg, "ctrl-secret")
            mock_worker = MagicMock()
            mock_worker.active_task_ids.return_value = ["wt_1"]
            mock_worker.send_followup.return_value = True
            runtime.worker = mock_worker

            httpd = ThreadingHTTPServer(("127.0.0.1", 0), make_handler(runtime))
            port = httpd.server_address[1]
            t = threading.Thread(target=httpd.serve_forever, daemon=True)
            t.start()
            try:
                with urllib.request.urlopen(f"http://127.0.0.1:{port}/health") as resp:
                    self.assertEqual(resp.status, 200)
                    hbody = json.loads(resp.read().decode("utf-8"))
                    self.assertEqual(hbody["pid"], os.getpid())

                with self.assertRaises(urllib.error.HTTPError) as ctx:
                    urllib.request.urlopen(f"http://127.0.0.1:{port}/status")
                self.assertEqual(ctx.exception.code, 401)

                def post_json(path: str, payload: dict):
                    req = urllib.request.Request(
                        f"http://127.0.0.1:{port}{path}",
                        data=json.dumps(payload).encode("utf-8"),
                        headers={
                            "Content-Type": "application/json",
                            "X-Weave-Kernel-Token": "ctrl-secret",
                        },
                        method="POST",
                    )
                    with urllib.request.urlopen(req) as resp:
                        return resp.status, json.loads(resp.read().decode("utf-8"))

                code, body = post_json(
                    "/configure",
                    {
                        "accessToken": "tok-123",
                        "llmModel": "openai/test-model",
                        "llmApiKey": "sk-test",
                        "repoConcurrencyLock": False,
                    },
                )
                self.assertEqual(code, 200)
                self.assertTrue(body["success"])
                self.assertTrue(body["data"]["hasAuthToken"])
                self.assertTrue(body["data"]["hasLlmKey"])
                self.assertFalse(body["data"]["repoConcurrencyLock"])
                self.assertEqual(body["data"]["llmModel"], "openai/test-model")
                mock_worker.set_cloud.assert_called_once()

                # Follow-up route forwards to worker.send_followup
                fcode, fbody = post_json("/tasks/followup/wt_1", {"message": "Add more tests"})
                self.assertEqual(fcode, 200)
                self.assertTrue(fbody["success"])
                mock_worker.send_followup.assert_called_once_with("wt_1", "Add more tests")

                # Clear LLM API key & Clear Auth shuts down worker cleanly
                code2, body2 = post_json("/configure", {"clearLlmApiKey": True, "clearAuth": True})
                self.assertEqual(code2, 200)
                self.assertFalse(body2["data"]["hasLlmKey"])
                self.assertFalse(body2["data"]["hasAuthToken"])
                mock_worker.shutdown.assert_called_once()

                # Verify repoConcurrencyLock=False allows parallel dispatch on same repo
                cloud = MagicMock()
                cloud.get_me.return_value = {"id": "U1"}
                adapter = MagicMock()
                adapter.start_conversation.side_effect = [{"id": "c1"}, {"id": "c2"}]
                w2 = KernelWorker(runtime.cfg, cloud, adapter)
                t1 = {"id": "a", "title": "A", "deptId": "code_general", "agentType": "openhands_coder", "repoPath": str(repo), "assigneeId": "U1"}
                t2 = {"id": "b", "title": "B", "deptId": "code_general", "agentType": "openhands_coder", "repoPath": str(repo), "assigneeId": "U1"}
                self.assertTrue(w2.dispatch_one(t1))
                self.assertTrue(w2.dispatch_one(t2))

                sreq = urllib.request.Request(
                    f"http://127.0.0.1:{port}/shutdown",
                    data=b"{}",
                    headers={"X-Weave-Kernel-Token": "ctrl-secret"},
                    method="POST",
                )
                with urllib.request.urlopen(sreq) as resp:
                    self.assertEqual(resp.status, 200)
                t.join(timeout=3)
                self.assertTrue(runtime.stop_event.is_set())
            finally:
                runtime.shutdown()
                httpd.server_close()

    def test_runtime_lock_not_held_across_blocking_task_action(self):
        with tempfile.TemporaryDirectory() as tmp:
            cfg = _make_cfg(tmp)
            runtime = KernelRuntime(cfg, "ctrl-secret")
            entered = threading.Event()
            release = threading.Event()

            class BlockingWorker:
                def active_task_ids(self):
                    return ["wt_block"]

                def pause_task(self, _task_id: str) -> bool:
                    entered.set()
                    release.wait(timeout=3)
                    return True

                def shutdown(self):
                    return None

            runtime.worker = BlockingWorker()  # type: ignore[assignment]
            action_thread = threading.Thread(target=runtime.task_action, args=("pause", "wt_block"))
            action_thread.start()
            self.assertTrue(entered.wait(timeout=2))

            # status() must NOT deadlock or block waiting for pause_task()
            status_done = threading.Event()

            def read_status():
                st = runtime.status()
                self.assertEqual(st["activeTaskIds"], ["wt_block"])
                status_done.set()

            st_thread = threading.Thread(target=read_status)
            st_thread.start()
            self.assertTrue(status_done.wait(timeout=1.5))

            release.set()
            action_thread.join(timeout=2)
            st_thread.join(timeout=2)

    def test_agent_type_routing_predicate_tick_dispatch_and_adopt(self):
        with tempfile.TemporaryDirectory() as tmp:
            repo = Path(tmp) / "repo"
            repo.mkdir()
            cfg = _make_cfg(tmp)

            # 1. Predicate checks: routing depends solely on agentType == 'openhands_coder' + repoPath
            self.assertTrue(
                is_coding_task_owned_by(
                    {
                        "deptId": "product_writing",
                        "agentType": "openhands_coder",
                        "repoPath": str(repo),
                        "assigneeId": "U1",
                    },
                    "U1",
                )
            )
            for bad_agent in ("manual", "", None):
                payload = {
                    "deptId": "code_general",
                    "repoPath": str(repo),
                    "assigneeId": "U1",
                }
                if bad_agent is not None:
                    payload["agentType"] = bad_agent
                else:
                    payload["agentType"] = None
                self.assertFalse(is_coding_task_owned_by(payload, "U1"))
            self.assertFalse(
                is_coding_task_owned_by(
                    {"deptId": "code_general", "repoPath": str(repo), "assigneeId": "U1"},
                    "U1",
                )
            )

            # 2. dispatch_one & adopt_task guard against manual and legacy tasks
            cloud = MagicMock()
            cloud.get_me.return_value = {"id": "U1"}
            adapter = MagicMock()
            adapter.start_conversation.return_value = {"id": "conv-pw"}
            adapter.get_conversation.return_value = {"id": "conv-adopt", "execution_status": "running"}
            adapter.search_events.return_value = {"items": []}

            worker = KernelWorker(cfg, cloud, adapter)
            manual_task = {
                "id": "wt_manual",
                "title": "Manual in code_general",
                "deptId": "code_general",
                "agentType": "manual",
                "status": "running",
                "executionState": "queued",
                "repoPath": str(repo),
                "ohConversationId": "conv-old",
                "assigneeId": "U1",
            }
            legacy_missing = {
                "id": "wt_legacy_missing",
                "title": "Legacy missing agentType",
                "deptId": "code_general",
                "status": "running",
                "executionState": "queued",
                "repoPath": str(repo),
                "ohConversationId": "conv-old-2",
                "assigneeId": "U1",
            }
            legacy_none = {**legacy_missing, "id": "wt_legacy_none", "agentType": None}

            for t in (manual_task, legacy_missing, legacy_none):
                self.assertFalse(worker.dispatch_one(t))
                self.assertFalse(worker.adopt_task(t))
            adapter.start_conversation.assert_not_called()
            adapter.get_conversation.assert_not_called()

            # 3. tick routes only openhands_coder task (even under product_writing)
            pw_coder = {
                "id": "wt_pw_oh",
                "title": "Product Writing Code Task",
                "deptId": "product_writing",
                "agentType": "openhands_coder",
                "status": "running",
                "executionState": "queued",
                "repoPath": str(repo),
                "assigneeId": "U1",
            }
            cloud.list_tasks.return_value = [manual_task, legacy_missing, legacy_none, pw_coder]
            worker.tick()
            self.assertEqual(worker.active_task_ids(), ["wt_pw_oh"])
            adapter.start_conversation.assert_called_once()

            # adopt_task succeeds for openhands_coder under product_writing
            worker2 = KernelWorker(cfg, cloud, adapter)
            pw_adopt = {
                "id": "wt_pw_adopt",
                "title": "Adopt PW Task",
                "deptId": "product_writing",
                "agentType": "openhands_coder",
                "status": "running",
                "executionState": "running",
                "repoPath": str(repo),
                "ohConversationId": "conv-adopt",
                "assigneeId": "U1",
            }
            self.assertTrue(worker2.adopt_task(pw_adopt))
            self.assertEqual(worker2.active_task_ids(), ["wt_pw_adopt"])

    def test_runtime_worker_loop_lazy_start_gates_on_agent_type(self):
        with tempfile.TemporaryDirectory() as tmp:
            repo = Path(tmp) / "repo"
            repo.mkdir()
            cfg = _make_cfg(tmp)

            # Case 1: Only manual / legacy queued tasks -> start_engine NOT called
            runtime1 = KernelRuntime(cfg, "ctrl-secret")
            cloud1 = MagicMock()
            cloud1.get_me.return_value = {"id": "U1"}
            cloud1.list_tasks.return_value = [
                {
                    "id": "wt_m",
                    "deptId": "code_general",
                    "agentType": "manual",
                    "status": "running",
                    "executionState": "queued",
                    "repoPath": str(repo),
                    "assigneeId": "U1",
                },
                {
                    "id": "wt_leg",
                    "deptId": "code_general",
                    "status": "running",
                    "executionState": "queued",
                    "repoPath": str(repo),
                    "assigneeId": "U1",
                },
                {
                    "id": "wt_leg_none",
                    "deptId": "code_general",
                    "agentType": None,
                    "status": "running",
                    "executionState": "queued",
                    "repoPath": str(repo),
                    "assigneeId": "U1",
                },
            ]
            runtime1.cloud = cloud1
            runtime1.proc.is_running = MagicMock(return_value=False)  # type: ignore[method-assign]
            runtime1.start_engine = MagicMock()  # type: ignore[method-assign]
            runtime1.stop_event.wait = MagicMock(side_effect=lambda *_a, **_kw: runtime1.stop_event.set())  # type: ignore[method-assign]
            runtime1.worker_loop()
            runtime1.start_engine.assert_not_called()

            # Case 2: Queued openhands_coder task with repoPath in product_writing -> start_engine IS called
            runtime2 = KernelRuntime(cfg, "ctrl-secret")
            cloud2 = MagicMock()
            cloud2.get_me.return_value = {"id": "U1"}
            cloud2.list_tasks.return_value = [
                {
                    "id": "wt_oh_pw",
                    "deptId": "product_writing",
                    "agentType": "openhands_coder",
                    "status": "running",
                    "executionState": "queued",
                    "repoPath": str(repo),
                    "assigneeId": "U1",
                }
            ]
            runtime2.cloud = cloud2
            runtime2.proc.is_running = MagicMock(return_value=False)  # type: ignore[method-assign]
            runtime2.start_engine = MagicMock()  # type: ignore[method-assign]
            runtime2.stop_event.wait = MagicMock(side_effect=lambda *_a, **_kw: runtime2.stop_event.set())  # type: ignore[method-assign]
            runtime2.worker_loop()
            runtime2.start_engine.assert_called_once()

    def test_weave_sse_client_auth_refresh_filtering_reconnect_and_clean_stop(self):
        server_stop = threading.Event()
        reconnect_seen = threading.Event()
        stream_attempts = 0
        auth_headers: list[str] = []
        refresh_calls = 0

        class MockSseHandler(BaseHTTPRequestHandler):
            def log_message(self, format: str, *args) -> None:  # noqa: A002
                return

            def do_POST(self):  # noqa: N802
                nonlocal refresh_calls
                if self.path == "/api/weave/oauth/refresh":
                    refresh_calls += 1
                    self.send_response(200)
                    self.send_header("Content-Type", "application/json")
                    self.end_headers()
                    self.wfile.write(
                        json.dumps({
                            "success": True,
                            "data": {"access_token": "tok-fresh", "refresh_token": "ref-2"},
                        }).encode("utf-8")
                    )
                    return
                self.send_response(404)
                self.end_headers()

            def do_GET(self):  # noqa: N802
                nonlocal stream_attempts
                if self.path != "/api/weave/events/stream":
                    self.send_response(404)
                    self.end_headers()
                    return
                stream_attempts += 1
                auth = self.headers.get("Authorization", "")
                auth_headers.append(auth)
                if auth == "Bearer tok-expired":
                    self.send_response(401)
                    self.end_headers()
                    return

                self.send_response(200)
                self.send_header("Content-Type", "text/event-stream; charset=utf-8")
                self.end_headers()
                if stream_attempts == 2:
                    frames = (
                        "retry: 3000\n\n"
                        ": connected\n\n"
                        ": ping\n\n"
                        'event: phase\ndata: {"type":"phase","action":"upserted","entityId":"wt_1","taskId":"wt_1","deptId":"code_general","ts":"2026-12-23T05:00:00Z"}\n\n'
                        'event: dept_plugin\ndata: {"type":"dept_plugin","action":"updated","entityId":"code_general","taskId":null,"deptId":"code_general","ts":"2026-12-23T05:00:01Z"}\n\n'
                        'event: message\ndata: {"type":"message","action":"created","entityId":"wm_1","taskId":"wt_1","deptId":"code_general","ts":"2026-12-23T05:00:01Z"}\n\n'
                        'event: task\ndata: {"type":"task","action":"created","entityId":"wt_1","taskId":"wt_1","deptId":"code_general","ts":"2026-12-23T05:00:02Z"}\n\n'
                        'event: approval\ndata: {"type":"approval","action":"created","entityId":"wa_1","taskId":"wt_1","deptId":"code_general","ts":"2026-12-23T05:00:03Z"}\n\n'
                        'event: feedback\ndata: {"type":"feedback","action":"added","entityId":"wt_1","taskId":"wt_1","deptId":"code_general","ts":"2026-12-23T05:00:04Z"}\n\n'
                        'event: deletion\ndata: {"type":"deletion","action":"deleted","entityId":"wt_1","taskId":"wt_1","deptId":"code_general","ts":"2026-12-23T05:00:05Z"}\n\n'
                    )
                    self.wfile.write(frames.encode("utf-8"))
                    self.wfile.flush()
                    # Drop connection after delivering batch to trigger reconnect
                    return

                # Attempt 3: stay open until client closes or server_stop fires
                try:
                    self.wfile.write(b": connected\n\n")
                    self.wfile.flush()
                    reconnect_seen.set()
                    server_stop.wait(timeout=5.0)
                except OSError:
                    pass

        httpd = ThreadingHTTPServer(("127.0.0.1", 0), MockSseHandler)
        port = httpd.server_address[1]
        srv_thread = threading.Thread(target=httpd.serve_forever, daemon=True)
        srv_thread.start()

        events_seen: list[dict] = []
        connect_count = 0
        second_connect = threading.Event()
        stop_ev = threading.Event()
        cloud = WeaveCloudClient(f"http://127.0.0.1:{port}", "tok-expired", "ref-1")

        # Point _raw at real HTTP refresh endpoint by overriding base_url only (already real http://127.0.0.1:port)
        sse = WeaveSseClient(
            get_cloud=lambda: cloud,
            on_event=lambda ev: events_seen.append(ev),
            on_connected=lambda: None,
            stop_event=stop_ev,
            socket_timeout=30.0,
        )

        def on_conn():
            nonlocal connect_count
            connect_count += 1
            if connect_count >= 2:
                second_connect.set()

        sse.on_connected = on_conn

        try:
            with patch.object(WeaveSseClient, "_BACKOFF_STEPS", (0.02, 0.04)):
                t = sse.start()
                self.assertIsNotNone(t)
                self.assertTrue(reconnect_seen.wait(timeout=3.0), "SSE client should reconnect after drop")
                self.assertTrue(second_connect.wait(timeout=3.0), "SSE client should invoke on_connected on reconnect")

            self.assertEqual(refresh_calls, 1)
            self.assertEqual(auth_headers[0], "Bearer tok-expired")
            self.assertEqual(auth_headers[1], "Bearer tok-fresh")
            self.assertEqual(auth_headers[2], "Bearer tok-fresh")
            self.assertEqual(connect_count, 2)
            self.assertEqual(sse.retry_ms, 3000)
            self.assertEqual([e["type"] for e in events_seen], ["task", "approval", "feedback", "deletion"])

            # stop() must immediately unblock the open blocking readline() without waiting 30s
            t0 = time.monotonic()
            sse.stop()
            sse.join(timeout=1.5)
            elapsed = time.monotonic() - t0
            self.assertLess(elapsed, 1.5)
            self.assertFalse(t.is_alive())
        finally:
            server_stop.set()
            sse.stop()
            httpd.shutdown()
            httpd.server_close()

        # Verify 403 / 401-without-refresh backs off without tight-looping
        stop_ev_403 = threading.Event()
        wait_delays: list[float] = []

        class Mock403Handler(BaseHTTPRequestHandler):
            def log_message(self, format: str, *args) -> None:  # noqa: A002
                return

            def do_GET(self):  # noqa: N802
                self.send_response(403)
                self.end_headers()

        httpd_403 = ThreadingHTTPServer(("127.0.0.1", 0), Mock403Handler)
        p403 = httpd_403.server_address[1]
        threading.Thread(target=httpd_403.serve_forever, daemon=True).start()
        cloud_403 = WeaveCloudClient(f"http://127.0.0.1:{p403}", "tok-valid", None)
        sse_403 = WeaveSseClient(
            get_cloud=lambda: cloud_403,
            on_event=lambda _e: None,
            on_connected=lambda: None,
            stop_event=stop_ev_403,
        )

        def fake_wait(delay: float) -> bool:
            wait_delays.append(delay)
            stop_ev_403.set()
            return True

        sse_403._wait_interruptible = fake_wait  # type: ignore[method-assign]
        try:
            t403 = sse_403.start()
            sse_403.join(timeout=2.0)
            self.assertEqual(wait_delays, [1.0])
            self.assertFalse(t403.is_alive())
        finally:
            stop_ev_403.set()
            httpd_403.shutdown()
            httpd_403.server_close()

    def test_kernel_runtime_wake_endpoints_idle_vs_active_loop_and_shutdown(self):
        with tempfile.TemporaryDirectory() as tmp:
            cfg = _make_cfg(tmp, poll_interval_sec=3.0, idle_sync_interval_sec=60.0)
            runtime = KernelRuntime(cfg, "ctrl-secret")
            mock_worker = MagicMock()
            mock_worker.active_task_ids.return_value = []
            mock_worker.send_followup.return_value = True
            runtime.worker = mock_worker
            runtime.sse_client.reconnect = MagicMock()  # type: ignore[method-assign]

            httpd = ThreadingHTTPServer(("127.0.0.1", 0), make_handler(runtime))
            port = httpd.server_address[1]
            t = threading.Thread(target=httpd.serve_forever, daemon=True)
            t.start()
            try:
                # 1. POST /wake requires X-Weave-Kernel-Token and sets _wake_event
                with self.assertRaises(urllib.error.HTTPError) as unauth:
                    urllib.request.urlopen(
                        urllib.request.Request(f"http://127.0.0.1:{port}/wake", data=b"{}", method="POST")
                    )
                self.assertEqual(unauth.exception.code, 401)

                runtime._wake_event.clear()
                req_wake = urllib.request.Request(
                    f"http://127.0.0.1:{port}/wake",
                    data=b"{}",
                    headers={"X-Weave-Kernel-Token": "ctrl-secret"},
                    method="POST",
                )
                with urllib.request.urlopen(req_wake) as resp:
                    self.assertEqual(resp.status, 200)
                    self.assertTrue(json.loads(resp.read().decode("utf-8"))["success"])
                self.assertTrue(runtime._wake_event.is_set())

                # 2. POST /tasks/followup/<id> wakes runtime
                runtime._wake_event.clear()
                req_fu = urllib.request.Request(
                    f"http://127.0.0.1:{port}/tasks/followup/wt_1",
                    data=json.dumps({"message": "check edge cases"}).encode("utf-8"),
                    headers={"Content-Type": "application/json", "X-Weave-Kernel-Token": "ctrl-secret"},
                    method="POST",
                )
                with urllib.request.urlopen(req_fu) as resp:
                    self.assertEqual(resp.status, 200)
                self.assertTrue(runtime._wake_event.is_set())

                # 3. POST /configure reconnects SSE and wakes on accessToken
                runtime._wake_event.clear()
                req_cfg = urllib.request.Request(
                    f"http://127.0.0.1:{port}/configure",
                    data=json.dumps({"accessToken": "tok-cfg", "refreshToken": "ref-cfg"}).encode("utf-8"),
                    headers={"Content-Type": "application/json", "X-Weave-Kernel-Token": "ctrl-secret"},
                    method="POST",
                )
                with urllib.request.urlopen(req_cfg) as resp:
                    self.assertEqual(resp.status, 200)
                runtime.sse_client.reconnect.assert_called()
                self.assertTrue(runtime._wake_event.is_set())
            finally:
                httpd.shutdown()
                httpd.server_close()

            # 4. Idle worker_loop waits on idle_sync_interval_sec (60s) instead of 3s
            rt_idle = KernelRuntime(cfg, "ctrl-secret")
            idle_cloud = MagicMock()
            idle_cloud.get_me.return_value = {"id": "U1"}
            idle_cloud.list_tasks.return_value = []
            rt_idle.cloud = idle_cloud
            rt_idle.proc.is_running = MagicMock(return_value=False)  # type: ignore[method-assign]
            idle_waits: list[float] = []

            def fake_idle_wait(timeout=None):
                idle_waits.append(timeout)
                rt_idle.stop_event.set()
                return False

            rt_idle._wake_event.wait = fake_idle_wait  # type: ignore[method-assign]
            rt_idle.worker_loop()
            self.assertEqual(idle_waits, [60.0])
            self.assertEqual(idle_cloud.list_tasks.call_count, 1)

            # 5. Active local task loop calls worker.poll_active() locally every poll_interval_sec (3s) WITHOUT cloud.list_tasks()
            rt_active = KernelRuntime(cfg, "ctrl-secret")
            act_cloud = MagicMock()
            act_worker = MagicMock()
            act_worker.active_task_ids.return_value = ["wt_active"]
            rt_active.cloud = act_cloud
            rt_active.worker = act_worker
            rt_active.proc.is_running = MagicMock(return_value=True)  # type: ignore[method-assign]
            active_waits: list[float] = []

            def fake_active_wait(timeout=None):
                active_waits.append(timeout)
                if len(active_waits) >= 2:
                    rt_active.stop_event.set()
                return False

            rt_active._wake_event.wait = fake_active_wait  # type: ignore[method-assign]
            rt_active.worker_loop()
            self.assertEqual(active_waits, [3.0, 3.0])
            act_worker.sync_cloud_tasks.assert_called_once()
            act_worker.poll_active.assert_called_once()
            act_cloud.list_tasks.assert_not_called()

            # 6. runtime.shutdown() cleanly closes an active SSE stream without hanging
            sse_hold = threading.Event()

            class HoldHandler(BaseHTTPRequestHandler):
                def log_message(self, format: str, *args) -> None:  # noqa: A002
                    return

                def do_GET(self):  # noqa: N802
                    self.send_response(200)
                    self.send_header("Content-Type", "text/event-stream")
                    self.end_headers()
                    self.wfile.write(b": connected\n\n")
                    self.wfile.flush()
                    sse_hold.wait(timeout=5.0)

            hold_srv = ThreadingHTTPServer(("127.0.0.1", 0), HoldHandler)
            hold_port = hold_srv.server_address[1]
            threading.Thread(target=hold_srv.serve_forever, daemon=True).start()
            rt_shut = KernelRuntime(
                _make_cfg(tmp, weave_api_base=f"http://127.0.0.1:{hold_port}"),
                "ctrl-secret",
            )
            rt_shut.cloud = WeaveCloudClient(f"http://127.0.0.1:{hold_port}", "tok-hold")
            connected_ev = threading.Event()
            rt_shut.sse_client.on_connected = connected_ev.set  # type: ignore[method-assign]
            try:
                sse_thread = rt_shut.sse_client.start()
                self.assertTrue(connected_ev.wait(timeout=2.0))
                t0 = time.monotonic()
                rt_shut.shutdown()
                self.assertLess(time.monotonic() - t0, 1.5)
                self.assertFalse(sse_thread.is_alive())
            finally:
                sse_hold.set()
                rt_shut.shutdown()
                hold_srv.shutdown()
                hold_srv.server_close()

    def test_sse_read_stream_nonblocking_preserves_ssl_record_on_want_read(self):
        import socket
        import ssl
        from types import SimpleNamespace

        sse_frame = (
            b'event: task\ndata: {"type":"task","action":"created","entityId":"wt_ssl_race",'
            b'"taskId":"wt_ssl_race","deptId":"code_general","ts":"2026-12-23T05:00:00Z"}\n\n'
        )

        class _SslLikeRawIO(io.RawIOBase):
            def __init__(self) -> None:
                self.calls = 0

            def readable(self) -> bool:
                return True

            def readinto(self, b) -> int:
                self.calls += 1
                if self.calls == 1:
                    # Step 1 (fp.read1): socket has no TLS record ready yet
                    raise ssl.SSLWantReadError("would block before record")
                if self.calls == 2:
                    # Record arrives (< 8192 bytes)
                    b[: len(sse_frame)] = sse_frame
                    return len(sse_frame)
                if self.calls == 3:
                    # BufferedReader.read(8192) loops for more bytes and hits SSLWantReadError
                    raise ssl.SSLWantReadError("would block after partial record")
                return 0

        s1, s2 = socket.socketpair()
        try:
            # Ensure select([s2], ...) does not block after SSLWantReadError
            s1.sendall(b"x")
            fp = io.BufferedReader(_SslLikeRawIO(), buffer_size=8192)
            resp = SimpleNamespace(fp=fp, chunked=False)
            events_seen: list[dict] = []
            sse = WeaveSseClient(
                get_cloud=lambda: None,
                on_event=events_seen.append,
                on_connected=lambda: None,
                stop_event=threading.Event(),
                socket_timeout=2.0,
            )
            sse._read_stream_nonblocking(resp, s2)  # type: ignore[arg-type]
            self.assertEqual([e.get("entityId") for e in events_seen], ["wt_ssl_race"])
        finally:
            s1.close()
            s2.close()

    def test_extract_messages_and_worker_idempotent_sync(self):
        events = [
            {"id": "e0", "kind": "ConversationStateUpdateEvent", "key": "execution_status", "value": "running"},
            {"id": "e1", "kind": "MessageEvent", "source": "user", "llm_message": {"content": "prompt from weave"}},
            {
                "id": "e2",
                "kind": "MessageEvent",
                "source": "agent",
                "llm_message": {"content": [{"type": "text", "text": "Inspecting repository now."}]},
            },
            {
                "id": "e3",
                "kind": "ActionEvent",
                "source": "agent",
                "tool_name": "terminal",
                "action": {"kind": "CmdRunAction", "command": "pytest -q", "thought": "Run tests"},
            },
            {
                "id": "e4",
                "kind": "ObservationEvent",
                "tool_name": "terminal",
                "observation": {"output": "3 passed in 0.2s", "exit_code": 0},
            },
            {
                "id": "e5",
                "kind": "AgentErrorEvent",
                "tool_name": "file_editor",
                "error": "line not found",
            },
            {
                "id": "e6",
                "kind": "ActionEvent",
                "source": "agent",
                "tool_name": "finish",
                "action": {"kind": "FinishAction", "message": "All checks passed."},
            },
        ]
        mapped = extract_messages_from_events("conv-msg-1", events)
        # User message & state update skipped; 5 items kept (agent msg, action, obs, error, finish)
        self.assertEqual(len(mapped), 5)
        self.assertEqual([m["role"] for m in mapped], ["assistant", "tool", "tool", "system", "assistant"])
        self.assertEqual(mapped[0]["content"], "Inspecting repository now.")
        self.assertEqual(mapped[1]["metadata"]["command"], "pytest -q")
        self.assertEqual(mapped[2]["metadata"]["exitCode"], 0)
        self.assertEqual(mapped[3]["metadata"]["level"], "error")
        self.assertEqual(mapped[4]["content"], "All checks passed.")
        self.assertTrue(all(m["sourceEventId"].startswith("oh:conv-msg-1:") for m in mapped))

        # Verify worker syncs each event once across repeated polls and emits final + diff on finish
        with tempfile.TemporaryDirectory() as tmp:
            repo = Path(tmp) / "repo"
            repo.mkdir()
            (repo / "a.py").write_text("x = 2\n", encoding="utf-8")
            cfg = _make_cfg(tmp)
            cloud = MagicMock()
            cloud.get_me.return_value = {"id": "U1"}
            adapter = MagicMock()
            adapter.start_conversation.return_value = {"id": "conv-msg-1"}
            adapter.get_conversation.return_value = {"id": "conv-msg-1", "execution_status": "running"}
            adapter.search_events.return_value = {"items": events}

            worker = KernelWorker(cfg, cloud, adapter)
            task = {
                "id": "wt_sync_msg",
                "title": "Sync Msg Task",
                "deptId": "code_general",
                "agentType": "openhands_coder",
                "repoPath": str(repo),
                "assigneeId": "U1",
            }
            self.assertTrue(worker.dispatch_one(task))
            worker.poll_active()
            first_count = cloud.post_message.call_count
            self.assertEqual(first_count, 5)

            # Second poll with identical events must NOT re-post any message
            worker.poll_active()
            self.assertEqual(cloud.post_message.call_count, first_count)

            # Finishing posts final assistant summary + diff card
            adapter.get_conversation.return_value = {"id": "conv-msg-1", "execution_status": "finished"}
            adapter.get_final_response.return_value = "Updated a.py successfully."
            adapter.git_changes.return_value = [{"path": "a.py", "status": "UPDATED"}]
            adapter.git_diff.return_value = {"original": "x = 1\n", "modified": "x = 2\n"}
            worker.poll_active()
            posted_roles = [c.kwargs["role"] for c in cloud.post_message.call_args_list[first_count:]]
            self.assertEqual(posted_roles, ["assistant", "diff"])
            diff_meta = cloud.post_message.call_args_list[-1].kwargs["metadata"]
            self.assertEqual(diff_meta["kind"], "code_patch")
            self.assertTrue(diff_meta["files"])

    def test_extract_messages_enriched_metadata_and_non_empty_content_guard(self):
        long_text = "A" * 9500
        events = [
            {
                "id": "ev-think",
                "timestamp": "2026-12-25T10:00:00Z",
                "kind": "ActionEvent",
                "source": "agent",
                "tool_name": "think",
                "tool_call_id": "tc-think",
                "action": {"kind": "ThinkAction", "thought": "Need to inspect tests first."},
            },
            {
                "id": "ev-think-empty",
                "timestamp": "2026-12-25T10:00:01Z",
                "kind": "ActionEvent",
                "source": "agent",
                "tool_name": "think",
                "tool_call_id": "tc-think-2",
                "action": {"kind": "ThinkAction", "thought": ""},
            },
            {
                "id": "ev-fe-act",
                "timestamp": "2026-12-25T10:00:02Z",
                "kind": "ActionEvent",
                "source": "agent",
                "tool_name": "file_editor",
                "tool_call_id": "tc-fe",
                "reasoning_content": "Editing target module",
                "thinking_blocks": [{"type": "thinking", "thinking": "step 1", "signature": "sig1"}],
                "security_risk": "LOW",
                "action": {
                    "kind": "FileEditorAction",
                    "command": "str_replace",
                    "path": "src/app.py",
                    "view_range": [1, 50],
                    "old_str": long_text,
                    "new_str": long_text,
                    "file_text": long_text,
                },
            },
            {
                "id": "ev-fe-obs-empty",
                "timestamp": "2026-12-25T10:00:03Z",
                "kind": "ObservationEvent",
                "source": "environment",
                "tool_name": "str_replace_editor",
                "tool_call_id": "tc-fe",
                "action_id": "ev-fe-act",
                "observation": {
                    "kind": "StrReplaceEditorObservation",
                    "command": "str_replace",
                    "path": "src/app.py",
                    "output": "",
                    "content": [],
                    "prev_exist": True,
                    "old_content": long_text,
                    "new_content": long_text,
                    "error": None,
                },
            },
            {
                "id": "ev-grep-obs",
                "timestamp": "2026-12-25T10:00:04Z",
                "kind": "ObservationEvent",
                "source": "environment",
                "tool_name": "grep",
                "tool_call_id": "tc-grep",
                "action_id": "ev-grep-act",
                "observation": {
                    "kind": "GrepObservation",
                    "content": [],
                    "is_error": False,
                    "pattern": "TODO",
                    "include_pattern": "*.py",
                    "search_path": "src",
                    "matches": [f"src/file_{i}.py" for i in range(120)],
                    "truncated": True,
                },
            },
            {
                "id": "ev-glob-obs",
                "timestamp": "2026-12-25T10:00:05Z",
                "kind": "ObservationEvent",
                "source": "environment",
                "tool_name": "glob",
                "tool_call_id": "tc-glob",
                "action_id": "ev-glob-act",
                "observation": {
                    "kind": "GlobObservation",
                    "content": [{"type": "text", "text": "Found 2 files"}],
                    "is_error": False,
                    "pattern": "**/*.py",
                    "search_path": ".",
                    "files": ["a.py", "b.py"],
                    "truncated": False,
                },
            },
            {
                "id": "ev-tt-obs",
                "timestamp": "2026-12-25T10:00:06Z",
                "kind": "ObservationEvent",
                "source": "environment",
                "tool_name": "task_tracker",
                "tool_call_id": "tc-tt",
                "action_id": "ev-tt-act",
                "observation": {
                    "kind": "TaskTrackerObservation",
                    "command": "plan",
                    "content": "",
                    "task_list": [{"id": "1", "title": "Fix bug", "status": "in_progress", "notes": "wip"}],
                },
            },
            {
                "id": "ev-bash-timeout",
                "timestamp": "2026-12-25T10:00:07Z",
                "kind": "ObservationEvent",
                "source": "environment",
                "tool_name": "terminal",
                "tool_call_id": "tc-bash",
                "action_id": "ev-bash-act",
                "observation": {
                    "kind": "TerminalObservation",
                    "command": "sleep 60",
                    "content": [],
                    "exit_code": -1,
                    "is_error": False,
                    "timeout": True,
                },
            },
            {
                "id": "ev-reject",
                "timestamp": "2026-12-25T10:00:08Z",
                "kind": "UserRejectObservation",
                "source": "environment",
                "tool_name": "terminal",
                "tool_call_id": "tc-rej",
                "action_id": "ev-act-rej",
                "rejection_reason": "Unsafe command blocked",
            },
            {
                "id": "ev-reject-empty",
                "timestamp": "2026-12-25T10:00:09Z",
                "kind": "UserRejectObservation",
                "source": "environment",
                "tool_name": "file_editor",
                "tool_call_id": "tc-rej-2",
                "action_id": "ev-act-rej-2",
                "rejection_reason": "",
            },
        ]

        mapped = extract_messages_from_events("conv-rich-1", events)
        self.assertEqual(len(mapped), 10)
        # CRITICAL EMPTY_CONTENT invariant: every emitted message has non-empty content
        for m in mapped:
            self.assertEqual(m["role"], "tool")
            self.assertTrue(m["content"].strip(), f"Empty content on {m}")

        # 1. ThinkAction
        think_msg = mapped[0]
        self.assertEqual(think_msg["metadata"]["kind"], "think")
        self.assertEqual(think_msg["metadata"]["actionKind"], "ThinkAction")
        self.assertEqual(think_msg["metadata"]["thought"], "Need to inspect tests first.")
        self.assertEqual(think_msg["metadata"]["eventId"], "ev-think")
        self.assertEqual(think_msg["metadata"]["timestamp"], "2026-12-25T10:00:00Z")

        # 2. FileEditorAction enriched metadata & 8000-char caps
        fe_act = mapped[2]["metadata"]
        self.assertEqual(fe_act["eventId"], "ev-fe-act")
        self.assertEqual(fe_act["toolCallId"], "tc-fe")
        self.assertEqual(fe_act["actionKind"], "FileEditorAction")
        self.assertEqual(fe_act["reasoningContent"], "Editing target module")
        self.assertEqual(fe_act["securityRisk"], "LOW")
        self.assertEqual(fe_act["viewRange"], [1, 50])
        self.assertEqual(len(fe_act["oldStr"]), 8000)
        self.assertEqual(len(fe_act["newStr"]), 8000)
        self.assertEqual(len(fe_act["fileText"]), 8000)
        self.assertEqual(len(fe_act["thinkingBlocks"]), 1)

        # 3. StrReplaceEditorObservation empty output fallback & 8000-char caps
        fe_obs = mapped[3]["metadata"]
        self.assertEqual(fe_obs["actionId"], "ev-fe-act")
        self.assertEqual(fe_obs["observationKind"], "StrReplaceEditorObservation")
        self.assertEqual(fe_obs["command"], "str_replace")
        self.assertEqual(fe_obs["path"], "src/app.py")
        self.assertTrue(fe_obs["prevExist"])
        self.assertEqual(len(fe_obs["oldContent"]), 8000)
        self.assertEqual(len(fe_obs["newContent"]), 8000)

        # 4. GrepObservation & GlobObservation
        grep_meta = mapped[4]["metadata"]
        self.assertEqual(grep_meta["pattern"], "TODO")
        self.assertEqual(grep_meta["includePattern"], "*.py")
        self.assertEqual(grep_meta["searchPath"], "src")
        self.assertEqual(len(grep_meta["matches"]), 100)
        self.assertTrue(grep_meta["truncated"])

        glob_meta = mapped[5]["metadata"]
        self.assertEqual(glob_meta["files"], ["a.py", "b.py"])
        self.assertFalse(glob_meta["truncated"])

        # 5. TaskTrackerObservation
        tt_meta = mapped[6]["metadata"]
        self.assertEqual(tt_meta["command"], "plan")
        self.assertEqual(tt_meta["taskList"][0]["title"], "Fix bug")

        # 6. TerminalObservation timeout
        bash_meta = mapped[7]["metadata"]
        self.assertEqual(bash_meta["command"], "sleep 60")
        self.assertEqual(bash_meta["exitCode"], -1)
        self.assertTrue(bash_meta["timeout"])

        # 7. UserRejectObservation
        rej_meta = mapped[8]["metadata"]
        self.assertEqual(rej_meta["kind"], "user_reject")
        self.assertEqual(rej_meta["tool"], "terminal")
        self.assertEqual(rej_meta["toolCallId"], "tc-rej")
        self.assertEqual(rej_meta["actionId"], "ev-act-rej")
        self.assertEqual(rej_meta["rejectionReason"], "Unsafe command blocked")
        self.assertEqual(rej_meta["eventId"], "ev-reject")
        self.assertEqual(rej_meta["timestamp"], "2026-12-25T10:00:08Z")

    def test_image_urls_forwarding_adapter_server_and_worker_attachments(self):
        # 1. OpenHandsAdapter.send_message forwards optional image_urls
        adapter = OpenHandsAdapter("http://127.0.0.1:18000", "secret-key")
        captured = {}

        def fake_req(method, path, body=None, **kwargs):
            captured["method"] = method
            captured["path"] = path
            captured["body"] = body
            return {"id": "ev-1"}

        adapter._request = fake_req  # type: ignore[method-assign]
        img = "data:image/png;base64,iVBORw0KGgo="
        adapter.send_message("conv-img", "Check screenshot", image_urls=[img], run=True)
        self.assertEqual(
            captured["body"],
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": "Check screenshot"},
                    {"type": "image", "image_urls": [img]},
                ],
                "run": True,
            },
        )

        # 2. server.py /tasks/followup/<task_id> validates/caps imageUrls and forwards to worker.send_followup
        with tempfile.TemporaryDirectory() as tmp:
            cfg = _make_cfg(tmp)
            runtime = KernelRuntime(cfg, "ctrl-secret")
            mock_worker = MagicMock()
            mock_worker.active_task_ids.return_value = ["wt_img"]
            mock_worker.send_followup.return_value = True
            runtime.worker = mock_worker

            httpd = ThreadingHTTPServer(("127.0.0.1", 0), make_handler(runtime))
            port = httpd.server_address[1]
            t = threading.Thread(target=httpd.serve_forever, daemon=True)
            t.start()
            try:
                imgs = [
                    "data:image/png;base64,AAAA",
                    "javascript:alert(1)",  # invalid -> filtered out
                    "data:image/jpeg;base64,BBBB",
                    "https://example.com/3.png",
                    "data:image/webp;base64,CCCC",
                    "data:image/gif;base64,DDDD",  # 5th valid -> capped at 4
                ]
                req = urllib.request.Request(
                    f"http://127.0.0.1:{port}/tasks/followup/wt_img",
                    data=json.dumps({"message": "Inspect UI", "imageUrls": imgs}).encode("utf-8"),
                    headers={
                        "Content-Type": "application/json",
                        "X-Weave-Kernel-Token": "ctrl-secret",
                    },
                    method="POST",
                )
                with urllib.request.urlopen(req) as resp:
                    self.assertEqual(resp.status, 200)

                mock_worker.send_followup.assert_called_once_with(
                    "wt_img",
                    "Inspect UI",
                    image_urls=[
                        "data:image/png;base64,AAAA",
                        "data:image/jpeg;base64,BBBB",
                        "https://example.com/3.png",
                        "data:image/webp;base64,CCCC",
                    ],
                )
            finally:
                runtime.shutdown()
                httpd.shutdown()
                httpd.server_close()
                t.join(timeout=2)

            # 3. worker.dispatch_one extracts latest feedback/intake attachment dataUrls on requeue/resume
            repo = Path(tmp) / "repo"
            repo.mkdir()
            cloud = MagicMock()
            cloud.get_me.return_value = {"id": "U1"}
            cloud.list_messages.return_value = {
                "items": [
                    {
                        "id": 1,
                        "role": "user",
                        "content": "Initial prompt",
                        "metadata": {
                            "kind": "task_intake",
                            "attachments": [
                                {"name": "old.png", "isImage": True, "dataUrl": "data:image/png;base64,OLD"}
                            ],
                        },
                    },
                    {
                        "id": 2,
                        "role": "user",
                        "content": "Latest feedback",
                        "metadata": {
                            "kind": "feedback",
                            "attachments": [
                                {"name": "new.png", "isImage": True, "dataUrl": "data:image/png;base64,NEW"},
                                {"name": "raw.png", "isImage": True, "uploadAsFile": True, "dataUrl": "data:image/png;base64,SKIP"},
                                {"name": "notes.txt", "isImage": False},
                            ],
                        },
                    },
                ],
                "hasMore": False,
            }
            adapter_mock = MagicMock()
            adapter_mock.get_conversation.return_value = {"id": "conv-requeue", "execution_status": "finished"}

            worker = KernelWorker(cfg, cloud, adapter_mock)
            task = {
                "id": "wt_att",
                "title": "Attachment Requeue",
                "agentType": "openhands_coder",
                "status": "running",
                "executionState": "queued",
                "repoPath": str(repo),
                "ohConversationId": "conv-requeue",
                "assigneeId": "U1",
                "phases": [{"key": "followup_1", "summary": "Latest feedback"}],
            }
            self.assertTrue(worker.dispatch_one(task))
            adapter_mock.send_message.assert_called_once()
            self.assertEqual(
                adapter_mock.send_message.call_args.kwargs.get("image_urls"),
                ["data:image/png;base64,NEW"],
            )

            # worker.send_followup forwards image_urls too
            adapter_mock.send_message.reset_mock()
            self.assertTrue(worker.send_followup("wt_att", "Another look", image_urls=["data:image/png;base64,FOLL"]))
            adapter_mock.send_message.assert_called_once_with(
                "conv-requeue",
                "Another look",
                image_urls=["data:image/png;base64,FOLL"],
                run=True,
            )

    def test_agent_error_event_preserves_tool_and_server_returns_json_on_task_errors(self):
        events = [
            {
                "id": "err-1",
                "kind": "AgentErrorEvent",
                "tool_name": "file_editor",
                "error": "Target string not found",
            }
        ]
        mapped = extract_messages_from_events("conv-err", events)
        self.assertEqual(len(mapped), 1)
        self.assertEqual(mapped[0]["metadata"]["eventKind"], "AgentErrorEvent")
        self.assertEqual(mapped[0]["metadata"]["tool"], "file_editor")
        self.assertEqual(mapped[0]["metadata"]["code"], "file_editor")

        with tempfile.TemporaryDirectory() as tmp:
            cfg = _make_cfg(tmp)
            runtime = KernelRuntime(cfg, "ctrl-secret")
            mock_worker = MagicMock()
            mock_worker.active_task_ids.return_value = []
            mock_worker.send_followup.side_effect = OpenHandsApiError("upstream 500", status=500)
            mock_worker.pause_task.side_effect = OpenHandsApiError("pause error 500", status=500)
            runtime.worker = mock_worker

            httpd = ThreadingHTTPServer(("127.0.0.1", 0), make_handler(runtime))
            port = httpd.server_address[1]
            t = threading.Thread(target=httpd.serve_forever, daemon=True)
            t.start()
            try:
                for path, payload in (
                    ("/tasks/followup/wt_err", {"message": "hello"}),
                    ("/tasks/pause/wt_err", {}),
                ):
                    req = urllib.request.Request(
                        f"http://127.0.0.1:{port}{path}",
                        data=json.dumps(payload).encode("utf-8"),
                        headers={
                            "Content-Type": "application/json",
                            "X-Weave-Kernel-Token": "ctrl-secret",
                        },
                        method="POST",
                    )
                    with self.assertRaises(urllib.error.HTTPError) as ctx:
                        urllib.request.urlopen(req)
                    self.assertEqual(ctx.exception.code, 502)
                    err_body = json.loads(ctx.exception.read().decode("utf-8"))
                    self.assertFalse(err_body["success"])
                    self.assertIn("500", err_body["message"])
            finally:
                runtime.shutdown()
                httpd.shutdown()
                httpd.server_close()
                t.join(timeout=2)

    def test_poll_active_skips_stale_finished_when_concurrent_followup_occurs(self):
        with tempfile.TemporaryDirectory() as tmp:
            cfg = _make_cfg(tmp)
            cloud = MagicMock()
            adapter = MagicMock()
            worker = KernelWorker(cfg, cloud, adapter)

            task = {
                "id": "wt_race",
                "title": "Race test",
                "agentType": "openhands_coder",
                "repoPath": tmp,
                "status": "running",
                "executionState": "queued",
                "assigneeId": "U1",
                "creatorId": "U1",
            }
            adapter.start_conversation.return_value = {"id": "conv-race-1"}
            self.assertTrue(worker.dispatch_one(task))
            cloud.patch_task.reset_mock()
            cloud.create_final_approval.reset_mock()

            adapter.get_conversation.return_value = {"execution_status": "finished"}
            adapter.search_events.return_value = {"items": []}
            adapter.get_final_response.return_value = "done first pass"
            adapter.git_changes.return_value = []

            def inject_followup(_repo_path):
                worker.send_followup("wt_race", "Keep going with follow-up")
                return []

            adapter.git_changes.side_effect = inject_followup
            worker.poll_active()

            # Follow-up must keep task active and prevent stale awaiting_review / final approval
            self.assertIn("wt_race", worker.active_task_ids())
            cloud.create_final_approval.assert_not_called()
            patched_states = [
                call.args[1].get("executionState")
                for call in cloud.patch_task.call_args_list
                if isinstance(call.args[1], dict)
            ]
            self.assertNotIn("awaiting_review", patched_states)

    def test_concurrent_barrier_followup_and_interrupt_prevent_stale_finished_and_repo_lock_collision(self):
        # (a) Threading barrier: poll_active sees finished BEFORE send_followup's blocking send_message completes
        with tempfile.TemporaryDirectory() as tmp:
            cfg = _make_cfg(tmp)
            cloud = MagicMock()
            adapter = MagicMock()
            worker = KernelWorker(cfg, cloud, adapter)

            task = {
                "id": "wt_barrier_fup",
                "title": "Barrier Followup",
                "agentType": "openhands_coder",
                "repoPath": tmp,
                "status": "running",
                "executionState": "queued",
                "assigneeId": "U1",
                "creatorId": "U1",
            }
            adapter.start_conversation.return_value = {"id": "conv-bf"}
            self.assertTrue(worker.dispatch_one(task))
            cloud.patch_task.reset_mock()
            cloud.create_final_approval.reset_mock()

            in_send = threading.Event()
            release_send = threading.Event()
            poll_finished_git = threading.Event()

            adapter.get_conversation.return_value = {"execution_status": "finished"}
            adapter.search_events.return_value = {"items": []}
            adapter.get_final_response.return_value = "first pass"

            def blocking_send(*_args, **_kwargs):
                in_send.set()
                release_send.wait(timeout=3)
                return {"id": "ev-fup"}

            def gated_git_changes(_repo):
                # Wait until send_followup is mid-flight inside blocking adapter.send_message
                self.assertTrue(in_send.wait(timeout=3))
                poll_finished_git.set()
                return []

            adapter.send_message.side_effect = blocking_send
            adapter.git_changes.side_effect = gated_git_changes

            t_fup = threading.Thread(target=worker.send_followup, args=("wt_barrier_fup", "Follow-up mid-poll"))
            t_fup.start()
            self.assertTrue(in_send.wait(timeout=3))
            # Case a1: poll_active runs while send_followup is mid-flight inside adapter.send_message
            adapter.git_changes.side_effect = None
            adapter.git_changes.return_value = []
            worker.poll_active()
            release_send.set()
            t_fup.join(timeout=3)

            self.assertIn("wt_barrier_fup", worker.active_task_ids())
            cloud.create_final_approval.assert_not_called()
            patched_states = [
                call.args[1].get("executionState")
                for call in cloud.patch_task.call_args_list
                if isinstance(call.args[1], dict)
            ]
            self.assertNotIn("awaiting_review", patched_states)

            # Case a2: poll_active captures snapshot FIRST, blocks in git_changes, and send_followup starts mid-poll
            cloud.patch_task.reset_mock()
            cloud.create_final_approval.reset_mock()
            in_send_2 = threading.Event()
            release_send_2 = threading.Event()
            in_git_2 = threading.Event()

            def blocking_send_2(*_args, **_kwargs):
                in_send_2.set()
                release_send_2.wait(timeout=3)
                return {"id": "ev-fup-2"}

            def gated_git_2(_repo):
                in_git_2.set()
                self.assertTrue(in_send_2.wait(timeout=3))
                poll_finished_git.set()
                return []

            adapter.send_message.side_effect = blocking_send_2
            adapter.git_changes.side_effect = gated_git_2

            t_poll = threading.Thread(target=worker.poll_active)
            t_poll.start()
            self.assertTrue(in_git_2.wait(timeout=3))
            t_fup_2 = threading.Thread(target=worker.send_followup, args=("wt_barrier_fup", "Follow-up after poll snapshot"))
            t_fup_2.start()
            t_poll.join(timeout=3)
            self.assertTrue(poll_finished_git.is_set())
            release_send_2.set()
            t_fup_2.join(timeout=3)

            self.assertIn("wt_barrier_fup", worker.active_task_ids())
            cloud.create_final_approval.assert_not_called()
            patched_states_2 = [
                call.args[1].get("executionState")
                for call in cloud.patch_task.call_args_list
                if isinstance(call.args[1], dict)
            ]
            self.assertNotIn("awaiting_review", patched_states_2)

        # (b) Threading barrier: poll_active sees finished while interrupt_task is mid-flight in adapter.interrupt
        with tempfile.TemporaryDirectory() as tmp:
            cfg = _make_cfg(tmp)
            cloud = MagicMock()
            adapter = MagicMock()
            worker = KernelWorker(cfg, cloud, adapter)

            task = {
                "id": "wt_barrier_int",
                "title": "Barrier Interrupt",
                "agentType": "openhands_coder",
                "repoPath": tmp,
                "status": "running",
                "executionState": "queued",
                "assigneeId": "U1",
                "creatorId": "U1",
            }
            adapter.start_conversation.return_value = {"id": "conv-bi"}
            self.assertTrue(worker.dispatch_one(task))
            cloud.patch_task.reset_mock()
            cloud.create_final_approval.reset_mock()

            in_interrupt = threading.Event()
            release_interrupt = threading.Event()

            adapter.get_conversation.return_value = {"execution_status": "finished"}
            adapter.search_events.return_value = {"items": []}
            adapter.get_final_response.return_value = "done"

            def blocking_interrupt(_conv_id):
                in_interrupt.set()
                release_interrupt.wait(timeout=3)
                return {}

            def gated_git_changes_int(_repo):
                self.assertTrue(in_interrupt.wait(timeout=3))
                return []

            adapter.interrupt.side_effect = blocking_interrupt
            adapter.git_changes.side_effect = gated_git_changes_int

            t_int = threading.Thread(target=worker.interrupt_task, args=("wt_barrier_int",))
            t_int.start()
            worker.poll_active()
            release_interrupt.set()
            t_int.join(timeout=3)

            self.assertNotIn("wt_barrier_int", worker.active_task_ids())
            cloud.create_final_approval.assert_not_called()
            patched_states = [
                call.args[1].get("executionState")
                for call in cloud.patch_task.call_args_list
                if isinstance(call.args[1], dict)
            ]
            self.assertNotIn("awaiting_review", patched_states)
            self.assertIn("needs_intervention", patched_states)

        # (c) Non-active send_followup reserves repo lock before network I/O and releases it on error
        with tempfile.TemporaryDirectory() as tmp:
            cfg = _make_cfg(tmp)
            cloud = MagicMock()
            adapter = MagicMock()
            worker = KernelWorker(cfg, cloud, adapter)

            cloud.get_me.return_value = {"id": "U1"}
            cloud.get_task.return_value = {
                "id": "wt_nonactive",
                "title": "Non-active followup",
                "agentType": "openhands_coder",
                "repoPath": tmp,
                "ohConversationId": "conv-na",
                "assigneeId": "U1",
                "creatorId": "U1",
            }
            competing_task = {
                "id": "wt_competing",
                "title": "Competing",
                "agentType": "openhands_coder",
                "repoPath": tmp,
                "status": "running",
                "executionState": "queued",
                "assigneeId": "U1",
                "creatorId": "U1",
            }

            in_get_conv = threading.Event()
            release_get_conv = threading.Event()
            dispatch_result = []

            def blocking_get_conv(_conv_id):
                in_get_conv.set()
                release_get_conv.wait(timeout=3)
                raise OpenHandsApiError("upstream 500", status=500)

            adapter.get_conversation.side_effect = blocking_get_conv

            def run_nonactive():
                try:
                    worker.send_followup("wt_nonactive", "Resume please")
                except OpenHandsApiError:
                    pass

            t_na = threading.Thread(target=run_nonactive)
            t_na.start()
            self.assertTrue(in_get_conv.wait(timeout=3))
            # While send_followup is mid-flight, competing dispatch on same repo MUST defer
            dispatch_result.append(worker.dispatch_one(competing_task))
            release_get_conv.set()
            t_na.join(timeout=3)

            self.assertEqual(dispatch_result, [False])
            # Once failed send_followup cleans up its reservation, competing dispatch succeeds
            adapter.start_conversation.return_value = {"id": "conv-comp"}
            self.assertTrue(worker.dispatch_one(competing_task))


if __name__ == "__main__":
    unittest.main(verbosity=2)

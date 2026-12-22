use serde::Serialize;
use std::fs::{self, File, OpenOptions};
use std::io::{Read, Seek, SeekFrom, Write};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::Manager;
use tauri_plugin_opener::OpenerExt;

struct BrowserAuthState(Arc<AtomicU64>);

#[cfg(target_os = "windows")]
mod win_job {
    use std::ffi::c_void;
    use std::os::windows::io::AsRawHandle;
    use std::process::Child;

    type Handle = *mut c_void;
    type Bool = i32;

    const JOB_OBJECT_EXTENDED_LIMIT_INFORMATION_CLASS: u32 = 9;
    const JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE: u32 = 0x0000_2000;

    #[repr(C)]
    #[derive(Default)]
    struct JobObjectBasicLimitInformation {
        per_process_user_time_limit: i64,
        per_job_user_time_limit: i64,
        limit_flags: u32,
        minimum_working_set_size: usize,
        maximum_working_set_size: usize,
        active_process_limit: u32,
        affinity: usize,
        priority_class: u32,
        scheduling_class: u32,
    }

    #[repr(C)]
    #[derive(Default)]
    struct IoCounters {
        read_operation_count: u64,
        write_operation_count: u64,
        other_operation_count: u64,
        read_transfer_count: u64,
        write_transfer_count: u64,
        other_transfer_count: u64,
    }

    #[repr(C)]
    #[derive(Default)]
    struct JobObjectExtendedLimitInformation {
        basic_limit_information: JobObjectBasicLimitInformation,
        io_info: IoCounters,
        process_memory_limit: usize,
        job_memory_limit: usize,
        peak_process_memory_used: usize,
        peak_job_memory_used: usize,
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn CreateJobObjectW(lp_job_attributes: *const c_void, lp_name: *const u16) -> Handle;
        fn SetInformationJobObject(
            h_job: Handle,
            job_object_information_class: u32,
            lp_job_object_information: *const c_void,
            cb_job_object_information_length: u32,
        ) -> Bool;
        fn AssignProcessToJobObject(h_job: Handle, h_process: Handle) -> Bool;
        fn CloseHandle(h_object: Handle) -> Bool;
    }

    pub struct JobHandle(isize);

    impl Drop for JobHandle {
        fn drop(&mut self) {
            if self.0 != 0 && self.0 != -1 {
                unsafe {
                    CloseHandle(self.0 as Handle);
                }
            }
        }
    }

    pub fn attach_kill_on_close(child: &Child) -> Option<JobHandle> {
        unsafe {
            let job = CreateJobObjectW(std::ptr::null(), std::ptr::null());
            if job.is_null() || (job as isize) == -1 {
                return None;
            }
            let mut info = JobObjectExtendedLimitInformation::default();
            info.basic_limit_information.limit_flags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            let ok_set = SetInformationJobObject(
                job,
                JOB_OBJECT_EXTENDED_LIMIT_INFORMATION_CLASS,
                &info as *const _ as *const c_void,
                std::mem::size_of::<JobObjectExtendedLimitInformation>() as u32,
            );
            if ok_set == 0 {
                CloseHandle(job);
                return None;
            }
            let ok_assign = AssignProcessToJobObject(job, child.as_raw_handle() as Handle);
            if ok_assign == 0 {
                CloseHandle(job);
                return None;
            }
            Some(JobHandle(job as isize))
        }
    }
}

struct KernelInner {
    child: Option<Child>,
    port: Option<u16>,
    token: String,
    kernel_dir: Option<PathBuf>,
    log_path: Option<PathBuf>,
    #[cfg(target_os = "windows")]
    job_handle: Option<win_job::JobHandle>,
}

impl KernelInner {
    fn shutdown_kernel(&mut self) {
        let port = self.port.take();
        if let Some(mut child) = self.child.take() {
            if child.try_wait().ok().flatten().is_none() {
                if let Some(p) = port {
                    send_kernel_shutdown(p, &self.token);
                    let deadline = Instant::now() + Duration::from_millis(900);
                    while Instant::now() < deadline {
                        if child.try_wait().ok().flatten().is_some() {
                            break;
                        }
                        std::thread::sleep(Duration::from_millis(50));
                    }
                }
                if child.try_wait().ok().flatten().is_none() {
                    stop_child_tree(&mut child);
                } else {
                    let _ = child.wait();
                }
            } else {
                let _ = child.wait();
            }
        }
        #[cfg(target_os = "windows")]
        {
            self.job_handle.take();
        }
    }
}

impl Drop for KernelInner {
    fn drop(&mut self) {
        self.shutdown_kernel();
    }
}

struct KernelProcessState(Mutex<KernelInner>);

#[derive(Serialize)]
struct BrowserAuthResult {
    code: String,
    state: String,
    redirect_uri: String,
}

#[derive(Serialize, Clone)]
struct KernelConnectionInfo {
    running: bool,
    url: Option<String>,
    token: String,
    error: Option<String>,
    log_path: Option<String>,
}

fn percent_encode(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for b in input.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(b as char);
            }
            _ => {
                out.push_str(&format!("%{:02X}", b));
            }
        }
    }
    out
}

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out: Vec<u8> = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Ok(hex) = std::str::from_utf8(&bytes[i + 1..i + 3]) {
                if let Ok(val) = u8::from_str_radix(hex, 16) {
                    out.push(val);
                    i += 3;
                    continue;
                }
            }
        } else if bytes[i] == b'+' {
            out.push(b' ');
            i += 1;
            continue;
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn parse_query_params(target: &str) -> (String, Vec<(String, String)>) {
    let (path, query) = match target.split_once('?') {
        Some((p, q)) => (p.to_string(), q),
        None => (target.to_string(), ""),
    };
    let mut params = Vec::new();
    for pair in query.split('&') {
        if pair.is_empty() {
            continue;
        }
        let (k, v) = match pair.split_once('=') {
            Some((k, v)) => (percent_decode(k), percent_decode(v)),
            None => (percent_decode(pair), String::new()),
        };
        params.push((k, v));
    }
    (path, params)
}

fn write_http_response(stream: &mut TcpStream, status: &str, content_type: &str, body: &str) {
    let response = format!(
        "HTTP/1.1 {}\r\nContent-Type: {}; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\nCache-Control: no-store\r\n\r\n{}",
        status,
        content_type,
        body.len(),
        body
    );
    let _ = stream.write_all(response.as_bytes());
    let _ = stream.flush();
}

fn build_result_html(ok: bool, title: &str, message: &str) -> String {
    let badge_bg = if ok { "#f0fdf4" } else { "#fef2f2" };
    let badge_fg = if ok { "#15803d" } else { "#b42318" };
    let badge_border = if ok { "#bbf7d0" } else { "#fecaca" };
    let symbol = if ok { "✓" } else { "!" };
    let auto_close = if ok {
        "<script>setTimeout(function(){window.close();},1200);</script>"
    } else {
        ""
    };
    format!(
        r#"<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{title}</title>
<style>
body{{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#f5f5f2;color:#141413;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;}}
.card{{max-width:400px;width:90%;background:#fff;border:1px solid #e5e5e1;border-radius:16px;padding:32px 28px;text-align:center;box-shadow:0 10px 30px rgba(20,20,19,.06);}}
.badge{{width:44px;height:44px;margin:0 auto 14px;border-radius:999px;background:{badge_bg};color:{badge_fg};border:1px solid {badge_border};display:flex;align-items:center;justify-content:center;font-size:20px;font-weight:700;}}
h1{{margin:0 0 8px;font-size:18px;font-weight:600;}}
p{{margin:0;font-size:13px;line-height:1.6;color:#52524e;}}
</style></head>
<body><div class="card"><div class="badge">{symbol}</div><h1>{title}</h1><p>{message}</p></div>{auto_close}</body></html>"#
    )
}

#[tauri::command]
fn cancel_browser_auth(auth_state: tauri::State<'_, BrowserAuthState>) {
    auth_state.0.fetch_add(1, Ordering::SeqCst);
}

#[cfg(target_os = "windows")]
const AUTOSTART_REG_KEY: &str = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run";
#[cfg(target_os = "windows")]
const AUTOSTART_REG_NAME: &str = "XinghanWEAVE";

#[tauri::command]
fn get_autostart_enabled() -> Result<bool, String> {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        let output = Command::new("reg")
            .args(["query", AUTOSTART_REG_KEY, "/v", AUTOSTART_REG_NAME])
            .creation_flags(0x08000000)
            .output()
            .map_err(|e| format!("查询开机自启状态失败: {}", e))?;
        return Ok(output.status.success());
    }
    #[cfg(not(target_os = "windows"))]
    {
        Ok(false)
    }
}

#[tauri::command]
fn set_autostart_enabled(enabled: bool) -> Result<bool, String> {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        if enabled {
            let exe = std::env::current_exe()
                .map_err(|e| format!("获取可执行文件路径失败: {}", e))?;
            let exe_val = format!("\"{}\"", exe.to_string_lossy());
            let status = Command::new("reg")
                .args([
                    "add",
                    AUTOSTART_REG_KEY,
                    "/v",
                    AUTOSTART_REG_NAME,
                    "/t",
                    "REG_SZ",
                    "/d",
                    &exe_val,
                    "/f",
                ])
                .creation_flags(0x08000000)
                .status()
                .map_err(|e| format!("设置开机自启失败: {}", e))?;
            if !status.success() {
                return Err("写入系统启动项失败".to_string());
            }
            return Ok(true);
        } else {
            let _ = Command::new("reg")
                .args([
                    "delete",
                    AUTOSTART_REG_KEY,
                    "/v",
                    AUTOSTART_REG_NAME,
                    "/f",
                ])
                .creation_flags(0x08000000)
                .status()
                .map_err(|e| format!("取消开机自启失败: {}", e))?;
            return Ok(false);
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = enabled;
        Err("当前操作系统暂不支持开机自启配置".to_string())
    }
}

fn find_free_port() -> Result<u16, String> {
    let listener = TcpListener::bind("127.0.0.1:0")
        .map_err(|e| format!("分配本地内核端口失败: {}", e))?;
    Ok(listener
        .local_addr()
        .map_err(|e| format!("读取本地内核端口失败: {}", e))?
        .port())
}

fn generate_simple_token() -> String {
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    let pid = std::process::id();
    format!("wk_{:x}_{:x}", now, pid)
}

fn kernel_log_path() -> PathBuf {
    let home = std::env::var_os("USERPROFILE")
        .or_else(|| std::env::var_os("HOME"))
        .map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir);
    home.join(".weave").join("kernel").join("weave-kernel.log")
}

fn open_kernel_log(log_path: &Path, port: u16) -> Result<(File, u64), String> {
    if let Some(parent) = log_path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("创建内核日志目录失败 ({}): {}", parent.display(), e))?;
    }
    if let Ok(meta) = fs::metadata(log_path) {
        if meta.len() > 2 * 1024 * 1024 {
            let _ = fs::write(log_path, b"");
        }
    }
    let mut file = OpenOptions::new()
        .create(true)
        .append(true)
        .open(log_path)
        .map_err(|e| format!("打开内核日志文件失败 ({}): {}", log_path.display(), e))?;
    let start_offset = file.metadata().map(|m| m.len()).unwrap_or(0);
    let _ = writeln!(file, "\n=== weave-kernel spawn (port={}) ===", port);
    let _ = file.flush();
    Ok((file, start_offset))
}

fn read_log_tail(log_path: &Path, start_offset: u64, max_chars: usize) -> String {
    let Ok(mut f) = File::open(log_path) else {
        return String::new();
    };
    let len = f.metadata().map(|m| m.len()).unwrap_or(0);
    let seek_to = if len > start_offset && len - start_offset <= 8192 {
        start_offset
    } else {
        len.saturating_sub(4096)
    };
    let _ = f.seek(SeekFrom::Start(seek_to));
    let mut buf = Vec::new();
    if f.read_to_end(&mut buf).is_err() {
        return String::new();
    }
    let raw = String::from_utf8_lossy(&buf);
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    let lines: Vec<&str> = trimmed
        .lines()
        .filter(|l| !l.trim().is_empty())
        .collect();
    let tail = if lines.len() > 15 {
        lines[lines.len() - 15..].join("\n")
    } else {
        lines.join("\n")
    };
    let char_count = tail.chars().count();
    if char_count > max_chars {
        tail.chars().skip(char_count - max_chars).collect()
    } else {
        tail
    }
}

fn locate_kernel_dir(
    app: Option<&tauri::AppHandle>,
    workspace_root: Option<&str>,
) -> Option<PathBuf> {
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Some(env_dir) = std::env::var_os("WEAVE_KERNEL_DIR") {
        let p = PathBuf::from(env_dir);
        if !p.as_os_str().is_empty() {
            candidates.push(p);
        }
    }
    if let Some(app_handle) = app {
        if let Ok(res_dir) = app_handle.path().resource_dir() {
            candidates.push(res_dir.join("weave-kernel"));
            candidates.push(res_dir.join("_up_").join("weave-kernel"));
            candidates.push(res_dir.join("_up_").join("_up_").join("weave-kernel"));
            candidates.push(res_dir.join("resources").join("weave-kernel"));
        }
    }
    if let Some(root) = workspace_root {
        let trimmed = root.trim();
        if !trimmed.is_empty() {
            let p = PathBuf::from(trimmed);
            candidates.push(p.join("WEAVE").join("weave-kernel"));
            candidates.push(p.join("weave-kernel"));
        }
    }
    if let Ok(exe) = std::env::current_exe() {
        let mut cur = exe.parent().map(PathBuf::from);
        for _ in 0..6 {
            if let Some(dir) = cur {
                candidates.push(dir.join("weave-kernel"));
                candidates.push(dir.join("WEAVE").join("weave-kernel"));
                candidates.push(dir.join("resources").join("weave-kernel"));
                candidates.push(dir.join("_up_").join("weave-kernel"));
                cur = dir.parent().map(PathBuf::from);
            } else {
                break;
            }
        }
    }
    candidates.push(PathBuf::from(
        r"D:\万寰\星瀚科技\集团自动agent系统\WEAVE\weave-kernel",
    ));
    candidates
        .into_iter()
        .find(|p| p.join("server.py").is_file())
}

fn is_valid_sdk_dir(p: &Path) -> bool {
    p.is_dir() && p.join("openhands-agent-server").is_dir()
}

fn locate_sdk_dir(
    app: Option<&tauri::AppHandle>,
    workspace_root: Option<&str>,
) -> Option<PathBuf> {
    let mut candidates: Vec<PathBuf> = Vec::new();
    for var_name in ["OH_AGENT_SERVER_LOCAL_PATH", "WEAVE_OH_SDK_PATH"] {
        if let Some(val) = std::env::var_os(var_name) {
            let p = PathBuf::from(val);
            if !p.as_os_str().is_empty() {
                candidates.push(p);
            }
        }
    }
    if let Some(app_handle) = app {
        if let Ok(res_dir) = app_handle.path().resource_dir() {
            candidates.push(res_dir.join("software-agent-sdk-main"));
            candidates.push(res_dir.join("_up_").join("software-agent-sdk-main"));
        }
    }
    if let Some(root) = workspace_root {
        let trimmed = root.trim();
        if !trimmed.is_empty() {
            let p = PathBuf::from(trimmed);
            candidates.push(p.join("software-agent-sdk-main"));
            candidates.push(p.join("WEAVE").join("software-agent-sdk-main"));
            if let Some(parent) = p.parent() {
                candidates.push(parent.join("software-agent-sdk-main"));
            }
        }
    }
    if let Ok(exe) = std::env::current_exe() {
        let mut cur = exe.parent().map(PathBuf::from);
        for _ in 0..6 {
            if let Some(dir) = cur {
                candidates.push(dir.join("software-agent-sdk-main"));
                cur = dir.parent().map(PathBuf::from);
            } else {
                break;
            }
        }
    }
    candidates.push(PathBuf::from(
        r"D:\万寰\星瀚科技\集团自动agent系统\software-agent-sdk-main",
    ));
    candidates.into_iter().find(|p| is_valid_sdk_dir(p))
}

fn send_kernel_shutdown(port: u16, token: &str) {
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    let Ok(mut stream) = TcpStream::connect_timeout(&addr, Duration::from_millis(350)) else {
        return;
    };
    let _ = stream.set_write_timeout(Some(Duration::from_millis(400)));
    let _ = stream.set_read_timeout(Some(Duration::from_millis(1100)));
    let req = format!(
        "POST /shutdown HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nX-Weave-Kernel-Token: {}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
        port, token
    );
    if stream.write_all(req.as_bytes()).is_ok() {
        let _ = stream.flush();
        let mut buf = [0u8; 512];
        let _ = stream.read(&mut buf);
    }
}

fn poll_kernel_health_once(port: u16) -> bool {
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    let Ok(mut stream) = TcpStream::connect_timeout(&addr, Duration::from_millis(250)) else {
        return false;
    };
    let _ = stream.set_write_timeout(Some(Duration::from_millis(300)));
    let _ = stream.set_read_timeout(Some(Duration::from_millis(400)));
    let req = format!(
        "GET /health HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nConnection: close\r\n\r\n",
        port
    );
    if stream.write_all(req.as_bytes()).is_err() {
        return false;
    }
    let _ = stream.flush();
    let mut raw = String::new();
    if stream.read_to_string(&mut raw).is_err() {
        return false;
    }
    let Some((head, body)) = raw.split_once("\r\n\r\n") else {
        return false;
    };
    let status_line = head.lines().next().unwrap_or("");
    if !status_line.contains(" 200 ") {
        return false;
    }
    if let Ok(json) = serde_json::from_str::<serde_json::Value>(body.trim()) {
        return json.get("success").and_then(|v| v.as_bool()) == Some(true)
            || json.get("status").and_then(|v| v.as_str()) == Some("ok");
    }
    false
}

fn stop_child_tree(child: &mut Child) {
    let pid = child.id();
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        let _ = Command::new("taskkill")
            .args(["/pid", &pid.to_string(), "/t", "/f"])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .creation_flags(0x08000000)
            .status();
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = child.kill();
    }
    let _ = child.wait();
}

struct PythonCandidate {
    exe: String,
    prefix_args: Vec<String>,
}

fn python_candidates() -> Vec<PythonCandidate> {
    let mut list = Vec::new();
    if let Ok(custom) = std::env::var("WEAVE_PYTHON") {
        let trimmed = custom.trim();
        if !trimmed.is_empty() {
            list.push(PythonCandidate {
                exe: trimmed.to_string(),
                prefix_args: Vec::new(),
            });
        }
    }
    list.push(PythonCandidate {
        exe: "python".to_string(),
        prefix_args: Vec::new(),
    });
    list.push(PythonCandidate {
        exe: "py".to_string(),
        prefix_args: vec!["-3".to_string()],
    });
    list.push(PythonCandidate {
        exe: "python3".to_string(),
        prefix_args: Vec::new(),
    });
    list
}

fn ensure_kernel_inner(
    app: Option<&tauri::AppHandle>,
    state: &KernelProcessState,
    workspace_root: Option<String>,
    force_restart: bool,
) -> KernelConnectionInfo {
    let mut inner = match state.0.lock() {
        Ok(g) => g,
        Err(_) => {
            return KernelConnectionInfo {
                running: false,
                url: None,
                token: String::new(),
                error: Some("内核状态锁异常".to_string()),
                log_path: Some(kernel_log_path().to_string_lossy().into_owned()),
            };
        }
    };

    if force_restart {
        inner.shutdown_kernel();
    }

    if let Some(child) = inner.child.as_mut() {
        if child.try_wait().ok().flatten().is_none() {
            if let Some(port) = inner.port {
                return KernelConnectionInfo {
                    running: true,
                    url: Some(format!("http://127.0.0.1:{}", port)),
                    token: inner.token.clone(),
                    error: None,
                    log_path: inner
                        .log_path
                        .as_ref()
                        .map(|p| p.to_string_lossy().into_owned()),
                };
            }
        } else {
            inner.shutdown_kernel();
        }
    }

    let log_path = kernel_log_path();
    let log_path_str = log_path.to_string_lossy().into_owned();

    let kernel_dir = match locate_kernel_dir(app, workspace_root.as_deref()) {
        Some(d) => d,
        None => {
            return KernelConnectionInfo {
                running: false,
                url: None,
                token: inner.token.clone(),
                error: Some(
                    "未找到 weave-kernel/server.py，请检查安装包资源或设置中的集团 Agent 根目录"
                        .to_string(),
                ),
                log_path: Some(log_path_str),
            };
        }
    };

    let sdk_dir = locate_sdk_dir(app, workspace_root.as_deref());
    let server_script = kernel_dir.join("server.py");
    let candidates = python_candidates();
    let mut last_err = String::new();

    for (idx, cand) in candidates.iter().enumerate() {
        let port = match find_free_port() {
            Ok(p) => p,
            Err(e) => {
                return KernelConnectionInfo {
                    running: false,
                    url: None,
                    token: inner.token.clone(),
                    error: Some(e),
                    log_path: Some(log_path_str),
                };
            }
        };

        let (log_file, start_offset) = match open_kernel_log(&log_path, port) {
            Ok(pair) => pair,
            Err(e) => {
                return KernelConnectionInfo {
                    running: false,
                    url: None,
                    token: inner.token.clone(),
                    error: Some(e),
                    log_path: Some(log_path_str),
                };
            }
        };
        let Ok(stderr_file) = log_file.try_clone() else {
            return KernelConnectionInfo {
                running: false,
                url: None,
                token: inner.token.clone(),
                error: Some("复制内核日志文件句柄失败".to_string()),
                log_path: Some(log_path_str),
            };
        };

        let mut cmd = Command::new(&cand.exe);
        for arg in &cand.prefix_args {
            cmd.arg(arg);
        }
        cmd.arg(&server_script)
            .current_dir(&kernel_dir)
            .env("PYTHONUTF8", "1")
            .env("PYTHONIOENCODING", "utf-8")
            .env("WEAVE_KERNEL_PORT", port.to_string())
            .env("WEAVE_KERNEL_CONTROL_TOKEN", &inner.token)
            .stdin(Stdio::null())
            .stdout(Stdio::from(log_file))
            .stderr(Stdio::from(stderr_file));

        if let Some(ref sdk) = sdk_dir {
            cmd.env("OH_AGENT_SERVER_LOCAL_PATH", sdk);
        }

        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
        }

        let mut child = match cmd.spawn() {
            Ok(c) => c,
            Err(e) => {
                if e.kind() == std::io::ErrorKind::NotFound {
                    last_err = format!("未找到 Python 命令 `{}`", cand.exe);
                    continue;
                }
                last_err = format!("启动 `{}` 失败: {}", cand.exe, e);
                continue;
            }
        };

        #[cfg(target_os = "windows")]
        let job_handle = win_job::attach_kill_on_close(&child);

        let deadline = Instant::now() + Duration::from_secs(10);
        let mut healthy = false;
        let mut exited_status: Option<std::process::ExitStatus> = None;

        while Instant::now() < deadline {
            if let Ok(Some(st)) = child.try_wait() {
                exited_status = Some(st);
                break;
            }
            if poll_kernel_health_once(port) {
                healthy = true;
                break;
            }
            std::thread::sleep(Duration::from_millis(80));
        }

        if healthy {
            inner.child = Some(child);
            inner.port = Some(port);
            inner.kernel_dir = Some(kernel_dir);
            inner.log_path = Some(log_path);
            #[cfg(target_os = "windows")]
            {
                inner.job_handle = job_handle;
            }
            return KernelConnectionInfo {
                running: true,
                url: Some(format!("http://127.0.0.1:{}", port)),
                token: inner.token.clone(),
                error: None,
                log_path: Some(log_path_str),
            };
        }

        // Cleanup failed attempt
        if exited_status.is_none() {
            send_kernel_shutdown(port, &inner.token);
            stop_child_tree(&mut child);
        } else {
            let _ = child.wait();
        }
        #[cfg(target_os = "windows")]
        drop(job_handle);

        let log_tail = read_log_tail(&log_path, start_offset, 1200);

        // Windows Store `python.exe` stub exits immediately with code 9009 or 49 and empty log
        let is_store_stub = exited_status
            .and_then(|s| s.code())
            .map(|c| c == 9009 || c == 49)
            .unwrap_or(false)
            && cand.exe == "python"
            && idx + 1 < candidates.len();
        if is_store_stub {
            last_err = "检测到 Windows 应用商店 Python 占位符，尝试下一个 Python 环境".to_string();
            continue;
        }

        last_err = if let Some(st) = exited_status {
            if log_tail.is_empty() {
                format!(
                    "本地 weave-kernel 启动后提前退出 ({}, Python={})",
                    st, cand.exe
                )
            } else {
                format!(
                    "本地 weave-kernel 启动失败 ({}, Python={}):\n{}",
                    st, cand.exe, log_tail
                )
            }
        } else if log_tail.is_empty() {
            format!(
                "本地 weave-kernel 健康检查超时 (10s, port={}, log={})",
                port, log_path_str
            )
        } else {
            format!(
                "本地 weave-kernel 健康检查超时 (10s, port={}):\n{}",
                port, log_tail
            )
        };
        break;
    }

    KernelConnectionInfo {
        running: false,
        url: None,
        token: inner.token.clone(),
        error: Some(if last_err.is_empty() {
            "无法启动本地 weave-kernel（请确认 Python 3.10+ 已安装或配置 WEAVE_PYTHON）"
                .to_string()
        } else {
            last_err
        }),
        log_path: Some(log_path_str),
    }
}

#[tauri::command]
fn ensure_kernel_started(
    app: tauri::AppHandle,
    state: tauri::State<'_, KernelProcessState>,
    workspace_root: Option<String>,
) -> KernelConnectionInfo {
    ensure_kernel_inner(Some(&app), &state, workspace_root, false)
}

#[tauri::command]
fn restart_kernel(
    app: tauri::AppHandle,
    state: tauri::State<'_, KernelProcessState>,
    workspace_root: Option<String>,
) -> KernelConnectionInfo {
    ensure_kernel_inner(Some(&app), &state, workspace_root, true)
}

#[tauri::command]
fn stop_kernel(state: tauri::State<'_, KernelProcessState>) {
    if let Ok(mut inner) = state.0.lock() {
        inner.shutdown_kernel();
    }
}

#[tauri::command]
async fn start_browser_auth(
    app: tauri::AppHandle,
    auth_state: tauri::State<'_, BrowserAuthState>,
    auth_page_url: String,
    state: String,
) -> Result<BrowserAuthResult, String> {
    let counter = Arc::clone(&auth_state.0);
    let my_gen = counter.fetch_add(1, Ordering::SeqCst) + 1;

    let listener = TcpListener::bind("127.0.0.1:0")
        .map_err(|e| format!("无法启动本地授权回调服务: {}", e))?;
    let port = listener
        .local_addr()
        .map_err(|e| format!("读取本地回调端口失败: {}", e))?
        .port();
    listener
        .set_nonblocking(true)
        .map_err(|e| format!("配置本地回调服务失败: {}", e))?;

    let redirect_uri = format!("http://127.0.0.1:{}/callback", port);
    let sep = if auth_page_url.contains('?') { '&' } else { '?' };
    let open_url = format!(
        "{}{}redirect_uri={}&state={}",
        auth_page_url,
        sep,
        percent_encode(&redirect_uri),
        percent_encode(&state)
    );

    app.opener()
        .open_url(open_url, None::<&str>)
        .map_err(|e| format!("无法打开系统浏览器: {}", e))?;

    let expected_state = state;
    tauri::async_runtime::spawn_blocking(move || {
        let deadline = Instant::now() + Duration::from_secs(300);

        while Instant::now() < deadline {
            if counter.load(Ordering::SeqCst) != my_gen {
                return Err("已取消浏览器授权登录".to_string());
            }

            match listener.accept() {
                Ok((mut stream, _)) => {
                    let _ = stream.set_read_timeout(Some(Duration::from_secs(3)));
                    let mut buf = [0u8; 4096];
                    let n = match stream.read(&mut buf) {
                        Ok(n) if n > 0 => n,
                        _ => continue,
                    };
                    let req = String::from_utf8_lossy(&buf[..n]);
                    let first_line = req.lines().next().unwrap_or("");
                    let mut parts = first_line.split_whitespace();
                    let method = parts.next().unwrap_or("");
                    let target = parts.next().unwrap_or("");

                    if method != "GET" {
                        write_http_response(&mut stream, "204 No Content", "text/plain", "");
                        continue;
                    }

                    let (path, params) = parse_query_params(target);
                    if path != "/callback" {
                        write_http_response(&mut stream, "404 Not Found", "text/plain", "Not Found");
                        continue;
                    }

                    let code = params
                        .iter()
                        .find(|(k, _)| k == "code")
                        .map(|(_, v)| v.clone())
                        .unwrap_or_default();
                    let recv_state = params
                        .iter()
                        .find(|(k, _)| k == "state")
                        .map(|(_, v)| v.clone())
                        .unwrap_or_default();

                    if recv_state != expected_state {
                        let html = build_result_html(
                            false,
                            "授权校验未通过",
                            "安全校验参数不匹配，请回到星瀚 agent 系统重新点击「登录账号」。",
                        );
                        write_http_response(&mut stream, "400 Bad Request", "text/html", &html);
                        return Err("授权安全校验参数 state 不匹配".to_string());
                    }

                    if code.is_empty() {
                        let html = build_result_html(
                            false,
                            "未获取到授权码",
                            "请回到星瀚 agent 系统重新发起浏览器登录。",
                        );
                        write_http_response(&mut stream, "400 Bad Request", "text/html", &html);
                        return Err("回调中缺少授权码 code".to_string());
                    }

                    let html = build_result_html(
                        true,
                        "授权成功",
                        "已将登录状态同步至星瀚 agent 系统，你可以关闭此标签页并返回桌面端。",
                    );
                    write_http_response(&mut stream, "200 OK", "text/html", &html);

                    return Ok(BrowserAuthResult {
                        code,
                        state: recv_state,
                        redirect_uri,
                    });
                }
                Err(ref e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                    std::thread::sleep(Duration::from_millis(80));
                }
                Err(e) => {
                    return Err(format!("本地授权回调监听异常: {}", e));
                }
            }
        }

        Err("等待浏览器授权超时（5 分钟），请重试".to_string())
    })
    .await
    .map_err(|e| format!("授权任务异常中断: {}", e))?
}

fn shutdown_managed_kernel(app_handle: &tauri::AppHandle) {
    if let Some(state) = app_handle.try_state::<KernelProcessState>() {
        if let Ok(mut inner) = state.0.lock() {
            inner.shutdown_kernel();
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .manage(BrowserAuthState(Arc::new(AtomicU64::new(0))))
        .manage(KernelProcessState(Mutex::new(KernelInner {
            child: None,
            port: None,
            token: generate_simple_token(),
            kernel_dir: None,
            log_path: None,
            #[cfg(target_os = "windows")]
            job_handle: None,
        })))
        .plugin(tauri_plugin_opener::init())
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { .. } = event {
                shutdown_managed_kernel(window.app_handle());
            }
        })
        .invoke_handler(tauri::generate_handler![
            start_browser_auth,
            cancel_browser_auth,
            get_autostart_enabled,
            set_autostart_enabled,
            ensure_kernel_started,
            restart_kernel,
            stop_kernel
        ])
        .build(tauri::generate_context!())
        .expect("error while building WEAVE desktop application");

    app.run(|app_handle, event| {
        if let tauri::RunEvent::Exit = event {
            shutdown_managed_kernel(app_handle);
        }
    });
}

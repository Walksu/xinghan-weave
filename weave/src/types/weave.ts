export type ActiveView = "task_detail" | "inbox" | "all" | "dept" | "settings";

export type TaskStatus = "running" | "needs_approval" | "completed";
export type PhaseStatus = "done" | "active" | "pending";
export type ApprovalStatus = "pending" | "approved" | "rejected";
export type ArtifactType = "prd_bom" | "code_patch";
export type TaskVisibility = "private" | "dept" | "cross_dept";
export type AgentType = "openhands_coder" | "manual";

export interface Member {
  id: string;
  name: string;
  shortName: string;
  role: string;
  deptId: string;
  avatarBg: string;
  avatarText: string;
}

export interface Department {
  id: string;
  name: string;
  label?: string;
  icon: string;
  engine?: string;
  tag?: string;
  description?: string;
  isCoding?: boolean;
  sortOrder?: number;
  updatedAtIso?: string | null;
}

export interface DepartmentPluginInput {
  id: string;
  name: string;
  label?: string;
  icon: string;
  engine?: string;
  tag?: string;
  description?: string;
  isCoding?: boolean;
  sortOrder?: number;
}

export interface TraceEntry {
  tool: string;
  detail: string;
  ms: string;
}

export interface TaskPhase {
  key: string;
  label: string;
  status: PhaseStatus;
  dept: string;
  actorName?: string | null;
  summary: string;
  time: string;
  duration: string;
  tokens: string;
  artifactType: ArtifactType;
  traces: TraceEntry[];
  createdAt?: string | null;
}

export interface DiffLine {
  type: "ctx" | "add" | "del";
  text: string;
}

export interface DiffFile {
  name: string;
  stats: string;
  lines: DiffLine[];
}

export interface CodeArtifact {
  artifactId: string;
  testStatus: string;
  summary: string;
  files: DiffFile[];
}

export interface PrdSection {
  title: string;
  body: string;
}

export interface BomRow {
  item: string;
  spec: string;
  metric: string;
  ok: boolean;
}

export interface PrdArtifact {
  artifactId: string;
  docTitle: string;
  verifiedBadge: string;
  sections: PrdSection[];
  bomRows: BomRow[];
}

export interface WeaveTask {
  id: string;
  title: string;
  deptId: string;
  deptLabel: string;
  agentType?: AgentType;
  engineLabel: string;
  status: TaskStatus;
  visibility: TaskVisibility;
  gatePolicy?: "strict" | "final_only";
  description?: string;
  creatorId: string;
  assigneeId: string;
  collaboratorIds: string[];
  updatedAt: string;
  updatedAtIso?: string | null;
  createdAtIso?: string | null;
  diffStats: string;
  repoPath?: string | null;
  ohConversationId?: string | null;
  executionState?: string | null;
  branch: string | null;
  ohSessionUrl: string | null;
  phases: TaskPhase[];
  codeArtifact: CodeArtifact | null;
  prdArtifact: PrdArtifact | null;
}

export interface ApprovalItem {
  id: string;
  taskId: string;
  title: string;
  deptLabel: string;
  requester: string;
  approverId: string;
  time: string;
  createdAtIso?: string | null;
  summary: string;
  evidence: string[];
  status: ApprovalStatus;
  gateType?: "intake" | "final";
  decisionNote?: string | null;
  decidedAtIso?: string | null;
}

export type WeaveMessageRole =
  | "user"
  | "assistant"
  | "tool"
  | "system"
  | "approval"
  | "diff";

export interface WeaveMessage {
  id: string;
  seqId: number;
  taskId: string;
  role: WeaveMessageRole;
  senderId?: string | null;
  senderName: string;
  content: string;
  metadata: Record<string, unknown>;
  sourceEventId?: string | null;
  createdAtIso?: string | null;
  time: string;
}

export interface WeaveMessagesResponse {
  items: WeaveMessage[];
  lastId: number | null;
  hasMore: boolean;
}

export interface PostWeaveMessageInput {
  role?: WeaveMessageRole;
  content: string;
  senderName?: string;
  metadata?: Record<string, unknown>;
  sourceEventId?: string;
}

export interface AgentAttachmentInput {
  name: string;
  type: string;
  size: number;
  isImage: boolean;
  uploadAsFile?: boolean;
  dataUrl?: string; // data:image/...;base64,... (max 2.8 MB encoded)
  textSnippet?: string; // UTF-8 text preview for text/code files (max 16,000 chars)
}

export interface AgentComposerMeta {
  attachments?: AgentAttachmentInput[];
}

export interface CreateTaskInput {
  title: string;
  deptId: string;
  agentType: AgentType;
  gatePolicy: "strict" | "final_only";
  visibility: TaskVisibility;
  assigneeId: string;
  approverId?: string;
  repoPath?: string;
  description: string;
}

export type SettingsTab = "general" | "models" | "openhands" | "plugins";
export type ThemeMode = "light" | "dark" | "system";

export interface WeaveSettings {
  // General
  theme: ThemeMode;
  autoStart: boolean;
  userName: string;
  userRole: string;
  workspaceRoot: string;
  desktopNotifications: boolean;
  language: "zh-CN" | "en-US";
  // Wanhuan / Xinghan Backend (XUANSHU)
  wanhuanApiBaseUrl: string;
  // Model Gateway & Decision Layer
  defaultModelRoute: "auto" | "deepseek" | "claude";
  llmModel: string;
  llmBaseUrl: string;
  llmApiKey: string;
  aixdecisionEnabled: boolean;
  aixdecisionUrl: string;
  // OpenHands Adapter
  openhandsAutoPort: boolean;
  openhandsBaseUrl: string;
  openhandsLocalSdkPath: string;
  repoConcurrencyLock: boolean;
}

export interface WanhuanMemberDto {
  id: string;
  user_pk: number;
  email: string;
  name: string;
  short_name: string;
  employee_no: string | null;
  department: string;
  position_title: string;
  avatar_url: string | null;
  is_verified: boolean;
  can_manage_departments?: boolean;
}

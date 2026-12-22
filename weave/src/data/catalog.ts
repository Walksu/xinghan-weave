import type { Department } from "../types/weave";

/**
 * Static department plugin metadata (no mock users, tasks, or approvals).
 */
export const DEFAULT_DEPARTMENTS: Department[] = [
  { id: "cross_domain", name: "跨部门协同", icon: "git-merge", engine: "Orchestrator", tag: "流水线" },
  { id: "product_writing", name: "产品与规格", icon: "file-text", engine: "Native SDK", tag: "轻量" },
  { id: "code_general", name: "研发编码", icon: "code-2", engine: "OpenHands", tag: "OH" },
  { id: "robotics_and_glasses", name: "机器人与眼镜", icon: "cpu", engine: "OpenHands", tag: "OH" },
  { id: "ai_frontier", name: "AI 前沿算法", icon: "sparkles", engine: "Hybrid", tag: "混合" },
];

export const OPTIONAL_PLUGINS: Array<Department & { description: string }> = [
  {
    id: "content_ops",
    name: "自媒体与内容",
    icon: "pen-tool",
    engine: "Native SDK",
    tag: "轻量",
    description: "轻量引擎 · 挂载选题池 MCP、排版校验与合规门禁",
  },
  {
    id: "customer_service",
    name: "售后与知识库",
    icon: "headphones",
    engine: "Native SDK",
    tag: "轻量",
    description: "轻量引擎 · 对接集团知识库_客服系统、工单聚类转 Issue",
  },
];

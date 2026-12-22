import type { Department } from "../types/weave";

/**
 * Static department presets (pure organizational metadata; no mock users, tasks, or approvals).
 */
export const DEFAULT_DEPARTMENTS: Department[] = [
  {
    id: "cross_domain",
    name: "跨部门协同",
    icon: "git-merge",
    description: "跨团队协同项目与综合需求流转",
  },
  {
    id: "product_writing",
    name: "产品与规格",
    icon: "file-text",
    description: "PRD、规格书与方案文档协作",
  },
  {
    id: "code_general",
    name: "研发编码",
    icon: "code-2",
    description: "通用软件研发与工程实现团队",
  },
  {
    id: "robotics_and_glasses",
    name: "机器人与眼镜",
    icon: "cpu",
    description: "智能硬件、嵌入式与端侧协同研发",
  },
  {
    id: "ai_frontier",
    name: "AI 前沿算法",
    icon: "sparkles",
    description: "模型研发、算法实验与技术探索",
  },
];

export const OPTIONAL_PLUGINS: Array<Department & { description: string }> = [
  {
    id: "content_ops",
    name: "自媒体与内容",
    icon: "pen-tool",
    description: "新媒体内容策划、选题协作与合规发布审核",
  },
  {
    id: "customer_service",
    name: "售后与知识库",
    icon: "headphones",
    description: "对接集团知识库、客服工单流转与问题跟踪",
  },
];

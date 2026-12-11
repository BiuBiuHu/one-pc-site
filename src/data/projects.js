import { hydrateProjectStars } from "../lib/github-stars";
import { OPC_SKILLS_SITE } from "./product-hubs";

// 开源项目数据 —— 改成你的真实项目
// stars 是构建期拉不到 GitHub 时的占位；有 repo 的项目会在构建时写入真实 stargazers_count
const projectList = [
  {
    name: "Mako",
    tagline: "终端里的 AI 编码助手",
    description:
      "读代码、改文件、跑测试，也能恢复上次会话。当前发行版支持 Apple 芯片 Mac，无需安装 Rust。",
    language: "Rust",
    languageColor: "#dea584",
    repo: "https://github.com/BiuBiuHu/mako",
    homepage: "https://biubiuhu.github.io/mako/",
    tags: ["Rust", "终端", "编程 Agent"],
    status: "active",
    featured: true
  },
  {
    name: "LuckyCat · 招财猫",
    tagline: "用多 Agent 做 A 股与 ETF 持仓复盘",
    description: "用 LangGraph 汇总持仓研究信号。默认使用模拟台账，不自动实盘下单。",
    language: "Python",
    languageColor: "#3572A5",
    repo: "https://github.com/BiuBiuHu/LuckyCat",
    homepage: "https://luckycat.peak-lake.com/",
    tags: ["LangGraph", "持仓复盘", "模拟台账"],
    status: "active",
    featured: true
  },
  {
    name: "Anpai.Life",
    tagline: "AI 驱动的跨端任务管理",
    description:
      "任务 + 日历 + AI 规划的效率应用，PC 与客户端同步，支持自然语言建任务和智能排期。",
    language: "TypeScript",
    languageColor: "#3178c6",
    repo: "",
    homepage: "https://www.anpai.life/",
    webApp: "https://web.anpai.life/",
    tags: ["效率", "跨端", "AI"],
    status: "active",
    featured: true
  },
  {
    name: "Smart Tab Pilot",
    tagline: "按任务管理标签页的 Chrome 扩展",
    description:
      "精确 URL 去重（跨窗口跳转）+ 任务导航图归组。侧边栏操作；模型顺序为设备端 Nano → 自定义 OpenAI 兼容接口 → 本地启发式。",
    language: "JavaScript",
    languageColor: "#f1e05a",
    repo: "https://github.com/BiuBiuHu/smart-tab-pilot",
    homepage: "https://biubiuhu.github.io/smart-tab-pilot/",
    store: "https://chromewebstore.google.com/detail/smart-tab-pilot/acnhnhllaloccmnmdjcgmkmpbkpdegfd",
    tags: ["Chrome", "效率", "AI"],
    status: "active",
    featured: false
  },
  {
    name: "OpenBot",
    tagline: "用 SSH 把你的 Linux 服务器交给 Agent",
    description:
      "自托管 Alpha：Agent 在你自己的 Linux 服务器上执行命令、读写文件、操作 Chromium，并可从可视桌面观察或接管。自带模型 Key；当前面向单用户、可信环境。",
    language: "TypeScript",
    languageColor: "#3178c6",
    stars: 0,
    repo: "https://github.com/BiuBiuHu/OpenBot",
    homepage: "",
    tags: ["Agent", "SSH", "自托管"],
    status: "wip",
    featured: true
  },
  {
    name: "OPC Skills",
    tagline: "面向编程 Agent 的 OPC 交付 Skill 包",
    description:
      "BiuBiuHu（github.com/BiuBiuHu/opc-skills）维护的 Skill 包，给 Codex、Cursor、Claude 以及能加载它的其他编程 Agent 用，面向 OPC / C 端产品与 B 端工作台一起交付，与 ReScienceLab 的 opc.dev 不是同一项目。把需求澄清、产品设计、B 端运营页、架构治理、研发、测试、联调、发布门禁串成一套可复用工作流，让 Agent 在复杂业务里持续做正确判断。",
    language: "Shell",
    languageColor: "#89e051",
    stars: 12,
    repo: "https://github.com/BiuBiuHu/opc-skills",
    homepage: OPC_SKILLS_SITE,
    tags: ["Skill", "研发流水线", "Agent"],
    status: "active",
    featured: true
  },
  {
    name: "AI Gateway",
    tagline: "统一的多模型中转网关",
    description:
      "把多家大模型统一接入，集中处理密钥、限流、日志和成本治理，让业务侧只关心调用。",
    language: "TypeScript",
    languageColor: "#3178c6",
    repo: "",
    homepage: "https://apistation.cn/",
    tags: ["AI", "Gateway", "LLM"],
    status: "active",
    featured: true
  },
  {
    name: "Blog Writing",
    tagline: "从真实工程实践写成中英博客",
    description:
      "用代码、经历和发布记录核对事实，整理中英稿件、解释图和发布验收。",
    language: "Shell",
    languageColor: "#89e051",
    repo: "https://github.com/BiuBiuHu/blog-writing",
    homepage: "",
    tags: ["Skill", "写作", "双语"],
    status: "active",
    featured: false
  }
];

export const projects = await hydrateProjectStars(projectList);

export function getFeaturedProjects(limit = 3) {
  return projects.filter((p) => p.featured).slice(0, limit);
}

export function statusLabel(status) {
  return status === "wip" ? "开发中" : "维护中";
}

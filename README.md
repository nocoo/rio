<h1 align="center">Rio</h1>
<p align="center">面向本地 Hermes Agent 的轻量化网页语音交互界面，基于 GPT-Live 与 Cloudflare Workers / Access / Tunnel。</p>
<p align="center"><a href="https://rio.hexly.ai">站点</a> · <a href="docs/README.en.md">English</a></p>

## 这是什么

Rio 将 GPT-Live 语音交互层与本地 Hermes 的推理及工具执行层分离，每个本地 Gateway Profile 作为可独立选择的 Agent 接入。

当前仓库主分支包含架构调研、分层 POC 方案与基础 Cloudflare Worker / Vite 骨架（已提供 `GET /api/live` 健康检查），并按先文本往返、再语音链路的顺序推进。

## 功能

- **架构与安全边界设计**：明确浏览器端 Cloudflare Access、独立 Gateway Service Auth 与 Hermes API 凭据隔离、Origin 校验与幂等边界。
- **分层 POC 规划**：先验证已部署 Worker 到本地默认 Hermes Gateway 的真实文本往返，再接入实时语音与工具调用。
- **基础 Worker 与健康检查**：集成 Hono + React + Cloudflare Vite 插件骨架与 `GET /api/live` 端点。

## 开发

在仓库根目录执行（Bun 1.4+）：

```sh
bun install --frozen-lockfile
bun run dev             # 启动本地 cf dev 开发服务器（127.0.0.1:7054）
bun run build           # 构建 Build Output v1 产物（.cloudflare/output）
bun run deploy:check    # 构建并执行 cf deploy --prebuilt --dry-run
```

## 测试

```sh
bun run typecheck       # TypeScript 类型检查
bun run lint            # Biome 严格检查（0 warnings）
bun run test            # Vitest 单元测试
bun run test:coverage   # Vitest 单元测试与覆盖率
```

## 技术栈

| 技术 | 用途 |
| --- | --- |
| Hono / Cloudflare Workers | Worker 路由、`/api/live` 健康检查与静态资源托管 |
| React 19 / Vite 8 / `@cloudflare/vite-plugin` | 网页交互界面与构建链路 |
| Vitest / Biome / TypeScript | 单元测试、代码规范与类型检查 |

## 文档

- [可行性调研与架构](docs/architecture.md) — GPT-Live、Hermes 与 Cloudflare 的协议、职责与安全边界
- [分层 POC 与接入说明](docs/poc-plan.md) — 默认 Gateway、命名 Tunnel、真实工具验证与回滚方案
- [网页与移动端体验](docs/experience.md) — 语音主界面、沉浸式设置与交互动效方向
- [AGENTS.md](AGENTS.md) — 工程边界、质量契约与发布约定
- [Retrospective.md](Retrospective.md) — 事故与复盘记录

## 许可证

本仓库当前未包含 `LICENSE` 文件。

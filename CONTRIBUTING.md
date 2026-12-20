# 贡献指南

感谢你愿意改进「蜗牛追逐（Snail Chase Runner）」。提交 issue 或拉取请求前，请阅读本指南、[README](README.md) 和[行为准则](CODE_OF_CONDUCT.md)。

## 报告问题与提交建议

- 缺陷与功能建议请使用仓库的 Issue 模板；提交前先搜索现有 issue，避免重复。
- 报告玩法或界面问题时，请说明游戏版本、浏览器与操作系统、最小复现步骤、期望结果和实际结果；涉及构建或测试时再补充 Node.js 与 pnpm 版本。
- 请删除凭据、Cookie、token、本机绝对路径、个人资料或其他敏感信息。需要附截图或日志时请先脱敏，只保留复现所需的最小内容。
- 安全漏洞不要公开提交 issue，请按[安全策略](SECURITY.md)私下报告。

## 开发环境

- 桌面浏览器，用于游玩与人工检查。
- Node.js 24 与 pnpm 11.28.5，与 GitHub Actions CI 保持一致；仓库提交了 `pnpm-lock.yaml`，首次安装请运行 `pnpm install --frozen-lockfile`。
- 项目是纯前端 Vite + TypeScript + Vitest 游戏，没有后端服务，运行时不需要账号、网络或外部素材。

## 本地命令

在仓库根目录运行：

```sh
pnpm install --frozen-lockfile
pnpm dev          # Vite 开发服务器
pnpm test         # Vitest 全量测试
pnpm test:watch   # Vitest watch 模式
pnpm typecheck    # tsc --noEmit
pnpm build        # typecheck + Vite 生产构建到 dist/
pnpm preview      # 预览生产构建（需先 build）
```

`dist/`、`node_modules/`、覆盖率与缓存均属于本地生成物，不要提交。

## 改动约定

- 规则核心在 `src/game/session.ts`，可调初值集中在 `src/gameData.ts`；渲染、音频和浏览器宿主只读取公开快照、排空事件并调用公开动作，不补写规则。
- `GameSession` 的公开构造、输入方法、固定步 `step()`、只读快照与事件是自动化测试的唯一 seam。测试运行在 Node 环境，不加载 DOM、不启动 Web Audio、不依赖真实时钟或像素。
- 修改玩法规则时，在 `tests/` 增加或更新经公开 seam 的用例，并同步 `docs/tuning.md`、`GLOSSARY.md`、相关 ADR 和 `README.md` 中受影响的数字或说明。
- 修改浏览器宿主、Canvas 渲染、Web Audio、`localStorage` 或开始/结算交互时，按 README「测试与验证」中的人工检查项在桌面浏览器实际验证，并在 PR 中如实写明已验证和未验证的项。
- 不要通过跳过、删除或弱化现有测试断言来绕过失败。

## 提交拉取请求

1. 保持改动聚焦，说明修改原因、行为变化、验证命令及实际结果。
2. 按[拉取请求模板](.github/pull_request_template.md)填写，确认 diff 不含凭据、个人数据、本机路径、生成物或无关格式改动。
3. 提交前可运行 `git diff --check` 检查空白错误。

本仓库采用 MIT 许可证；提交贡献即表示你同意按同一许可证发布你有权贡献的内容。

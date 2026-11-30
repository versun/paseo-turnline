# Turnline

Turnline 在 Paseo 工作区中新增 **Turns** 面板（位于工作区标签栏、资源管理器，以及 Command Center 中的 "Open turn inspector"），将 agent 活动组织为实时时间线上可展开的回合（turn）卡片。

## 展示内容

- **回合卡片**：将每个 prompt、思考块（thinking）、工具调用和回复归为一张卡片，展示状态、耗时、token 总量、缓存命中率、上下文占用和成本。
- **步骤详情**：展开任意回合可查看每个步骤的 token 与缓存指标，再展开单个步骤可查看完整的推理过程、diff、带退出码的 shell 命令、文件内容和错误信息。
- **Prompt 上下文**：在回合内展开 **Prompt context**，可按需查看当前生效的模型、system prompt 各分段、工具列表以及完整的上下文消息。
- **实时过滤与搜索**：运行中的回合带有脉冲指示器实时流式更新；支持按 agent 或状态（running、failed）过滤，跨 prompt、工具和文件搜索，每个标签页可切换最新优先或最早优先排序，并可按需加载更早的历史记录。

## 环境要求

- Paseo 0.15.4 或更高版本。
- 检查 Devin CLI 或 Antigravity 会话时，daemon 的 `PATH` 中需要有 `sqlite3`。

## Provider 支持与数据访问

所有 provider 的回合结构都来自 Paseo 的标准化时间线（canonical timeline）。对于下表中的 provider，Turnline 的 daemon 子进程还会直接读取 daemon 主机上的本地会话文件，以展示 prompt 上下文和每个步骤的用量。Turnline 本身不发起任何外部网络请求；prompt 和工具结果仍会在 agent 正常运行期间发送给各 agent 配置的 provider。

| Provider | Prompt 回放 | 工具 | 每步用量 | 本地存储位置 |
| --- | --- | --- | --- | --- |
| **Claude Code** | 历史完整 | 已声明或实际观测 | 支持 | `~/.claude/projects/`（或 `CLAUDE_CONFIG_DIR`） |
| **Codex** | 历史完整 | 实际观测 | 支持 | `~/.codex/sessions/` 和 `archived_sessions/`（或 `CODEX_HOME`） |
| **pi** | 历史完整 | 已声明 | 支持 | `~/.pi/agent/sessions/` |
| **Devin CLI** | 历史完整 | 无 | 支持 | `~/.local/share/devin/cli/sessions.db`（或 `XDG_DATA_HOME`） |
| **Antigravity** | 仅最近一次请求 | 实际观测 | 支持 | `~/.gemini/antigravity-cli/conversations/<id>.db` |

其他 provider 仅回退到 Paseo 的标准化时间线，不提供 prompt 上下文和每步用量明细。

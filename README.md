# OpenViking Local Tools

面向 Windows 的 OpenViking 本地工具。一个用户可以从多个受信任客户端访问同一套项目记忆，通过 MCP、JSON 或命令行查询正式决定、找回交接、定位技术资料，并在本机复盘经过验证的工作结果。

**源码快照 · 2026-12-25**　使用 Node.js 24.22.3 验证。归档保留网关、自动采集适配器、维护工具、本地技能和测试。服务器数据、客户端凭据及实际部署状态由使用者自行保管。

## 先运行测试

在仓库根目录执行以下命令。基础测试只使用 Node.js 内置模块，无需登录 OpenViking。

```powershell
node archive-test.mjs
```

[离线测试入口](archive-test.mjs) 在临时目录中生成虚构的记忆、索引、配置和资源字节，运行 98 项测试，结束后清理临时目录。示例图片字节只用于校验长度和散列。直接在仓库根目录运行 `node --test` 会缺少有意排除的配置和资料文件。

Windows 上已有兼容的 DeepSeek Harness（DSH）及 OpenViking 插件时，可追加 9 项过滤与回滚测试。此模式会读取当前用户的本机插件与过滤配置。安装和回滚测试在隔离目录进行。

```powershell
node archive-test.mjs --with-dsh
```

## 代码导航

| 能力 | 入口与行为 |
|---|---|
| 项目记忆 | [gateway.mjs](gateway.mjs)、[policy.mjs](policy.mjs)、[store.mjs](store.mjs) 解析项目、仓库、环境、版本，按生效时间处理替换、失效、冲突和归档。预算不足时保留补查提示。 |
| 客户端接入 | [server.mjs](server.mjs) 提供标准输入输出 MCP、JSON 和提示钩子。[ov.mjs](ov.mjs) 用于命令行操作。[SKILL.md](SKILL.md) 说明 Agent 如何核实证据和交接。 |
| DSH 自动采集 | [adapter-v2.mjs](adapter-v2.mjs)、[filters.mjs](filters.mjs) 和 [adapter-check.mjs](adapter-check.mjs) 覆盖用户、助手、工具消息，支持整轮跳过与下轮恢复。 |
| 技术资料 | [resources.mjs](resources.mjs)、[ascend.mjs](ascend.mjs) 按库、版本、目录和文件清单筛选，提供语义搜索、字面查找、分行读取和图片校验。 |
| 历史治理 | [audit.mjs](audit.mjs)、[governance-plan.mjs](governance-plan.mjs)、[legacy-governance.mjs](legacy-governance.mjs) 区分重复、历史状态、跨项目和多版本候选。 |
| 复盘与技能 | [dream.mjs](dream.mjs)、[candidates.mjs](candidates.mjs)、[metrics.mjs](metrics.mjs) 生成本机报告，分组有效经验，检查证据与审批状态，导出待人工启用的技能。 |
| 部署与还原 | [gateway-install.mjs](gateway-install.mjs)、[local-update.mjs](local-update.mjs) 检查版本与文件散列，保护独立编辑，支持备份及回退。 |

## 连接自己的环境

1. 使用受信任的服务和现有用户身份。客户端从用户目录下的 `.openviking/ovcli.conf` 读取 `url` 和 `api_key`。凭据只在本机配置，优先使用 HTTPS。
2. 将 [bindings.example.json](bindings.example.json) 复制为本机的 `bindings.json`，按实际目录修改。将核对过的本地历史治理清单放入 `governed.json`。缺少清单时网关会停止加载。全新空库可以使用 `{"rows":{}}`，已有历史的实例请先审核，避免跳过旧库筛选。
3. 在确认可访问服务后，运行 `node ov.mjs status`。将 [MCP 示例](mcp-config.example.json) 中的路径改成实际绝对路径，并合并到客户端配置。自动召回还需要客户端在提示事件中调用 `memory_before` 或 `server.mjs hook`。
4. 仅在具备对应资料和授权时生成本机清单。DrivingSDK 使用 [resource-index.mjs](resource-index.mjs)，昇腾文档和算子检索副本使用 [ascend-index.mjs](ascend-index.mjs)。这些工具对应特定快照和目录布局，使用前请核对版本、路径、数量和来源。原件、图片、检索副本及清单都不随仓库提供。
5. 按需配置下表中的本机参数。归档中已将项目别名、工作区路径及治理样本替换为通用示例。迁移时核对 `audit.mjs`、`store.mjs` 及绑定表中的示例项目名。

| 本机参数 | 用途 |
|---|---|
| `OV_WORKSPACE` | 资料工作区父目录，用于自动识别当前资料项目。 |
| `OV_REFERENCE_SKILL_SHA256` | 本机人工核对后的服务器归档技能摘要。未配置或内容变化时，`reference_skill` 拒绝读取。 |
| `OV_CHECK_KEY` | `host-check.mjs` 使用的已确认决定键。 |
| `OV_TEST_LOG_DIR` | 每日复盘读取的本地测试快照目录。 |
| `OV_METRICS_OFF=1` | 在当前进程关闭真实调用统计。 |
| `OV_RESOURCES_OFF=1` | 暂停自动资料查询，仍可主动检索。 |

### 写入和归档

先查看 [本地技能说明](SKILL.md)。命令行和 MCP 均需使用同一份记录完成预检和提交。以下示例中的 `$record` 是已核实的 JSON 字符串，提交行默认注释。

```powershell
$preview = $record | node ov.mjs plan | ConvertFrom-Json
$preview
# 仅在授权、操作与版本核对无误后执行
# $record | node ov.mjs commit $preview.id $preview.op
```

预检编号会随同键历史、提交者或操作变化而失效。提交后回读，并核对 `verified`、`conflicts`、`concurrent`。本机写入互斥无法覆盖其他机器同时发起的写入。回执不明确时先检查当前记录。

### 使用边界

- DSH 的自动采集依赖宿主设置。正常模式可能发送用户文本、助手回复和工具结果。常见格式脱敏不能识别全部机密。明确说“本轮不要归档”可跳过当前轮次，“不要查记忆”可跳过本轮召回。持续限制请使用宿主的只读或关闭模式。
- 复盘默认仅处理网关项目自身的结构化记录。可用 `dream.mjs --list` 和 `--inspect` 核查候选。审核和导出需要独立决定，草稿不会自动安装。
- 部署脚本针对已有 Windows 环境与特定插件版本。脚本中的旧版本散列用于检测源码漂移。新机器请先检查安装路径、依赖和原有备份，避免直接运行迁移命令。历史治理另需本地 `inventory.json`、`review.json` 和 `governance-settings.json`，后者包含经人工复核的 `groups`、`oneOff` 与 `cases`。
- [资源验收](resource-check.mjs)、[昇腾验收](ascend-check.mjs) 和 [宿主验收](host-check.mjs) 面向实际安装，会连接所配置的服务。离线测试不会启动这些检查。

## 仓库边界

[文件白名单](.gitignore) 默认忽略新增文件。请保持真实绑定、服务配置、审计记录、经验、服务器技能正文、技术文档、图片、向量索引、报告、会话、备份和运行时文件仅在本机保存。增加源码时需显式更新白名单并检查提交差异。

# 快速开始 / Quick Start

## 1. 安装 / Installation

要求 DSH `>=0.2.1-rc.5 <0.3.0`，并已在 DSH 中配置可用模型。八个专业子智能体直接复用宿主的模型、凭据与权限，无需单独配置。

```sh
dsh plugin --profile <profile> add github:tangger2000/BioMatCrew#v1.0.0
```

也可以在 DSH 网页的「插件 → 添加插件」中填写 `github:tangger2000/BioMatCrew#v1.0.0`，或填写 Release 页面提供的 `dsh-osteochondral-repair-1.0.0.tgz` 地址。安装完成后重启 DSH 并刷新网页。

## 2. 开始一次研究 / Starting a Session

新建会话，在模式中选择 **「骨软骨修复材料研究」**，在研究项目所在的工作区中提问，例如：

> 我们在比较两种骨软骨修复支架。请先读取当前目录的项目说明，确认材料组成和研究目标，再评价候选材料，给出范围明确的阶段结论和证据路径。

主研究助手会根据任务需要直接回答、调用 `research_decision_audit` 做参数权衡与对照核查、按需检索公开文献，或委派对应专业子智能体。模式列表中以「骨软骨专家 · …」开头的预设由主助手自动调用，日常使用无需手动选择。

## 3. 查看与控制专业任务 / Monitoring Subagents

子智能体启动后，右侧「任务管理」面板会展示主任务与子任务的树状图、流程图及后台任务。点击子任务节点即可查看独立上下文中的完整推理与工具调用记录。

需要针对某一专业环节继续追问时，直接向主助手说明即可，主助手会通过 DSH 原生的 `send_message` 续聊或通过 `interrupt_agent` 中断。

## 4. 研究资料与输出 / Workspace & Deliverables

- 原始实验资料按只读处理，分析产物与修订版本另存于新的任务目录中。
- 交付结果明确区分研究方案、对已有结果的核查以及本轮实际执行的计算或统计分析。
- 技能附带脚本面向常见结构化分析与质控，完整 DFT、原始图像分割或组学上游流水线需按需接入外部工具。

## 5. 卸载 / Uninstalling

```sh
dsh plugin --profile <profile> remove dsh-osteochondral-repair
```

卸载不会删除用户工作区与历史会话记录。

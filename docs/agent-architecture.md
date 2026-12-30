# BioMatCrew 系统架构

本系统（npm 包名 `dsh-osteochondral-repair`）基于 DeepSeek Harness（DSH）构建，面向骨与骨软骨修复材料研究提供多智能体协作能力。主研究协调助手负责任务规划、定量决策核查与跨尺度证据综合，八个专业子智能体在独立上下文中完成对应领域的分析任务，信息检索与通用科研方法以共享 Skill 形式按需加载。

## 1 系统组成

系统沿用 DSH 原生插件与预设机制，复用宿主的工作区、会话管理、模型接入、权限控制与子智能体生命周期管理，通过 `cordis.patch.yml` 声明主研究预设、八个专业子智能体预设以及确定性决策核查工具 `research_decision_audit`。

```mermaid
flowchart TB
    R[科研人员] <--> M[主研究助手
规划、委派、定量核查与综合]
    M <--> A[research_decision_audit
Pareto / 目标窗口 / 对照与覆盖核查]
    subgraph S[八个专业子智能体 独立上下文]
        P2[P2 材料与活性载荷筛选]
        P3[P3 材料计算与界面分析]
        P4[P4 配方、打印与支架制备]
        P5[P5 材料与脂质体表征]
        P6[P6 细胞与体外功能]
        T[P7-T 转录组]
        B[P7-M 代谢组]
        P8[P8 体内实验与组织评价]
    end
    M <--> P2
    M <--> P3
    M <--> P4
    M <--> P5
    M <--> P6
    M <--> T
    M <--> B
    M <--> P8
    P2 <--> A
    P4 <--> A
    K[共享知识与分析 Skill
information-retrieval / paper-lookup
evidence-ledger / evidence-audit / statistics] -. 按需加载 .-> M
    K -. 按需加载 .-> S
    M <--> W[当前工作区
原始资料只读 / 产物另存]
    H[DSH 基础能力
会话、模型、文件、权限与子代理机制] --> M
    H --> S
```

## 2 主研究助手职责

主研究助手持续理解研究目标与已知条件，判断任务应当直接回复、补充文献核查、调用 `research_decision_audit` 还是委派专业子智能体。委派时传递简短自足的问题说明、已知条件、数据路径与期望输出，子智能体在独立上下文中完成细粒度读图或脚本计算后将结构化结果交回主助手综合。

在确定关键配方或工艺条件前，主助手委派 `formulation_analysis` 并结合 `research_decision_audit`（`parameter_selection` 模式）完成多目标权衡。在跨阶段推进候选实验分组前，主助手委派 `materials_screening` 并结合 `research_decision_audit`（`stage_progression` 模式）核查空白、基体、单因素及梯度对照完整性。最终交付前通过 `evidence_coverage` 模式核对已获取实验数据与结论汇总的一致性。

## 3 八个专业子智能体

| 标签 | 目录 | 委派工具 | 核心职责 |
|---|---|---|---|
| P2 材料与活性载荷筛选 | `screening` | `materials_screening` | 基体、无机相、活性载荷与递送策略选择及跨阶段对照核查 |
| P3 材料计算与界面分析 | `interface` | `interface_analysis` | 计算模型、有限元、分子对接/动力学与 DFT 界面电子结构分析 |
| P4 配方、打印与支架制备 | `formulation` | `formulation_analysis` | 配方比例与工艺窗口权衡、载体制备、成形与后处理方案 |
| P5 材料与脂质体表征 | `characterization` | `characterization_analysis` | 形貌、物相、谱学、流变、力学、降解、载药与释放表征分析 |
| P6 细胞与体外功能 | `image_quant` | `image_quant_analysis` | 细胞相容性、增殖、分化、迁移、抗菌/ROS 及细胞显微定量 |
| P7-T 转录组 | `transcriptomics` | `transcriptomics_analysis` | 转录组矩阵质控、差异表达与分子机制通路分析 |
| P7-M 代谢组 | `metabolomics` | `metabolomics_analysis` | 代谢物特征质控、小分子活性成分谱与代谢通路解析 |
| P8 体内实验与组织评价 | `invivo` | `invivo_analysis` | 动物模型设计、影像学、组织学染色、局部免疫微环境与安全性评价 |

## 4 确定性工具与共享技能

- `src/kit/decision-audit.mjs` 注册 `research_decision_audit` 工具，提供纯数学驱动的 `parameter_selection`（含 `target_range` 工程目标区间、`plateau_profile` 梯度平台拐点与多权重敏感性排序）、`stage_progression`（对照完整性与独立编号防误删提醒）和 `evidence_coverage`（已获数据集与结论覆盖核对）三种模式。
- `skills/shared/` 提供多轮研究共享证据台账（`evidence-ledger` / `scripts/ledger.py`）、独立实验单位统计（`statistics` / `scripts/unitstats.py`）、结论表逐条复核（`evidence-audit` / `scripts/claimcheck.py`）和图件复现检查（`figure-bundle`）。
- `skills/knowledge/` 提供共享信息检索方法（`information-retrieval`）及原样保留的第三方学术检索参考（`paper-lookup`）。

## 5 网页可视化与追踪

插件自动安装固定版本的 `dsh-better-sidebar`（`0.28.2`），在网页端展示主任务与专业子任务的树状图、流程图、后台作业状态及各子会话独立轨迹。缺失该侧边栏服务时自动回退至插件自带的客户端兼容面板（`lib/client.js`）。

## 6 相关文档

- [角色与能力边界](capability-map.md)
- [专业助手目录说明](../specialists/README.md)
- [主智能体预设配置](../presets/bone-repair/agent.cordis.yml)

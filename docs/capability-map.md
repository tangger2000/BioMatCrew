# BioMatCrew 角色分工与能力边界

本文件描述 BioMatCrew（`dsh-osteochondral-repair`）当前源码中的角色职责、内置工具与已知边界。系统架构见 [agent-architecture.md](agent-architecture.md)。

## 八个专业子智能体与内置脚本边界

| 模块 / 目录 | 委派工具 | 研究职责 | 内置工具与已知边界 |
|---|---|---|---|
| P2 材料与活性载荷筛选 / `screening` | `materials_screening` | 材料体系、无机相、活性载荷筛选与跨阶段对照完整性核查 | 挂载 `research_decision_audit` 与共享信息检索，不内置高通量材料数据库预测引擎 |
| P3 材料计算与界面分析 / `interface` | `interface_analysis` | 计算模型、参考态、可比性、有限元/对接及 DFT 电子结构分析 | 内置 VASP 能量解析脚本 `dft_interface.py`，不含完整 DFT 作业提交或 DOS/ELF 原始后处理流水线 |
| P4 配方、打印与支架制备 / `formulation` | `formulation_analysis` | 配方比例、工艺窗口权衡、载体制备、成形与后处理及异常排查 | 挂载 `research_decision_audit` 与通用脚本能力，无湿实验设备或打印机硬件控制接口 |
| P5 材料与脂质体表征 / `characterization` | `characterization_analysis` | 材料与载体形貌、物相、谱学、流变、力学、稳定性、载药与释放评价 | 内置 `formulation.py` 支持溶胀、质量、释放、流变与压缩测量表计算，不含全套 HPLC/DLS/谱图原始文件解析 |
| P6 细胞与体外功能 / `image_quant` | `image_quant_analysis` | 细胞相容性、增殖、分化、迁移、抗菌/ROS 及细胞显微定量 | 内置 `image_quant.py` 汇总活死、EdU、吸光度与阳性面积表并保留独立培养层级，不含通用原始图像分割流水线 |
| P7-T 转录组 / `transcriptomics` | `transcriptomics_analysis` | 转录组实验设计、矩阵质控、差异与通路证据解释 | 内置 `counts_qc.py` 做计数矩阵质控与零过滤，不含上游测序比对与定量流水线 |
| P7-M 代谢组 / `metabolomics` | `metabolomics_analysis` | 代谢物特征质控、小分子成分谱与通路分析 | 内置 `feature_qc.py` 做特征检出率与缺失质控，不含原始质谱峰提取与注释流水线 |
| P8 体内实验与组织评价 / `invivo` | `invivo_analysis` | 动物实验方案、影像学、组织学染色、局部免疫微环境与生物安全性评价 | 内置 `invivo.py` 做指标表与 IHC 汇总，不含原始 CT/MRI 三维重建或自动评分模型 |

## 确定性工具与共享能力

| 能力 | 作用域 | 核心职责 |
|---|---|---|
| `research_decision_audit` | 主助手、`formulation`、`screening` | 多目标 Pareto 与工程目标窗口权衡（`parameter_selection`）、阶段对照核查（`stage_progression`）、数据与结论覆盖复核（`evidence_coverage`） |
| `information-retrieval` | 主助手与八个专业助手 | 文献检索策略、来源核查、证据提取与跨研究方法比较 |
| `paper-lookup` | 主助手与八个专业助手 | 第三方学术数据库 API 参考与辅助脚本（MIT 许可） |
| `research-files` | 主助手 | 项目背景资料定位、只读核查与任务版本记录 |
| `evidence-ledger` | 主助手与八个专业助手 | 多轮证据台账管理（`scripts/ledger.py`），按研究层面追踪证据缺口并滚动更新结论表 |
| `evidence-audit` | 主助手与八个专业助手 | 数值来源、单位量纲、分母、独立单位核对与结论表拆分复核（`scripts/claimcheck.py`） |
| `statistics` | 主助手与八个专业助手 | 独立实验单位汇总与参数/非参数多重比较检验（`scripts/unitstats.py`、`scripts/stats.py`） |
| `figure-bundle` | 主助手与八个专业助手 | 核对图件与底层输入、代码、统计及复现产物的一致性 |

## 已确认的内置脚本限制

- `dft_interface.py` 在解析复杂 VASP 输出时需对照原始输出核对能量标签与电子步位置，不可跳过人工或原文件核查。
- 细胞与在体汇总脚本在多表批处理中如遇单表格式异常可能保留其余表结果并以状态码 0 退出，调用后须逐表检查输出状态。

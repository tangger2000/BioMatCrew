# 八个专业助手与共享信息检索

`specialists/` 包含八个专业助手目录。每个含 `specialist.yml` 的专业目录由 DSH 资源机制自动发现，注册对应委派工具并加载角色提示词与领域技能。下表沿用研究流程中的 P2–P8 标签，其中转录组与代谢组分别标为 P7-T 和 P7-M，各自在独立上下文中运行。信息检索作为共享技能供主助手与八个专业助手按需加载。

| 标签 | 目录 | 委派工具 | 负责的研究工作 |
|---|---|---|---|
| P2 材料与活性载荷筛选 | `screening` | `materials_screening` | 评价基体、无机相、活性载荷与递送策略，核查跨阶段对照完整性并交接候选清单 |
| P3 材料计算与界面分析 | `interface` | `interface_analysis` | 核查计算模型、有限元、分子对接/动力学与电子结构证据 |
| P4 配方、打印与支架制备 | `formulation` | `formulation_analysis` | 多指标配方与工艺参数权衡、载体制备、成形与后处理方案及异常排查 |
| P5 材料与脂质体表征 | `characterization` | `characterization_analysis` | 材料、支架及载荷递送体系的形貌、谱学、流变、力学、降解与释放数据分析 |
| P6 细胞与体外功能 | `image_quant` | `image_quant_analysis` | 细胞相容性、增殖、分化、迁移、抗菌/ROS 及细胞显微图像定量分析 |
| P7-T 转录组与公共数据库 | `transcriptomics` | `transcriptomics_analysis` | 转录组实验设计、矩阵质控、差异与通路机制解释及公共数据集复用 |
| P7-M 代谢组与公共数据库 | `metabolomics` | `metabolomics_analysis` | 代谢物特征质控、小分子活性成分谱与代谢通路分析 |
| P8 体内实验与组织评价 | `invivo` | `invivo_analysis` | 动物模型方案、影像学、组织学染色、免疫微环境与生物安全性评价 |

## 边界与交接

主助手负责理解研究问题、委派任务、定量决策核查与跨尺度综合。需要外部文献支持时，当前负责的助手按需加载共享 `information-retrieval` 开展检索与核查。`formulation` 与 `screening` 两个专科同时挂载 `research_decision_audit` 工具，协助主助手完成关键参数定值与阶段推进对照评审。

P5 处理材料与载体图像，P6 处理细胞与体外功能图像，P8 处理动物影像与组织学图像，按研究对象划分职责。P7-T 与 P7-M 保留独立样本设计，主助手在明确映射规则下综合通路证据。跨专业需求交回主助手协调，子助手不递归委派。

## 文件结构与实际能力

每个专业目录下的 `persona.md` 定义专业职责与判断边界，`guidance.md` 是注入主助手的委派路由契约，`skills/` 组织领域研究方法与工具边界。

八个专业助手各自发现本领域技能、`skills/shared`（含 `evidence-ledger`、`evidence-audit`、`statistics`、`figure-bundle`）与 `skills/knowledge`（`information-retrieval` 与第三方 `paper-lookup`）。主助手发现 `skills/main`、`skills/shared` 与 `skills/knowledge`。完整能力与工具边界见 [docs/capability-map.md](../docs/capability-map.md)。

---
name: evidence-ledger
description: Use when a research task gathers evidence over several rounds (experiments, datasets, literature) under limited budget or time, to track which questions and evidence layers are covered, record a conclusion for every comparison as data arrive, and keep a deliverable conclusion table current.
---

# 证据台账

多轮获取证据时，最常见的损失不是分析错，而是：某一整层证据从未获取（资源先在少数层次用尽），拿到的数据只写了主要发现而略去其余比较，以及到截止时间还没有交付。台账把这三件事变成随时可查的状态。

脚本：`python3 scripts/ledger.py --dir analysis/ledger <命令>`（`--help` 查看全部参数）。状态保存在 `analysis/ledger/ledger.json`，可随时导出。

## 用法

1. **开始**：`init`（默认层次：材料与理化、力学、降解与释放、安全性与相容性、体外功能、体内修复、机制；可用 `--layers` 按课题改写）。为每个研究问题运行 `question Q1 "…" --layers …`。
2. **花费资源前**：`gaps` 查看还没有任何数据的层次与问题。先给每个空层安排最省、最能决定判断的一项，再加深关键环节；用 `plan` 记下打算获取的内容及估计成本，合计后再花费。
3. **每份数据到手**：读取原始数据，`data D3 --layer … --source 路径 --design "分组、n、独立单位" --comparisons "B vs A; C vs A; C vs B"`，把实验设计允许的比较全部列出（各组对对照、逐一加减组分、剂量、时间点）。
4. **立刻下结论**：对每个比较 `conclude D3 --comparison "C vs A" --statement "…" --result up|down|none|mixed|unclear --strength 充分|部分|不足|不成立 --numbers "均值±SD、n、p" --caveat "…"`。“无差异”也是结论；数据质量问题写进 caveat，不代替结论。
5. **交付保护**：开始时就运行 `deliver --csv <任务要求的结论表路径> --columns "要求的列名=台账字段,…"`（以及 `--md` 供报告引用），之后每次登记或修订结论，交付文件都会自动重写；任何时刻中断，结论表都是最新的。报告正文每完成一轮分析就更新对应段落，不把整篇报告留到最后一次写。
6. **阶段推进与定稿前**：每次阶段推进前及最终定稿前均查看 `status` 与 `gaps`，确认当前阶段的关键证据层、前置筛选数据与核心对照均已覆盖；确实无法获取的项写进报告的“未获得的证据”。

## 注意

- 台账记录的是本轮实际拿到并读过的数据；计划、文献结论和推测不登记为 data。
- 比较的说法要具体到组别；同一组数据支持多个比较时逐条写，不合并成一句总评。
- 读表格时先用共享 statistics 的 `unitstats.py profile` 确认独立单位，再用 `unitstats.py compare` 计算；数值写进 `--numbers`。

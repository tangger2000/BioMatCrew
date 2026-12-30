---
name: figure-bundle
description: Use when a researcher needs a traceable figure, workflow demonstration or reproducibility package from an actual research-assistance task.
---

# 展示与复现证据包

当任务需要研究图表、流程展示或复现材料时使用；普通问答、单值核查或纯方案讨论不强制制作。展示角色架构可以用明确的设计示意，但不能将其当作实际能力验证。实际案例中的判断、流程和展示内容须能追溯到真实任务、操作与产物。

在实际任务目录保存 figure-bundle.json，例如：

```json
{
  "task": "本次任务回答的研究问题",
  "session": {"parent": "实际可取得的主会话标识", "child": "实际可取得的子会话标识"},
  "inputs": [{"path": "实际输入路径", "sha256": "实际计算的哈希"}],
  "operations": [{"method": "实际执行的方法或工具", "parameters": {}, "status": "executed"}],
  "scripts": [{"path": "实际使用的脚本", "version": "实际版本", "sha256": "实际哈希"}],
  "outputs": [{"path": "实际产物路径", "what": "支持哪个展示内容"}],
  "audit": "实际核查记录路径",
  "toolchain": {},
  "notDone": ["与本次展示容易混淆、但实际没有执行的工作"]
}
```

这个模板只是结构示例，不能直接把占位文字作为完成成果。会话标识、版本或参数无法取得时明确写 null 和原因，不编造；未使用脚本时 scripts 为空，保留真实工具与手工步骤。记录输入和实际脚本哈希、读取来源、版本及处理参数；网络资料记录标识、访问时间与保存的响应或全文。先核对文件存在、可读取及内容与展示对应。

区分计划、复用既有结果、实际再分析和新的计算执行；notDone 保留与本次结论有关的边界，不机械罗列所有未做实验。单项核查只列相关输入、操作与产物，不补空图表。图中数值、流程和结果来自实际记录；假设、示意和图上估计明确标注，不冒充实测或独立验证。

数据或方法更新后另存证据包，关联前版与修正依据，不覆盖原始资料。图件证据包证明过程可追溯，不能单独证明方法适用或科学结论正确。

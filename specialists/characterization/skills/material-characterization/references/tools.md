# 表征数据脚本：输入、运行与检查

该工具迁移自配方域，scripts/formulation.py 与 formulation.json 保留原接口名称以保持兼容，现由P5负责。文件名称不表示制备流程已执行。这里只描述已实现工具，不是所有材料通用的实验规程。执行前先按 [方法定义](formulas.md) 确认指标适用性。

## 已实现的数值方法

详见 [方法定义与适用条件](formulas.md)。表为内部分析输入，可由已知语义的原始导出整理得到；不要求研究者自行生成。

| 表 | 必需列 | 输出与前提 |
|---|---|---|
| swelling.csv | sample_id, group, wet_mass_g, dry_mass_g | 干重为基准的溶胀百分比；质量定义和测量条件已确认 |
| retention.csv | sample_id, group, week, w0_g, wt_g | 初始质量为基准的保留百分比；保留非整数时间，质量口径一致 |
| release.csv | sample_id, group, hour, medium_volume_ml, sampled_volume_ml, concentration_ug_ml | 确认取样/补液协议后计算累计量；payload_ug 明确时才算释放百分比 |
| rheology.csv | sample_id, group, time_s, viscosity_pa_s | 末段时间窗口均值；未检验稳定性时不称稳态，也不单凭此判断可打印性 |
| photorheology.csv | sample_id, group, time_s, g_prime_pa, g_double_prime_pa | 首次观测 G′>G″ 的记录时间与末段均值；不自动命名凝胶点或平台 |
| compression.csv | sample_id, group, strain_percent, stress_kpa | 声明应变窗口的拟合模量与记录峰值；输入为选定的单调加载分支 |
| separation.csv | sample_id, group, displacement_mm, force_n | 选定单调分离分支的峰值力与力–位移积分功；不自动认定为归一化界面韧性 |

材料身份、浓度数值与浓度定义、批次、温度、频率、几何及制备条件保留在项目资料或表中附加列。sample_id 标识本表的一条样品测量序列；跨组同名不会合并，但是否配对、是否独立仍需核查。重复序列、条件或时间点应先明确区分；单点表中同组同号同时间的重复行作为技术读数汇总，禁止混入独立样品或不同实验条件。

## 调用与运行目录

```bash
python3 scripts/formulation.py --set <分析输入目录> --out <本次成果目录> --tables swelling,compression --strain-window <已确认的下限,上限> --strict
```

--tables 只选择本任务涉及的表；省略时分析目录内已有的受支持表。--strain-window 无默认值；压缩分析前需明确依据。黏度 --viscosity-window-s 默认 30 秒，记录为描述性窗口。

释放另需 --release-protocol，支持 equal-volume-replacement（每次取样并等体积补液）、no-replacement（取样不补液）或 full-exchange（每次收集全部介质后换新）。体积列均指取样前的实际介质体积。协议未知时不算累计量；其他协议先选用并记录适用方法。

字段映射使用 --mapping <JSON>。例如研究者明确说明 eta_mpa_s 是 mPa·s 黏度，可在 rheology 项下记录 `"viscosity_pa_s": {"column":"eta_mpa_s","scale":0.001,"source_unit":"mPa.s","target_unit":"Pa.s"}`；身份字段用 `{"column":"sample"}`。每个对应都须有来源依据。脚本按声明转换并保存映射与原文件哈希，不自动猜测列名或单位；复杂整理用独立派生表与记录。

成果目录可已包含 summary.md，但不能包含既有 metrics.csv、formulation.json 或 audit.md；重算与修订使用新目录，避免覆盖。显式的组成、批次、温度等条件冲突会拒绝合并；其他条件仍须由研究者与助手核查。

输出 metrics.csv 保留 group/sample_id/metric/value/unit，formulation.json 记录参数、原输入哈希、映射、行号与表状态；记录样品数不等于已确认独立 n。失败表不贡献部分结果，缺少必要输入与未选表分开记录。脚本不负责候选的自动综合评分，也不生成统计显著性。


上面的相对脚本命令须从本 skill 根目录（同时含 SKILL.md 和 scripts/）运行；从其他目录运行时使用已确认的绝对脚本路径。输入和输出使用本次工作区中的已确认路径，不把示例占位符直接当作参数。

执行后检查 formulation.json 的每表状态与 audit.md。--strict 对所请求表缺失或失败返回非零；未启用 strict 时退出码为零也可能存在失败表。失败表不贡献部分结果，但有效表可以保留；交付中说明实际完成范围。代码对部分显式条件冲突作检查，不替代对所有物理条件、测量质量和实验设计的核查。

释放量是基于已声明协议的量衡算；脚本不检验载荷化学完整性或生物活性，不拟合释放机制。黏度窗口均值、G′/G″首次满足记录、曲线窗口斜率与积分是限定定义的指标，不能仅由输出名称推断稳态、凝胶点、弹性区或界面韧性。

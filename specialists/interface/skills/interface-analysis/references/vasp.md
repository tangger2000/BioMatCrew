# 当前VASP解析接口与限制

调用dft_interface.py或转述其结果前读取本文件。它解析已有输出，不执行DFT或完整电子结构分析。

## 输入与执行

内部cases.json包含system、可选全局area_angstrom2及cases列表，每项有唯一id、kind、path；interface项的components明确引用slab/adsorbate等组分id。核查身份、重复id、化学计量、参考与路径，不能从文件名猜关联。全局面积仅适用于所有界面共享该已确认面积的输入；各项面积不同要分开或使用匹配方法。

```json
{"system":"candidate-A/mineral-B","area_angstrom2":null,"cases":[
  {"id":"slab","kind":"slab","path":"/data/calcs/slab"},
  {"id":"fragment","kind":"adsorbate","path":"/data/calcs/fragment"},
  {"id":"contact","kind":"interface","path":"/data/calcs/contact","components":["slab","fragment"]}
]}
```

示例路径与体系是假设占位，不是项目输入。从本技能根目录（包含SKILL.md与scripts/）运行，也可使用脚本绝对路径；cases中的相对path以运行目录为准，建议使用已核查的绝对路径：

```bash
python3 scripts/dft_interface.py --cases <本次cases.json> --out <新结果目录>
```

输出adsorption.csv、metadata.json、audit.md。E_ads=E_interface−ΣE_component，计算值不证明参考态有效。由eV/Å²到J/m²的因子为16.02176634；这是能量面积归一，不是粘附应力，也未自动处理界面个数或转成实验粘附功。

## 读取与标签

- vasprun.xml在末次calculation中用后代路径查找energy/i，可能命中首个嵌套scstep的e_fr_energy，而不是该离子步直接calculation/energy的汇总值；即使标签存在且未回退，也有误取风险。须核对直接汇总位置与电子迭代完成情况；发现不一致时不使用该解析能量计算或引用吸附能，改用已核验的提取方法并记录来源，或明确该项暂不可用。缺失标签时还可能回退e_0_energy或其他e_fr_energy，energy_source文字仍可能标作末次e_fr_energy；不能只依元数据判断原标签与位置。
- OUTCAR读末次TOTEN和部分参数，晶胞解析也需核对实际所取位置。最后记录不证明电子/离子收敛，关键收敛状态需独立核查。
- 目录发现OUTCAR.gz不代表支持解压；其他.xml/.out也不代表格式适配。必要时在派生目录解压副本，保留原件与处理记录。
- 面积优先全局声明值，否则取界面或首个组分晶胞前两个基矢的叉积。只有它们确为所需面内方向且面积正、有限时才可解释该归一；回退来源与界面个数也须核对。

## 可比性与未覆盖内容

程序/泛函/截断/k点/自旋等有限字段与多数参考值比较；组件某些缺项只作caveat，模型、势函数、几何、覆盖度、收敛与物理参考不完整核查。comparable=true不表示全面科学可比；脚本偏离多数参考的标签也不自动否定另一个物理有效子集。保留原输出，在研究核查中另给有依据的判断，不能默改标签。

参考态、计量、能量标签、面积和有限数值先核查，重复id可能覆盖关联。软件退出成功不代表所有case解析成功或科学条件成立。其它量和格式使用适用方法，记录实际执行与未执行阶段。

[VASP输出说明](https://vasp.at/wiki/index.php/OUTCAR)和[离子停止条件](https://vasp.at/wiki/index.php/EDIFFG)用于核查本次原文件，官方可输出的信息不等于此有限解析器已经提取。

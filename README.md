# BioMatCrew (`dsh-osteochondral-repair`)

**Osteochondral repair materials research multi-agent plugin for DeepSeek Harness**

BioMatCrew adds a domain-specialised research mode (**骨软骨修复材料研究**) to [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (DSH). One coordinating research agent plans workflows, invokes deterministic decision auditing (`research_decision_audit`), delegates specialised analyses to eight isolated domain subagents, and synthesises cross-scale evidence across materials screening, interfacial computation, formulation and fabrication, characterisation, cellular and in vitro assays, transcriptomics, metabolomics, and in vivo tissue evaluation.

> 中文说明：本仓库发布 BioMatCrew 智能体插件（npm 包名 `dsh-osteochondral-repair`），可直接安装到 DeepSeek Harness（DSH）中运行。系统包含一个主研究协调助手、八个独立上下文的专业子智能体、确定性定量决策核查工具 `research_decision_audit`，以及文献检索、证据台账、结论复核与统计等共享研究技能。

## Installation / 安装

Requirements: DSH `>=0.2.1-rc.5 <0.3.0`, `pnpm` (used by DSH during plugin installation), and a configured model provider in DSH. The plugin uses only public DSH plugin and agent-preset interfaces.

Install via CLI or paste either source into DSH Web UI (**Plugins → Add plugin**):

```sh
# Install from GitHub release tag (recommended)
dsh plugin --profile <profile> add github:tangger2000/BioMatCrew#v1.0.0

# Or install from a release tarball (.tgz)
dsh plugin --profile <profile> add https://github.com/tangger2000/BioMatCrew/releases/download/v1.0.0/dsh-osteochondral-repair-1.0.0.tgz
```

Restart DSH, refresh the browser, start a new session, and select **「骨软骨修复材料研究」** in the mode selector. Installing the plugin does not alter the host default mode. See [QUICKSTART.md](QUICKSTART.md) for usage details.

A pinned version of [`dsh-better-sidebar`](https://github.com/omdsh-dev/DSH-better-sidebar) (`0.28.2`) is installed automatically to display the parent–child task graph and specialist trajectories.

## Architecture / 能力结构

| Layer | Role | Location |
|---|---|---|
| Subagents | Domain judgement, delegation contracts, and isolated execution contexts | `presets/bone-repair/` (coordinator), `specialists/<id>/` (8 specialists) |
| Quantitative audit tool | Deterministic Pareto front, target-window, plateau-profile, control-completeness, and evidence-coverage checks (`research_decision_audit`) | `src/kit/decision-audit.mjs` |
| Shared skills | Literature retrieval, evidence ledger, claim auditing, unit-level statistics, figure bundles, and project file intake | `skills/` (`main/`, `shared/`, `knowledge/`) |
| Domain skills & scripts | Stage-specific references and bounded calculation scripts | `specialists/<id>/skills/` |

### Eight Domain Specialists

Information retrieval (`information-retrieval` and third-party `paper-lookup`) is provided as a shared skill available to the coordinator and all eight specialists on demand. Each specialist executes in an isolated context managed natively by DSH.

| Role | Domain specialist | Delegation tool |
|---|---|---|
| P2 | Materials & active payload screening（材料与活性载荷筛选） | `materials_screening` |
| P3 | Materials computation & interface analysis（材料计算与界面分析） | `interface_analysis` |
| P4 | Formulation, printing & scaffold fabrication（配方、打印与支架制备） | `formulation_analysis` |
| P5 | Materials & carrier characterisation（材料与脂质体表征） | `characterization_analysis` |
| P6 | Cellular & in vitro function（细胞与体外功能） | `image_quant_analysis` |
| P7-T | Transcriptomics & public datasets（转录组） | `transcriptomics_analysis` |
| P7-M | Metabolomics & public datasets（代谢组） | `metabolomics_analysis` |
| P8 | In vivo studies & tissue evaluation（体内实验与组织评价） | `invivo_analysis` |

See [docs/agent-architecture.md](docs/agent-architecture.md) and [docs/capability-map.md](docs/capability-map.md) for architecture details and capability boundaries.

## Known Limitations / 已知限制

- **Specialist presets appear in the mode list.** Official DSH 0.2.x does not hide internal subagent presets, so the eight specialists appear as 「骨软骨专家 · …」 in the selector. Select the main mode **「骨软骨修复材料研究」** during normal use and let the coordinator invoke specialists as needed.
- **Bundled scripts are bounded utilities rather than full scientific pipelines.** Statistical testing, VASP energy parsing, characterisation table calculations, cellular/in vivo metric summaries, and omics QC scripts cover common structured checks. Full DFT execution, raw image segmentation, and upstream sequencing pipelines require external tools.
- **Permissions are inherited from the host.** Read-only handling of raw experimental data is enforced by agent instructions. Configure DSH filesystem permission policies when strict isolation is required.
- **Python runtime.** Bundled skill scripts invoke `python3` using mainly the standard library. Several statistical routines require `scipy`.

## Development & Verification / 开发与测试

```sh
npm install                 # Install dependencies (including DSH for integration tests)
npm run build               # Regenerate cordis.patch.yml after editing presets or specialists
npm test                    # Run patch freshness, license, skill, client, and native DSH integration tests
```

`cordis.patch.yml` is committed to the repository so installing directly from GitHub or a tarball requires no build step. `npm run check` verifies patch freshness and license metadata. Integration tests run against a local mock model server without external API calls.

## License / 许可

Licensed under the [Apache License 2.0](LICENSE). The redistributed third-party skill `skills/knowledge/paper-lookup/` is licensed under the MIT License (Copyright (c) 2025 K-Dense Inc.). See [NOTICE](NOTICE) for full attribution.

# Changelog

## 1.0.0 — 2026-12-30

Initial public release of the BioMatCrew plugin (`dsh-osteochondral-repair`) for DeepSeek Harness.

- **Coordinating agent and eight domain specialists**: one main research coordinator (`bone-repair`) orchestrating eight isolated specialist presets covering materials and payload screening (`materials_screening`), interfacial computation (`interface_analysis`), formulation and scaffold fabrication (`formulation_analysis`), characterisation (`characterization_analysis`), cellular and in vitro assays (`image_quant_analysis`), transcriptomics (`transcriptomics_analysis`), metabolomics (`metabolomics_analysis`), and in vivo tissue evaluation (`invivo_analysis`).
- **Deterministic quantitative decision auditing (`research_decision_audit`)**: supports multi-metric Pareto frontier and target-window (`target_range`) analysis with plateau-profile tracking (`parameter_selection`), blank/matrix/single-factor control completeness checks (`stage_progression`), and acquired-data-to-conclusion coverage verification (`evidence_coverage`).
- **Shared research skills and utilities**: on-demand literature retrieval (`information-retrieval` and third-party `paper-lookup`), multi-round shared evidence ledger (`evidence-ledger` / `scripts/ledger.py`), claim-level evidence audit (`evidence-audit` / `scripts/claimcheck.py`), independent experimental unit statistics (`statistics` / `scripts/unitstats.py`), and figure-bundle reproducibility checks.
- **Native DSH integration**: ships prebuilt `cordis.patch.yml` for zero-build installation from GitHub or `.tgz`, paired with pinned `dsh-better-sidebar` (`0.28.2`) for subagent task-graph visualisation.

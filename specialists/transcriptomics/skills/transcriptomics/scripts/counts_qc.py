#!/usr/bin/env python3
"""Transcriptomics: counts-matrix ingest and quality control.

Standard library only, and deliberately limited to what the INPUT supports:
shape, library sizes, all-zero genes, sample/group structure, integer and
sign checks. Differential expression, upstream alignment/quantification and
enrichment are NOT computed here — they need a project-confirmed toolchain —
and every report says so explicitly rather than implying them.
"""
import argparse
import csv
import hashlib
import json
import math
import os
import sys
from datetime import datetime, timezone

TOOL = "counts_qc.py"
VERSION = "1.0.0"
PIPELINE = {
    "upstream": ["读段质控", "比对与定量（参考基因组版本按项目确认）", "计数矩阵生成"],
    "differential": "差异表达（如 DESeq2，多重检验校正按分析计划）",
    "notComputed": ["差异表达", "通路富集", "热图/火山图统计量"],
}


def sha256(path):
    digest = hashlib.sha256()
    with open(path, "rb") as handle:
        for chunk in iter(lambda: handle.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def read_matrix(path):
    with open(path, "r", encoding="utf-8-sig", newline="") as handle:
        reader = csv.reader(handle)
        header = next(reader, None)
        if header is None or len(header) < 2:
            raise SystemExit(f"{path}: expected a header of one id column plus sample columns")
        samples = [name.strip() for name in header[1:]]
        if len(set(samples)) != len(samples):
            raise SystemExit(f"{path}: duplicate sample columns")
        rows, problems = [], []
        for line, record in enumerate(reader, start=2):
            if len(record) != len(header):
                raise SystemExit(f"{path}: line {line} has {len(record)} fields, expected {len(header)}")
            gene = record[0].strip()
            values = []
            for name, raw in zip(samples, record[1:]):
                text = raw.strip()
                if text in ("", "NA", "NaN"):
                    problems.append(f"{gene}/{name}: 缺失值")
                    values.append(None)
                    continue
                try:
                    value = float(text)
                except ValueError:
                    raise SystemExit(f"{path}: line {line} column {name} is not numeric: {text!r}")
                if value < 0:
                    raise SystemExit(f"{path}: line {line} column {name} is negative: {value}")
                if value != int(value):
                    problems.append(f"{gene}/{name}: 非整数计数 {value}")
                values.append(value)
            rows.append({"gene": gene, "values": values})
        return samples, rows, problems


def read_groups(path):
    if path is None:
        return {}
    with open(path, "r", encoding="utf-8-sig", newline="") as handle:
        reader = csv.DictReader(handle)
        for column in ("sample_id", "group"):
            if column not in (reader.fieldnames or []):
                raise SystemExit(f"{path}: missing column '{column}'")
        return {row["sample_id"].strip(): row["group"].strip() for row in reader}


def main():
    parser = argparse.ArgumentParser(description="Counts-matrix QC for the transcriptomics domain.")
    parser.add_argument("--matrix", required=True)
    parser.add_argument("--out", required=True)
    parser.add_argument("--samples", default=None, help="optional CSV with sample_id,group")
    arguments = parser.parse_args()

    samples, rows, problems = read_matrix(arguments.matrix)
    groups = read_groups(arguments.samples)
    library = {name: sum(row["values"][index] or 0 for row in rows) for index, name in enumerate(samples)}
    zero_genes = [row["gene"] for row in rows if all((value or 0) == 0 for value in row["values"])]
    group_members = {}
    for sample in samples:
        if groups:
            group_members.setdefault(groups.get(sample, "未标注"), []).append(sample)
    group_sizes = {group: len(names) for group, names in sorted(group_members.items())}
    warnings = []
    if group_sizes and min(group_sizes.values()) < 3:
        warnings.append(f"最小组样本量 {min(group_sizes.values())} < 3；差异分析前需确认独立生物学重复的数量")
    if not groups:
        warnings.append("未提供 samples.csv（sample_id,group），分组结构与组样本量未核对")
    if problems:
        warnings.append(f"发现 {len(problems)} 处数据问题（缺失/非整数），见 problems 列表")

    kept = [row["gene"] for row in rows if any((value or 0) > 0 for value in row["values"])]
    summary = {
        "tool": TOOL,
        "toolVersion": VERSION,
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "matrix": {"path": os.path.abspath(arguments.matrix), "sha256": sha256(arguments.matrix)},
        "samples": samples,
        "sampleGroups": group_members,
        "groupSizes": group_sizes,
        "nGenes": len(rows),
        "nSamples": len(samples),
        "librarySizes": library,
        "allZeroGenes": zero_genes,
        "genesKeptAfterZeroFilter": len(kept),
        "problems": problems[:50],
        "warnings": warnings,
        "pipeline": PIPELINE,
        "notComputed": PIPELINE["notComputed"],
        "notComputedReason": "需要项目确认版本的上游与差异分析工具链（" + "、".join([*PIPELINE["upstream"], PIPELINE["differential"]]) + "），当前环境未提供；本域只做输入支持的摄入与质控",
    }

    os.makedirs(arguments.out, exist_ok=True)
    with open(os.path.join(arguments.out, "counts_qc.json"), "w", encoding="utf-8") as handle:
        json.dump(summary, handle, ensure_ascii=False, indent=2)
    with open(os.path.join(arguments.out, "filtered_counts.csv"), "w", encoding="utf-8", newline="") as handle:
        writer = csv.writer(handle)
        writer.writerow(["gene_id", *samples])
        for row in rows:
            if row["gene"] in set(kept):
                writer.writerow([row["gene"], *["" if value is None else f"{value:g}" for value in row["values"]]])
    lines = ["# 转录组计数矩阵质控", "", f"- 工具：`{TOOL}` v{VERSION}", f"- 矩阵：`{summary['matrix']['path']}`（sha256 `{summary['matrix']['sha256'][:12]}…`）", f"- 基因数：{len(rows)}；样本数：{len(samples)}", f"- 全零基因：{len(zero_genes)}（零过滤后保留 {len(kept)}）", ""]
    lines += ["| 样本 | 文库大小 |", "|---|---|"]
    for sample in samples:
        lines.append(f"| {sample} | {library[sample]:.0f} |")
    if group_sizes:
        lines += ["", "| 组 | 样本数 |", "|---|---|"]
        for group, size in group_sizes.items():
            lines.append(f"| {group} | {size} |")
    if warnings:
        lines += ["", "## 提示", ""] + [f"- {warning}" for warning in warnings]
    lines += ["", "## 未计算（工具链未就绪）", ""] + [f"- {item}" for item in summary["notComputed"]] + ["", f"原因：{summary['notComputedReason']}", "", "本文件只做摄入与质控；差异表达、富集与作图统计量必须由钉住版本的流水线产出，不得以本文件替代。", ""]
    with open(os.path.join(arguments.out, "qc.md"), "w", encoding="utf-8") as handle:
        handle.write("\n".join(lines))

    print(f"{TOOL} v{VERSION}: {len(rows)} genes x {len(samples)} samples -> {arguments.out}")
    print(f"  all-zero genes: {len(zero_genes)}; kept after zero filter: {len(kept)}")
    for warning in warnings:
        print(f"  WARN {warning}")
    return 0


if __name__ == "__main__":
    sys.exit(main())

#!/usr/bin/env python3
"""Metabolomics: feature-table ingest and quality control.

Standard library only, limited to what the INPUT supports: a QC filter
(relative standard deviation < 0.30 across QC samples by default, detection in a
minimum fraction of samples), missingness and group structure. Peak processing,
metabolite annotation and pathway analysis are NOT computed here and
every report says so explicitly.
"""
import argparse
import csv
import hashlib
import json
import math
import os
import sys
from datetime import datetime, timezone

TOOL = "feature_qc.py"
VERSION = "1.0.0"
PIPELINE = {
    "upstream": ["原始数据格式转换", "峰检测、对齐与积分", "代谢物注释（数据库与版本按项目确认）"],
    "notComputed": ["峰检测/对齐/积分", "代谢物注释", "通路分析", "跨组学整合"],
}
MISSING = ("", "NA", "NaN", "null", "NULL")


def sha256(path):
    digest = hashlib.sha256()
    with open(path, "rb") as handle:
        for chunk in iter(lambda: handle.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def mean(values):
    return sum(values) / len(values)


def sample_sd(values):
    if len(values) < 2:
        return None
    average = mean(values)
    return math.sqrt(sum((value - average) ** 2 for value in values) / (len(values) - 1))


def main():
    parser = argparse.ArgumentParser(description="Feature-table QC for the metabolomics domain.")
    parser.add_argument("--features", required=True, help="CSV: feature_id + one column per sample")
    parser.add_argument("--samples", default=None, help="CSV with sample_id,group; group 'QC' marks QC samples")
    parser.add_argument("--out", required=True)
    parser.add_argument("--rsd-threshold", type=float, default=0.30)
    parser.add_argument("--min-detection", type=float, default=0.5)
    arguments = parser.parse_args()

    with open(arguments.features, "r", encoding="utf-8-sig", newline="") as handle:
        reader = csv.reader(handle)
        header = next(reader, None)
        if header is None or len(header) < 2:
            raise SystemExit(f"{arguments.features}: expected a header of one id column plus sample columns")
        samples = [name.strip() for name in header[1:]]
        if len(set(samples)) != len(samples):
            raise SystemExit(f"{arguments.features}: duplicate sample columns")
        rows = []
        for line, record in enumerate(reader, start=2):
            if len(record) != len(header):
                raise SystemExit(f"{arguments.features}: line {line} has {len(record)} fields, expected {len(header)}")
            values = {}
            for name, raw in zip(samples, record[1:]):
                text = raw.strip()
                if text in MISSING:
                    continue
                try:
                    values[name] = float(text)
                except ValueError:
                    raise SystemExit(f"{arguments.features}: line {line} column {name} is not numeric: {text!r}")
            rows.append({"feature": record[0].strip(), "values": values})

    groups = {}
    if arguments.samples:
        with open(arguments.samples, "r", encoding="utf-8-sig", newline="") as handle:
            reader = csv.DictReader(handle)
            for column in ("sample_id", "group"):
                if column not in (reader.fieldnames or []):
                    raise SystemExit(f"{arguments.samples}: missing column '{column}'")
            groups = {row["sample_id"].strip(): row["group"].strip() for row in reader}
    qc_samples = [sample for sample in samples if groups.get(sample, "").upper() == "QC"]
    study_samples = [sample for sample in samples if sample not in qc_samples]
    warnings = []
    if len(qc_samples) < 2:
        warnings.append(f"QC 样本只有 {len(qc_samples)} 个；RSD 过滤需要至少 2 个 QC 样本，本次未执行 RSD 过滤")
    if not groups:
        warnings.append("未提供 samples.csv（sample_id,group），QC 样本与分组未核对")

    kept, dropped = [], []
    detail = {}
    for row in rows:
        reasons = []
        rsd = None
        if len(qc_samples) >= 2:
            qc_values = [row["values"][sample] for sample in qc_samples if sample in row["values"]]
            if len(qc_values) < 2:
                reasons.append(f"QC 检出不足（{len(qc_values)}/{len(qc_samples)}）")
            else:
                average = mean(qc_values)
                deviation = sample_sd(qc_values)
                if average == 0:
                    reasons.append("QC 均值为 0，RSD 未定义")
                else:
                    rsd = deviation / average
                    if rsd >= arguments.rsd_threshold:
                        reasons.append(f"QC RSD {rsd:.4f} ≥ {arguments.rsd_threshold}")
        detected = sum(1 for sample in study_samples if sample in row["values"])
        detection = detected / len(study_samples) if study_samples else 0.0
        # 默认口径：一个特征只要在**任一组**达到检出率下限就保留（组特异性特征正是差异分析的对象）。
        # 用所有研究样本的总体率会把"只在 A 组出现"的特征按 A+B 的分母误剔除。
        by_group = {}
        for group in sorted({groups.get(sample, "") for sample in study_samples}):
            members = [sample for sample in study_samples if groups.get(sample, "") == group]
            if not members:
                continue
            by_group[group] = sum(1 for sample in members if sample in row["values"]) / len(members)
        best = max(by_group.values()) if by_group else detection
        if best < arguments.min_detection:
            breakdown = "；".join(f"{group} {value:.2f}" for group, value in sorted(by_group.items())) or "无分组信息"
            reasons.append(f"各组最高检出率 {best:.2f} < {arguments.min_detection}（总体 {detection:.2f}；{breakdown}）")
        detail[row["feature"]] = {"rsd": rsd, "detection": detection, "detectionByGroup": by_group, "reasons": reasons}
        (dropped if reasons else kept).append(row["feature"])

    summary = {
        "tool": TOOL,
        "toolVersion": VERSION,
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "features": {"path": os.path.abspath(arguments.features), "sha256": sha256(arguments.features)},
        "parameters": {"rsdThreshold": arguments.rsd_threshold, "minDetection": arguments.min_detection},
        "samples": samples,
        "qcSamples": qc_samples,
        "studySamples": study_samples,
        "groupSizes": {group: sum(1 for sample in samples if groups.get(sample) == group) for group in sorted(set(groups.values()))},
        "nFeatures": len(rows),
        "kept": len(kept),
        "dropped": len(dropped),
        "droppedReasons": {name: detail[name]["reasons"] for name in dropped},
        # 逐特征检出率：总体值与分组值都留下，研究者能看出某特征是被"各组都低"还是"总体率"剔除的。
        "detection": {name: {"overall": detail[name]["detection"], "byGroup": detail[name]["detectionByGroup"]} for name in detail},
        "warnings": warnings,
        "pipeline": PIPELINE,
        "notComputed": PIPELINE["notComputed"],
        "notComputedReason": "需要项目确认版本的上游工具链（" + "、".join(PIPELINE["upstream"]) + "），当前环境未提供；本域只做输入支持的质控过滤",
    }

    os.makedirs(arguments.out, exist_ok=True)
    with open(os.path.join(arguments.out, "feature_qc.json"), "w", encoding="utf-8") as handle:
        json.dump(summary, handle, ensure_ascii=False, indent=2)
    with open(os.path.join(arguments.out, "filtered_features.csv"), "w", encoding="utf-8", newline="") as handle:
        writer = csv.writer(handle)
        writer.writerow(["feature_id", *samples])
        keep = set(kept)
        for row in rows:
            if row["feature"] in keep:
                writer.writerow([row["feature"], *["" if sample not in row["values"] else f"{row['values'][sample]:g}" for sample in samples]])
    lines = ["# 代谢组特征表质控", "", f"- 工具：`{TOOL}` v{VERSION}", f"- 特征表：`{summary['features']['path']}`（sha256 `{summary['features']['sha256'][:12]}…`）", f"- 参数：QC RSD < {arguments.rsd_threshold}；最低检出率 {arguments.min_detection}", f"- 特征数：{len(rows)}；保留 {len(kept)}；剔除 {len(dropped)}", f"- QC 样本：{len(qc_samples)}；研究样本：{len(study_samples)}", ""]
    if warnings:
        lines += ["## 提示", ""] + [f"- {warning}" for warning in warnings] + [""]
    if dropped:
        lines += ["## 被剔除特征及原因（前 20 条）", "", "| 特征 | 原因 |", "|---|---|"]
        for name in dropped[:20]:
            lines.append(f"| {name} | {'；'.join(detail[name]['reasons'])} |")
        lines.append("")
    lines += ["## 未计算（工具链未就绪）", ""] + [f"- {item}" for item in summary["notComputed"]] + ["", f"原因：{summary['notComputedReason']}", "", "本文件只做质控过滤；注释、通路与整合分析必须由钉住版本的流水线产出，不得以本文件替代。", ""]
    with open(os.path.join(arguments.out, "qc.md"), "w", encoding="utf-8") as handle:
        handle.write("\n".join(lines))

    print(f"{TOOL} v{VERSION}: {len(rows)} features -> kept {len(kept)}, dropped {len(dropped)} -> {arguments.out}")
    for warning in warnings:
        print(f"  WARN {warning}")
    return 0


if __name__ == "__main__":
    sys.exit(main())

#!/usr/bin/env python3
"""Image and staining quantification.

The one rule that matters here: multiple fields from the same independent
culture or scaffold are AVERAGED into one value per sample, and the sample is
the statistical unit. This script therefore never compares groups itself; it
emits sample-level metrics plus the field counts behind them, and the shared
statistics skill runs on that.

Column contracts are strict: a table that does not carry them is reported as
failed, never reinterpreted.
"""
import argparse
import csv
import hashlib
import json
import math
import os
import statistics
import sys
from datetime import datetime, timezone

TOOL = "image_quant.py"
VERSION = "1.0.0"

TABLES = {
    "viability": {
        "required": ("sample_id", "group", "field_id", "live_cells", "dead_cells"),
        "formula": "field viability% = live/(live+dead)*100 -> mean over fields per sample",
    },
    "proliferation": {
        "required": ("sample_id", "group", "field_id", "total_cells", "edu_positive"),
        "formula": "field EdU% = positive/total*100 -> mean over fields per sample",
    },
    "staining": {
        "required": ("sample_id", "group", "assay", "absorbance_au"),
        "optional": ("total_protein_ug",),
        "formula": "mean absorbance per sample; per-protein assays divided by total protein",
    },
    "immunofluorescence": {
        "required": ("sample_id", "group", "field_id", "marker", "positive_area_percent"),
        "formula": "mean positive area% over fields per sample, per marker",
    },
}


def sha256(path):
    digest = hashlib.sha256()
    with open(path, "rb") as handle:
        for chunk in iter(lambda: handle.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def read_rows(path):
    with open(path, "r", encoding="utf-8-sig", newline="") as handle:
        reader = csv.DictReader(handle)
        return reader.fieldnames or [], list(reader)


def number(row, column, path):
    raw = (row.get(column) or "").strip()
    if raw == "":
        raise ValueError(f"{os.path.basename(path)}: empty '{column}'")
    try:
        return float(raw)
    except ValueError:
        raise ValueError(f"{os.path.basename(path)}: non-numeric '{column}' = {raw!r}")


def aggregate_fields(rows, path, metric_name, field_value, unit, metrics, counts):
    """Average field values into one value per independent sample; remember how many fields.

    The statistical unit is the sample, and a sample is only identified by its group
    together with its id: separate groups commonly number their samples S1, S2, … so
    keying on the id alone would merge different groups into one value (and relabel it
    with whichever group was read last).
    """
    per_sample = {}
    for row in rows:
        sample = row["sample_id"].strip()
        group = row["group"].strip()
        per_sample.setdefault((group, sample), []).append(field_value(row, path))
    for (group, sample), values in sorted(per_sample.items()):
        if not values:
            continue
        # The audit is JSON, so the key has to be a string; group and id both belong in it.
        counts[f"{group}/{sample}"] = len(values)
        metrics.append((group, sample, metric_name, sum(values) / len(values), unit))


def main():
    parser = argparse.ArgumentParser(description="Derive sample-level metrics from field measurements.")
    parser.add_argument("--set", required=True)
    parser.add_argument("--out", required=True)
    parser.add_argument("--per-protein-assays", default="ALP", help="comma-separated assay names divided by total protein")
    arguments = parser.parse_args()
    per_protein = {name.strip().upper() for name in arguments.per_protein_assays.split(",") if name.strip()}

    metrics = []
    field_counts = {}
    audit = {"tables": {}, "missingTables": [], "failedTables": [], "notes": []}

    for name, contract in TABLES.items():
        path = os.path.join(arguments.set, f"{name}.csv")
        if not os.path.isfile(path):
            audit["missingTables"].append(name)
            continue
        columns, rows = read_rows(path)
        missing = [column for column in contract["required"] if column not in columns]
        entry = {"file": os.path.basename(path), "sha256": sha256(path), "rows": len(rows), "columns": columns, "formula": contract["formula"]}
        if missing:
            entry["error"] = f"缺少必需列：{', '.join(missing)}"
            audit["failedTables"].append(name)
            audit["tables"][name] = entry
            continue
        try:
            if name == "viability":
                def field_value(row, path):
                    live, dead = number(row, "live_cells", path), number(row, "dead_cells", path)
                    if live + dead == 0:
                        raise ValueError("live+dead is zero; viability is undefined")
                    return live / (live + dead) * 100
                aggregate_fields(rows, path, "viability_percent", field_value, "%", metrics, field_counts)
            elif name == "proliferation":
                def field_value(row, path):
                    total, positive = number(row, "total_cells", path), number(row, "edu_positive", path)
                    if total == 0:
                        raise ValueError("total_cells is zero; EdU fraction is undefined")
                    return positive / total * 100
                aggregate_fields(rows, path, "edu_positive_percent", field_value, "%", metrics, field_counts)
            elif name == "immunofluorescence":
                for marker in sorted({row["marker"].strip() for row in rows}):
                    subset = [row for row in rows if row["marker"].strip() == marker]
                    aggregate_fields(subset, path, f"if_{marker}_positive_area_percent",
                                     lambda row, path: number(row, "positive_area_percent", path), "%", metrics, field_counts)
            else:  # staining
                per_sample = {}
                proteins = {}
                for row in rows:
                    sample = row["sample_id"].strip()
                    group = row["group"].strip()
                    assay = row["assay"].strip()
                    per_sample.setdefault((group, sample, assay), []).append(number(row, "absorbance_au", path))
                    if "total_protein_ug" in row and (row.get("total_protein_ug") or "").strip():
                        proteins[(group, sample)] = number(row, "total_protein_ug", path)
                for (group, sample, assay), values in sorted(per_sample.items()):
                    mean = sum(values) / len(values)
                    metrics.append((group, sample, f"{assay}_absorbance_au", mean, "a.u."))
                    if assay.upper() in per_protein:
                        protein = proteins.get((group, sample))
                        if protein in (None, 0):
                            audit["notes"].append(f"样品 {group}/{sample}：{assay} 需要 total_protein_ug 才能按总蛋白归一，未计算")
                        else:
                            metrics.append((group, sample, f"{assay}_per_protein_au_per_ug", mean / protein, "a.u./ug"))
                if proteins:
                    audit["notes"].append(f"按总蛋白归一的检测：{', '.join(sorted(per_protein))}（每样品取 total_protein_ug）")
            entry["status"] = "ok"
        except ValueError as error:
            entry["error"] = str(error)
            audit["failedTables"].append(name)
        audit["tables"][name] = entry

    per_sample_fields = {}
    for name in ("viability", "proliferation", "immunofluorescence"):
        path = os.path.join(arguments.set, f"{name}.csv")
        if not os.path.isfile(path):
            continue
        _, rows = read_rows(path)
        counts = {}
        for row in rows:
            key = f'{row["group"].strip()}/{row["sample_id"].strip()}'
            counts[key] = counts.get(key, 0) + 1
        per_sample_fields[name] = counts
    singles = sorted({sample for counts in per_sample_fields.values() for sample, count in counts.items() if count < 2})
    if singles:
        audit["notes"].append(f"以下样品的视野数少于 2，组间比较前请确认汇总是否可靠：{', '.join(singles)}")

    groups = {}
    for group, sample, metric, value, unit in metrics:
        groups.setdefault((metric, unit), set()).add(group)
    audit["metrics"] = {f"{metric}": {"unit": unit, "groups": sorted(names)} for (metric, unit), names in sorted(groups.items())}
    audit["aggregation"] = {
        "rule": "同一独立培养/支架的多个视野先取平均得到该样品的一个值；样品是统计单位",
        "fieldsPerSample": per_sample_fields,
        "samplesPerGroup": None,
    }
    sample_groups = {}
    for group, sample, metric, value, unit in metrics:
        sample_groups.setdefault(group, set()).add(sample)
    audit["aggregation"]["samplesPerGroup"] = {group: len(samples) for group, samples in sorted(sample_groups.items())}

    os.makedirs(arguments.out, exist_ok=True)
    with open(os.path.join(arguments.out, "metrics.csv"), "w", encoding="utf-8", newline="") as handle:
        writer = csv.writer(handle)
        writer.writerow(["group", "sample_id", "metric", "value", "unit"])
        for group, sample, metric, value, unit in sorted(metrics):
            writer.writerow([group, sample, metric, "" if value is None else f"{value:.6g}", unit])
    with open(os.path.join(arguments.out, "group_level.csv"), "w", encoding="utf-8", newline="") as handle:
        writer = csv.writer(handle)
        writer.writerow(["metric", "group", "value", "unit", "sample_id"])
        for group, sample, metric, value, unit in sorted(metrics):
            writer.writerow([metric, group, "" if value is None else f"{value:.6g}", unit, sample])
    summary = {
        "tool": TOOL,
        "toolVersion": VERSION,
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "set": os.path.abspath(arguments.set),
        "parameters": {"perProteinAssays": sorted(per_protein)},
        "metrics": [{"group": group, "sample": sample, "metric": metric, "value": value, "unit": unit} for group, sample, metric, value, unit in metrics],
        "audit": audit,
    }
    with open(os.path.join(arguments.out, "image_quant.json"), "w", encoding="utf-8") as handle:
        json.dump(summary, handle, ensure_ascii=False, indent=2)

    lines = ["# 图像与染色定量核对", "", f"- 工具：`{TOOL}` v{VERSION}", f"- 输入目录：`{summary['set']}`", ""]
    lines.append("| 表 | 状态 | 行数 | 公式 | 输入哈希 |")
    lines.append("|---|---|---|---|---|")
    for name, entry in audit["tables"].items():
        lines.append(f"| {name} | {entry.get('error') or 'ok'} | {entry['rows']} | {entry['formula']} | `{entry['sha256'][:12]}…` |")
    if audit["missingTables"]:
        lines += ["", f"未提供的表：{', '.join(audit['missingTables'])}（缺数据，未做推断）"]
    if audit["failedTables"]:
        lines += ["", f"**失败的表：{', '.join(audit['failedTables'])}**（列不满足契约，未猜测列名）"]
    lines += ["", "## 汇总规则", "", f"- {audit['aggregation']['rule']}", f"- 每样品视野数：{json.dumps(audit['aggregation']['fieldsPerSample'], ensure_ascii=False)}", f"- 每组样品数：{json.dumps(audit['aggregation']['samplesPerGroup'], ensure_ascii=False)}"]
    lines += ["", "**本脚本不做组间统计**：`group_level.csv`（样品级）交给共享 statistics 技能。"]
    if audit["notes"]:
        lines += ["", "## 说明", ""] + [f"- {note}" for note in audit["notes"]]
    lines += ["", "## 指标清单", "", "| 指标 | 单位 | 组 |", "|---|---|---|"]
    for metric, entry in audit["metrics"].items():
        lines.append(f"| {metric} | {entry['unit']} | {', '.join(entry['groups'])} |")
    lines.append("")
    with open(os.path.join(arguments.out, "audit.md"), "w", encoding="utf-8") as handle:
        handle.write("\n".join(lines))

    print(f"{TOOL} v{VERSION}: {len(metrics)} sample-level metrics from {len(audit['tables'])} tables -> {arguments.out}")
    if audit["missingTables"]:
        print(f"  missing tables: {', '.join(audit['missingTables'])}")
    if audit["failedTables"]:
        print(f"  FAILED tables: {', '.join(audit['failedTables'])}")
    return 0


if __name__ == "__main__":
    sys.exit(main())

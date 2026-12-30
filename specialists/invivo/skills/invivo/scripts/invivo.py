#!/usr/bin/env python3
"""In-vivo repair evidence.

The experimental unit is the ANIMAL: multiple fields from one rabbit are
averaged into one value before any group comparison, and a field-level table
without an animal id fails loud rather than being promoted to independent
observations. Group statistics run in the shared statistics skill.
"""
import argparse
import csv
import hashlib
import json
import os
import sys
from datetime import datetime, timezone

TOOL = "invivo.py"
VERSION = "1.0.0"

TABLES = {
    "microct": {
        "required": ("rabbit_id", "group", "bv_tv_percent", "tb_n_per_mm", "tb_sp_mm"),
        "level": "animal",
        "formula": "per-rabbit VOI values read as given (18 um voxel reconstruction)",
    },
    "icrs": {
        "required": ("rabbit_id", "group", "icrs_score"),
        "level": "animal",
        "formula": "per-rabbit ICRS total; if scores were assigned by the researcher this is a read-and-summarize step",
    },
    "histology_scores": {
        "required": ("rabbit_id", "group", "staining", "score"),
        "level": "animal",
        "formula": "per-rabbit score per staining",
    },
    "mri": {
        "required": ("rabbit_id", "group", "week", "metric", "value"),
        "level": "animal",
        "formula": "per-rabbit MRI metric per week",
    },
    "ihc": {
        "required": ("rabbit_id", "group", "field_id", "marker", "positive_area_percent"),
        "level": "field",
        "formula": "mean positive area% over fields per rabbit, per marker",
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


def main():
    parser = argparse.ArgumentParser(description="Derive animal-level repair metrics.")
    parser.add_argument("--set", required=True)
    parser.add_argument("--out", required=True)
    arguments = parser.parse_args()

    metrics = []
    audit = {"tables": {}, "missingTables": [], "failedTables": [], "notes": []}
    for name, contract in TABLES.items():
        path = os.path.join(arguments.set, f"{name}.csv")
        if not os.path.isfile(path):
            audit["missingTables"].append(name)
            continue
        columns, rows = read_rows(path)
        missing = [column for column in contract["required"] if column not in columns]
        entry = {"file": os.path.basename(path), "sha256": sha256(path), "rows": len(rows), "columns": columns, "formula": contract["formula"], "level": contract["level"]}
        if missing:
            entry["error"] = f"缺少必需列：{', '.join(missing)}" + ("（视野级表必须带 rabbit_id，否则会把它当成独立个体）" if "rabbit_id" in missing else "")
            audit["failedTables"].append(name)
            audit["tables"][name] = entry
            continue
        try:
            if name == "ihc":
                per_rabbit = {}
                for row in rows:
                    key = (row["rabbit_id"].strip(), row["group"].strip(), row["marker"].strip())
                    per_rabbit.setdefault(key, []).append(number(row, "positive_area_percent", path))
                for (rabbit, group, marker), values in sorted(per_rabbit.items()):
                    metrics.append((group, rabbit, f"ihc_{marker}_positive_area_percent", sum(values) / len(values), "%"))
                counts = {}
                for row in rows:
                    counts[row["rabbit_id"].strip()] = counts.get(row["rabbit_id"].strip(), 0) + 1
                entry["fieldsPerRabbit"] = counts
            elif name == "microct":
                for row in rows:
                    rabbit, group = row["rabbit_id"].strip(), row["group"].strip()
                    metrics.append((group, rabbit, "bv_tv_percent", number(row, "bv_tv_percent", path), "%"))
                    metrics.append((group, rabbit, "tb_n_per_mm", number(row, "tb_n_per_mm", path), "1/mm"))
                    metrics.append((group, rabbit, "tb_sp_mm", number(row, "tb_sp_mm", path), "mm"))
            elif name == "icrs":
                for row in rows:
                    metrics.append((row["group"].strip(), row["rabbit_id"].strip(), "icrs_score", number(row, "icrs_score", path), "score"))
            elif name == "histology_scores":
                for row in rows:
                    metrics.append((row["group"].strip(), row["rabbit_id"].strip(), f"histology_{row['staining'].strip()}_score", number(row, "score", path), "score"))
            else:  # mri
                for row in rows:
                    metrics.append((row["group"].strip(), row["rabbit_id"].strip(), f"mri_week{int(float(row['week']))}_{row['metric'].strip()}", number(row, "value", path), row.get("unit", "").strip() or "a.u."))
            entry["status"] = "ok"
        except ValueError as error:
            entry["error"] = str(error)
            audit["failedTables"].append(name)
        audit["tables"][name] = entry

    rabbits = {}
    for group, rabbit, metric, value, unit in metrics:
        rabbits.setdefault(group, set()).add(rabbit)
    independent = {group: len(names) for group, names in sorted(rabbits.items())}
    for group, count in independent.items():
        if count < 3:
            audit["notes"].append(f"组 {group} 只有 {count} 只动物，组间检验的样本量不足，报告时须说明")

    audit["aggregation"] = {
        "rule": "兔（动物）是实验单位；同一只兔的多个视野先平均成一个值，再进行组间比较",
        "rabbitsPerGroup": independent,
    }
    groups = {}
    for group, rabbit, metric, value, unit in metrics:
        groups.setdefault((metric, unit), set()).add(group)
    audit["metrics"] = {metric: {"unit": unit, "groups": sorted(names)} for (metric, unit), names in sorted(groups.items())}

    os.makedirs(arguments.out, exist_ok=True)
    with open(os.path.join(arguments.out, "metrics.csv"), "w", encoding="utf-8", newline="") as handle:
        writer = csv.writer(handle)
        writer.writerow(["group", "rabbit_id", "metric", "value", "unit"])
        for group, rabbit, metric, value, unit in sorted(metrics):
            writer.writerow([group, rabbit, metric, "" if value is None else f"{value:.6g}", unit])
    with open(os.path.join(arguments.out, "animal_level.csv"), "w", encoding="utf-8", newline="") as handle:
        writer = csv.writer(handle)
        writer.writerow(["metric", "group", "value", "unit", "rabbit_id"])
        for group, rabbit, metric, value, unit in sorted(metrics):
            writer.writerow([metric, group, "" if value is None else f"{value:.6g}", unit, rabbit])
    summary = {
        "tool": TOOL,
        "toolVersion": VERSION,
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "set": os.path.abspath(arguments.set),
        "metrics": [{"group": group, "rabbit": rabbit, "metric": metric, "value": value, "unit": unit} for group, rabbit, metric, value, unit in metrics],
        "audit": audit,
    }
    with open(os.path.join(arguments.out, "invivo.json"), "w", encoding="utf-8") as handle:
        json.dump(summary, handle, ensure_ascii=False, indent=2)

    lines = ["# 在体修复证据核对", "", f"- 工具：`{TOOL}` v{VERSION}", f"- 输入目录：`{summary['set']}`", ""]
    lines.append("| 表 | 状态 | 行数 | 层级 | 公式 | 输入哈希 |")
    lines.append("|---|---|---|---|---|---|")
    for name, entry in audit["tables"].items():
        lines.append(f"| {name} | {entry.get('error') or 'ok'} | {entry['rows']} | {entry['level']} | {entry['formula']} | `{entry['sha256'][:12]}…` |")
    if audit["missingTables"]:
        lines += ["", f"未提供的表：{', '.join(audit['missingTables'])}（缺数据，未做推断）"]
    if audit["failedTables"]:
        lines += ["", f"**失败的表：{', '.join(audit['failedTables'])}**"]
    lines += ["", "## 统计单位", "", f"- {audit['aggregation']['rule']}", f"- 每组动物数：{json.dumps(independent, ensure_ascii=False)}", "", "**本脚本不做组间统计**：`animal_level.csv`（动物级）交给共享 statistics 技能。"]
    if audit["notes"]:
        lines += ["", "## 说明", ""] + [f"- {note}" for note in audit["notes"]]
    lines += ["", "## 指标清单", "", "| 指标 | 单位 | 组 |", "|---|---|---|"]
    for metric, entry in audit["metrics"].items():
        lines.append(f"| {metric} | {entry['unit']} | {', '.join(entry['groups'])} |")
    lines.append("")
    with open(os.path.join(arguments.out, "audit.md"), "w", encoding="utf-8") as handle:
        handle.write("\n".join(lines))

    print(f"{TOOL} v{VERSION}: {len(metrics)} animal-level metrics from {len(audit['tables'])} tables -> {arguments.out}")
    if audit["missingTables"]:
        print(f"  missing tables: {', '.join(audit['missingTables'])}")
    if audit["failedTables"]:
        print(f"  FAILED tables: {', '.join(audit['failedTables'])}")
    return 0


if __name__ == "__main__":
    sys.exit(main())

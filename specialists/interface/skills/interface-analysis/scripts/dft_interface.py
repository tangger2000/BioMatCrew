#!/usr/bin/env python3
"""Interface-energy analysis over EXISTING DFT outputs.

This tool never runs a DFT calculation. It reads finished outputs, re-derives
adsorption energies, records where every number came from, and reports which
computational conditions are not comparable. Fields it cannot find are written
as null and listed as missing — never guessed.
"""
import argparse
import csv
import hashlib
import json
import os
import re
import sys
import xml.etree.ElementTree as ET

TOOL = "dft_interface.py"
VERSION = "1.0.0"
EV_A2_TO_J_M2 = 16.02176634
OUTPUT_CANDIDATES = ("vasprun.xml", "OUTCAR", "OUTCAR.gz")


def sha256(path):
    digest = hashlib.sha256()
    with open(path, "rb") as handle:
        for chunk in iter(lambda: handle.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def find_output(path):
    if os.path.isfile(path):
        return path
    for name in OUTPUT_CANDIDATES:
        candidate = os.path.join(path, name)
        if os.path.isfile(candidate):
            return candidate
    if os.path.isdir(path):
        for name in sorted(os.listdir(path)):
            if name.endswith((".xml", ".out", ".OUTCAR")):
                return os.path.join(path, name)
    return None


def number(text):
    if text is None:
        return None
    match = re.search(r"[-+]?\d*\.?\d+(?:[eE][-+]?\d+)?", text)
    return float(match.group(0)) if match else None


def text_of(root, name):
    node = root.find(f".//i[@name='{name}']")
    return None if node is None or node.text is None else node.text.strip()


def last_basis(root):
    basis = None
    for structure in root.findall(".//structure"):
        if structure.get("name") != "finalpos":
            continue
        vectors = [list(map(float, v.text.split())) for v in structure.findall(".//varray[@name='basis']/v")]
        if len(vectors) >= 2:
            basis = vectors
    return basis


def parse_vasprun(path):
    root = ET.parse(path).getroot()
    missing = []
    calculations = root.findall(".//calculation")
    energy = None
    if calculations:
        for key in ("e_fr_energy", "e_0_energy"):
            node = calculations[-1].find(f".//energy/i[@name='{key}']")
            if node is not None and node.text:
                energy = float(node.text.strip())
                break
    if energy is None:
        node = root.find(".//i[@name='e_fr_energy']")
        energy = float(node.text.strip()) if node is not None and node.text else None
    if energy is None:
        missing.append("energy")
    encut = number(text_of(root, "ENCUT"))
    functional = text_of(root, "GGA")
    ispin = number(text_of(root, "ISPIN"))
    nkpts = number(text_of(root, "NKPTS"))
    divisions = text_of(root, "divisions")
    atomcount = number((root.findtext(".//atomcount") or "").strip() or None)
    basis = last_basis(root)
    for name, value in (("ENCUT", encut), ("functional", functional), ("NKPTS", nkpts), ("basis", basis)):
        if value is None:
            missing.append(name)
    return {
        "program": text_of(root, "program"),
        "energy_ev": energy,
        "energy_source": f"{os.path.basename(path)}:last calculation e_fr_energy",
        "functional": functional,
        "encut_ev": encut,
        "ispin": ispin,
        "nkpts": nkpts,
        "k_divisions": divisions,
        "atomcount": atomcount,
        "basis": basis,
        "missing": missing,
    }


OUTCAR_ENERGY = re.compile(r"free\s+energy\s+TOTEN\s*=\s*([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)")


def parse_outcar(path):
    with open(path, "r", errors="replace") as handle:
        text = handle.read()
    missing = []
    energies = OUTCAR_ENERGY.findall(text)
    energy = float(energies[-1]) if energies else None
    if energy is None:
        missing.append("energy")
    encut = number((re.search(r"ENCUT\s*=\s*([-+]?\d*\.?\d+)", text) or [None, None])[1])
    functional = (re.search(r"GGA\s*=\s*(\S+)", text) or [None, None])[1]
    ispin = number((re.search(r"ISPIN\s*=\s*(\d+)", text) or [None, None])[1])
    nkpts = number((re.search(r"NKPTS\s*=\s*(\d+)", text) or [None, None])[1])
    nions = number((re.search(r"NIONS\s*=\s*(\d+)", text) or [None, None])[1])
    basis = None
    block = re.search(r"direct lattice vectors(.*?)(?:length of vectors|$)", text, re.S)
    if block:
        rows = re.findall(r"^\s*([-+]?\d*\.?\d+)\s+([-+]?\d*\.?\d+)\s+([-+]?\d*\.?\d+)", block.group(1), re.M)
        if len(rows) >= 2:
            basis = [[float(a) for a in row] for row in rows[:3]]
    for name, value in (("ENCUT", encut), ("functional", functional), ("NKPTS", nkpts), ("basis", basis)):
        if value is None:
            missing.append(name)
    return {
        "program": "vasp",
        "energy_ev": energy,
        "energy_source": f"{os.path.basename(path)}:last 'free  energy   TOTEN'",
        "functional": functional,
        "encut_ev": encut,
        "ispin": ispin,
        "nkpts": nkpts,
        "k_divisions": None,
        "atomcount": nions,
        "basis": basis,
        "missing": missing,
    }


def cross(first, second):
    return [first[1] * second[2] - first[2] * second[1], first[2] * second[0] - first[0] * second[2], first[0] * second[1] - first[1] * second[0]]


def norm(vector):
    return sum(component * component for component in vector) ** 0.5


def area_of(basis):
    if not basis or len(basis) < 2:
        return None
    return norm(cross(basis[0], basis[1]))


def parse_case(case):
    path = case.get("path")
    output = find_output(path) if path else None
    record = {
        "id": case.get("id"),
        "kind": case.get("kind"),
        "path": path,
        "output": output,
        "components": case.get("components", []),
        "notes": case.get("notes"),
    }
    if output is None:
        record.update({"error": "no parsable output found", "missing": ["output"]})
        return record
    record["sha256"] = sha256(output)
    try:
        parsed = parse_vasprun(output) if output.endswith(".xml") else parse_outcar(output)
    except Exception as error:  # a malformed file is reported, never worked around
        record.update({"error": f"parse failed: {error}", "missing": ["output"]})
        return record
    record.update(parsed)
    program = record.get("program") or ""
    record["program_family"] = program.split(".")[0].strip().lower() or None
    return record


COMPARED_FIELDS = ("program_family", "functional", "encut_ev", "nkpts", "k_divisions", "ispin")


def field_table(records, field):
    values = {}
    for record in records:
        if record.get(field) is None:
            continue
        key = json.dumps(record.get(field), sort_keys=True, default=str)
        values.setdefault(key, []).append(record["id"])
    return values


def reference_conditions(records):
    """The condition set shared by most objects; ties keep the first seen."""
    reference = {}
    for field in COMPARED_FIELDS:
        table = field_table(records, field)
        if not table:
            continue
        best = max(table.items(), key=lambda item: len(item[1]))
        reference[field] = {"value": json.loads(best[0]), "cases": best[1], "all": {json.loads(k): v for k, v in table.items()}}
    return reference


def interface_comparability(record, components, reference):
    """Deviations from the reference conditions, and fields one side cannot supply."""
    deviations, incomplete = [], []
    entries = [("界面", record)] + [("组分", component) for component in components if component]
    for field in COMPARED_FIELDS:
        expected = reference.get(field, {}).get("value")
        for label, entry in entries:
            if entry is None or entry.get("error"):
                continue
            value = entry.get(field)
            if value is None:
                incomplete.append(f"{label} {entry['id']} 缺 {field}")
                continue
            if expected is not None and json.dumps(value, sort_keys=True, default=str) != json.dumps(expected, sort_keys=True, default=str):
                deviations.append(f"{label} {entry['id']} 的 {field}={value}，参考条件 {expected}")
    return deviations, incomplete


def build_audit(records, interfaces, reference, clusters, missing_fields):
    lines = ["# 可比性核对", "", f"- 工具：`{TOOL}` v{VERSION}", f"- 生成时间：{interfaces['generatedAt']}", ""]
    lines.append("## 每个计算对象解析结果")
    lines.append("")
    lines.append("| id | kind | program | E (eV) | 泛函 | ENCUT | k 点 | k 网格 | ISPIN | 原子数 | 面积 (Å²) | 未取得字段 | 来源 |")
    lines.append("|---|---|---|---|---|---|---|---|---|---|---|---|---|")
    for record in records:
        record_area = area_of(record.get("basis"))
        lines.append("| {} | {} | {} | {} | {} | {} | {} | {} | {} | {} | {} | {} | {} |".format(
            record["id"], record.get("kind"), record.get("program") or "未取得",
            record.get("energy_ev"), record.get("functional") or "未取得",
            record.get("encut_ev") or "未取得", record.get("nkpts") or "未取得",
            record.get("k_divisions") or "未取得", record.get("ispin") or "未取得",
            record.get("atomcount") or "未取得",
            f"{record_area:.4f}" if record_area else "未取得",
            ", ".join(record.get("missing") or []) or "—",
            os.path.basename(record["output"]) if record.get("output") else "—",
        ))
    lines += ["", "## 参考计算条件", ""]
    if reference:
        lines.append("| 字段 | 参考值 | 采用该条件的对象 |")
        lines.append("|---|---|---|")
        for field, entry in reference.items():
            lines.append(f"| {field} | {entry['value']} | {', '.join(entry['cases'])} |")
    lines += ["", "## 条件簇（跨簇不可比）", ""]
    if clusters:
        for field, values in clusters.items():
            rendered = "; ".join(f"{key} ← {', '.join(ids)}" for key, ids in values.items())
            lines.append(f"- **{field}**：{rendered}")
        lines.append("")
        lines.append("每个界面的可比性按它自己与其组分是否落在参考条件上判定；偏离者已在下方标为**不可比**，不得与参考簇合并排序或平均。")
    else:
        lines.append("所有可解析对象在已解析字段上落在同一条件。")
    lines += ["", "## 未取得字段（未做推断）", ""]
    if missing_fields:
        for case_id, fields in missing_fields.items():
            lines.append(f"- `{case_id}`：{', '.join(fields)}")
    else:
        lines.append("- 无")
    lines += ["", "## 界面吸附能", ""]
    lines.append("| 界面 | 组分 | E_ads (eV) | E_ads (J/m²) | 面积 (Å²) | 可比 | 说明 |")
    lines.append("|---|---|---|---|---|---|---|")
    for interface in interfaces["interfaces"]:
        lines.append("| {} | {} | {} | {} | {} | {} | {} |".format(
            interface["id"], " + ".join(interface["components"]),
            interface["E_ads_eV"] if interface["E_ads_eV"] is not None else "无法计算",
            f"{interface['E_ads_J_m2']:.6f}" if interface["E_ads_J_m2"] is not None else "未归一化",
            f"{interface['area_angstrom2']:.4f}" if interface["area_angstrom2"] else "未取得",
            "是" if interface["comparable"] else "**不可比**",
            "; ".join(interface["caveats"]) or "—",
        ))
    lines.append("")
    return "\n".join(lines)


def main():
    parser = argparse.ArgumentParser(description="Re-derive interface adsorption energies from existing DFT outputs.")
    parser.add_argument("--cases", required=True, help="cases.json describing the calculation set")
    parser.add_argument("--out", required=True, help="directory for adsorption.csv / metadata.json / audit.md")
    arguments = parser.parse_args()

    with open(arguments.cases, "r", encoding="utf-8") as handle:
        document = json.load(handle)
    cases = document.get("cases", [])
    records = [parse_case(case) for case in cases]
    by_id = {record["id"]: record for record in records}

    healthy = [record for record in records if not record.get("error")]
    reference = reference_conditions(healthy)
    clusters = {field: table["all"] for field, table in reference.items() if len(table["all"]) > 1}
    missing_fields = {record["id"]: record.get("missing", []) for record in records if record.get("missing")}

    declared_area = document.get("area_angstrom2")
    interfaces = []
    for record in records:
        if record.get("kind") != "interface":
            continue
        caveats = []
        components = [by_id.get(component) for component in record.get("components", [])]
        if record.get("error"):
            caveats.append(f"界面输出未取得：{record['error']}，无法计算")
            e_ads = None
        elif not components or any(component is None for component in components):
            caveats.append("组分记录缺失，无法计算")
            e_ads = None
        elif any(component.get("error") or component.get("energy_ev") is None for component in components):
            caveats.append("组分能量未取得，无法计算")
            e_ads = None
        elif record.get("energy_ev") is None:
            caveats.append("界面能量未取得，无法计算")
            e_ads = None
        else:
            e_ads = record["energy_ev"] - sum(component["energy_ev"] for component in components)
        deviations, incomplete = interface_comparability(record, [component for component in components if component], reference)
        interface_missing = [item for item in incomplete if item.startswith("界面 ")]
        area = declared_area or area_of(record.get("basis")) or area_of((components[0] or {}).get("basis") if components else None)
        if area is None:
            caveats.append("面积未取得，只报 eV")
        caveats.extend(deviations)
        caveats.extend([f"未取得：{item}" for item in incomplete])
        interfaces.append({
            "id": record["id"],
            "components": record.get("components", []),
            "E_ads_eV": e_ads,
            "E_ads_J_m2": None if (e_ads is None or area is None) else e_ads / area * EV_A2_TO_J_M2,
            "area_angstrom2": area,
            # 可比性既要求"与参考条件一致"，也要求"被比较的那条记录真的把条件取到了"：
            # 界面记录自身缺泛函/截断/k 点等字段时不能判为可比——否则这条配对的能量会在
            # 没有条件核对的情况下进入排序。组件的缺项只作为 caveat 提示（例如片段计算
            # 本就不报告 k 点），不阻断整条配对的排序。
            "comparable": not deviations and not interface_missing and not any("无法计算" in caveat for caveat in caveats),
            "caveats": caveats,
        })

    summary = {
        "tool": TOOL,
        "toolVersion": VERSION,
        "generatedAt": __import__("datetime").datetime.now(__import__("datetime").timezone.utc).isoformat(),
        "casesFile": os.path.abspath(arguments.cases),
        "evA2ToJM2": EV_A2_TO_J_M2,
        "cases": records,
        "interfaces": interfaces,
    }

    os.makedirs(arguments.out, exist_ok=True)
    with open(os.path.join(arguments.out, "metadata.json"), "w", encoding="utf-8") as handle:
        json.dump(summary, handle, ensure_ascii=False, indent=2)
    with open(os.path.join(arguments.out, "adsorption.csv"), "w", encoding="utf-8", newline="") as handle:
        writer = csv.writer(handle)
        writer.writerow(["interface_id", "components", "E_ads_eV", "E_ads_J_m2", "area_angstrom2", "comparable", "caveats", "source_files"])
        for interface in interfaces:
            sources = [by_id[c]["output"] for c in interface["components"] if by_id.get(c, {}).get("output")]
            record = by_id.get(interface["id"], {})
            if record.get("output"):
                sources.append(record["output"])
            writer.writerow([
                interface["id"], "+".join(interface["components"]),
                "" if interface["E_ads_eV"] is None else f"{interface['E_ads_eV']:.6f}",
                "" if interface["E_ads_J_m2"] is None else f"{interface['E_ads_J_m2']:.6f}",
                "" if interface["area_angstrom2"] is None else f"{interface['area_angstrom2']:.4f}",
                "yes" if interface["comparable"] else "no",
                "; ".join(interface["caveats"]), "; ".join(sources),
            ])
    with open(os.path.join(arguments.out, "audit.md"), "w", encoding="utf-8") as handle:
        handle.write(build_audit(records, summary, reference, clusters, missing_fields))

    print(f"{TOOL} v{VERSION}: {len(records)} cases, {len(interfaces)} interfaces -> {arguments.out}")
    for interface in interfaces:
        rendered = "无法计算" if interface["E_ads_eV"] is None else f"{interface['E_ads_eV']:.4f} eV"
        print(f"  {interface['id']}: {rendered} comparable={interface['comparable']} caveats={interface['caveats']}")
    if clusters:
        print(f"  condition clusters: {', '.join(sorted(clusters))}")
    return 0


if __name__ == "__main__":
    sys.exit(main())

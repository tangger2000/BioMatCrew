#!/usr/bin/env python3
"""Descriptive statistics, two-sample t tests, one-way ANOVA and Tukey HSD.

Standard library only. Exact p-values for the t and F distributions come from
the regularized incomplete beta function. Tukey's p-value needs the studentized
range distribution, which the standard library does not provide: when scipy is
importable it is used, otherwise the q statistic and the HSD are reported and the
p-value is explicitly NOT computed. A p-value is never invented.

Input: a tidy CSV with a grouping column and a numeric value column, one row per
INDEPENDENT unit (already averaged over fields/replicates).

Usage:
  python3 stats.py --input metrics.csv [--group-col group] [--value-col value] \
      [--unit kPa] [--metric "compressive modulus"] [--alpha 0.05] [--out <dir>]
"""
import argparse
import csv
import json
import math
import os
import sys

TOOL = "stats.py"
VERSION = "1.0.0"


def betacf(a, b, x):
    max_iterations, epsilon, tiny = 300, 3e-14, 1e-300
    qab, qap, qam = a + b, a + 1.0, a - 1.0
    c, d = 1.0, 1.0 - qab * x / qap
    if abs(d) < tiny:
        d = tiny
    d = 1.0 / d
    h = d
    for m in range(1, max_iterations + 1):
        m2 = 2 * m
        aa = m * (b - m) * x / ((qam + m2) * (a + m2))
        d = 1.0 + aa * d
        if abs(d) < tiny:
            d = tiny
        c = 1.0 + aa / c
        if abs(c) < tiny:
            c = tiny
        d = 1.0 / d
        h *= d * c
        aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2))
        d = 1.0 + aa * d
        if abs(d) < tiny:
            d = tiny
        c = 1.0 + aa / c
        if abs(c) < tiny:
            c = tiny
        d = 1.0 / d
        delta = d * c
        h *= delta
        if abs(delta - 1.0) < epsilon:
            break
    return h


def betai(a, b, x):
    """Regularized incomplete beta I_x(a, b)."""
    if x <= 0.0:
        return 0.0
    if x >= 1.0:
        return 1.0
    front = math.exp(math.lgamma(a + b) - math.lgamma(a) - math.lgamma(b) + a * math.log(x) + b * math.log(1.0 - x))
    if x < (a + 1.0) / (a + b + 2.0):
        return front * betacf(a, b, x) / a
    return 1.0 - front * betacf(b, a, 1.0 - x) / b


def t_two_sided_p(t, df):
    if df <= 0 or not math.isfinite(t):
        return None
    return betai(df / 2.0, 0.5, df / (df + t * t))


def f_upper_p(f, df1, df2):
    if f <= 0 or df1 <= 0 or df2 <= 0:
        return None
    return betai(df2 / 2.0, df1 / 2.0, df2 / (df2 + df1 * f))


def mean(values):
    return sum(values) / len(values)


def variance(values):
    if len(values) < 2:
        return None
    average = mean(values)
    return sum((value - average) ** 2 for value in values) / (len(values) - 1)


def describe(values):
    sd = variance(values)
    return {
        "n": len(values),
        "mean": mean(values),
        "sd": None if sd is None else math.sqrt(sd),
        "sem": None if sd is None else math.sqrt(sd / len(values)),
        "min": min(values),
        "max": max(values),
    }


def two_sample(first, second, welch=False):
    n1, n2 = len(first), len(second)
    if n1 < 2 or n2 < 2:
        return {"error": "each group needs at least two independent values"}
    m1, m2 = mean(first), mean(second)
    v1, v2 = variance(first), variance(second)
    if welch:
        denominator = math.sqrt(v1 / n1 + v2 / n2)
        df = (v1 / n1 + v2 / n2) ** 2 / ((v1 / n1) ** 2 / (n1 - 1) + (v2 / n2) ** 2 / (n2 - 1))
    else:
        pooled = ((n1 - 1) * v1 + (n2 - 1) * v2) / (n1 + n2 - 2)
        denominator = math.sqrt(pooled * (1.0 / n1 + 1.0 / n2))
        df = n1 + n2 - 2
    if denominator == 0:
        return {"error": "zero variance in both groups; no test computed", "meanDifference": m1 - m2}
    t = (m1 - m2) / denominator
    return {
        "test": "Welch two-sample t" if welch else "Student two-sample t",
        "t": t,
        "df": df,
        "p": t_two_sided_p(t, df),
        "meanDifference": m1 - m2,
    }


def one_way_anova(groups):
    k = len(groups)
    sizes = [len(values) for values in groups]
    total = sum(sizes)
    if k < 2 or total - k < 1 or any(size < 2 for size in sizes):
        return {"error": "ANOVA needs at least two groups with two independent values each"}
    grand = mean([value for values in groups for value in values])
    ss_between = sum(size * (mean(values) - grand) ** 2 for size, values in zip(sizes, groups))
    ss_within = sum(sum((value - mean(values)) ** 2 for value in values) for values in groups)
    df1, df2 = k - 1, total - k
    if ss_within == 0:
        return {"test": "one-way ANOVA", "F": None, "df1": df1, "df2": df2, "p": None, "error": "zero within-group variance; F undefined"}
    ms_between, ms_within = ss_between / df1, ss_within / df2
    f = ms_between / ms_within
    return {"test": "one-way ANOVA", "F": f, "df1": df1, "df2": df2, "p": f_upper_p(f, df1, df2), "msWithin": ms_within, "ssBetween": ss_between, "ssWithin": ss_within}


def tukey(groups, names, anova):
    """Tukey-Kramer q statistic per pair; p only when a studentized range CDF is available."""
    if "msWithin" not in anova:
        return []
    mse, df2 = anova["msWithin"], anova["df2"]
    try:
        from scipy.stats import studentized_range  # type: ignore
        have = True
    except Exception:
        have = False
    pairs = []
    for i in range(len(groups)):
        for j in range(i + 1, len(groups)):
            ni, nj = len(groups[i]), len(groups[j])
            denominator = math.sqrt(mse / 2.0 * (1.0 / ni + 1.0 / nj))
            if denominator == 0:
                continue
            q = abs(mean(groups[i]) - mean(groups[j])) / denominator
            entry = {"a": names[i], "b": names[j], "q": q, "df": df2}
            if have:
                entry["p"] = float(1.0 - studentized_range.cdf(q, len(groups), df2))
            else:
                entry["p"] = None
                entry["note"] = "p 值未计算：缺少 studentized range 分布（scipy 未安装）；只报 q 统计量"
            pairs.append(entry)
    return pairs


def read_table(path, group_column, value_column):
    groups = {}
    units = set()
    with open(path, "r", encoding="utf-8-sig", newline="") as handle:
        reader = csv.DictReader(handle)
        if reader.fieldnames is None:
            raise SystemExit(f"{path}: empty table")
        for column in (group_column, value_column):
            if column not in reader.fieldnames:
                raise SystemExit(f"{path}: missing required column '{column}'; found {', '.join(reader.fieldnames)}")
        for row in reader:
            raw = (row.get(value_column) or "").strip()
            if raw == "":
                continue
            try:
                value = float(raw)
            except ValueError:
                raise SystemExit(f"{path}: non-numeric value '{raw}' in column '{value_column}'")
            groups.setdefault((row.get(group_column) or "").strip(), []).append(value)
            if "unit" in row and row["unit"].strip():
                units.add(row["unit"].strip())
    if not groups:
        raise SystemExit(f"{path}: no rows")
    return groups, sorted(units)


def main():
    parser = argparse.ArgumentParser(description="Group statistics over independent units.")
    parser.add_argument("--input", required=True)
    parser.add_argument("--group-col", default="group")
    parser.add_argument("--value-col", default="value")
    parser.add_argument("--unit", default="")
    parser.add_argument("--metric", default="value")
    parser.add_argument("--alpha", type=float, default=0.05)
    parser.add_argument("--welch", action="store_true", help="use Welch's t test for two groups")
    parser.add_argument("--out", default=None)
    arguments = parser.parse_args()

    groups, units = read_table(arguments.input, arguments.group_col, arguments.value_col)
    names = sorted(groups)
    ordered = [groups[name] for name in names]
    result = {
        "tool": TOOL,
        "toolVersion": VERSION,
        "input": os.path.abspath(arguments.input),
        "metric": arguments.metric,
        "unit": arguments.unit or (units[0] if len(units) == 1 else None),
        "alpha": arguments.alpha,
        "descriptives": {name: describe(groups[name]) for name in names},
        "groupOrder": names,
    }
    if len(names) == 2:
        result["comparison"] = two_sample(ordered[0], ordered[1], welch=arguments.welch)
    elif len(names) >= 3:
        anova = one_way_anova(ordered)
        result["comparison"] = anova
        if "error" not in anova:
            result["posthoc"] = tukey(ordered, names, anova)
    else:
        result["comparison"] = {"error": "a single group has nothing to compare"}

    lines = [f"# 统计结果：{arguments.metric}", ""]
    if result["unit"]:
        lines.append(f"- 单位：{result['unit']}")
    lines += ["", "| 组 | n | mean | s.d. | s.e.m. |", "|---|---|---|---|---|"]
    for name in names:
        stats = result["descriptives"][name]
        lines.append(f"| {name} | {stats['n']} | {stats['mean']:.4g} | {'—' if stats['sd'] is None else format(stats['sd'], '.4g')} | {'—' if stats['sem'] is None else format(stats['sem'], '.4g')} |")
    comparison = result["comparison"]
    lines += ["", "## 组间比较", ""]
    if "error" in comparison:
        lines.append(f"- 未计算：{comparison['error']}")
    elif comparison.get("test", "").endswith("t"):
        p = comparison["p"]
        lines.append(f"- {comparison['test']}：t = {comparison['t']:.4g}，df = {comparison['df']:.4g}，" + (f"p = {p:.4g}" if p is not None else "p 未计算"))
        lines.append(f"- 是否显著（α = {arguments.alpha}）：{'是' if p is not None and p < arguments.alpha else '否' if p is not None else '无法判定'}")
    else:
        p = comparison["p"]
        lines.append(f"- one-way ANOVA：F({comparison['df1']}, {comparison['df2']}) = {'—' if comparison['F'] is None else format(comparison['F'], '.4g')}，" + (f"p = {p:.4g}" if p is not None else "p 未计算"))
        for pair in result.get("posthoc", []):
            rendered = f"p = {pair['p']:.4g}" if pair["p"] is not None else "p 未计算（scipy 未安装）"
            lines.append(f"  - Tukey {pair['a']} vs {pair['b']}：q = {pair['q']:.4g}，{rendered}")
    lines += ["", "## 口径", "", "- 每一行必须是**一个独立单位**（已汇总视野/重复测量）；视野或重复测量不得直接入表。", "- p 值未计算时不得以其它方法替代或估计。", ""]
    report = "\n".join(lines)

    if arguments.out:
        os.makedirs(arguments.out, exist_ok=True)
        with open(os.path.join(arguments.out, "statistics.json"), "w", encoding="utf-8") as handle:
            json.dump(result, handle, ensure_ascii=False, indent=2)
        with open(os.path.join(arguments.out, "statistics.md"), "w", encoding="utf-8") as handle:
            handle.write(report)
    print(report)
    return 0


if __name__ == "__main__":
    sys.exit(main())

#!/usr/bin/env python3
"""Inspect a data table for its independent units, then compare groups at the level of those units.

usage:
  unitstats.py profile <table.csv>
      columns, numeric columns, candidate group columns, candidate unit/identity columns, rows per group and per unit;
      warns when several rows share one unit (technical repeats, fields, sections, time points) so n would be inflated.
  unitstats.py compare <table.csv> --value COL (--group COL | --wide COL1,COL2,...)
           [--unit COL[,COL]] [--control NAME] [--paired-by COL] [--filter COL=VAL] [--out result.json]
      --unit: average rows within each unit first; n = number of units. The row-level result is also shown so the
      inflation is visible. --wide: the listed columns are groups (one value per row and column).
      --paired-by: matched design (same subject/batch across groups): paired t / Wilcoxon for two groups.
      Two groups: Welch t and Mann-Whitney U. More groups: one-way ANOVA, Welch-free Kruskal-Wallis, and pairwise
      Welch t (each group vs --control, or all pairs) with Holm correction. Effect size: Hedges g, ratio of means.
Needs pandas; p-values need scipy and are reported as not computed when scipy is missing (never invented).
"""
import argparse, itertools, json, math, re, sys

try:
    import pandas as pd
except ImportError:
    sys.exit('pandas is required (python3 -m pip install pandas); no result computed')
try:
    from scipy import stats as ss
except ImportError:
    ss = None

UNIT_PAT = re.compile(r'(animal|rat|mouse|mice|subject|donor|patient|sample|specimen|scaffold|batch|'
                      r'lot|replicate|rep|well|field|view|section|slice|id$|^id|no\.?$|编号|动物|大鼠|小鼠|兔|个体|样品|样本|'
                      r'支架|批次|重复|孔|视野|切片|供体)', re.I)


def read(path):
    for enc in ('utf-8-sig', 'gbk', 'latin-1'):
        try:
            return pd.read_csv(path, encoding=enc)
        except UnicodeDecodeError:
            continue
        except Exception as e:
            sys.exit(f'cannot read {path}: {e}')


def profile(df):
    num = [c for c in df.columns if pd.api.types.is_numeric_dtype(df[c])]
    txt = [c for c in df.columns if c not in num]
    unit = [c for c in df.columns if UNIT_PAT.search(str(c))]
    grp = [c for c in txt if c not in unit and 1 < df[c].nunique() <= max(12, len(df) // 2)]
    print(f'rows {len(df)}, columns {len(df.columns)}')
    for c in df.columns:
        v = df[c].dropna()
        kind = 'numeric' if c in num else 'text'
        print(f'  {c!s:30} {kind:7} distinct {v.nunique():4}  e.g. {", ".join(map(str, v.unique()[:4]))}')
    print('candidate group columns:', ', '.join(map(str, grp)) or '-')
    print('candidate unit/identity columns:', ', '.join(map(str, unit)) or '- (no identity column: check whether rows are independent units)')
    if len(num) >= 2 and not grp:
        print('several numeric columns and no text group column: the table may be wide (one column per group) -> compare --wide')
    for g in grp[:2] or [None]:
        if g is None:
            break
        print(f'rows per {g}:', {k: int(v) for k, v in df[g].value_counts().sort_index().items()})
        for u in unit:
            if u == g:
                continue
            per = df.groupby([g, u]).size()
            if per.max() > 1:
                print(f'  WARNING: up to {per.max()} rows share one {u} within a {g} group -> rows are not independent units; '
                      f'use --unit {u} (n = distinct {u} per group: { {k: int(v) for k, v in df.groupby(g)[u].nunique().items()} })')
            nested = df.groupby(u)[g].nunique().max()
            if nested == 1 and per.max() == 1 and df[u].nunique() < len(df):
                print(f'  note: {u} values repeat across groups; check whether {u} is a subject measured under several conditions (paired design)')


def hedges(a, b):
    na, nb = len(a), len(b)
    if na < 2 or nb < 2:
        return None
    sp = math.sqrt(((na - 1) * a.var(ddof=1) + (nb - 1) * b.var(ddof=1)) / (na + nb - 2))
    if sp == 0:
        return None
    return (a.mean() - b.mean()) / sp * (1 - 3 / (4 * (na + nb) - 9))


def holm(ps):
    order = sorted(range(len(ps)), key=lambda i: ps[i]); m = len(ps); adj = [None] * m; run = 0
    for r, i in enumerate(order):
        run = max(run, min(1, (m - r) * ps[i])); adj[i] = run
    return adj


def fmt(p):
    return 'n/a' if p is None or (isinstance(p, float) and math.isnan(p)) else (f'{p:.2e}' if p < 1e-3 else f'{p:.4f}')


def analyse(groups, control, paired=None):
    res = {'groups': {}, 'tests': {}, 'pairwise': []}
    for g, v in groups.items():
        res['groups'][g] = {'n': int(len(v)), 'mean': float(v.mean()), 'sd': float(v.std(ddof=1)) if len(v) > 1 else None,
                            'median': float(v.median()), 'min': float(v.min()), 'max': float(v.max())}
    names = list(groups)
    if any(len(v) < 2 for v in groups.values()):
        res['note'] = 'some group has n < 2: descriptive only, no test'
        return res
    if ss is None:
        res['note'] = 'scipy not available: p-values not computed'
    elif paired is not None and len(names) == 2:
        a, b = paired
        res['tests']['paired_t'] = float(ss.ttest_rel(a, b).pvalue)
        try:
            res['tests']['wilcoxon'] = float(ss.wilcoxon(a, b).pvalue)
        except ValueError:
            pass
    elif len(names) == 2:
        a, b = groups[names[0]], groups[names[1]]
        res['tests']['welch_t'] = float(ss.ttest_ind(a, b, equal_var=False).pvalue)
        res['tests']['mann_whitney'] = float(ss.mannwhitneyu(a, b, alternative='two-sided').pvalue)
    else:
        res['tests']['anova'] = float(ss.f_oneway(*groups.values()).pvalue)
        res['tests']['kruskal'] = float(ss.kruskal(*groups.values()).pvalue)
    pairs = [(g, control) for g in names if g != control] if control in groups else list(itertools.combinations(names, 2))
    raw = []
    for x, y in pairs:
        a, b = groups[x], groups[y]
        p = float(ss.ttest_ind(a, b, equal_var=False).pvalue) if ss is not None else None
        raw.append(p)
        res['pairwise'].append({'a': x, 'b': y, 'diff': float(a.mean() - b.mean()),
                                'ratio': float(a.mean() / b.mean()) if b.mean() else None, 'hedges_g': hedges(a, b), 'p_welch': p})
    if ss is not None and raw:
        for r, q in zip(res['pairwise'], holm(raw)):
            r['p_holm'] = q
    return res


def show(res, title):
    print(f'== {title}')
    for g, d in res['groups'].items():
        sd = 'n/a' if d['sd'] is None else f"{d['sd']:.4g}"
        print(f"  {g!s:20} n={d['n']:<3} mean={d['mean']:.4g} sd={sd} median={d['median']:.4g} range={d['min']:.4g}..{d['max']:.4g}")
    for k, p in res['tests'].items():
        print(f'  {k}: p={fmt(p)}')
    for r in res['pairwise']:
        g = 'n/a' if r['hedges_g'] is None else f"{r['hedges_g']:.2f}"
        ratio = 'n/a' if r['ratio'] is None else f"{r['ratio']:.3g}"
        print(f"  {r['a']} vs {r['b']}: diff={r['diff']:.4g} ratio={ratio} g={g} p={fmt(r['p_welch'])} holm={fmt(r.get('p_holm'))}")
    if res.get('note'):
        print('  note:', res['note'])


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sp = ap.add_subparsers(dest='cmd', required=True)
    p = sp.add_parser('profile'); p.add_argument('table')
    p = sp.add_parser('compare'); p.add_argument('table'); p.add_argument('--value'); p.add_argument('--group'); p.add_argument('--wide')
    p.add_argument('--unit'); p.add_argument('--control'); p.add_argument('--paired-by'); p.add_argument('--filter', action='append', default=[])
    p.add_argument('--out')
    a = ap.parse_args(); df = read(a.table)
    if a.cmd == 'profile':
        profile(df); return
    for f in a.filter:
        k, v = f.split('=', 1); df = df[df[k].astype(str) == v]
    if a.wide:
        cols = [c.strip() for c in a.wide.split(',')]
        df = df.melt(id_vars=[c for c in df.columns if c not in cols], value_vars=cols, var_name='_group', value_name='_value')
        a.group, a.value = '_group', '_value'
    if not (a.group and a.value):
        sys.exit('compare needs --value and --group, or --wide')
    df = df[[c for c in df.columns]].dropna(subset=[a.value])
    df[a.value] = pd.to_numeric(df[a.value], errors='coerce'); df = df.dropna(subset=[a.value])
    out = {}
    rowlevel = {g: v[a.value].reset_index(drop=True) for g, v in df.groupby(a.group, sort=False)}
    if a.unit:
        us = [u.strip() for u in a.unit.split(',')]
        agg = df.groupby([a.group] + us, sort=False)[a.value].mean().reset_index()
        units = {g: v[a.value].reset_index(drop=True) for g, v in agg.groupby(a.group, sort=False)}
        out['unit_level'] = analyse(units, a.control); show(out['unit_level'], f"unit level (rows averaged within {', '.join(us)}; n = units)")
        out['row_level'] = analyse(rowlevel, a.control); show(out['row_level'], 'row level (for comparison only: rows are not independent)')
    elif a.paired_by:
        piv = df.pivot_table(index=a.paired_by, columns=a.group, values=a.value, aggfunc='mean').dropna()
        gs = list(piv.columns)
        out['paired'] = analyse({g: piv[g] for g in gs}, a.control, (piv[gs[0]], piv[gs[1]]) if len(gs) == 2 else None)
        show(out['paired'], f'paired by {a.paired_by} (complete sets: {len(piv)})')
    else:
        out['row_level'] = analyse(rowlevel, a.control); show(out['row_level'], 'each row treated as one independent unit')
    if a.out:
        open(a.out, 'w', encoding='utf-8').write(json.dumps(out, ensure_ascii=False, indent=1))


if __name__ == '__main__':
    main()

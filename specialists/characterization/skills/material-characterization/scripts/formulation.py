#!/usr/bin/env python3
"""Selected physicochemical derivations; experimental interpretation remains task-specific."""
import argparse
import csv
import hashlib
import json
import math
import os
import sys
from datetime import datetime, timezone

TOOL = 'formulation.py'
VERSION = '1.1.0'
TABLES = {
    'swelling': {'required': ('sample_id', 'group', 'wet_mass_g', 'dry_mass_g'), 'formula': 'swelling% = (Ws - Wd) / Wd * 100'},
    'retention': {'required': ('sample_id', 'group', 'week', 'w0_g', 'wt_g'), 'formula': 'retention% = Wt / W0 * 100'},
    'release': {'required': ('sample_id', 'group', 'hour', 'medium_volume_ml', 'sampled_volume_ml', 'concentration_ug_ml'), 'formula': 'cumulative_ug(n) = C_n * V_n + sum(C_i * Vs_i, i < n); protocol required'},
    'rheology': {'required': ('sample_id', 'group', 'time_s', 'viscosity_pa_s'), 'formula': 'terminal-window mean viscosity per group/sample; no steady-state determination'},
    'photorheology': {'required': ('sample_id', 'group', 'time_s', 'g_prime_pa', 'g_double_prime_pa'), 'formula': "first recorded G' > G'' time; terminal-window mean G'; no gel-point or plateau determination"},
    'compression': {'required': ('sample_id', 'group', 'strain_percent', 'stress_kpa'), 'formula': 'least-squares slope of stress vs strain fraction in an explicitly selected loading window'},
    'separation': {'required': ('sample_id', 'group', 'displacement_mm', 'force_n'), 'formula': 'peak force and trapezoid integral over the selected monotonic separation branch'},
}
CANONICAL_UNITS = {
    'wet_mass_g': 'g', 'dry_mass_g': 'g', 'w0_g': 'g', 'wt_g': 'g', 'week': 'week',
    'hour': 'h', 'medium_volume_ml': 'mL', 'sampled_volume_ml': 'mL',
    'concentration_ug_ml': 'ug/mL', 'payload_ug': 'ug', 'time_s': 's',
    'viscosity_pa_s': 'Pa.s', 'g_prime_pa': 'Pa', 'g_double_prime_pa': 'Pa',
    'strain_percent': '%', 'stress_kpa': 'kPa', 'displacement_mm': 'mm', 'force_n': 'N',
}


def sha256(path):
    digest = hashlib.sha256()
    with open(path, 'rb') as handle:
        for chunk in iter(lambda: handle.read(1 << 20), b''):
            digest.update(chunk)
    return digest.hexdigest()


def read_rows(path):
    with open(path, 'r', encoding='utf-8-sig', newline='') as handle:
        reader = csv.DictReader(handle)
        columns = reader.fieldnames or []
        if len(columns) != len(set(columns)):
            raise ValueError('duplicate CSV headers')
        rows = []
        for row in reader:
            if None in row:
                raise ValueError('CSV row has more fields than headers')
            row['_source_row'] = reader.line_num
            rows.append(row)
        return columns, rows


def number(row, column, path):
    raw = str(row.get(column) or '').strip()
    try:
        value = float(raw)
    except ValueError:
        raise ValueError(f"{os.path.basename(path)}: missing or non-numeric '{column}' = {raw!r}")
    if not math.isfinite(value):
        raise ValueError(f"{column}: non-finite input")
    return value


def by_sample(rows):
    groups = {}
    for row in rows:
        key = (str(row.get('group') or '').strip(), str(row.get('sample_id') or '').strip())
        if not all(key):
            raise ValueError('group and sample_id must be explicit')
        groups.setdefault(key, []).append(row)
    for entries in groups.values():
        require_same_conditions(entries)
    return groups


def require_same_conditions(rows, extra=()):
    fields = ('material_id', 'batch_id', 'condition_id', 'run_id', 'concentration_value',
              'concentration_basis', 'temperature_c', 'shear_rate_s_inv', 'frequency_hz',
              'strain_amplitude_percent') + extra
    for field in fields:
        values = set()
        for row in rows:
            raw = str(row.get(field) or '').strip()
            if raw:
                try:
                    values.add(float(raw))
                except ValueError:
                    values.add(raw)
        if len(values) > 1:
            raise ValueError(f'{field}: 同一组/样品序列包含不同条件；先明确区分测量条件或序列')


def time_label(value):
    # Display names must not collapse nearby timepoints to six significant digits.
    return str(int(value)) if value.is_integer() else repr(value)


def record_source_rows(options, key, rows):
    if not hasattr(options, 'metric_source_rows'):
        options.metric_source_rows = {}
    options.metric_source_rows[key] = sorted({row['_source_row'] for row in rows if '_source_row' in row})


def slope(points):
    mean_x = sum(x for x, _ in points) / len(points)
    mean_y = sum(y for _, y in points) / len(points)
    denominator = sum((x - mean_x) ** 2 for x, _ in points)
    if denominator == 0:
        raise ValueError('拟合窗口中没有不同的应变值')
    return sum((x - mean_x) * (y - mean_y) for x, y in points) / denominator


def mean(values):
    return sum(values) / len(values)


def derive_swelling(rows, options, metrics):
    notes = []
    for (group, sample), entries in by_sample(rows).items():
        require_same_conditions(entries, ('time_s', 'hour', 'day', 'week', 'timepoint'))
        values = []
        for row in entries:
            wet, dry = number(row, 'wet_mass_g', options.path), number(row, 'dry_mass_g', options.path)
            if dry <= 0 or wet < 0:
                raise ValueError('dry_mass_g must be positive and wet_mass_g nonnegative')
            values.append((wet - dry) / dry * 100)
        metrics.append((group, sample, 'swelling_percent', mean(values), '%'))
        if len(entries) > 1:
            notes.append(f'{group}/{sample}: {len(entries)} 行按输入已整理为同条件技术读数的约定汇总；未给出的条件与独立性须由实验设计确认')
    return notes


def derive_retention(rows, options, metrics):
    values = {}
    for (group, sample), entries in by_sample(rows).items():
        for row in entries:
            w0, wt = number(row, 'w0_g', options.path), number(row, 'wt_g', options.path)
            week = number(row, 'week', options.path)
            if w0 <= 0 or wt < 0 or week < 0:
                raise ValueError('invalid retention masses or time')
            values.setdefault((group, sample, week), []).append((wt / w0 * 100, row))
    for (group, sample, week), readings in values.items():
        metric = 'retention_percent_week' + time_label(week)
        metrics.append((group, sample, metric, mean([value for value, _ in readings]), '%'))
        record_source_rows(options, (group, sample, metric), [row for _, row in readings])
    return ['同组同一样品同时间点的重复行按技术读数均值汇总；时间点不截为整数']


def derive_release(rows, options, metrics):
    protocol = options.release_protocol
    if protocol not in ('equal-volume-replacement', 'no-replacement', 'full-exchange'):
        raise ValueError('release protocol/取样补液协议未确认；不计算累计释放')
    notes = [f'释放协议：{protocol}；累计质量 = Cn·Vn + Σ此前 Ci·Vsi；体积均为取样前实际体积']
    for (group, sample), entries in by_sample(rows).items():
        entries = sorted(entries, key=lambda row: number(row, 'hour', options.path))
        times = [number(row, 'hour', options.path) for row in entries]
        if min(times) < 0 or len(set(times)) != len(times):
            raise ValueError('release timepoints must be nonnegative and unique per sequence')
        payload_rows = [row for row in entries if str(row.get('payload_ug') or '').strip()]
        payloads = [number(row, 'payload_ug', options.path) for row in payload_rows]
        if any(v <= 0 for v in payloads) or (payloads and any(not math.isclose(v, payloads[0]) for v in payloads)):
            raise ValueError('payload/载药量必须为同一样品一致的正值')
        payload = payloads[0] if payloads else None
        removed = 0.0
        previous_volume = previous_sampled = None
        for index, (row, hour) in enumerate(zip(entries, times)):
            volume = number(row, 'medium_volume_ml', options.path)
            sampled = number(row, 'sampled_volume_ml', options.path)
            concentration = number(row, 'concentration_ug_ml', options.path)
            if volume <= 0 or sampled < 0 or sampled > volume or concentration < 0:
                raise ValueError('invalid release volume, sampling amount or concentration')
            if previous_volume is not None and protocol != 'full-exchange':
                expected = previous_volume - previous_sampled if protocol == 'no-replacement' else previous_volume
                if not math.isclose(volume, expected, rel_tol=1e-6, abs_tol=1e-9):
                    raise ValueError('取样前体积与声明的补液协议不一致')
            if protocol == 'full-exchange' and not math.isclose(sampled, volume):
                raise ValueError('full-exchange requires collection of the whole medium volume')
            amount = concentration * volume + removed
            removed += concentration * sampled
            metric = 'cumulative_release_ug_h' + time_label(hour)
            metrics.append((group, sample, metric, amount, 'ug'))
            record_source_rows(options, (group, sample, metric), entries[:index+1])
            if payload is not None:
                metric = 'release_percent_h' + time_label(hour)
                metrics.append((group, sample, metric, amount / payload * 100, '%'))
                record_source_rows(options, (group, sample, metric), entries[:index+1] + payload_rows)
            previous_volume, previous_sampled = volume, sampled
        if payload is None:
            notes.append(f'{group}/{sample}：缺少初始实际载药量，只报告累计质量，不计算释放百分比')
    return notes


def derive_rheology(rows, options, metrics):
    notes = []
    for (group, sample), entries in by_sample(rows).items():
        series = sorted((number(row, 'time_s', options.path), number(row, 'viscosity_pa_s', options.path)) for row in entries)
        if any(value < 0 for _, value in series):
            raise ValueError('viscosity cannot be negative')
        window = [(time, value) for time, value in series if time >= series[-1][0] - options.viscosity_window_s]
        metrics.append((group, sample, 'viscosity_pa_s_window_mean', mean([v for _, v in window]), 'Pa.s'))
        notes.append(f'{group}/{sample}：末段 {window[0][0]:g}–{window[-1][0]:g} s，{len(window)} 点均值；未判定稳态；比较前核查剪切条件与温度')
    return notes


def derive_photorheology(rows, options, metrics):
    notes = []
    for (group, sample), entries in by_sample(rows).items():
        series = sorted((number(row, 'time_s', options.path), number(row, 'g_prime_pa', options.path), number(row, 'g_double_prime_pa', options.path)) for row in entries)
        crossing = next((time for time, g1, g2 in series if g1 > g2), None)
        tail = series[-max(3, len(series) // 10):]
        metrics.append((group, sample, 'g_prime_above_g_double_prime_first_observed_s', crossing, 's'))
        metrics.append((group, sample, 'terminal_window_g_prime_pa_mean', mean([g1 for _, g1, _ in tail]), 'Pa'))
        notes.append(f'{group}/{sample}：末段 {tail[0][0]:g}–{tail[-1][0]:g} s，{len(tail)} 点；未判定凝胶点或平台，时间基准需核查')
        if series[0][1] > series[0][2]:
            notes.append(f'{group}/{sample}：首条记录已 G′>G″，没有观察到从 G′≤G″到 G′>G″的转变')
    return notes


def require_monotonic(series):
    if any(series[i][0] < series[i-1][0] for i in range(1, len(series))):
        raise ValueError('输入不是单调加载/分离分支；先按采集顺序选择分支，不能排序混合加载卸载')


def derive_compression(rows, options, metrics):
    if options.strain_window is None:
        raise ValueError('模量应变窗口未声明；请提供 --strain-window 与选择依据')
    low, high = options.strain_window
    notes = []
    for (group, sample), entries in by_sample(rows).items():
        series = [(number(row, 'strain_percent', options.path), number(row, 'stress_kpa', options.path)) for row in entries]
        require_monotonic(series)
        inside = [(strain / 100, stress) for strain, stress in series if low <= strain <= high]
        if len(inside) < 2:
            notes.append(f'{group}/{sample}：{low:g}–{high:g}% 应变窗口内不足两点，模量未计算')
        else:
            metrics.append((group, sample, 'modulus_kpa', slope(inside), 'kPa'))
        metrics.append((group, sample, 'peak_stress_kpa', max(stress for _, stress in series), 'kPa'))
        notes.append(f'{group}/{sample}：{low:g}–{high:g}% 应变窗口，{len(inside)} 点；对已除以100的应变分数拟合，斜率不再乘100。记录峰值不是自动确认的破坏强度')
    return notes


def derive_separation(rows, options, metrics):
    notes = []
    for (group, sample), entries in by_sample(rows).items():
        series = [(number(row, 'displacement_mm', options.path), number(row, 'force_n', options.path)) for row in entries]
        require_monotonic(series)
        if len(series) < 2:
            raise ValueError('分离积分至少需要两个测量点')
        work = sum(.5 * (series[i][1] + series[i+1][1]) * (series[i+1][0] - series[i][0]) for i in range(len(series)-1))
        metrics.append((group, sample, 'peak_force_n', max(force for _, force in series), 'N'))
        metrics.append((group, sample, 'work_of_separation_mj', work, 'mJ'))
        notes.append(f'{group}/{sample}：积分位移 {series[0][0]:g}–{series[-1][0]:g} mm；需核查基线与几何，未按面积归一化')
    return notes


DERIVERS = {name: globals()['derive_' + name] for name in TABLES}


def apply_mapping(columns, rows, mapping):
    if not isinstance(mapping, dict):
        raise ValueError('table mapping must be an object')
    declared = {}
    for target, rule in mapping.items():
        if not isinstance(rule, dict) or not isinstance(rule.get('column'), str):
            raise ValueError(f'{target}: mapping requires an explicit source column')
        source = rule['column']
        if source not in columns or target == '_source_row':
            raise ValueError(f'{target}: invalid or absent mapping source {source}')
        if target in columns and source != target:
            raise ValueError(f'{target}: destination already exists; resolve the conflicting fields first')
        scale = rule.get('scale', 1)
        if not isinstance(scale, (int, float)) or not math.isfinite(scale) or scale <= 0:
            raise ValueError(f'{target}: scale must be positive and finite')
        units_declared = 'source_unit' in rule or 'target_unit' in rule
        if scale != 1 or units_declared:
            if target not in CANONICAL_UNITS or not rule.get('source_unit') or rule.get('target_unit') != CANONICAL_UNITS[target]:
                raise ValueError(f'{target}: conversion requires explicit source_unit and canonical target_unit')
            if rule['source_unit'] != rule['target_unit'] and 'scale' not in rule:
                raise ValueError(f'{target}: different unit labels require an explicitly declared scale')
        declared[target] = dict(rule)
    mapped = []
    for row in rows:
        changed = dict(row)
        for target, rule in declared.items():
            source, scale = rule['column'], rule.get('scale', 1)
            if scale == 1:
                changed[target] = row[source]
            else:
                changed[target] = str(number(row, source, 'mapping') * scale)
        mapped.append(changed)
    return list(dict.fromkeys(columns + list(declared))), mapped, declared


def main():
    parser = argparse.ArgumentParser(description='Task-selected physicochemical derivations with declared methods and provenance.')
    parser.add_argument('--set', required=True, help='directory containing analysis input CSVs')
    parser.add_argument('--out', required=True, help='task directory without existing calculation artifacts')
    parser.add_argument('--tables', help='comma-separated selected table names; default: existing supported CSVs')
    parser.add_argument('--mapping', help='JSON object: table name -> canonical field -> {column, scale?, source_unit?, target_unit?}')
    parser.add_argument('--release-protocol', choices=['equal-volume-replacement', 'no-replacement', 'full-exchange'])
    parser.add_argument('--strain-window', help='explicit fit window in strain percent, e.g. 10,20; no default')
    parser.add_argument('--viscosity-window-s', type=float, default=30)
    parser.add_argument('--strict', action='store_true', help='exit nonzero for failed tables or absent requested inputs')
    args = parser.parse_args()
    if not os.path.isdir(args.set):
        parser.error('input directory does not exist')
    if os.path.exists(args.out) and not os.path.isdir(args.out):
        parser.error('output path is not a directory')
    if any(os.path.lexists(os.path.join(args.out, name)) for name in ('metrics.csv', 'formulation.json', 'audit.md')):
        parser.error('calculation artifacts already exist; use a new task/revision directory')
    if not math.isfinite(args.viscosity_window_s) or args.viscosity_window_s <= 0:
        parser.error('viscosity window must be positive and finite')
    try:
        args.strain_window = None if args.strain_window is None else tuple(float(v) for v in args.strain_window.split(','))
        if args.strain_window is not None and (len(args.strain_window) != 2 or not all(math.isfinite(v) for v in args.strain_window) or args.strain_window[0] >= args.strain_window[1]):
            raise ValueError('expected two finite increasing bounds')
        requested = list(dict.fromkeys(v.strip() for v in args.tables.split(','))) if args.tables else [name for name in TABLES if os.path.isfile(os.path.join(args.set, name + '.csv'))]
        if not requested or any(name not in TABLES for name in requested):
            raise ValueError('no supported table selected, or unknown table name')
        mapping = {}
        if args.mapping:
            with open(args.mapping, encoding='utf-8') as handle:
                mapping = json.load(handle)
            if not isinstance(mapping, dict) or any(name not in TABLES for name in mapping):
                raise ValueError('mapping must be an object keyed by supported table names')
    except (ValueError, OSError) as error:
        parser.error(str(error))

    metrics, metric_records = [], []
    audit = {'tables': {}, 'notes': [], 'missingTables': [], 'failedTables': [], 'unselectedTables': [name for name in TABLES if name not in requested]}
    for name in requested:
        path = os.path.abspath(os.path.join(args.set, name + '.csv'))
        if not os.path.isfile(path):
            audit['missingTables'].append(name)
            continue
        contract = TABLES[name]
        entry = {'file': path, 'sha256': sha256(path), 'formula': contract['formula']}
        try:
            columns, rows = read_rows(path)
            entry.update(rows=len(rows), columns=columns, mapping=mapping.get(name, {}))
            columns, rows, declared = apply_mapping(columns, rows, mapping.get(name, {}))
            entry['mapping'] = declared
            missing = [column for column in contract['required'] if column not in columns]
            if missing:
                raise ValueError('缺少必需列：' + ', '.join(missing))
            if not rows:
                raise ValueError('empty table')
            identities = by_sample(rows)
            options = argparse.Namespace(**vars(args), path=path)
            table_metrics = []
            notes = DERIVERS[name](rows, options, table_metrics)
            # Only successful tables contribute metrics; failed partial calculations are discarded.
            metrics.extend(table_metrics)
            for group, sample, metric, value, unit in table_metrics:
                source_rows = options.metric_source_rows[(group, sample, metric)] if hasattr(options, 'metric_source_rows') else [r['_source_row'] for r in identities[(group, sample)]]
                metric_records.append({'group': group, 'sample': sample, 'metric': metric, 'value': value, 'unit': unit,
                                       'source': {'file': path, 'sha256': entry['sha256'], 'rows': source_rows}})
            # Preserve extra condition/composition/independence columns without interpreting them.
            entry['metadata'] = [{key: value for key, value in row.items() if key not in contract['required']} |
                                 {'group': row['group'], 'sample_id': row['sample_id']} for row in rows]
            entry['status'] = 'ok'
            if notes:
                audit['notes'].extend(notes)
        except (ValueError, OSError) as error:
            entry.update(status='failed', error=str(error))
            audit['failedTables'].append(name)
        audit['tables'][name] = entry

    audit['metrics'] = {}
    for group, sample, metric, value, unit in metrics:
        entry = audit['metrics'].setdefault(metric, {'unit': unit, 'groups': [], 'recordedSampleCounts': {}})
        if group not in entry['groups']:
            entry['groups'].append(group)
    for metric, entry in audit['metrics'].items():
        entry['groups'].sort()
        for group in entry['groups']:
            entry['recordedSampleCounts'][group] = len({sample for g, sample, m, v, _ in metrics if g == group and m == metric and v is not None})
    audit['independentUnitRule'] = '行数是读数数；记录样品数按组内 sample_id 去重，不能自动解释为独立 n。须由实验设计确认技术重复、批次、配对和时间关系后再统计。'
    summary = {'tool': TOOL, 'toolVersion': VERSION, 'generatedAt': datetime.now(timezone.utc).isoformat(),
               'set': os.path.abspath(args.set),
               'parameters': {'tables': requested, 'strainWindowPercent': list(args.strain_window) if args.strain_window else None,
                              'viscosityWindowS': args.viscosity_window_s, 'releaseProtocol': args.release_protocol,
                              'mapping': {'file': os.path.abspath(args.mapping), 'sha256': sha256(args.mapping)} if args.mapping else None},
               'metrics': metric_records, 'audit': audit}
    os.makedirs(args.out, exist_ok=True)
    with open(os.path.join(args.out, 'metrics.csv'), 'w', encoding='utf-8', newline='') as handle:
        writer = csv.writer(handle)
        writer.writerow(['group', 'sample_id', 'metric', 'value', 'unit'])
        for group, sample, metric, value, unit in sorted(metrics, key=lambda row: row[:3]):
            writer.writerow([group, sample, metric, '' if value is None else f'{value:.6g}', unit])
    with open(os.path.join(args.out, 'formulation.json'), 'w', encoding='utf-8') as handle:
        json.dump(summary, handle, ensure_ascii=False, indent=2, allow_nan=False)
    lines = ['# 配方与理化指标计算核对', '', f'- 工具：{TOOL} v{VERSION}', f"- 输入目录：{summary['set']}", f"- 所选表：{', '.join(requested)}"]
    if args.strain_window:
        lines.append(f'- 模量窗口：{args.strain_window[0]:g}–{args.strain_window[1]:g}% 应变')
    lines += ['', '| 表 | 状态 | 行数 | 定义 | 输入哈希 |', '|---|---|---|---|---|']
    for name, entry in audit['tables'].items():
        lines.append(f"| {name} | {entry.get('error') or 'ok'} | {entry.get('rows', '?')} | {entry['formula']} | {entry['sha256']} |")
    if audit['missingTables']:
        lines += ['', '缺少本任务所需的表：' + ', '.join(audit['missingTables'])]
    if audit['failedTables']:
        lines += ['', '**失败的表：' + ', '.join(audit['failedTables']) + '**（未猜测缺失含义；该表不贡献部分指标）']
    if audit['unselectedTables']:
        lines += ['', '本次未选表（不视为缺少必要数据）：' + ', '.join(audit['unselectedTables'])]
    lines += ['', '## 方法与限制', ''] + ['- ' + note for note in audit['notes']]
    lines += ['', '## 样品与统计', '', audit['independentUnitRule'], '保留 group、sample_id、时间、批次与配对信息；确认设计适用后才按共享 statistics 技能调用统计工具。字段映射、条件元数据与指标来源行号见 formulation.json。', '']
    with open(os.path.join(args.out, 'audit.md'), 'w', encoding='utf-8') as handle:
        handle.write('\n'.join(lines))
    print(f'{TOOL} v{VERSION}: {len(metrics)} metric rows from {len(audit["tables"])} tables -> {args.out}')
    for metric, entry in audit['metrics'].items():
        print(f"  {metric}: recorded sample counts by group {entry['recordedSampleCounts']} (independence not confirmed)")
    if audit['missingTables']:
        print('  missing requested tables: ' + ', '.join(audit['missingTables']))
    if audit['failedTables']:
        print('  FAILED tables: ' + ', '.join(audit['failedTables']))
    return 1 if args.strict and (audit['failedTables'] or audit['missingTables']) else 0


if __name__ == '__main__':
    sys.exit(main())

#!/usr/bin/env python3
"""Independent check of a conclusion table before delivery.

A conclusion table (CSV, one conclusion per row) is split into review packets. Each packet goes to a reviewer who
did not write the conclusions; the reviewer re-reads the cited raw data and records one verdict per row. The author
then handles every row that is not `ok` and closes it. `status` shows what is still open.

  claimcheck.py --dir analysis/review split --table TABLE.csv [--parts 3] [--by COLUMN]
  claimcheck.py --dir analysis/review add --row ID --verdict ok|revise|unsupported --note "..." [--fix "..."] [--by NAME]
  claimcheck.py --dir analysis/review missing --note "comparison the data allow but the table lacks" [--by NAME]
  claimcheck.py --dir analysis/review close --row ID|M1 --note "what was changed"
  claimcheck.py --dir analysis/review status

Verdicts: ok = numbers, direction, unit of analysis and wording all match the cited data; revise = the conclusion
stands in part but a number, direction, test, unit of analysis or strength is wrong (give --fix); unsupported = the
statement goes beyond the data (e.g. an effect is attributed to a component, pathway or condition that was not
tested on its own).
"""
import argparse, csv, fcntl, json, sys
from pathlib import Path


def load(d):
    p = d / 'review.json'
    return json.loads(p.read_text(encoding='utf-8')) if p.exists() else {'rows': {}, 'parts': {}, 'findings': [], 'missing': []}


def save(d, s):
    (d / 'review.json').write_text(json.dumps(s, ensure_ascii=False, indent=1), encoding='utf-8')


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--dir', default='analysis/review'); sp = ap.add_subparsers(dest='cmd', required=True)
    p = sp.add_parser('split'); p.add_argument('--table', required=True); p.add_argument('--parts', type=int, default=3); p.add_argument('--by')
    p = sp.add_parser('add'); p.add_argument('--row', required=True); p.add_argument('--verdict', required=True, choices=['ok', 'revise', 'unsupported'])
    p.add_argument('--note', default=''); p.add_argument('--fix', default=''); p.add_argument('--by', default='')
    p = sp.add_parser('missing'); p.add_argument('--note', required=True); p.add_argument('--by', default='')
    p = sp.add_parser('close'); p.add_argument('--row', required=True); p.add_argument('--note', default='')
    sp.add_parser('status')
    a = ap.parse_args(); d = Path(a.dir); d.mkdir(parents=True, exist_ok=True)
    with open(d / '.lock', 'w') as lk:
        fcntl.flock(lk, fcntl.LOCK_EX); s = load(d)
        if a.cmd == 'split':
            with open(a.table, newline='', encoding='utf-8-sig') as f:
                rows = list(csv.DictReader(f))
            if not rows: sys.exit('table has no rows')
            idc = next((c for c in rows[0] if c.strip().lower() in ('id', '编号')), list(rows[0])[0])
            if a.by and a.by in rows[0]: rows.sort(key=lambda r: r[a.by])
            n = max(1, min(a.parts, len(rows))); size = -(-len(rows) // n)
            s = {'rows': {}, 'parts': {}, 'findings': [], 'missing': [], 'table': a.table}
            for k in range(n):
                chunk = rows[k * size:(k + 1) * size]
                if not chunk: continue
                s['parts'][str(k + 1)] = [r[idc] for r in chunk]
                for r in chunk: s['rows'][r[idc]] = None
                t = [f'# 复核包 {k + 1}（共 {n} 包，结论表 {a.table}）', '',
                     '你没有参与写这些结论。逐条打开它引用的原始数据重新核对：数值与方向、独立单位与 n、统计方法、措辞是否超出数据（把效应归因于某个组分、通路或条件时，该组分、通路或条件是否有单独的数据）。不凭结论表或报告的转述判断。',
                     f'每条用 `claimcheck.py --dir {a.dir} add --row <编号> --verdict ok|revise|unsupported --note "依据" [--fix "改后的说法"]` 记录；原始数据的设计允许、但表中没有的比较，用 `missing --note` 记录。', '']
                for r in chunk:
                    t.append(f'## {r[idc]}'); t += [f'- {c}: {v}' for c, v in r.items() if c != idc]; t.append('')
                (d / f'part-{k + 1}.md').write_text('\n'.join(t), encoding='utf-8')
            save(d, s); print(f'{len(rows)} 条结论分为 {len(s["parts"])} 包：' + ', '.join(str(d / f'part-{k}.md') for k in s['parts']))
        elif a.cmd == 'add':
            if a.row not in s['rows']: sys.exit(f'unknown row {a.row}; rows: {", ".join(s["rows"])}')
            f = {'row': a.row, 'verdict': a.verdict, 'note': a.note, 'fix': a.fix, 'by': a.by, 'closed': a.verdict == 'ok'}
            s['rows'][a.row] = a.verdict; s['findings'] = [x for x in s['findings'] if x['row'] != a.row] + [f]; save(d, s); print('recorded', a.row, a.verdict)
        elif a.cmd == 'missing':
            s['missing'].append({'id': f'M{len(s["missing"]) + 1}', 'note': a.note, 'by': a.by, 'closed': False}); save(d, s); print('recorded', s['missing'][-1]['id'])
        elif a.cmd == 'close':
            hit = [x for x in s['findings'] if x['row'] == a.row] + [x for x in s['missing'] if x['id'] == a.row]
            if not hit: sys.exit(f'nothing to close for {a.row}')
            for x in hit: x['closed'] = True; x['resolution'] = a.note
            save(d, s); print('closed', a.row)
        else:
            todo = [r for r, v in s['rows'].items() if v is None]
            op = [x for x in s['findings'] if not x['closed']] + [x for x in s['missing'] if not x['closed']]
            print(f'结论 {len(s["rows"])} 条：已复核 {len(s["rows"]) - len(todo)}，未复核 {len(todo)}；待处理问题 {len(op)}')
            if todo: print('未复核：' + ', '.join(todo))
            for x in op:
                print(f"- {x.get('row') or x['id']} [{x.get('verdict', 'missing')}] {x['note']}" + (f" → 建议：{x['fix']}" if x.get('fix') else '') + (f"（{x['by']}）" if x.get('by') else ''))
            if not op and not todo: print('复核完成，没有待处理问题。')


if __name__ == '__main__':
    main()

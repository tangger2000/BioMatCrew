#!/usr/bin/env python3
"""Evidence ledger for a multi-round research task: questions, evidence layers, data received, the comparisons each
dataset supports, and the conclusion drawn for every comparison. Shows what is still missing before resources are
spent and exports the conclusion table at any time. Standard library only; state is one JSON file.

usage: ledger.py [--dir analysis/ledger] <command> ...
  init [--layers "材料与理化,力学,..."]          start a ledger (default layers below)
  deliver [--csv PATH] [--md PATH] [--columns "目标列=字段,..."]
                                                  keep these files rewritten after every change (delivery guard);
                                                  --columns maps the output columns to ledger fields (layer, data,
                                                  source, comparison, statement, result, strength, numbers, caveat, by)
  question <id> <text> [--layers L1,L2]           add or update a research question
  plan <text> --layer L [--questions Q1] [--cost N]  record a planned acquisition (not yet received)
  data <id> --layer L --source PATH [--questions Q1,Q2] [--design TEXT] [--comparisons "A vs B; C vs B"]
                                                  register received data and the comparisons its design allows
  conclude <data-id> --comparison TEXT --statement TEXT [--result up|down|none|mixed|unclear]
           [--strength 充分|部分|不足|不成立] [--numbers TEXT] [--caveat TEXT]
                                                  record the conclusion for one comparison (a null result is a result)
  gaps                                            layers / questions without data, data and comparisons without conclusion
  status                                          counts and gaps in one screen
  export [--csv PATH] [--md PATH]                 write the conclusion table (always possible, even mid-task)
  review [--layer L]                              numbered conclusions with their data, design and source, for checking
  flag <n> --issue TEXT [--by NAME]               record a problem found when checking conclusion n
  resolve <n> [--note TEXT]                       mark the issues of conclusion n as handled
Several agents may share one ledger directory (main agent and specialists working in parallel): every change is
made under a file lock; use --by to record who wrote a conclusion or an issue.
"""
import argparse, contextlib, csv, fcntl, json, sys, time
from pathlib import Path

LAYERS = ['材料与理化', '力学', '降解与释放', '安全性与相容性', '体外功能', '体内修复', '机制']


@contextlib.contextmanager
def locked(d):
    Path(d).mkdir(parents=True, exist_ok=True)
    with open(Path(d) / '.lock', 'w') as f:
        fcntl.flock(f, fcntl.LOCK_EX)
        try:
            yield
        finally:
            fcntl.flock(f, fcntl.LOCK_UN)


def load(d):
    p = Path(d) / 'ledger.json'
    if not p.exists():
        sys.exit(f'no ledger in {d}: run "ledger.py --dir {d} init" first')
    return json.loads(p.read_text(encoding='utf-8'))


def save(d, s):
    Path(d).mkdir(parents=True, exist_ok=True)
    s['updated'] = time.strftime('%Y-%m-%dT%H:%M:%S')
    tmp = Path(d) / 'ledger.json.tmp'
    tmp.write_text(json.dumps(s, ensure_ascii=False, indent=1), encoding='utf-8'); tmp.replace(Path(d) / 'ledger.json')


def items(text):
    return [x.strip() for x in str(text or '').replace('；', ';').replace('，', ',').replace('、', ',').replace(';', ',').split(',') if x.strip()]


def comps(text):
    return [x.strip() for x in str(text or '').replace('；', ';').split(';') if x.strip()]


def gaps(s):
    out = []
    have = {d['layer'] for d in s['data'].values()}
    planned = {p['layer'] for p in s['plans'] if not p.get('done')}
    for L in s['layers']:
        if L not in have:
            out.append(f"layer without data: {L}" + (' (planned)' if L in planned else ''))
    for q, Q in s['questions'].items():
        if not any(q in d['questions'] for d in s['data'].values()):
            out.append(f"question without data: {q} {Q['text'][:60]}")
    for i, d in s['data'].items():
        cs = [c for c in s['conclusions'] if c['data'] == i]
        if not cs:
            out.append(f"data without conclusion: {i} ({d['layer']}) {d['source']}")
        done = {c['comparison'] for c in cs}
        for c in d['comparisons']:
            if c not in done:
                out.append(f"comparison without conclusion: {i}: {c}")
    for n, c in enumerate(s['conclusions'], 1):
        for x in c.get('issues', []):
            if not x.get('resolved'):
                out.append(f"open issue on conclusion {n} ({c['data']}: {c['comparison']}): {x['issue']}")
    return out


COLS = ['layer', 'data', 'source', 'comparison', 'statement', 'result', 'strength', 'numbers', 'caveat']


def table(s):
    rows = [{'layer': s['data'][c['data']]['layer'], 'source': s['data'][c['data']]['source'], **c} for c in s['conclusions']]
    order = {L: i for i, L in enumerate(s['layers'])}
    rows.sort(key=lambda r: (order.get(r['layer'], 99), r['data']))
    return rows


def write(rows, csv_path=None, md_path=None, columns=None):
    cols = [(c, c) for c in COLS]
    if columns:
        cols = [tuple(x.split('=', 1)) if '=' in x else (x, x) for x in columns.split(',') if x.strip()]
    out = [{k: str(r.get(f, '')) for k, f in cols} for r in rows]
    names = [k for k, _ in cols]
    if csv_path:
        Path(csv_path).parent.mkdir(parents=True, exist_ok=True)
        tmp = Path(str(csv_path) + '.tmp')
        with open(tmp, 'w', newline='', encoding='utf-8') as f:
            w = csv.DictWriter(f, fieldnames=names); w.writeheader(); w.writerows(out)
        tmp.replace(csv_path)
    if md_path:
        Path(md_path).parent.mkdir(parents=True, exist_ok=True)
        Path(md_path).write_text('| ' + ' | '.join(names) + ' |\n|' + '---|' * len(names) + '\n' + ''.join(
            '| ' + ' | '.join(r[k].replace('|', '/').replace('\n', ' ') for k in names) + ' |\n' for r in out), encoding='utf-8')


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--dir', default='analysis/ledger')
    sp = ap.add_subparsers(dest='cmd', required=True)
    p = sp.add_parser('init'); p.add_argument('--layers')
    p = sp.add_parser('deliver'); p.add_argument('--csv'); p.add_argument('--md'); p.add_argument('--columns')
    p = sp.add_parser('question'); p.add_argument('id'); p.add_argument('text'); p.add_argument('--layers')
    p = sp.add_parser('plan'); p.add_argument('text'); p.add_argument('--layer', required=True); p.add_argument('--questions'); p.add_argument('--cost')
    p = sp.add_parser('data'); p.add_argument('id'); p.add_argument('--layer', required=True); p.add_argument('--source', required=True)
    p.add_argument('--questions'); p.add_argument('--design', default=''); p.add_argument('--comparisons')
    p = sp.add_parser('conclude'); p.add_argument('data'); p.add_argument('--comparison', required=True); p.add_argument('--statement', required=True)
    p.add_argument('--result', default='unclear', choices=['up', 'down', 'none', 'mixed', 'unclear'])
    p.add_argument('--strength', default='部分'); p.add_argument('--numbers', default=''); p.add_argument('--caveat', default='')
    p.add_argument('--by', default='')
    sp.add_parser('gaps'); sp.add_parser('status')
    p = sp.add_parser('review'); p.add_argument('--layer')
    p = sp.add_parser('flag'); p.add_argument('n', type=int); p.add_argument('--issue', required=True); p.add_argument('--by', default='')
    p = sp.add_parser('resolve'); p.add_argument('n', type=int); p.add_argument('--note', default='')
    p = sp.add_parser('export'); p.add_argument('--csv'); p.add_argument('--md')
    a = ap.parse_args(); d = a.dir
    with locked(d):
        run(a, d)


def run(a, d):

    if a.cmd == 'init':
        if (Path(d) / 'ledger.json').exists():
            print(f'ledger already exists in {d}; nothing changed'); return
        save(d, {'layers': items(a.layers) or LAYERS, 'questions': {}, 'plans': [], 'data': {}, 'conclusions': []})
        print(f"ledger created in {d}; layers: {'、'.join(items(a.layers) or LAYERS)}"); return
    s = load(d)
    if a.cmd == 'question':
        s['questions'][a.id] = {'text': a.text, 'layers': items(a.layers)}
        for L in items(a.layers):
            if L not in s['layers']:
                s['layers'].append(L)
    elif a.cmd == 'plan':
        s['plans'].append({'text': a.text, 'layer': a.layer, 'questions': items(a.questions), 'cost': a.cost, 'done': False})
        if a.layer not in s['layers']:
            s['layers'].append(a.layer)
    elif a.cmd == 'data':
        s['data'][a.id] = {'layer': a.layer, 'source': a.source, 'questions': items(a.questions), 'design': a.design, 'comparisons': comps(a.comparisons)}
        if a.layer not in s['layers']:
            s['layers'].append(a.layer)
        for pl in s['plans']:
            if pl['layer'] == a.layer:
                pl['done'] = True
    elif a.cmd == 'conclude':
        if a.data not in s['data']:
            sys.exit(f'unknown data id {a.data}; register it with "data" first')
        new = {'data': a.data, 'comparison': a.comparison, 'statement': a.statement, 'result': a.result,
               'strength': a.strength, 'numbers': a.numbers, 'caveat': a.caveat, 'by': a.by}
        old = next((i for i, c in enumerate(s['conclusions']) if c['data'] == a.data and c['comparison'] == a.comparison), None)
        if old is None:
            s['conclusions'].append(new)
        else:  # revision keeps its number and its issue history
            s['conclusions'][old] = {**new, 'issues': s['conclusions'][old].get('issues', []), 'revised': True}
        if a.comparison not in s['data'][a.data]['comparisons']:
            s['data'][a.data]['comparisons'].append(a.comparison)
    elif a.cmd in ('flag', 'resolve'):
        if not 1 <= a.n <= len(s['conclusions']):
            sys.exit(f'no conclusion {a.n}; see review')
        c = s['conclusions'][a.n - 1]
        if a.cmd == 'flag':
            c.setdefault('issues', []).append({'issue': a.issue, 'by': a.by, 'resolved': False})
        else:
            for x in c.get('issues', []):
                x['resolved'] = True; x['note'] = a.note
    elif a.cmd == 'review':
        for n, c in enumerate(s['conclusions'], 1):
            dd = s['data'][c['data']]
            if a.layer and dd['layer'] != a.layer:
                continue
            print(f"[{n}] {dd['layer']} | {c['data']} ({dd['source']}; {dd['design']}) | {c['comparison']}: {c['statement']} "
                  f"[{c['result']}, {c['strength']}] {c['numbers']}" + (f" | caveat: {c['caveat']}" if c['caveat'] else '')
                  + ''.join(f" | ISSUE{' (resolved)' if x.get('resolved') else ''}: {x['issue']}" for x in c.get('issues', [])))
        return
    elif a.cmd in ('gaps', 'status'):
        g = gaps(s)
        if a.cmd == 'status':
            print(f"questions {len(s['questions'])}, data {len(s['data'])}, conclusions {len(s['conclusions'])}, "
                  f"open plans {sum(not p['done'] for p in s['plans'])}")
            for L in s['layers']:
                n = sum(1 for x in s['data'].values() if x['layer'] == L)
                k = sum(1 for c in s['conclusions'] if s['data'][c['data']]['layer'] == L)
                print(f"  {L}: data {n}, conclusions {k}")
        print('\n'.join(g) if g else 'no gaps recorded')
        return
    elif a.cmd == 'export':
        rows = table(s); write(rows, a.csv, a.md)
        print(f"{len(rows)} conclusions exported" + (f"; {len(gaps(s))} open gaps (run gaps)" if gaps(s) else ''))
        return
    elif a.cmd == 'deliver':
        s['deliver'] = {'csv': a.csv, 'md': a.md, 'columns': a.columns}
    save(d, s)
    dv = s.get('deliver')
    if dv and s['conclusions']:
        write(table(s), dv.get('csv'), dv.get('md'), dv.get('columns'))
    g = gaps(s)
    print(f"ok; open gaps: {len(g)}" + (f" (first: {g[0]})" if g else ''))


if __name__ == '__main__':
    main()

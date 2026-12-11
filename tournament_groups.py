"""Таблицы групп и зависимости расписания; не изменяет начатые матчи."""
from collections import Counter, defaultdict
import re


def mid(time):
    return 'kb-2026-12-13-' + time.replace(':', '')


def seed(group, rank):
    return dict(group=group, rank=rank)


def prior(time, result='winner'):
    return dict(match=mid(time), result=result)


KB_SOURCES = {
    mid('15:00'): (seed('А', 1), seed('Б', 2)),
    mid('15:15'): (seed('В', 1), seed('Г', 2)),
    mid('15:30'): (seed('А', 1), seed('Б', 2)),
    mid('15:45'): (seed('Б', 1), seed('А', 2)),
    mid('16:00'): (seed('Б', 1), seed('А', 2)),
    mid('16:15'): (seed('Г', 1), seed('В', 2)),
    mid('16:30'): (prior('15:00'), prior('15:15')),
    mid('16:45'): (prior('16:00'), prior('16:15')),
    mid('17:00'): (prior('15:30', 'loser'), prior('15:45', 'loser')),
    mid('17:15'): (prior('16:30', 'loser'), prior('16:45', 'loser')),
    mid('17:30'): (prior('15:30'), prior('15:45')),
    mid('17:45'): (prior('16:30'), prior('16:45')),
}


def division(m):
    return (m.get('competition') or m.get('court') or '', m.get('gender') or '')


def group_name(m):
    match = re.fullmatch(r'Группа\s+(.+)', m.get('label', '').strip(), flags=re.IGNORECASE)
    return match[1].strip().upper() if match and m.get('kind') != 'ceremony' else ''


def group_table(games, order):
    ids = {m.get('team'+s+'Id') for m in games for s in ('A', 'B')} - {None, ''}
    stats = {tid: dict(teamId=tid, played=0, wins=0, losses=0, pointsFor=0, pointsAgainst=0, diff=0) for tid in ids}
    finished = []
    for m in games:
        a, b = m.get('teamAId'), m.get('teamBId')
        x, y = m.get('scoreA'), m.get('scoreB')
        w = m.get('winnerId')
        if m.get('status') != 'finished' or not (a and b and w in (a,b) and isinstance(x,int) and isinstance(y,int)):
            continue
        finished.append(m)
        for tid, scored, conceded in ((a,x,y),(b,y,x)):
            row = stats[tid]
            row['played'] += 1
            row['wins' if tid == w else 'losses'] += 1
            row['pointsFor'] += scored
            row['pointsAgainst'] += conceded
            row['diff'] += scored-conceded
    tied = defaultdict(set)
    for tid, row in stats.items():
        tied[row['wins']].add(tid)
    # Личные встречи: только матчи команд, имеющих равное общее число побед.
    h2h = Counter()
    for m in finished:
        a, b = m['teamAId'], m['teamBId']
        if b in tied[stats[a]['wins']]:
            h2h[m['winnerId']] += 1
    rows = sorted(stats.values(), key=lambda r: (-r['wins'], -h2h[r['teamId']], -r['pointsFor'], -r['diff'], order.get(r['teamId'], len(order)), r['teamId']))
    for i, row in enumerate(rows, 1):
        row['rank'] = i
    return rows, len(finished)


def refresh(tr):
    schedule = tr.get('schedule') or []
    order = {t['id']: i for i,t in enumerate(tr.get('teams') or [])}
    groups = defaultdict(list)
    for m in schedule:
        if m.get('id', '').startswith('kb-2026-12-'):
            m.setdefault('competition', 'supercup-2026' if m.get('edition') == 'supercup' else 'kb-2026')
            src = KB_SOURCES.get(m['id'])
            if src:
                for side, source in zip(('A', 'B'), src):
                    if 'source'+side not in m:
                        # Ранее введённая вручную пара не должна пропасть при миграции.
                        m['override'+side] = bool(m.get('team'+side+'Id'))
                        m['source'+side] = dict(source)
        group = group_name(m)
        if group:
            groups[(*division(m),group)].append(m)
    lookup = {}
    for key, games in sorted(groups.items()):
        rows, done = group_table(games, order)
        lookup[key] = dict(competition=key[0], gender=key[1], name=key[2], total=len(games), finished=done,
                           complete=done == len(games), courts=sorted({m.get('court') or '' for m in games}), rows=rows)
    tr['groups'] = list(lookup.values())
    games = {m['id']: m for m in schedule}
    for m in schedule:
        if m.get('status') != 'pending':
            continue
        for side in ('A','B'):
            src = m.get('source'+side)
            if not src or m.get('override'+side):
                continue
            tid = None
            if 'group' in src:
                g = lookup.get((*division(m),src['group']))
                if g and g['complete'] and len(g['rows']) >= src['rank']:
                    tid = g['rows'][src['rank']-1]['teamId']
            else:
                p = games.get(src['match'])
                if p and p.get('status') == 'finished' and p.get('winnerId'):
                    w = p['winnerId']
                    tid = w if src['result'] == 'winner' else p['teamBId'] if w == p['teamAId'] else p['teamAId']
            m['team'+side+'Id'] = tid

"""Редактируемое расписание независимо от дерева плей-офф."""
import datetime
import re
import uuid

from kurchatov_schedule import fixtures


def name_key(name):
    return ' '.join(name.split()).casefold()


def team_id(tr, name):
    key = name_key(name)
    for team in tr['teams']:
        if name_key(team.get('name') or '') == key:
            return team['id']
    tid = 'sched-team-' + uuid.uuid4().hex[:12]
    tr['teams'].append(dict(id=tid, name=name, short='', color='#d6262f', players=[]))
    return tid


def make_match(mid, fields):
    return dict(id=mid, status='pending', scoreA=None, scoreB=None, winnerId=None,
                mode='3x3', **fields)


def load_preset(tr):
    known = {m['id'] for m in tr['schedule']}
    for day, slot, a, b, label, gender, edition, kind, suffix in fixtures():
        mid = f'kb-2026-12-{day}-{slot.replace(":", "")}{suffix}'
        if mid in known:
            continue
        row = dict(date=f'2026-12-{day}', time=slot, label=label, gender=gender,
                   edition=edition, court='Корт 2', kind=kind)
        for side, name in (('A', a), ('B', b)):
            row['team' + side + 'Id'] = team_id(tr, name) if kind == 'match' else None
            row['hint' + side] = name if kind == 'template' else ''
        tr['schedule'].append(make_match(mid, row))


def save_slot(tr, b):
    mid = b.get('matchId')
    old = next((m for m in tr['schedule'] if m['id'] == mid), None)
    if mid and not old:
        raise ValueError('Слот не найден в расписании')
    if old and old['status'] != 'pending':
        raise ValueError('Менять можно только ожидающий слот')
    def text(key):
        return str(b.get(key) or '').strip()[:100]
    date, time, label, gender, edition = (text(k) for k in ('date', 'time', 'label', 'gender', 'edition'))
    if not re.fullmatch(r'\d{4}-\d{2}-\d{2}', date):
        raise ValueError('Укажите дату')
    datetime.date.fromisoformat(date)
    if not re.fullmatch(r'(?:[01]\d|2[0-3]):[0-5]\d', time):
        raise ValueError('Укажите время в формате ЧЧ:ММ')
    if len(gender) > 24 or edition not in ('kurchatov', 'supercup') or not label:
        raise ValueError('Проверьте этап, категорию и оформление')
    kind = 'ceremony' if b.get('ceremony') else 'match'
    def pick(side):
        # выбор из справочника по id важнее текста; пустой id = «авто по сетке»
        if kind == 'ceremony':
            return '', None
        if side + 'Id' in b:
            tid = text(side + 'Id')
            if not tid:
                return '', None
            team = next((x for x in tr['teams'] if x.get('id') == tid), None)
            if not team:
                raise ValueError('Команда не найдена в справочнике')
            return team.get('name') or '', tid
        name = text(side.lower())
        return name, None
    (a, aid), (bb, bid) = pick('a'), pick('b')
    if (aid and aid == bid) or (a and not aid and not bid and name_key(a) == name_key(bb)):
        raise ValueError('Выберите две разные команды')
    if kind != 'ceremony' and not (a and bb):
        kind = 'template'
    fields = dict(date=date, time=time, label=label, gender=gender, edition=edition,
                  court=text('court') or 'Корт 2', kind=kind, teamAId=aid or (team_id(tr,a) if a else None),
                  teamBId=bid or (team_id(tr,bb) if bb else None),
                  hintA=text('hintA') if kind == 'template' and not a else '',
                  hintB=text('hintB') if kind == 'template' and not bb else '')
    if old:
        for side, name in (('A', a), ('B', bb)):
            if old.get('source'+side):
                fields['override'+side] = bool(name) if kind != 'ceremony' else True
                fields['hint'+side] = old.get('hint'+side, '')
        old.update(fields)
    else:
        tr['schedule'].append(make_match('sched-' + uuid.uuid4().hex[:12], fields))


def sync_names(tr):
    """Привязка по teamAId/teamBId: недостающие id достраиваются по точному названию,
    текстовые teamA/teamB держатся синхронными со справочником."""
    names = {t.get('id'): t.get('name') or '' for t in tr['teams']}
    for m in tr['schedule']:
        if m.get('kind') == 'ceremony':
            continue
        for side in ('A', 'B'):
            tid = m.get('team' + side + 'Id')
            if tid and tid not in names:
                tid = m['team' + side + 'Id'] = None
            if not tid and m.get('team' + side) and not m.get('source' + side):
                tid = m['team' + side + 'Id'] = team_id(tr, m['team' + side])
                names[tid] = m['team' + side]
            if tid:
                m['team' + side] = names[tid]

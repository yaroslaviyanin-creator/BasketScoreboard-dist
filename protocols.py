"""Хранилище протоколов матчей: один JSON-файл на матч в папке protocols/.

Файлы лежат отдельно от state.json, чтобы журнал событий и карта бросков
не раздували SSE-поток состояния.
"""
import json
import os
import re
import zlib

import fsutil

ID = re.compile(r'^[A-Za-z0-9._-]{1,120}$')
_BAD = re.compile(r'[^A-Za-z0-9._-]')
_RESERVED = {'CON', 'PRN', 'AUX', 'NUL', *('COM%d' % i for i in range(1, 10)), *('LPT%d' % i for i in range(1, 10))}
_ROW_CACHE = {}   # key -> (mtime_ns, size, строка списка)


def valid(mid):
    return isinstance(mid, str) and 0 < len(mid) <= 200 and '\x00' not in mid


def key(mid):
    """Имя файла без расширения. Безопасные id остаются как есть; запрещённые в Windows символы
    (: * ? " < > | \\ /), зарезервированные имена и хвост из точек заменяются, к имени добавляется crc32 исходного id."""
    if not valid(mid):
        raise ValueError('Некорректный идентификатор матча')
    if ID.fullmatch(mid) and mid.upper().split('.')[0] not in _RESERVED and not mid.endswith('.') and mid not in ('.', '..'):
        return mid
    safe = _BAD.sub('_', mid).strip('.') or 'match'
    return '%s~%08x' % (safe[:100], zlib.crc32(mid.encode('utf-8')))


def _path(folder, mid):
    return os.path.join(folder, key(mid) + '.json')


def write(folder, mid, doc):
    path = _path(folder, mid)
    os.makedirs(folder, exist_ok=True)
    fsutil.write_text_atomic(path, json.dumps(doc, ensure_ascii=False))


def read(folder, mid):
    try:
        with open(_path(folder, mid), 'r', encoding='utf-8-sig') as f:
            return json.load(f)
    except (FileNotFoundError, ValueError):
        return None


def ids(folder):
    try:
        names = os.listdir(folder)
    except FileNotFoundError:
        return set()
    return {n[:-5] for n in names if n.endswith('.json')}


def row(doc):
    """Компактная строка для списка: без событий и составов."""
    meta = doc.get('meta') or {}
    fin = doc.get('finalScore')
    a = meta.get('teamA') or {}
    b = meta.get('teamB') or {}
    return {
        'id': doc.get('id'), 'savedAt': doc.get('savedAt'), 'reason': doc.get('reason'),
        'finished': bool(doc.get('finished')), 'manualOnly': bool(doc.get('manualOnly')),
        'scoreEdited': bool(doc.get('scoreEdited')),
        'date': meta.get('date', ''), 'time': meta.get('time', ''), 'court': meta.get('court', ''),
        'stage': meta.get('stage', ''), 'gender': meta.get('gender', ''), 'mode': meta.get('mode', ''),
        'teamA': a.get('name', ''), 'teamB': b.get('name', ''),
        'scoreA': fin['A'] if fin else doc.get('scoreA'),
        'scoreB': fin['B'] if fin else doc.get('scoreB'),
    }


def listing(folder):
    rows, seen = [], set()
    for mid in sorted(ids(folder)):
        path = os.path.join(folder, mid + '.json')
        try:
            st = os.stat(path)
        except OSError:
            continue
        key = (st.st_mtime_ns, st.st_size)
        cached = _ROW_CACHE.get(mid)
        if cached and cached[0] == key:
            rows.append(cached[1])
        else:
            try:
                with open(path, 'r', encoding='utf-8-sig') as f:
                    doc = json.load(f)
            except (OSError, ValueError):
                doc = None
            if not doc:
                continue
            r = row(doc)
            _ROW_CACHE[mid] = (key, r)
            rows.append(r)
        seen.add(mid)
    for mid in list(_ROW_CACHE):
        if mid not in seen:
            del _ROW_CACHE[mid]
    rows.sort(key=lambda r: (r['date'] or '', r['time'] or '', r['savedAt'] or 0), reverse=True)
    return rows

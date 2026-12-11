#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Баскетбольное табло 3x3 / 5x5 — локальный сервер.

Только стандартная библиотека Python 3 (Windows / macOS).
Один сервер хранит состояние матча (state.json), ведёт часы (общее время и время атаки),
журнал событий статистики и рассылает всё пультам и выводам через Server-Sent Events.

Страницы:
  /              — список страниц и адреса для других ноутбуков
  /timer.html    — судья 1: время игры и атаки
  /stats.html    — судья 2: статистика игроков
  /graphics.html — титровальщик: плашки в эфир
  /setup.html    — подготовка матча: команды, составы, оформление, экран
  /led.html      — ЛЭД-экран в зале (любое разрешение)
  /overlay.html  — плашки для OBS / vMix (прозрачный фон)
  /boxscore.html — протокол матча (печать / Excel)
"""
import base64
import copy
import csv
import io
import ipaddress
import json
import os
import re
import socket
import subprocess
import sys
import threading
import time
import webbrowser
import zipfile
import mimetypes
import xml.etree.ElementTree as ET
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from urllib.parse import urlparse, quote

import fsutil
import gtzip
import tournament_schedule
import tournament_groups
import protocols

# Windows: кодовая страница консоли (cp866/cp1251) не должна ронять print() с кириллицей
for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding='utf-8', errors='replace')
    except (AttributeError, ValueError, OSError):
        pass
# Windows берёт типы файлов из реестра: там .js/.css/.svg бывают text/plain, и браузер блокирует скрипты
for _ext, _type in (('.js', 'text/javascript'), ('.mjs', 'text/javascript'), ('.css', 'text/css'), ('.json', 'application/json'),
                    ('.svg', 'image/svg+xml'), ('.html', 'text/html'), ('.woff2', 'font/woff2'), ('.woff', 'font/woff'),
                    ('.otf', 'font/otf'), ('.ttf', 'font/ttf'), ('.png', 'image/png'), ('.jpg', 'image/jpeg'), ('.webp', 'image/webp')):
    mimetypes.add_type(_type, _ext)

ROOT = os.path.dirname(os.path.abspath(__file__))
STATIC = os.path.join(ROOT, "web")
STATE_FILE = os.path.join(ROOT, "state.json")
UPLOADS = os.path.join(ROOT, "uploads")
THEMES = os.path.join(ROOT, "themes")
GTZIP = os.path.join(UPLOADS, "gtzip")
PROTOCOLS = os.path.join(ROOT, "protocols")
PORT = int(os.environ.get("BASKET_PORT", "8775"))

LOCK = threading.RLock()
COND = threading.Condition(LOCK)
DIRTY = False


def now_ms():
    return int(time.time() * 1000)


# ---------------------------------------------------------------- состояние

def empty_team(name, short, color):
    return {"name": name, "short": short, "city": "", "color": color, "color2": "#ffffff",
            "logo": "", "coach": "", "players": []}


SC_PLATES = ("intro", "rosters2", "roster1", "bug", "schedule", "persona", "result", "refview", "timer",
             "groups", "standings", "judges")
# оформление: titler (graphics.edition) и табло (settings.edition) независимы друг от друга
EDITIONS = ("supercup", "kurchatov")


def norm_edition(v):
    """Старые значения: cup → kurchatov, super → supercup."""
    v = str(v or "").strip().lower()
    if v in ("super", "supercup"):
        return "supercup"
    return "kurchatov"


def default_groups():
    return [{"name": n, "rows": [{"team": "", "val": ""} for _ in range(5)]} for n in "ABCD"]


def default_standings():
    return {"title": "ПОЛОЖЕНИЕ", "stage": "", "left": [{"team": "", "val": ""} for _ in range(8)],
            "right": [{"team": "", "val": ""} for _ in range(8)]}


def default_sc():
    """Нативные плашки трансляции (тема «Суперкубок»), вывод — /gt-overlay.html."""
    blank_row = {"gender": "", "a": "", "b": "", "score": "", "time": "", "done": False}
    return {
        "live": [],          # id плашек в эфире: intro rosters2 roster1 bug schedule persona result refview timer
        "bug": {"caption": ""},
        "intro": {"city": "Челябинск", "title": "СУПЕРКУБОК\nРОССИИ\nПО БАСКЕТБОЛУ\n3Х3", "date": "", "tags": "Мужчины;Женщины"},
        "rosters": {"stage": "", "cityHome": "", "cityAway": "", "team": "home"},
        "schedule": {"mode": "auto", "source": "bracket", "title": "СУПЕРКУБОК РОССИИ 3Х3", "year": "2026",
                     "city": "Челябинск", "stage": "", "rows": [dict(blank_row) for _ in range(4)]},
        "persona": {"head": "", "name": "", "num": "", "role": "", "mid": "", "right": ""},
        "referees": [], "commentators": [],
        "result": {"override": "auto", "previewTitle": "Превью матча", "finalTitle": "Итоговый счёт",
                   "stage": "", "gender": "", "cityHome": "", "cityAway": ""},
        "refview": {"photo": "", "title": "СУДЕЙСКИЙ ПРОСМОТР"},
        "timer": {"until": 0, "pausedMs": 0, "label": "СЛЕДУЮЩИЙ МАТЧ", "seconds": 180},
        "groups": {"title": "ГРУППА", "list": default_groups()},
        "standings": default_standings(),
        "kb": {"judgesTitle": "СУДЕЙСКАЯ БРИГАДА", "resultsTitle": "КУРЧАТОВ БАСКЕТ", "rostersTitle": "СОСТАВЫ КОМАНД",
               "commentTitle": "КОММЕНТАТОРЫ", "groupsTitle": "ГРУППОВОЙ ЭТАП", "scale": 100},
    }


def default_state():
    return {
        "version": 1,
        "match": {
            "mode": "5x5",          # "5x5" | "3x3"
            "title": "", "venue": "", "date": "", "time": "", "gender": "", "stage": "",
            "periodMin": 10,        # длительность периода (5x5 — четверть, 3x3 — вся игра)
            "otMin": 5,             # овертайм (3x3 — 0: без времени, до 2 очков)
            "shotFull": 24, "shotShort": 14,
            "scoreLimit": 21,       # 3x3: игра до 21
            "finished": False,      # матч завершён (переключает плашку «Превью» → «Итоговый счёт»)
        },
        "teams": {"home": empty_team("Хозяева", "ХОЗ", "#d6262f"),
                  "away": empty_team("Гости", "ГОС", "#1f5fd6")},
        "clock": {
            "period": 1,
            "game": {"running": False, "remMs": 600000, "startAt": 0},
            "shot": {"running": False, "remMs": 24000, "startAt": 0, "expiredAt": 0},
            "arrow": "",            # стрелка владения: "" | "home" | "away"
            "preOtRemMs": 0,        # 3x3: остаток основного времени на момент ручного перехода в ОТ
        },
        "events": [],
        "nextId": 1,
        "graphics": {
            "scorebug": True, "autoScore": True, "autoFoul": True,
            "card": {"on": False, "team": "home", "player": ""},
            "lineup": {"on": False, "team": "home", "mode": "court"},
            "compare": False, "leaders": False,
            "summary": False,
            "timeout": {"on": False, "team": "home"},
            "title": {"on": False, "line1": "", "line2": ""},
            "sc": default_sc(),
            "edition": "supercup",   # оформление плашек титровальщика: supercup | kurchatov
            "selectedMatchId": None, # игра для титров из расписания; None = Live (матч на табло судей)
        },
        "settings": {
            "theme": "default",
            "led": {"w": 1920, "h": 1080, "showPlayers": True, "anim": True, "showShot": True},
            "overlay": {"w": 1920, "h": 1080},
            # время атаки из внешнего TXT (OCR): internal | txt
            "shotSource": "internal",
            "shotTxtPath": "",
            "shotTxtValue": None,       # секунды (число) или None — часы атаки выключены
            "shotTxtUpdatedAt": 0,      # мс, последнее успешное чтение файла
            "shotTxtStatus": "off",     # ok | stale | error | off
            # правый ЛЭД-экран (led-side.html)
            "sideLedWidth": 1280, "sideLedHeight": 256, "sideLedEnabled": True,
            "sideLedShowPoints": True, "sideLedShowFouls": True, "sideLedShowSubs": True,
            "sideLedEventDurationMs": 3500,
            "sideLedIdleMode": "tournament",   # tournament | nextMatch | players | blank
        },
        "tournament": {
            "title": "", "size": 4, "hasThirdPlace": True,
            "teams": [], "matches": [], "schedule": [], "groups": [], "activeMatchId": None,
        },
    }


def deep_fill(dst, src):
    """Добавляет недостающие ключи из src в dst (для старых state.json)."""
    for k, v in src.items():
        if k not in dst:
            dst[k] = copy.deepcopy(v)
        elif isinstance(v, dict) and isinstance(dst[k], dict):
            deep_fill(dst[k], v)


def load_state():
    st = default_state()
    if os.path.exists(STATE_FILE):
        try:
            with open(STATE_FILE, "r", encoding="utf-8-sig") as f:
                loaded = json.load(f)
            deep_fill(loaded, st)
            st = loaded
            tournament_groups.refresh(st['tournament'])
            tournament_schedule.sync_names(st['tournament'])
            gl = st['graphics']['sc']['groups']['list']
            while len(gl) < 4:
                gl.append({'name': '', 'rows': []})
            for group in gl:
                while len(group['rows']) < 5:
                    group['rows'].append({'team': '', 'val': ''})
            # Заменяем только прежние стандартные заголовки, не пользовательские.
            res = st["graphics"]["sc"]["result"]
            if res.get("previewTitle") == "Следующая игра":
                res["previewTitle"] = "Превью матча"
            if res.get("finalTitle") == "Игра завершена":
                res["finalTitle"] = "Итоговый счёт"
            # режимы оформления: cup → kurchatov, super → supercup (старые state.json)
            st["settings"]["edition"] = norm_edition(st["settings"].get("edition"))
            st["graphics"]["edition"] = norm_edition(st["graphics"].get("edition")) \
                if st["graphics"].get("edition") else "supercup"
        except Exception as e:  # noqa
            print("Не удалось прочитать state.json:", e)
    return st


STATE = load_state()


def save_state():
    with LOCK:
        data = json.dumps(STATE, ensure_ascii=False, indent=1)
        fsutil.write_text_atomic(STATE_FILE, data)
        return STATE["version"]


def bump():
    """Вызывать под LOCK после любого изменения."""
    global DIRTY
    STATE["version"] = STATE.get("version", 0) + 1
    DIRTY = True
    COND.notify_all()


def merge(dst, src):
    for k, v in src.items():
        if isinstance(v, dict) and isinstance(dst.get(k), dict):
            merge(dst[k], v)
        else:
            dst[k] = v


# ---------------------------------------------------------------- часы

def clk_rem(c, at=None):
    if not c["running"]:
        return c["remMs"]
    at = at or now_ms()
    return max(0, c["remMs"] - (at - c["startAt"]))


def clk_start(c, at):
    if not c["running"] and c["remMs"] > 0:
        c["running"] = True
        c["startAt"] = at


def clk_stop(c, at):
    if c["running"]:
        c["remMs"] = clk_rem(c, at)
        c["running"] = False


def clk_set(c, ms, at):
    c["remMs"] = max(0, int(ms))
    if c["running"]:
        c["startAt"] = at
        if c["remMs"] == 0:
            c["running"] = False


def regular_periods():
    return 1 if STATE["match"]["mode"] == "3x3" else 4


def period_len_ms(p):
    m = STATE["match"]
    if p <= regular_periods():
        return int(float(m["periodMin"]) * 60000)
    return int(float(m["otMin"]) * 60000)


def game_ms(at=None):
    """Сколько игрового времени прошло с начала матча (для минут игроков)."""
    ck = STATE["clock"]
    p = ck["period"]
    total = sum(period_len_ms(i) for i in range(1, p))
    ln = period_len_ms(p)
    if ln <= 0:
        g = ck["game"]
        live = max(0, (at or now_ms()) - g["startAt"]) if g["running"] else 0
        return total + g.get("otElapsed", 0) + live
    return total + max(0, ln - clk_rem(ck["game"], at))


def clock_action(b):
    ck = STATE["clock"]
    g, s = ck["game"], ck["shot"]
    at = now_ms()
    op = b.get("op")
    if op == "toggle":
        op = "stop" if g["running"] else "start"
    untimed = period_len_ms(ck["period"]) == 0
    if untimed and op in ("setGame", "adjGame"):
        raise ValueError("Овертайм проходит без обратного отсчёта")
    if op == "start":
        if untimed and not g["running"]:
            g.update(running=True, startAt=at)
        else:
            clk_start(g, at)
        if g["running"]:
            clk_start(s, at)
    elif op == "stop":
        if untimed and g["running"]:
            g["otElapsed"] = g.get("otElapsed", 0) + max(0, at - g["startAt"])
        clk_stop(g, at)
        clk_stop(s, at)
    elif op == "shotToggle":
        if s["running"]:
            clk_stop(s, at)
        else:
            clk_start(s, at)
    elif op == "shotReset":
        sec = int(b.get("sec") or STATE["match"]["shotFull"])
        clk_stop(s, at)
        s["remMs"] = sec * 1000
        s["expiredAt"] = 0
        if g["running"]:
            clk_start(s, at)
    elif op == "shotOff":
        clk_stop(s, at)
        s["remMs"] = 0
        s["expiredAt"] = 0
    elif op == "setGame":
        clk_set(g, b.get("ms", 0), at)
    elif op == "adjGame":
        clk_set(g, clk_rem(g, at) + int(b.get("ms", 0)), at)
    elif op == "setShot":
        clk_set(s, b.get("ms", 0), at)
        s["expiredAt"] = 0
    elif op == "adjShot":
        clk_set(s, clk_rem(s, at) + int(b.get("ms", 0)), at)
        s["expiredAt"] = 0
    elif op in ("nextPeriod", "prevPeriod", "setPeriod"):
        p = ck["period"]
        p = p + 1 if op == "nextPeriod" else p - 1 if op == "prevPeriod" else int(b.get("period", 1))
        p = max(1, min(p, 20))
        clk_stop(g, at)
        clk_stop(s, at)
        if STATE["match"]["mode"] == "3x3" and ck["period"] <= regular_periods() < p:
            ck["preOtRemMs"] = g["remMs"]   # чтобы можно было вернуться из ОТ без потери времени
        ck["period"] = p
        g["otElapsed"] = 0
        g["remMs"] = period_len_ms(p)
        s["remMs"] = STATE["match"]["shotFull"] * 1000
        s["expiredAt"] = 0
    elif op == "overtime":
        if STATE["match"]["mode"] != "3x3":
            raise ValueError("Кнопка овертайма доступна только в 3×3")
        if ck["period"] > regular_periods():
            raise ValueError("Овертайм уже идёт")
        clk_stop(g, at)
        clk_stop(s, at)
        ck["preOtRemMs"] = g["remMs"]
        ck["period"] = regular_periods() + 1
        g["otElapsed"] = 0
        g["remMs"] = period_len_ms(ck["period"])
        s["remMs"] = STATE["match"]["shotFull"] * 1000
        s["expiredAt"] = 0
    elif op == "backToRegular":
        if STATE["match"]["mode"] != "3x3" or ck["period"] <= regular_periods():
            raise ValueError("Сейчас идёт основное время")
        clk_stop(g, at)
        clk_stop(s, at)
        ck["period"] = 1
        g["otElapsed"] = 0
        g["remMs"] = max(0, int(ck.get("preOtRemMs", 0)))
        s["remMs"] = STATE["match"]["shotFull"] * 1000
        s["expiredAt"] = 0
    elif op == "arrow":
        ck["arrow"] = b.get("team", "")
    elif op == "resetPeriod":
        clk_stop(g, at)
        clk_stop(s, at)
        g["otElapsed"] = 0
        g["remMs"] = period_len_ms(ck["period"])
        s["remMs"] = STATE["match"]["shotFull"] * 1000
        s["expiredAt"] = 0
    else:
        raise ValueError("неизвестная команда часов: %s" % op)


# ---------------------------------------------------------------- внешнее время атаки (TXT / OCR)

SHOT_TXT_POLL_MS = 75      # период опроса файла
SHOT_TXT_HOLD_MS = 2000    # сколько держим последнее валидное значение при сбоях чтения
SHOT_TXT_RE = re.compile(r"\d{1,2}(?:[.,]\d)?")   # 0..99 или 0.0..99.9
SHOT_TXT = {"fail_since": 0}   # состояние опроса; трогает только поток ticker


def resolve_txt_path(path):
    p = os.path.expanduser(str(path or "").strip())
    return p if os.path.isabs(p) else os.path.join(ROOT, p)


def parse_shot_txt(text):
    """-> (kind, секунды): value | off | empty | bad."""
    s = text.strip()
    if not s:
        return "empty", None
    if s.lower() in ("-", "--", "off"):
        return "off", None
    if SHOT_TXT_RE.fullmatch(s):
        return "value", float(s.replace(",", "."))
    return "bad", None


def read_shot_txt(path):
    """-> (kind, value, error). kind: value | off | empty | bad | missing | locked."""
    try:
        with open(resolve_txt_path(path), "rb") as f:
            raw = f.read(256)
    except (FileNotFoundError, NotADirectoryError, IsADirectoryError):
        return "missing", None, "Файл не найден"
    except OSError as e:   # PermissionError и пр.: файл может быть занят записью OCR
        return "locked", None, str(e)
    codec = "utf-16" if raw[:2] in (b"\xff\xfe", b"\xfe\xff") else "utf-8-sig"
    kind, value = parse_shot_txt(raw.decode(codec, errors="replace"))
    return kind, value, ("Недопустимое значение" if kind == "bad" else "")


def _shot_txt_apply(value, status, at, fresh):
    """Под LOCK. bump() только при реальной смене значения или статуса."""
    s = STATE["settings"]
    if fresh:
        s["shotTxtUpdatedAt"] = at   # без bump: уйдёт клиентам со следующим изменением
    if s.get("shotTxtValue") != value or s.get("shotTxtStatus") != status:
        s["shotTxtValue"] = value
        s["shotTxtStatus"] = status
        bump()


def poll_shot_txt(at):
    """Файл читается вне LOCK, результат применяется под LOCK.
    Сбой чтения не сбрасывает значение сразу: последнее валидное держится
    SHOT_TXT_HOLD_MS, затем: пустой файл -> атака выключена; файл занят -> stale
    (значение сохраняется); нет файла или мусор -> error."""
    with LOCK:
        s = STATE["settings"]
        source, path = s.get("shotSource"), s.get("shotTxtPath") or ""
        cur_val, cur_status = s.get("shotTxtValue"), s.get("shotTxtStatus")
    if source != "txt" or not path.strip():
        SHOT_TXT["fail_since"] = 0
        if cur_status != "off" or cur_val is not None:
            with LOCK:
                _shot_txt_apply(None, "off", at, False)
        return
    kind, value, _err = read_shot_txt(path)
    with LOCK:
        if STATE["settings"].get("shotSource") != "txt":   # переключили, пока читали файл
            return
        if kind in ("value", "off"):
            SHOT_TXT["fail_since"] = 0
            _shot_txt_apply(value, "ok", at, True)
            return
        if not SHOT_TXT["fail_since"]:
            SHOT_TXT["fail_since"] = at
        if at - SHOT_TXT["fail_since"] < SHOT_TXT_HOLD_MS:
            return   # держим последнее валидное значение
        if kind == "empty":
            _shot_txt_apply(None, "ok", at, True)
        elif kind == "locked":
            _shot_txt_apply(STATE["settings"].get("shotTxtValue"), "stale", at, False)
        else:
            _shot_txt_apply(None, "error", at, False)


def ticker():
    """Останавливает часы на нуле и периодически сохраняет состояние."""
    global DIRTY
    last_save = 0
    last_ocr = 0
    while True:
        time.sleep(0.03)
        with LOCK:
            at = now_ms()
            ck = STATE["clock"]
            g, s = ck["game"], ck["shot"]
            changed = False
            if g["running"] and period_len_ms(ck["period"]) > 0 and clk_rem(g, at) <= 0:
                g["remMs"], g["running"] = 0, False
                clk_stop(s, at)
                changed = True
            if s["running"] and clk_rem(s, at) <= 0:
                s["remMs"], s["running"] = 0, False
                s["expiredAt"] = at
                changed = True
            if changed:
                bump()
            need_save = DIRTY and at - last_save > 700
        if at - last_ocr >= SHOT_TXT_POLL_MS:
            last_ocr = at
            try:
                poll_shot_txt(at)
            except Exception as e:  # noqa
                print("Ошибка чтения TXT атаки:", e)
        if need_save:
            try:
                saved_version = save_state()
                last_save = at
                with LOCK:
                    DIRTY = STATE["version"] != saved_version
            except Exception as e:  # noqa
                print("Ошибка сохранения:", e)


# ---------------------------------------------------------------- события статистики

EVENT_KINDS = {"shot", "reb", "ast", "stl", "blk", "tov", "foul", "sub", "timeout", "adjust", "note"}


def add_event(b):
    kind = b.get("kind")
    if kind not in EVENT_KINDS:
        raise ValueError("неизвестный тип события: %s" % kind)
    at = now_ms()
    ck = STATE["clock"]
    ev = {k: v for k, v in b.items() if k not in ("id", "undone")}
    if kind == "shot":
        pos = ev.get("shotPos")
        if pos is not None:
            coords_ok = isinstance(pos, dict) and all(
                isinstance(pos.get(c), (int, float)) and not isinstance(pos.get(c), bool) and 0 <= pos[c] <= 1
                for c in ("x", "y"))
            if not (coords_ok and pos.get("zone") in ("1pt", "2pt", "ft")):
                raise ValueError("Некорректные координаты броска")
        if STATE["match"]["mode"] == "3x3" and ev.get("pts") not in (1, 2):
            raise ValueError("В 3×3 бросок стоит 1 или 2 очка")
        ev["ft"] = ev["isFt"] = bool(ev.get("ft") or ev.get("isFt"))   # isFt — синоним ft
    ev.update({
        "id": STATE["nextId"],
        "at": at,
        "period": ck["period"],
        "clockMs": clk_rem(ck["game"], at),
        "gameMs": game_ms(at),
        "undone": False,
    })
    STATE["nextId"] += 1
    STATE["events"].append(ev)
    return ev


def court_of(team):
    """Кто сейчас на площадке по журналу замен (в порядке выхода)."""
    court = []
    for e in STATE["events"]:
        if e.get("undone") or e.get("kind") != "sub" or e.get("team") != team:
            continue
        pid = e.get("player")
        if e.get("playerIn") is not None:   # объединённая замена: pid ушёл, playerIn вышел
            if pid in court:
                court.remove(pid)
            if e["playerIn"] not in court:
                court.append(e["playerIn"])
            continue
        if e.get("in"):
            if pid not in court:
                court.append(pid)
        elif pid in court:
            court.remove(pid)
    return court


def trim_court(limit):
    """3x3: не больше limit игроков на команду; лишних уводим в запас событиями sub.
    Остаются в первую очередь игроки со стартовой отметкой."""
    for t in ("home", "away"):
        court = court_of(t)
        if len(court) <= limit:
            continue
        starters = {p.get("id") for p in STATE["teams"][t].get("players", []) if p.get("starter")}
        keep = ([i for i in court if i in starters] + [i for i in court if i not in starters])[:limit]
        for pid in court:
            if pid not in keep:
                add_event({"kind": "sub", "team": t, "player": pid, "in": False, "by": "system"})


def seed_starters(limit):
    """Выставляет на площадку игроков со стартовой отметкой (не больше limit на команду)."""
    for t in ("home", "away"):
        starters = [p for p in STATE["teams"][t].get("players", []) if p.get("starter")][:limit]
        for p in starters:
            add_event({"kind": "sub", "team": t, "player": p.get("id"), "in": True, "by": "system"})


def find_event(eid):
    for e in STATE["events"]:
        if e["id"] == eid:
            return e
    return None


# ---------------------------------------------------------------- составы (Excel / CSV)

NS = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
      "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
      "pr": "http://schemas.openxmlformats.org/package/2006/relationships"}


def _col_index(ref):
    n = 0
    for ch in ref:
        if ch.isalpha():
            n = n * 26 + (ord(ch.upper()) - 64)
        else:
            break
    return n - 1


def read_xlsx(data):
    z = zipfile.ZipFile(io.BytesIO(data))
    shared = []
    if "xl/sharedStrings.xml" in z.namelist():
        root = ET.fromstring(z.read("xl/sharedStrings.xml"))
        for si in root.findall("m:si", NS):
            shared.append("".join(t.text or "" for t in si.iter("{%s}t" % NS["m"])))
    wb = ET.fromstring(z.read("xl/workbook.xml"))
    rels = ET.fromstring(z.read("xl/_rels/workbook.xml.rels"))
    target = {r.get("Id"): r.get("Target") for r in rels.findall("pr:Relationship", NS)}
    sheet = wb.find("m:sheets", NS).findall("m:sheet", NS)[0]
    path = target.get(sheet.get("{%s}id" % NS["r"]), "").lstrip("/")
    if not path.startswith("xl/"):
        path = "xl/" + path
    root = ET.fromstring(z.read(path))
    rows = []
    for row in root.iter("{%s}row" % NS["m"]):
        cells = {}
        for c in row.findall("m:c", NS):
            idx = _col_index(c.get("r", "A"))
            t = c.get("t")
            v = c.find("m:v", NS)
            if t == "s" and v is not None:
                val = shared[int(v.text)]
            elif t == "inlineStr":
                val = "".join(x.text or "" for x in c.iter("{%s}t" % NS["m"]))
            elif v is not None and v.text is not None:
                val = v.text
                try:
                    fv = float(val)
                    val = str(int(fv)) if fv.is_integer() else str(fv)
                except ValueError:
                    pass
            else:
                val = ""
            cells[idx] = str(val).strip()
        if cells:
            rows.append([cells.get(i, "") for i in range(max(cells) + 1)])
    return rows


def read_text_table(text):
    lines = [l for l in text.splitlines() if l.strip()]
    if not lines:
        return []
    s = lines[0]
    delim = "\t" if "\t" in s else ";" if ";" in s else "," if "," in s else None
    if delim is None:
        return [l.split() for l in lines]
    return [[c.strip() for c in r] for r in csv.reader(lines, delimiter=delim)]


def _norm(s):
    return str(s or "").strip().lower().replace("ё", "е")


HEADS = [
    ("num", ("№", "#", "no", "номер", "ном", "игровой номер")),
    ("last", ("фамилия",)),
    ("first", ("имя",)),
    ("fio", ("фио", "ф.и.о.", "игрок", "player")),
    ("pos", ("позиция", "амплуа", "поз", "pos")),
    ("height", ("рост", "height")),
    ("birth", ("год", "дата рождения", "г.р.", "возраст")),
    ("photo", ("фото", "photo")),
    ("start", ("старт", "стартовый", "состав", "статус")),
]


def parse_roster(rows):
    head_idx, cols = None, {}
    for i, r in enumerate(rows[:6]):
        found = {}
        for j, c in enumerate(r):
            c = _norm(c)
            if not c:
                continue
            for key, words in HEADS:
                if key in found:
                    continue
                if c in words or any(c.startswith(w) for w in words if len(w) > 3):
                    found[key] = j
                    break
        if "last" in found or "fio" in found:
            head_idx, cols = i, found
            break
    if head_idx is None:
        cols = {"num": 0, "last": 1, "first": 2, "pos": 3, "height": 4}
        body = rows
    else:
        body = rows[head_idx + 1:]

    def get(r, k):
        j = cols.get(k)
        return str(r[j]).strip() if j is not None and j < len(r) else ""

    players, coach = [], ""
    for r in body:
        if not any(str(c).strip() for c in r):
            continue
        num, last, first = get(r, "num"), get(r, "last"), get(r, "first")
        if not last and get(r, "fio"):
            parts = get(r, "fio").split()
            last = parts[0] if parts else ""
            first = " ".join(parts[1:2])
        if _norm(num).startswith("тренер") or _norm(get(r, "pos")).startswith("тренер"):
            coach = (first + " " + last).strip()
            continue
        if not last and not first:
            continue
        st = _norm(get(r, "start"))
        photo = get(r, "photo")
        if photo and "/" not in photo:
            cand = "uploads/players/" + photo
            photo = cand if os.path.exists(os.path.join(ROOT, cand)) else ""
        players.append({"num": num, "last": last, "first": first, "pos": get(r, "pos"),
                        "height": get(r, "height"), "birth": get(r, "birth"), "photo": photo,
                        "starter": st in ("1", "+", "да", "x", "х", "s", "старт") or st.startswith("старт")})
    return {"players": players, "coach": coach}


# ---------------------------------------------------------------- файлы

# ---------------------------------------------------------------- турнирная сетка

ROUND_NAMES = {16: ["1/8 финала", "1/4 финала", "Полуфинал", "Финал"],
               8: ["1/4 финала", "Полуфинал", "Финал"],
               4: ["Полуфинал", "Финал"]}


def build_bracket(size, third, seeds):
    if size not in ROUND_NAMES:
        raise ValueError("Размер сетки: 4, 8 или 16 команд")
    names = ROUND_NAMES[size]
    seeds = (list(seeds or []) + [None] * size)[:size]
    rounds, matches = len(names), []
    for r in range(1, rounds + 1):
        cnt = size // (2 ** r)
        for i in range(cnt):
            m = {"id": "R%dM%d" % (r, i + 1), "round": r, "index": i,
                 "label": names[r - 1] + (" · %d" % (i + 1) if cnt > 1 else ""),
                 "teamAId": seeds[2 * i] if r == 1 else None,
                 "teamBId": seeds[2 * i + 1] if r == 1 else None,
                 "scoreA": 0, "scoreB": 0, "winnerId": None, "status": "pending",
                 "nextMatchId": None, "nextSlot": None, "loserNextMatchId": None, "loserNextSlot": None}
            if r < rounds:
                m["nextMatchId"], m["nextSlot"] = "R%dM%d" % (r + 1, i // 2 + 1), "A" if i % 2 == 0 else "B"
                if r == rounds - 1 and third:
                    m["loserNextMatchId"], m["loserNextSlot"] = "3P", "A" if i % 2 == 0 else "B"
            matches.append(m)
    if third:
        matches.append({"id": "3P", "round": rounds, "index": 1, "label": "Матч за 3-е место",
                        "teamAId": None, "teamBId": None, "scoreA": 0, "scoreB": 0, "winnerId": None,
                        "status": "pending", "nextMatchId": None, "nextSlot": None,
                        "loserNextMatchId": None, "loserNextSlot": None})
    return matches


def t_matches():
    tr = STATE["tournament"]
    return tr["matches"] + tr["schedule"]


def t_match(mid):
    for m in t_matches():
        if m["id"] == mid:
            return m
    raise ValueError("Матч не найден: %s" % mid)


def t_team(tid):
    for tm in STATE["tournament"]["teams"]:
        if tm.get("id") == tid:
            return tm
    raise ValueError("Команда турнира не найдена")


def score_of(side):
    total = 0
    for e in STATE["events"]:
        if e.get("undone") or e.get("team") != side:
            continue
        if e.get("kind") == "shot" and e.get("made"):
            total += int(e.get("pts") or 0)
        elif e.get("kind") == "adjust":
            total += int(e.get("value") or 0)
    return total


def t_place(mid, slot, team_id):
    if not mid:
        return
    m = t_match(mid)
    key = "teamAId" if slot == "A" else "teamBId"
    if m[key] == team_id:
        return
    if m["status"] != "pending":
        raise ValueError("Матч «%s» уже идёт или сыгран — сначала исправьте его" % m["label"])
    m[key] = team_id


def t_advance(m):
    """Победитель идёт в nextMatch, проигравший — в loserNext (матч за 3-е место)."""
    if not m.get("winnerId") or 'kind' in m:
        return
    loser = m["teamBId"] if m["winnerId"] == m["teamAId"] else m["teamAId"]
    t_place(m["nextMatchId"], m["nextSlot"], m["winnerId"])
    t_place(m["loserNextMatchId"], m["loserNextSlot"], loser)


def t_team_data(tt, mode):
    players = copy.deepcopy(tt.get('players') or [])
    for p in players:
        if not p.get("id"):
            p["id"] = os.urandom(4).hex()
    if mode and not any(p.get('starter') for p in players):
        for p in players[:3 if mode == '3x3' else 5]:
            p['starter'] = True   # нет отметок «Старт» — первые игроки по порядку списка
    team = empty_team(tt.get("name", ""), tt.get("short", ""), tt.get("color") or "#d6262f")
    team.update(color2=tt.get("numColor") or "#ffffff", logo=tt.get("logo", ""),
                coach=tt.get("coach", ""), city=tt.get("city", ""), players=players)
    return team


def t_edit_team(t, b):
    tr = STATE['tournament']
    tid = str(b.get('teamId') or '')
    if not tid or len(tid) > 80:
        raise ValueError('Не выбрана команда')
    current = next((tm for tm in tr['teams'] if tm['id'] == tid), None)
    if t == 'tournamentTeamSave':
        creating = b.get('create') is True
        if current is None and not creating:
            raise ValueError('Команда уже удалена')
        if current is not None and creating:
            raise ValueError('Команда уже существует')
        patch = b.get('patch')
        if not isinstance(patch, dict):
            raise ValueError('Нет данных команды')
        update = {}
        for key in ('name', 'short', 'city', 'coach', 'logo'):
            if key in patch:
                update[key] = str(patch[key] or '').strip()[:{'short':12,'logo':2048}.get(key,160)]
        if 'name' in update and not update['name']:
            raise ValueError('Укажите название команды')
        for key in ('color','numColor'):
            if key in patch:
                if not re.fullmatch(r'#[0-9a-fA-F]{6}', str(patch[key])):
                    raise ValueError('Некорректный цвет')
                update[key] = patch[key]
        if 'rosterMode' in patch:
            if patch['rosterMode'] not in ('3x3','5x5'):
                raise ValueError('Неизвестный формат состава')
            update['rosterMode'] = patch['rosterMode']
        if 'players' in patch:
            rows = patch['players']
            if not isinstance(rows,list) or len(rows) > 100 or any(not isinstance(p,dict) for p in rows):
                raise ValueError('Состав должен содержать не более 100 игроков')
            players, ids = [], set()
            for p in rows:
                pid = str(p.get('id') or os.urandom(8).hex())
                if len(pid)>80 or pid in ids:
                    raise ValueError('В составе повторяется ID игрока')
                ids.add(pid)
                fields = dict(p, id=pid, starter=p.get('starter') is True)
                for key in ('num','first','last','license','pos','height','birth','photo'):
                    fields[key] = str(fields.get(key) or '').strip()[:2048 if key == 'photo' else 150]
                players.append(fields)
            update['players'] = players
        if current is None:
            current = dict(id=tid, name='Новая команда', short='', color='#d6262f', numColor='#ffffff', players=[])
            tr['teams'].append(current)
        current.update(update)
        act = tr.get('activeMatchId')
        if act and tid in (tr.get('activeSides') or {}).values():
            try:   # правка команды сразу видна в идущем матче (часы, счёт и журнал не трогаем)
                t_edit_team('tournamentTeamApply', {'teamId': tid, 'matchId': act})
            except ValueError:
                pass
        return {'version': STATE['version'] + 1}
    if current is None:
        raise ValueError('Команда не найдена')
    if t == 'tournamentTeamDelete':
        if any(tid in (m.get('teamAId'),m.get('teamBId')) for m in t_matches()):
            raise ValueError('Команда используется в расписании или сетке. Сначала замените её в матчах.')
        tr['teams'].remove(current)
        return {'version': STATE['version'] + 1}
    sides = tr.get('activeSides') or {}
    side = next((s for s in ('home','away') if sides.get(s)==tid),None)
    if not tr.get('activeMatchId') or tr['activeMatchId'] != b.get('matchId') or not side:
        raise ValueError('Эта команда уже не в активном матче')
    # Не меняем часы и журнал. Оставляем удалённых из справочника игроков с журналом в активном матче.
    old = STATE['teams'][side]
    team = t_team_data(current, STATE['match']['mode'])
    known = {p['id'] for p in team['players']}
    used = {e.get(k) for e in STATE['events'] if e.get('team')==side for k in ('player','playerIn')}
    kept = [p for p in old['players'] if p.get('id') not in known and p.get('id') in used]
    team['players'].extend(dict(p, starter=False) for p in kept)
    old.update(team)
    # В нативных плашках город матча по умолчанию берётся из команды, а не из старого ручного поля.
    if STATE['match'].get('scheduleId'):
        key = 'cityHome' if side == 'home' else 'cityAway'
        for plate in ('result','rosters'):
            STATE['graphics']['sc'][plate][key] = ''
    return {'kept':len(kept)}


MANUAL_NOTE = 'Счёт введён вручную, детальная статистика не велась'


def proto_has_play():
    """На табло есть что терять: счёт или хотя бы одно не отменённое событие судей."""
    return any(not e.get('undone') and e.get('by') != 'system' for e in STATE['events']) \
        or bool(score_of('home') or score_of('away'))


def proto_safe(fn, *args):
    """Сбой записи протокола не должен ломать игру: пишем в консоль сервера."""
    try:
        return fn(*args)
    except Exception as exc:  # noqa
        print('Не удалось сохранить протокол:', exc, file=sys.stderr)
        return None


def proto_team(tid):
    tt = next((x for x in STATE['tournament']['teams'] if x.get('id') == tid), None) or {}
    return {k: tt.get(k, '') for k in ('id', 'name', 'short', 'city', 'color', 'logo', 'coach')}


def proto_meta(m, at):
    st = STATE['match']
    today = time.strftime('%Y-%m-%d', time.localtime(at / 1000))
    return {
        'id': m['id'], 'date': m.get('date') or st.get('date') or today,
        'time': m.get('time') or st.get('time') or '', 'court': m.get('court') or st.get('venue') or '',
        'stage': m.get('label') or '', 'gender': m.get('gender') or '',
        'mode': m.get('mode') or st.get('mode') or '3x3', 'kind': m.get('kind') or 'bracket',
        'edition': m.get('edition') or STATE['settings'].get('edition') or '',
        'teamA': proto_team(m.get('teamAId')), 'teamB': proto_team(m.get('teamBId')),
    }


def proto_freeze(ck, at):
    g = ck['game']
    if g['running'] and period_len_ms(ck['period']) <= 0:   # овертайм 3×3 без обратного отсчёта
        g['otElapsed'] = g.get('otElapsed', 0) + max(0, at - g['startAt'])
        g['running'] = False
    else:
        clk_stop(g, at)
    clk_stop(ck['shot'], at)


def proto_summary(teams, clock):
    out = {'period': clock['period'], 'overtime': clock['period'] > regular_periods(),
           'remMs': clock['game']['remMs']}
    live = [e for e in STATE['events'] if not e.get('undone')]
    for side in ('home', 'away'):
        mine = [e for e in live if e.get('team') == side]
        players = []
        for p in teams[side].get('players') or []:
            players.append({
                'id': p.get('id'), 'num': p.get('num'), 'name': p.get('name'),
                'pts': sum(int(e.get('pts') or 0) for e in mine
                           if e.get('kind') == 'shot' and e.get('made') and e.get('player') == p.get('id')),
                'pf': sum(1 for e in mine if e.get('kind') == 'foul' and e.get('player') == p.get('id'))})
        out[side] = {'name': teams[side].get('name', ''), 'score': score_of(side),
                     'fouls': sum(1 for e in mine if e.get('kind') == 'foul'),
                     'timeouts': sum(1 for e in mine if e.get('kind') == 'timeout'), 'players': players}
    return out


def proto_save(m, reason, finished):
    """Полный снимок текущей игры табло в protocols/<id>.json."""
    at = now_ms()
    snap = {'match': copy.deepcopy(STATE['match']), 'teams': copy.deepcopy(STATE['teams']),
            'clock': copy.deepcopy(STATE['clock']), 'events': copy.deepcopy(STATE['events']),
            'nextId': STATE.get('nextId')}
    proto_freeze(snap['clock'], at)
    if finished:
        snap['match']['finished'] = True
    sides = STATE['tournament'].get('activeSides') or {}
    home_is_a = sides.get('home', m.get('teamAId')) == m.get('teamAId')
    sh, sa_ = score_of('home'), score_of('away')
    meta = proto_meta(m, at)
    if finished:
        meta['finishedAt'] = at
    doc = {'version': 1, 'id': m['id'], 'savedAt': at, 'reason': reason, 'finished': bool(finished),
           'manualOnly': False, 'scoreEdited': False, 'homeIsA': home_is_a, 'meta': meta,
           'scoreA': sh if home_is_a else sa_, 'scoreB': sa_ if home_is_a else sh,
           'summary': proto_summary(snap['teams'], snap['clock']), 'state': snap}
    protocols.write(PROTOCOLS, m['id'], doc)
    m['hasProtocol'] = True
    return doc


def proto_minimal(m, sa, sb):
    at = now_ms()
    meta = proto_meta(m, at)
    meta['finishedAt'] = at
    doc = {'version': 1, 'id': m['id'], 'savedAt': at, 'reason': 'manual', 'finished': True,
           'manualOnly': True, 'scoreEdited': False, 'homeIsA': True, 'meta': meta,
           'scoreA': int(sa or 0), 'scoreB': int(sb or 0), 'summary': None, 'state': None, 'note': MANUAL_NOTE}
    protocols.write(PROTOCOLS, m['id'], doc)
    m['hasProtocol'] = True
    return doc


def proto_set_score(m, sa, sb):
    """Ручной счёт: поправить итог в протоколе или создать минимальный."""
    doc = protocols.read(PROTOCOLS, m['id'])
    if STATE['tournament'].get('activeMatchId') == m['id'] and proto_has_play():
        doc = proto_save(m, 'manual', True)   # на табло идёт игра со статистикой — сначала сохраняем её целиком
    elif doc is None:
        return proto_minimal(m, sa, sb)
    if doc.get('manualOnly'):
        doc.update(scoreA=int(sa), scoreB=int(sb), savedAt=now_ms())
    elif (int(sa), int(sb)) != (doc.get('scoreA'), doc.get('scoreB')):
        doc.update(finalScore={'A': int(sa), 'B': int(sb)}, scoreEdited=True, savedAt=now_ms())
    else:
        doc.pop('finalScore', None)
        doc['scoreEdited'] = False
    protocols.write(PROTOCOLS, m['id'], doc)
    m['hasProtocol'] = True
    return doc


def proto_sync():
    """При старте: флаги hasProtocol и протоколы для уже сыгранных матчей без файла."""
    have = protocols.ids(PROTOCOLS)
    played = any(not e.get('undone') and e.get('by') != 'system' for e in STATE['events'])
    for m in t_matches():
        if m['status'] == 'finished' and protocols.key(m['id']) not in have and m.get('teamAId') and m.get('teamBId'):
            if played and STATE['match'].get('scheduleId') == m['id']:
                proto_safe(proto_save, m, 'backfill', True)   # игра ещё лежит на табло — сохраняем полностью
            else:
                proto_safe(proto_minimal, m, m.get('scoreA'), m.get('scoreB'))
            have = protocols.ids(PROTOCOLS)
        flag = protocols.key(m['id']) in have
        if bool(m.get('hasProtocol')) != flag:
            m['hasProtocol'] = flag


def tournament_action(t, b):
    tr = STATE["tournament"]
    if t == "tournamentSchedulePreset":
        tournament_schedule.load_preset(tr)
        tournament_groups.refresh(tr)
        if STATE["graphics"]["sc"]["schedule"]["source"] == "bracket" and not tr["matches"]:
            STATE["graphics"]["sc"]["schedule"]["source"] = "schedule"
    elif t == "tournamentScheduleSave":
        tournament_schedule.save_slot(tr, b)
        tournament_groups.refresh(tr)
    elif t == "tournamentBuild":
        size = int(b.get("size") or tr.get("size") or 4)
        third = bool(b.get("hasThirdPlace", tr.get("hasThirdPlace", True)))
        ids = {x.get("id") for x in tr["teams"]}
        seeds = [s if s in ids else None for s in (b.get("seeds") or [])]
        old_ed = {m["id"]: m.get("edition", "") for m in tr.get("matches", [])}
        tr["matches"] = build_bracket(size, third, seeds)
        for m in tr["matches"]:
            m["edition"] = old_ed.get(m["id"], "")   # оформление матча переживает пересборку сетки
        tr.update(size=size, hasThirdPlace=third)
        if not any(m['id'] == tr.get('activeMatchId') for m in tr['schedule']):
            tr['activeMatchId'] = None
            tr.pop('activeSides', None)
    elif t == "tournamentStart":
        m = t_match(b.get('matchId'))
        current = tr.get('activeMatchId')
        if current == m['id'] and m['status'] == 'live':
            return None   # второй судья подключается к той же игре без сброса
        if b.get('judge'):
            if current != b.get('expectedActive'):
                raise ValueError('Активный матч изменился. Проверьте расписание и нажмите ещё раз.')
            dirty = any(not e.get('undone') and e.get('by') != 'system' for e in STATE['events'])
            running = any(STATE['clock'][k].get('running') for k in ('game','shot'))
            stopped_clock = STATE['clock']['game'].get('remMs') != int(STATE['match']['periodMin'] * 60000)
            if current and (dirty or running or stopped_clock) and not b.get('confirmedSwitch'):
                raise ValueError('Активная игра уже началась. Подтвердите переключение в расписании.')
        if not (m['teamAId'] and m['teamBId']) or m.get('kind') == 'ceremony':
            raise ValueError('В матче ещё не известны обе команды')
        if m['teamAId'] == m['teamBId']:
            raise ValueError('У матча должны быть две разные команды')
        if m['status'] == 'finished':
            raise ValueError("Матч уже сыгран")
        home, away = t_team(m['teamAId']), t_team(m['teamBId'])
        prev = next((o for o in t_matches() if o['id'] == current), None) if current else None
        if prev is not None and prev is not m and proto_has_play():
            proto_safe(proto_save, prev, 'switch', prev['status'] == 'finished')   # страховка: игру не завершили
        for o in t_matches():
            if o["status"] == "live" and o is not m:
                o["status"] = "pending"   # прежняя игра снята с табло без результата
        mode = m.get('mode') or STATE['match']['mode']
        STATE['teams'].update(home=t_team_data(home, mode), away=t_team_data(away, mode))
        m["status"] = "live"
        tr["activeMatchId"] = m["id"]
        tr["activeSides"] = {"home": m["teamAId"], "away": m["teamBId"]}
        match, sc = STATE['match'], STATE['graphics']['sc']
        match['scheduleId'] = m['id'] if 'kind' in m else None
        title = tr.get('title') or ''
        if 'kind' in m:
            title = 'Суперкубок России' if m['edition'] == 'supercup' else 'Курчатов Баскет'
            match.update(mode='3x3', periodMin=10, otMin=0, shotFull=12, shotShort=12, scoreLimit=21,
                         date=m['date'], time=m['time'], venue=m['court'], stage=m['label'], gender=m['gender'])
            sc['result'].update(stage=m['label'], gender=m['gender'], cityHome='', cityAway='', override='auto')
            sc['rosters'].update(stage=m['label'], cityHome='', cityAway='')
            sc['schedule']['source'] = 'schedule'
        elif match.get('time') or sc['schedule']['source'] == 'schedule':
            if sc['schedule']['source'] == 'schedule':
                sc['schedule']['source'] = 'bracket'
            match.update(date='', time='', venue='', stage='', gender='')
            sc['result'].update(stage='', gender='')
        match['title'] = ' · '.join(filter(None, (title, m['label'], m.get('gender'))))
        if m.get("edition") in EDITIONS:
            # оформление табло берётся из матча; режим титровальщика (graphics.edition) не трогаем
            STATE["settings"]["edition"] = m["edition"]
        return "newGame"   # сигнал: обработчик сбросит игру
    elif t == "tournamentSetEdition":
        # matchId="*" — применить ко всем матчам; edition="" — снять привязку (оформление не меняется)
        ed = str(b.get("edition") or "")
        if ed and ed not in EDITIONS:
            raise ValueError("Оформление: supercup или kurchatov")
        if b.get("matchId") == "*":
            for o in tr["matches"]:
                o["edition"] = ed
        else:
            t_match(b.get("matchId"))["edition"] = ed
    elif t == "tournamentStop":
        prev = next((o for o in t_matches() if o['id'] == tr.get('activeMatchId')), None)
        if prev is not None and proto_has_play():
            proto_safe(proto_save, prev, 'stop', False)
        for m in t_matches():
            if m["status"] == "live":
                m["status"] = "pending"
        tr["activeMatchId"] = None
    elif t == "tournamentFinish":
        m = t_match(tr.get("activeMatchId"))
        sides = tr.get("activeSides") or {}
        sc = {sides.get("home"): score_of("home"), sides.get("away"): score_of("away")}
        a, bb = sc.get(m["teamAId"], 0), sc.get(m["teamBId"], 0)
        if a == bb:
            raise ValueError("Счёт равный — сначала доиграйте овертайм")
        m.update(scoreA=a, scoreB=bb, winnerId=m['teamAId'] if a > bb else m['teamBId'], status='finished')
        if 'kind' in m:
            STATE['match']['scheduleId'] = m['id']
            tournament_groups.refresh(tr)
        else:
            t_advance(m)
        tr['activeMatchId'] = None
        STATE["match"]["finished"] = True   # плашка «Превью» сменится на «Итоговый счёт»
        proto_safe(proto_save, m, 'finish', True)
    elif t == "tournamentSetResult":
        m = t_match(b.get("matchId"))
        if not (m["teamAId"] and m["teamBId"]):
            raise ValueError("В матче ещё не известны обе команды")
        win = b.get("winnerId") or None
        if win not in (None, m["teamAId"], m["teamBId"]):
            raise ValueError("Победитель должен быть одной из команд матча")
        sa, sb = int(b.get("scoreA") or 0), int(b.get("scoreB") or 0)
        if 'kind' in m:
            if min(sa, sb) < 0 or sa == sb:
                raise ValueError('Укажите неравный, неотрицательный итоговый счёт')
            expected = m['teamAId'] if sa > sb else m['teamBId']
            if win and win != expected:
                raise ValueError('Победитель не соответствует счёту')
        if win is None and sa != sb:
            win = m['teamAId'] if sa > sb else m['teamBId']
        if win is None:
            raise ValueError("Укажите победителя")
        snapshot = copy.deepcopy(tr["matches"])
        try:
            m.update(scoreA=sa, scoreB=sb, winnerId=win, status="finished")
            t_advance(m)
        except ValueError:
            tr["matches"] = snapshot   # откат, чтобы не оставить сетку наполовину изменённой
            raise
        if 'kind' in m:
            tournament_groups.refresh(tr)
        proto_safe(proto_set_score, m, sa, sb)
        if tr.get('activeMatchId') == m['id']:
            if 'kind' in m:
                STATE['match'].update(finished=True, scheduleId=m['id'])
            tr['activeMatchId'] = None
    return None


def safe_name(s):
    s = re.sub(r'[\\/:*?"<>|\x00-\x1f]+', "_", str(s)).strip(" .")
    return s[:120] or "file"


def save_upload(name, data_url, sub=""):
    m = re.match(r"data:([^;]*);base64,(.*)$", data_url or "", re.S)
    raw = base64.b64decode(m.group(2) if m else data_url)
    folder = os.path.join(UPLOADS, sub) if sub else UPLOADS
    os.makedirs(folder, exist_ok=True)
    base, ext = os.path.splitext(safe_name(name))
    fn = base + (ext or ".png")
    i = 1
    while os.path.exists(os.path.join(folder, fn)):
        i += 1
        fn = "%s_%d%s" % (base, i, ext or ".png")
    with open(os.path.join(folder, fn), "wb") as f:
        f.write(raw)
    return "/uploads/" + (sub + "/" if sub else "") + fn


# Шрифты плашек: положите файл в web/fonts/ — страница подхватит его без правки кода.
# Имя файла (без расширения, регистр и пробелы не важны) → семейство в CSS.
FONT_FILES = {
    "cygroteskkeydemi": ("CyGrotesk Key Demi", 800),
    "steinbeckregular": ("Steinbeck", 400),
    "steinbeck": ("Steinbeck", 400),
    "dgmfetteregular": ("DGMFette-Regular", 700),
    "dgmfette": ("DGMFette-Regular", 700),
    "fonemabold": ("Fonema-Bold", 700),
}
FONT_FORMAT = {".woff2": "woff2", ".woff": "woff", ".otf": "opentype", ".ttf": "truetype"}


def fonts_css():
    folder = os.path.join(STATIC, "fonts")
    found = {}
    try:
        names = sorted(os.listdir(folder))
    except OSError:
        names = []
    for fn in names:
        stem, ext = os.path.splitext(fn)
        key = re.sub(r"[^a-z0-9]", "", stem.lower())
        if ext.lower() in FONT_FORMAT and key in FONT_FILES:
            found.setdefault(key, []).append((fn, ext.lower()))
    out = ["/* создаётся сервером из файлов web/fonts/ */"]
    for key, files in found.items():
        family, weight = FONT_FILES[key]
        files.sort(key=lambda f: list(FONT_FORMAT).index(f[1]))
        src = ", ".join("url(/fonts/%s) format('%s')" % (quote(f), FONT_FORMAT[e]) for f, e in files)
        out.append("@font-face { font-family: '%s'; src: %s; font-weight: %d; font-display: swap; }" % (family, src, weight))
    return "\n".join(out) + "\n"


def list_themes():

    out = []
    if os.path.isdir(THEMES):
        for d in sorted(os.listdir(THEMES)):
            p = os.path.join(THEMES, d)
            if os.path.isfile(os.path.join(p, "theme.css")):
                name = d
                try:
                    with open(os.path.join(p, "theme.json"), encoding="utf-8-sig") as f:
                        name = json.load(f).get("name", d)
                except Exception:  # noqa
                    pass
                out.append({"id": d, "name": name})
    return out


_IPV4 = r'\d{1,3}(?:\.\d{1,3}){3}'
_BENCHMARK = ipaddress.IPv4Network('198.18.0.0/15')


def _network_output(*cmd):
    try:
        flags = getattr(subprocess, 'CREATE_NO_WINDOW', 0) if sys.platform == 'win32' else 0
        result = subprocess.run(cmd, capture_output=True, timeout=1.5, check=True, creationflags=flags)
        return result.stdout.decode(errors='replace')
    except (OSError, subprocess.SubprocessError):
        return ''


def _lan_address(value):
    try:
        ip = ipaddress.IPv4Address(value)
    except (ValueError, TypeError):
        return False
    return not (ip.is_loopback or ip.is_unspecified or ip.is_link_local or
                ip.is_multicast or ip.is_reserved or ip in _BENCHMARK)


def _lan_interface(name):
    return not re.match(r'^(?:lo\d*$|utun|tun|tap|tailscale|wg\d|ppp|ipsec|awdl|llw|docker|veth)', name, re.I)


def _interface_ips():
    if sys.platform == 'darwin':
        # В системном порядке сетевых служб; VPN исключаем даже при системном default через utun.
        text = _network_output('/usr/sbin/scutil', '--nwi').split('IPv6 network interface information')[0]
        preferred = re.findall(r'^\s*(\w+)\s*:\s*flags[^\n]*\n\s*address\s*:\s*(' + _IPV4 + r')\b', text, re.M)
        extra, iface = [], ''
        ifconfig = _network_output('/sbin/ifconfig', '-a')
        for line in ifconfig.splitlines():
            if line and not line[0].isspace():
                head = re.match(r'^([\w.-]+): flags=[\da-fA-F]+<([^>]+)>', line)
                iface = head[1] if head and 'UP' in head[2].split(',') else ''
            elif iface:
                addr = re.match(r'\s+inet\s+(' + _IPV4 + r')\b', line)
                if addr:
                    extra.append((iface, addr[1]))
        return [ip for name, ip in preferred + extra if _lan_interface(name)] if text or ifconfig else None
    if sys.platform.startswith('linux'):
        # iproute2 опционален: без него остаются запасные способы в lan_ips().
        data = _network_output('ip', '-o', '-4', 'addr', 'show', 'up')
        return [ip for name, ip in re.findall(r'^\d+:\s+([^\s@]+)(?:@\S+)?\s+inet\s+(' + _IPV4 + r')/', data, re.M)
                if _lan_interface(name)] if data else None
    if sys.platform == 'win32':
        data = _network_output('ipconfig')
        return re.findall(r'^\s*[^\n]*?IPv4[^:\n]*:\s*(' + _IPV4 + r')\b', data, re.I | re.M) if data else None
    return None


def lan_ips():
    native = _interface_ips()
    candidates = [ip for ip in (native or ()) if _lan_address(ip)]
    via_default = ''
    try:
        # UDP connect выбирает исходящий интерфейс, не отправляя пакет.
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(('10.255.255.255', 1))
            via_default = s.getsockname()[0]
    except OSError:
        pass
    if native is None:
        try:
            candidates = [info[4][0] for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET)
                          if _lan_address(info[4][0])]
        except (OSError, UnicodeError):
            pass
        if _lan_address(via_default):
            candidates.append(via_default)
    if via_default in candidates:
        candidates.insert(0, via_default)
    return list(dict.fromkeys(candidates))


# ---------------------------------------------------------------- HTTP

class Server(ThreadingHTTPServer):
    daemon_threads = True
    # Windows: SO_REUSEADDR разрешает второму серверу занять тот же порт, поэтому там он отключён
    allow_reuse_address = sys.platform != 'win32'
    if sys.platform == 'win32' and hasattr(socket, 'SO_EXCLUSIVEADDRUSE'):
        def server_bind(self):
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
            super().server_bind()

    def handle_error(self, request, client_address):
        ex = sys.exc_info()[1]
        if isinstance(ex, (ConnectionResetError, BrokenPipeError, ConnectionAbortedError)):
            return
        super().handle_error(request, client_address)


class Handler(SimpleHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):
        pass

    def translate_path(self, path):
        p = urlparse(path).path
        from urllib.parse import unquote
        p = unquote(p)
        for prefix, base in (("/uploads/", UPLOADS), ("/themes/", THEMES)):
            if p.startswith(prefix):
                rel = p[len(prefix):]
                full = os.path.normpath(os.path.join(base, rel))
                return full if full == base or full.startswith(base + os.sep) else base
        if p == "/":
            p = "/index.html"
        full = os.path.normpath(os.path.join(STATIC, p.lstrip("/")))
        return full if full == STATIC or full.startswith(STATIC + os.sep) else STATIC

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        self.send_header("Access-Control-Allow-Origin", "*")
        super().end_headers()

    def send_json(self, obj, code=200):
        data = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_GET(self):
        u = urlparse(self.path)
        if u.path == "/api/stream":
            return self.stream()
        if u.path == "/api/state":
            with LOCK:
                return self.send_json({"state": STATE, "now": now_ms()})
        if u.path == "/api/info":
            ips = lan_ips()
            return self.send_json({'ips': ips, 'primaryIp': ips[0] if ips else None, 'port': PORT, 'themes': list_themes()})
        if u.path == "/favicon.ico":   # без иконки браузер пишет 404 в консоль
            self.send_response(204)
            self.end_headers()
            return
        if u.path == "/css/fonts.css":
            data = fonts_css().encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "text/css; charset=utf-8")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            return self.wfile.write(data)
        if u.path == "/api/protocols":
            with LOCK:
                return self.send_json({"protocols": protocols.listing(PROTOCOLS)})
        if u.path.startswith("/api/protocol/"):
            from urllib.parse import unquote
            mid = unquote(u.path[len("/api/protocol/"):])
            doc = protocols.read(PROTOCOLS, mid) if protocols.valid(mid) else None   # имя файла — protocols.key(mid)
            if doc is None:
                return self.send_json({"error": "Протокол не найден"}, 404)
            return self.send_json(doc)
        if u.path == "/api/themes":
            return self.send_json(list_themes())
        if u.path == "/api/gtzip":
            return self.send_json(gtzip.library(GTZIP))
        if u.path.startswith("/api/gtzip/"):
            try:
                return self.send_json(gtzip.read_template(GTZIP, u.path.split("/")[-1]))
            except (ValueError, FileNotFoundError):
                return self.send_json({"error": "Шаблон не найден"}, 404)
        return super().do_GET()

    def stream(self):
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream; charset=utf-8")
        self.send_header("Connection", "keep-alive")
        self.end_headers()
        self.close_connection = True
        last = -1
        try:
            while True:
                with COND:
                    if STATE["version"] == last:
                        COND.wait(timeout=10)
                    if STATE["version"] != last:
                        last = STATE["version"]
                        payload = json.dumps({"state": STATE, "now": now_ms()}, ensure_ascii=False)
                    else:
                        payload = None
                if payload is None:
                    self.wfile.write(b": ping\n\n")
                else:
                    self.wfile.write(("data: " + payload + "\n\n").encode("utf-8"))
                self.wfile.flush()
        except (ConnectionResetError, BrokenPipeError, ConnectionAbortedError, OSError):
            return

    def read_body(self):
        n = int(self.headers.get("Content-Length") or 0)
        raw = self.rfile.read(n) if n else b""
        return json.loads(raw.decode("utf-8") or "{}")

    def do_POST(self):
        u = urlparse(self.path)
        try:
            if u.path == "/api/gtzip/import":
                size = int(self.headers.get("Content-Length") or 0)
                if not 0 < size <= gtzip.MAX_UPLOAD:
                    self.close_connection = True
                    raise ValueError("Выберите GTZIP размером до 24 МБ")
                from urllib.parse import unquote
                name = unquote(self.headers.get("X-Template-Name", "Title.gtzip"))
                return self.send_json(gtzip.import_template(GTZIP, name, self.rfile.read(size)))
            b = self.read_body()
            if u.path == "/api/gtzip/save":
                with LOCK:
                    doc = gtzip.save_template(GTZIP, b.get("id"), b.get("layers"))
                    graphics = STATE["graphics"]
                    revisions = graphics.setdefault("gtzipRevisions", {})
                    revisions[doc["id"]] = revisions.get(doc["id"], 0) + 1
                    bump()
                return self.send_json(doc)
            if u.path == "/api/gtzip/delete":
                template_id = b.get("id")
                with LOCK:
                    gtzip.delete_template(GTZIP, template_id)
                    graphics = STATE["graphics"]
                    legacy = graphics.pop("gtzipId", None)
                    ids = graphics.get("gtzipIds", [legacy] if legacy else [])
                    graphics["gtzipIds"] = [item for item in ids if item != template_id]
                    graphics.get("gtzipRevisions", {}).pop(template_id, None)
                    bump()
                return self.send_json({"ok": True})
            if u.path == "/api/gtzip/live":
                template_id = b.get("id") or ""
                on = b.get("on", True)
                if not isinstance(on, bool):
                    raise ValueError("Укажите состояние эфира")
                with LOCK:
                    graphics = STATE["graphics"]
                    legacy = graphics.get("gtzipId")
                    ids = list(graphics.get("gtzipIds", [legacy] if legacy else []))
                    if template_id:
                        if not isinstance(template_id, str) or not gtzip.ID.fullmatch(template_id):
                            raise ValueError("Некорректный идентификатор шаблона")
                        if on and template_id not in ids:
                            gtzip.read_template(GTZIP, template_id)
                            ids.append(template_id)
                        elif not on and template_id in ids:
                            ids.remove(template_id)
                    elif on:
                        ids.clear()
                    else:
                        raise ValueError("Укажите плашку")
                    graphics["gtzipIds"] = ids
                    graphics.pop("gtzipId", None)
                    bump()
                return self.send_json({"ids": ids})
            if u.path == "/api/shot-txt/check":
                path = str(b.get("path") or "")
                if not path.strip():
                    raise ValueError("Укажите путь к файлу")
                kind, value, err = read_shot_txt(path)
                return self.send_json({"kind": kind, "value": value, "error": err})
            if u.path == "/api/upload":
                return self.send_json({"path": save_upload(b.get("name", "file.png"), b.get("data", ""), b.get("sub", ""))})
            if u.path == "/api/roster/parse":
                if b.get("text") is not None:
                    rows = read_text_table(b["text"])
                else:
                    m = re.match(r"data:[^;]*;base64,(.*)$", b.get("data", ""), re.S)
                    raw = base64.b64decode(m.group(1) if m else b.get("data", ""))
                    if (b.get("name", "").lower().endswith(".xlsx")) or raw[:2] == b"PK":
                        rows = read_xlsx(raw)
                    else:
                        try:
                            text = raw.decode("utf-8-sig")
                        except UnicodeDecodeError:
                            text = raw.decode("cp1251", errors="replace")
                        rows = read_text_table(text)
                return self.send_json(parse_roster(rows))
            if u.path == "/api/action":
                with LOCK:
                    res = self.action(b)
                    tournament_schedule.sync_names(STATE["tournament"])
                    bump()
                return self.send_json({"ok": True, "result": res})
            return self.send_json({"error": "not found"}, 404)
        except Exception as e:  # noqa
            return self.send_json({"error": str(e)}, 400)

    def action(self, b):
        t = b.get("type")
        if t == "clock":
            clock_action(b)
        elif t == "event":
            return add_event(b.get("event") or {})
        elif t == "undo":
            e = find_event(b.get("id"))
            if e:
                e["undone"] = bool(b.get("undone", True))
            return e
        elif t == "undoLast":
            by = b.get("by")
            for e in reversed(STATE["events"]):
                if not e["undone"] and (not by or e.get("by") == by) and e["kind"] != "note":
                    e["undone"] = True
                    return e
        elif t == "patch":
            path = b.get("path", "")
            target = STATE
            for k in [x for x in path.split(".") if x]:
                target = target.setdefault(k, {})
            merge(target, b.get("value") or {})
        elif t == "set":
            # заменить значение целиком: {"path": "teams.home.players", "value": [...]}
            keys = [x for x in b.get("path", "").split(".") if x]
            target = STATE
            for k in keys[:-1]:
                target = target.setdefault(k, {})
            target[keys[-1]] = b.get("value")
        elif t == "applyMode":
            m = STATE["match"]
            if b.get("mode") == "3x3":
                m.update({"mode": "3x3", "periodMin": 10, "otMin": 0, "shotFull": 12, "shotShort": 12, "scoreLimit": 21})
            else:
                m.update({"mode": "5x5", "periodMin": 10, "otMin": 5, "shotFull": 24, "shotShort": 14})
            clock_action({"op": "setPeriod", "period": 1})
            if m["mode"] == "3x3":
                trim_court(3)   # не больше 3 игроков на площадке на команду
        elif t == 'finishMatch':
            tr = STATE['tournament']
            on = bool(b.get('on', True))
            active = next((m for m in tr['schedule'] if m['id'] == tr.get('activeMatchId')), None)
            if on and active:
                return tournament_action('tournamentFinish', b)
            if not on and any(m['id'] == STATE['match'].get('scheduleId') and m['status'] == 'finished' for m in tr['schedule']):
                raise ValueError('Результат сохранён. Исправьте его кнопкой «Счёт» в расписании.')
            STATE['match']['finished'] = on
            cur = tr.get('activeMatchId')
            if on and cur:   # матч сетки (не расписания): сохраняем протокол сразу
                proto_safe(proto_save, t_match(cur), 'finish', True)
        elif t == "scLive":
            # атомарно включить/снять плашку Суперкубка; id="" снимает все
            sc = STATE["graphics"]["sc"]
            pid, on = str(b.get("id") or ""), b.get("on", True)
            if not pid:
                sc["live"] = []
            elif pid not in SC_PLATES:
                raise ValueError("Неизвестная плашка: %s" % pid)
            elif on and pid not in sc["live"]:
                sc["live"].append(pid)
            elif not on and pid in sc["live"]:
                sc["live"].remove(pid)
        elif t == "newGame":
            if not STATE['tournament'].get('activeMatchId'):
                STATE['match']['scheduleId'] = None
            STATE["match"]["finished"] = False
            STATE["events"] = []
            STATE["clock"]["arrow"] = ""
            clock_action({"op": "setPeriod", "period": 1})
            if STATE["match"]["mode"] == "3x3":
                seed_starters(3)   # стартовая тройка из отметок «Старт» (в 5×5 поведение прежнее)
            g = STATE["graphics"]
            for k in ("card", "lineup", "timeout", "title"):
                g[k]["on"] = False
            g["compare"] = g["leaders"] = g["summary"] = False
        elif t == "graphicsMatch":
            # игра для титровальщика: НЕ трогает активный матч и табло судей
            mid = b.get("id") or None
            if mid is not None:
                t_match(mid)
            STATE["graphics"]["selectedMatchId"] = mid
        elif t == "setEdition":
            # which: "graphics" (титровальщик) | "tablo" (табло и боковая лента); независимые режимы
            ed = str(b.get("edition") or "")
            if ed not in EDITIONS:
                raise ValueError("Оформление: supercup или kurchatov")
            if b.get("which") == "graphics":
                STATE["graphics"]["edition"] = ed
            elif b.get("which") == "tablo":
                STATE["settings"]["edition"] = ed
            else:
                raise ValueError("which: graphics или tablo")
        elif t in ('tournamentTeamSave','tournamentTeamDelete','tournamentTeamApply'):
            return t_edit_team(t, b)
        elif t in ("tournamentBuild", "tournamentStart", "tournamentStop", "tournamentFinish", "tournamentSetResult",
                   "tournamentSetEdition", "tournamentSchedulePreset", "tournamentScheduleSave"):
            if tournament_action(t, b) == "newGame":
                return self.action({"type": "newGame"})
        elif t == "shotSource":
            src = b.get("source")
            if src not in ("internal", "txt"):
                raise ValueError("Источник атаки: internal или txt")
            cfg = STATE["settings"]
            if src == "txt" and not str(cfg.get("shotTxtPath") or "").strip():
                raise ValueError("Сначала укажите путь к TXT-файлу в «Подготовке»")
            cfg["shotSource"] = src
            if src == "internal":
                cfg["shotTxtValue"], cfg["shotTxtStatus"] = None, "off"
        elif t == "swapTeams":
            tm = STATE["teams"]
            tm["home"], tm["away"] = tm["away"], tm["home"]
            sd = STATE["tournament"].get("activeSides")
            if sd:
                sd["home"], sd["away"] = sd["away"], sd["home"]   # счёт в сетке считается по командам, а не по сторонам
            sw = {"home": "away", "away": "home"}
            for e in STATE["events"]:
                if e.get("team") in sw:
                    e["team"] = sw[e["team"]]
        else:
            raise ValueError("неизвестное действие: %s" % t)
        return None


def main():
    os.makedirs(UPLOADS, exist_ok=True)
    with LOCK:
        proto_sync()
    threading.Thread(target=ticker, daemon=True).start()
    port = PORT
    try:
        srv = Server(('0.0.0.0', port), Handler)
    except OSError as exc:
        print(f'Не удалось открыть порт {port}: {exc}. Проверьте, не запущено ли уже табло.', file=sys.stderr)
        sys.exit(1)
    print("=" * 64)
    print(" Баскетбольное табло запущено. Не закрывайте это окно во время игры.")
    print("=" * 64)
    ips = lan_ips()
    host = ips[0] if ips else 'localhost'
    print(" На этом компьютере:  http://localhost:%d/" % port)
    for ip in ips:
        print(" С других ноутбуков:  http://%s:%d/" % (ip, port))
    print()
    print(" Главная:            http://%s:%d/" % (host, port))
    print(" Судья 1, время:     http://%s:%d/timer.html" % (host, port))
    print(" Судья 2, статистика: http://%s:%d/stats.html" % (host, port))
    print(" Титровальщик:       http://%s:%d/graphics.html" % (host, port))
    print(" Титры OBS / vMix:   http://%s:%d/gt-overlay.html" % (host, port))
    print(" ЛЭД-экран:          http://%s:%d/tablo.html" % (host, port))
    print(" Боковая лента:      http://%s:%d/tablo-side.html" % (host, port))
    print("=" * 64)
    if "--no-browser" not in sys.argv:
        threading.Timer(0.8, lambda: webbrowser.open("http://localhost:%d/" % port)).start()
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        save_state()


if __name__ == "__main__":
    main()

const GT = {
  fields: {
    "match.title": "Название турнира", "match.venue": "Площадка",
    "clock.game": "Игровое время", "clock.shot": "Время атаки", "clock.period": "Период",
    "home.score": "Счёт хозяев", "away.score": "Счёт гостей",
    "home.name": "Хозяева", "away.name": "Гости",
    "home.short": "Хозяева · сокращение", "away.short": "Гости · сокращение",
    "home.fouls": "Фолы хозяев", "away.fouls": "Фолы гостей",
    "title.line1": "Титр · строка 1", "title.line2": "Титр · строка 2",
    "player.name": "Выбранный игрок · имя", "player.num": "Выбранный игрок · номер",
    "player.pts": "Выбранный игрок · очки", "player.reb": "Выбранный игрок · подборы",
    "player.ast": "Выбранный игрок · передачи", "player.stl": "Выбранный игрок · перехваты",
    "player.tov": "Выбранный игрок · потери", "player.pf": "Выбранный игрок · фолы"
  },
  assets: {"home.logo": "Логотип хозяев", "away.logo": "Логотип гостей", "player.photo": "Фото выбранного игрока"},
  colors: {"home.color": "Цвет хозяев", "away.color": "Цвет гостей"},

  liveIds(graphics) {
    return graphics?.gtzipIds ?? (graphics?.gtzipId ? [graphics.gtzipId] : []);
  },

  values(s, d, templateId, draftRoster) {
    if (!s || !d) return {};
    const card = s.graphics.card;
    const player = s.teams[card.team] && card.player != null && card.player !== ""
      ? BS.player(s, card.team, card.player) : null;
    const line = player ? d.teams[card.team]?.players[player.id] : null;
    const values = {
      "match.title": s.match.title, "match.venue": s.match.venue,
      "clock.game": BS.periodLenMs(s, s.clock.period) ? BS.fmtGame(BS.rem(s.clock.game)) : "—",
      "clock.shot": BS.shotVisible(s) ? BS.shotText(s) : "",
      "clock.period": BS.periodShort(s),
      "title.line1": s.graphics.title.line1, "title.line2": s.graphics.title.line2,
      "player.name": player ? BS.pname(player, true) : "", "player.num": player?.num,
      "player.photo": player?.photo, "player.pts": line?.pts, "player.ast": line?.ast,
      "player.stl": line?.stl, "player.tov": line?.tov, "player.pf": line?.pf,
      "player.reb": line ? BS.reb(line) : ""
    };
    for (const side of ["home", "away"]) {
      const team = s.teams[side];
      for (const key of ["name", "short", "color", "logo"]) values[side + "." + key] = team[key];
      values[side + ".score"] = d.teams[side].score;
      values[side + ".fouls"] = d.teams[side].foulsPeriod;
    }
    const roster = draftRoster ?? s.graphics.gtzipRosters?.[templateId] ?? [];
    roster.forEach((choice, i) => {
      if (!choice || !s.teams[choice.team]) return;
      const p = BS.player(s, choice.team, choice.player);
      if (!p) return;
      const prefix = "roster." + (i + 1) + ".";
      values[prefix + "name"] = BS.pname(p, true);
      values[prefix + "num"] = p.num;
      values[prefix + "photo"] = p.photo;
    });
    return values;
  },

  mount(view, doc) {
    const stage = document.createElement("div");
    stage.className = "gt-stage";
    stage.style.width = doc.width + "px";
    stage.style.height = doc.height + "px";
    const entries = doc.layers.map(layer => {
      const el = document.createElement(layer.kind === "Image" ? "img" : "div");
      el.dataset.layer = layer.id;
      if (el.tagName === "IMG") el.alt = "";
      stage.append(el);
      const text = layer.kind === 'TextBlock' ? document.createElement('span') : null;
      if (text) {
        text.className = 'gt-text';
        el.append(text);
      }
      return {layer, el, text};
    });
    function fitText({layer: l, el, text}) {
      if (!text || !l.visible || !el.clientWidth || !el.clientHeight) return;
      const fits = () => text.scrollWidth <= text.clientWidth + 1 && text.scrollHeight <= el.clientHeight + 1;
      let lo = Math.min(l.size, 14), hi = l.size;
      text.style.fontSize = hi + 'px';
      if (fits()) return;
      while (hi - lo > .25) {
        const mid = (hi + lo) / 2;
        text.style.fontSize = mid + 'px';
        if (fits()) lo = mid; else hi = mid;
      }
      text.style.fontSize = lo + 'px';
    }
    view.replaceChildren(stage);
    const animationFrames = [];
    const reset = () => {
      for (const frame of animationFrames.splice(0)) {
        frame.getAnimations().forEach(animation => animation.cancel());
      }
      for (const {el} of entries) stage.append(el);
      stage.querySelectorAll(".gt-effect").forEach(frame => frame.remove());
    };
    return {
      reset,
      play(phase) {
        reset();
        const animations = [];
        for (const cue of doc.animations?.[phase] || []) {
          const targets = entries.filter(({layer}) => layer.visible && cue.layers.includes(layer.id));
          if (!targets.length) continue;
          const left = Math.min(...targets.map(({layer: l}) => l.x));
          const right = Math.max(...targets.map(({layer: l}) => l.x + l.w));
          const top = Math.min(...targets.map(({layer: l}) => l.y));
          const bottom = Math.max(...targets.map(({layer: l}) => l.y + l.h));
          const direction = cue.direction.toLowerCase();
          const centered = direction === "center";
          const vertical = centered ? cue.axis?.toUpperCase() === "Y" : /top|bottom|up|down/.test(direction);
          const reverse = /right|bottom|up/.test(direction);
          const bounds = [top, doc.width - right, doc.height - bottom, left];
          const cut = bounds.slice();
          const span = vertical ? bottom - top : right - left;
          const edge = vertical ? (reverse ? 0 : 2) : (reverse ? 3 : 1);
          cut[edge] += centered ? span / 2 : span;
          if (centered) cut[(edge + 2) % 4] += span / 2;
          const clip = edges => `inset(${edges.map(px => Math.max(0, px) + "px").join(" ")})`;
          let shown, hidden;
          if (cue.effect === "Reveal") {
            shown = {clipPath: clip(bounds)};
            hidden = {clipPath: clip(cut)};
          } else if (cue.effect === "Fade") {
            shown = {opacity: 1};
            hidden = {opacity: 0};
          } else if (cue.effect === "ZoomFade") {
            shown = {transform: "scale(1)", opacity: 1};
            hidden = {transform: "scale(0.85)", opacity: 0};
          } else {
            shown = {transform: "scale(1)"};
            hidden = {transform: vertical ? "scaleY(0)" : "scaleX(0)"};
          }
          const easing = {
            CubicEasingIn: "cubic-bezier(.55,.055,.675,.19)",
            CubicEasingOut: "cubic-bezier(.215,.61,.355,1)",
            CubicEasingInOut: "cubic-bezier(.645,.045,.355,1)"
          }[cue.easing] || "linear";
          for (const {el} of targets) {
            const frame = document.createElement("div");
            frame.className = "gt-effect";
            frame.style.transformOrigin = `${(left + right) / 2}px ${(top + bottom) / 2}px`;
            el.before(frame);
            frame.append(el);
            animationFrames.push(frame);
            animations.push(frame.animate(phase === "in" ? [hidden, shown] : [shown, hidden], {
              delay: cue.delay * 1000, duration: cue.duration * 1000, easing, fill: "both"
            }));
          }
        }
        return Promise.allSettled(animations.map(animation => animation.finished));
      },
      fit() {
        const scale = Math.min(view.clientWidth / doc.width, view.clientHeight / doc.height);
        stage.style.transform = `translate(${(view.clientWidth - doc.width * scale) / 2}px, ${(view.clientHeight - doc.height * scale) / 2}px) scale(${scale})`;
      },
      refitText() { for (const entry of entries) fitText(entry); },
      update(values, selected) {
        for (const entry of entries) {
          const {layer: l, el, text} = entry;
          el.style.display = l.visible ? "flex" : "none";
          el.classList.toggle("selected", l.id === selected);
          Object.assign(el.style, {left: l.x + "px", top: l.y + "px", width: l.w + "px", height: l.h + "px"});
          const value = l.bind ? values[l.bind] ?? "" : undefined;
          if (l.kind === "Image") {
            const src = value ?? l.src;
            if (src && el.getAttribute("src") !== src) el.src = src;
            if (!src) el.removeAttribute("src");
          } else if (l.kind === "Rectangle") {
            el.style.backgroundColor = value || l.color;
          } else {
            const place = {center: "center", right: "end", bottom: "end"};
            Object.assign(el.style, {
              fontFamily: JSON.stringify(l.font) + ", Arial, sans-serif", fontSize: l.size + "px",
              fontWeight: l.bold ? "700" : "400", color: l.color,
              justifyContent: place[l.align] || "start", alignItems: place[l.vertical] || "start",
              textTransform: l.uppercase ? "uppercase" : "none"
            });
            const label = String(value ?? l.text);
            const target = text || el;
            const key = JSON.stringify([label, l.size, l.w, l.h, l.font, l.bold, l.uppercase, l.visible]);
            if (entry.fitKey !== key) {
              entry.fitKey = key;
              if (target.textContent !== label) target.textContent = label;
              fitText(entry);
            }
          }
        }
      }
    };
  },

  async request(path = "", options) {
    const res = await fetch("/api/gtzip" + path, options);
    const body = await res.json();
    if (!res.ok) throw new Error(body.error || "Ошибка GTZIP");
    return body;
  },
  importFile(file) {
    return this.request("/import", {method: "POST", body: file,
      headers: {"X-Template-Name": encodeURIComponent(file.name)}});
  },
  post(path, body) {
    return this.request(path, {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(body)});
  }
};

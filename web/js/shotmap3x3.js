// Карта бросков 3×3: полуплощадка FIBA 15 × 11 м, 1 м = 100 единиц, кольцо сверху.
// Координаты событий нормализованы: x = X/1500, y = Y/1100.
const ShotMap3 = {
  W: 1500, H: 1100,
  HOOP: { x: 750, y: 157.5 },
  R2: 675,        // радиус линии 2-очковых от центра кольца
  SIDE: 90,       // прямые участки на расстоянии 0.90 м от боковых линий
  FT: { x: 0.5, y: 0.527 },   // линия штрафных (y = 580)
  FULL: 3,        // сколько последних бросков показываются без затухания
  PALE: 0.15,     // непрозрачность предпоследней точки в режиме «только последние»
  FLOOR: 0.12,    // минимальная непрозрачность самых старых бросков
  _prev: {},      // прозрачность каждой точки на прошлой отрисовке (для плавного перехода)

  /** Плавно доводит прозрачность точек до целевой. Вызывать после вставки svg в DOM. */
  animate(root) {
    const gs = [...root.querySelectorAll("g[data-to]")];
    gs.forEach((g) => getComputedStyle(g).opacity);   // фиксируем стартовое значение, иначе перехода не будет
    gs.forEach((g) => {
      if (g.style.opacity !== g.dataset.to) {
        g.style.transition = "opacity .7s ease";
        g.style.opacity = g.dataset.to;
      }
    });
  },

  /** Зона по нормализованной точке: '1pt' внутри дуги, '2pt' за ней. */
  classify(xn, yn) {
    const x = xn * this.W, y = yn * this.H;
    const dx = x - this.HOOP.x, dy = y - this.HOOP.y;
    const between = x > this.SIDE && x < this.W - this.SIDE;
    const inside = between && (y <= this.HOOP.y || Math.hypot(dx, dy) <= this.R2);
    return inside ? { zone: "1pt", pts: 1 } : { zone: "2pt", pts: 2 };
  },

  valid(p) {
    return p && [p.x, p.y].every((n) => Number.isFinite(n) && n >= 0 && n <= 1);
  },

  /** Нормализованная точка из события мыши над <svg>. */
  pointFrom(svg, ev) {
    const r = svg.getBoundingClientRect();
    const x = (ev.clientX - r.left) / r.width, y = (ev.clientY - r.top) / r.height;
    return { x: Math.min(1, Math.max(0, x)), y: Math.min(1, Math.max(0, y)) };
  },

  zoneLabel(pos) {
    return pos.zone === "ft" ? "штрафной" : pos.zone === "2pt" ? "+2 дальн." : "+1 ближн.";
  },

  /**
   * opts: { shots: [события], colors: {home, away}, pending: {x,y,zone,pts}|null,
   *         hi: id подсвеченного события|null }
   */
  draw(opts) {
    const o = opts || {};
    const colors = o.colors || {};
    // Свежесть: самые новые FULL бросков яркие, дальше плавно бледнеют (0.6, 0.48, 0.38 … до FLOOR)
    const list = (o.shots || []).slice().sort((a, b) => a.id - b.id), n = list.length, fade = o.fade !== false;
    const marks = list.map((e, idx) => {
      const rank = n - 1 - idx;   // 0 — самый свежий бросок
      const to = o.hi === e.id ? 1
        : o.lastTwo ? (rank === 0 ? 1 : rank === 1 ? this.PALE : 0)   // только последняя и очень бледная предпоследняя
        : !fade || rank < this.FULL ? 1 : Math.max(this.FLOOR, 0.6 * Math.pow(0.8, rank - this.FULL));
      const from = this._prev[e.id] === undefined ? to : this._prev[e.id];
      this._prev[e.id] = to;
      const x = e.shotPos.x * this.W, y = e.shotPos.y * this.H;
      const c = colors[e.team] || "#fff";
      const hi = o.hi === e.id;
      const two = e.shotPos.zone === "2pt";
      const lbl = e.shotPos.zone === "ft" ? "Ш" : two ? "2" : "1";
      return `<g data-ev="${e.id}" data-to="${to}" style="opacity:${from}">` +
        (hi ? `<circle cx="${x}" cy="${y}" r="46" fill="none" stroke="#fff" stroke-width="6"/>` : "") +
        `<circle cx="${x}" cy="${y}" r="26" fill="${two ? c : "#10141c"}" stroke="${c}" stroke-width="${two ? 4 : 8}"/>` +
        `<text x="${x}" y="${y + 9}" text-anchor="middle" font-size="26" font-weight="700" fill="${two ? "#fff" : c}">${lbl}</text></g>`;
    }).join("");
    let pend = "";
    if (this.valid(o.pending)) {
      const x = o.pending.x * this.W, y = o.pending.y * this.H;
      pend = `<g pointer-events="none"><circle cx="${x}" cy="${y}" r="30" fill="#ff8a1f55" stroke="#ff8a1f" stroke-width="6">` +
        `<animate attributeName="r" values="28;48;28" dur="1s" repeatCount="indefinite"/></circle>` +
        `<rect x="${x + 26}" y="${y - 62}" width="84" height="46" rx="10" fill="#ff8a1f"/>` +
        `<text x="${x + 68}" y="${y - 28}" text-anchor="middle" font-size="34" font-weight="800" fill="#111">+${o.pending.pts}</text></g>`;
    }
    const H = this.HOOP, line = 'stroke="#8a96ad" stroke-width="5" fill="none"';
    return `<svg viewBox="0 0 ${this.W} ${this.H}" aria-label="Карта бросков 3×3" style="display:block;width:100%;background:#151b27;border-radius:10px;cursor:crosshair">` +
      `<rect x="2.5" y="2.5" width="${this.W - 5}" height="${this.H - 5}" ${line}/>` +
      `<path d="M${this.SIDE} 0V299A675 675 0 0 0 ${this.W - this.SIDE} 299V0" ${line} stroke="#c9d3e6"/>` +
      `<path d="M505 0V580H995V0" ${line}/>` +
      `<path d="M570 580A180 180 0 0 1 930 580" ${line}/>` +
      `<path d="M570 580A180 180 0 0 0 930 580" ${line} stroke-dasharray="24 18"/>` +
      `<path d="M625 ${H.y}A125 125 0 0 0 875 ${H.y}" ${line}/>` +
      `<path d="M690 120H810" ${line} stroke-width="8"/>` +
      `<circle cx="${H.x}" cy="${H.y}" r="22.5" ${line} stroke="#ff8a1f" stroke-width="7"/>` +
      `<text x="${this.W / 2}" y="${this.H - 24}" text-anchor="middle" font-size="34" fill="#4d586e">кликните место броска</text>` +
      marks + pend + `</svg>`;
  }
};

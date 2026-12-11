/* Жизненный цикл плашек: .is-entering → .is-visible → .is-leaving. DOM не убирается, пока не закончится OUT. */
(function () {
  const SC = window.SC;
  const STEP = 260;        // сдвиг между слоями (мс)
  const SUB = 50;          // stagger строк внутри слоя (мс)
  const DUR_IN = 620, DUR_OUT = 420, OVERLAP = 120;

  /** const A = SC.anim(maxStep): A("wr", step, row?, rows?) → атрибуты слоя.
   *  Вход: step * STEP + row * SUB. Выход: обратный порядок — (maxStep - step) * STEP + (rows-1-row) * SUB. */
  SC.anim = function (maxStep) {
    return function (dir, step, row, rows) {
      row = row || 0; rows = rows || 1;
      const i = step * STEP + row * SUB;
      const o = (maxStep - step) * STEP + (rows - 1 - row) * SUB;
      return `data-a="${dir}" data-ms="${i},${o}" style="--ai:${i}ms;--ao:${o}ms"`;
    };
  };

  function span(el) {
    let i = 0, o = 0;
    el.querySelectorAll("[data-ms]").forEach((n) => {
      const [a, b] = n.dataset.ms.split(",").map(Number);
      if (a > i) i = a;
      if (b > o) o = b;
    });
    return {i, o};
  }

  const still = /[?&]still/.test(location.search);
  SC.leavingCount = 0;

  SC.cellState = (c) => c.state || "off";

  function flush(c) {
    if (c.pending != null) {
      const html = c.pending;
      c.pending = null;
      c.html = html;
      c.el.innerHTML = html;
      if (c.after) c.after(c.el);
    }
  }

  SC.show = function (c) {
    if (c.state === "in" || c.state === "on") return;
    if (c.state === "out") { c.want = true; return; }
    const go = () => {
      c.state = "in";
      c.el.classList.remove("is-leaving", "is-visible");
      c.el.classList.add("on");
      flush(c);
      void c.el.offsetWidth;                 // зафиксировать скрытое состояние слоёв
      if (still) { c.el.classList.add("is-visible"); c.state = "on"; return; }
      c.el.classList.add("is-entering");
      clearTimeout(c.timer);
      c.timer = setTimeout(() => {
        if (c.state !== "in") return;
        c.state = "on";
        c.el.classList.remove("is-entering");
        c.el.classList.add("is-visible");
        if (c.pending != null) flush(c);
        else c.after?.(c.el); // шрифт мог догрузиться во время IN
      }, span(c.el).i + DUR_IN + 60);
    };
    // новая плашка выходит с небольшим нахлёстом после ухода прежней
    if (SC.leavingCount > 0 && !still) { c.state = "wait"; setTimeout(go, OVERLAP); } else go();
  };

  SC.hide = function (c) {
    c.want = false;
    if (c.state === "wait") { c.state = "off"; return; }    // ещё не успела выйти
    if (!c.state || c.state === "off" || c.state === "out") return;
    clearTimeout(c.timer);
    c.state = "out";
    SC.leavingCount++;
    c.el.classList.remove("is-entering", "is-visible");
    c.el.classList.add("is-leaving");
    const wait = still ? 0 : span(c.el).o + DUR_OUT + 60;
    c.timer = setTimeout(() => {
      SC.leavingCount = Math.max(0, SC.leavingCount - 1);
      c.el.classList.remove("on", "is-leaving");
      c.state = "off";
      if (c.want) { c.want = false; SC.show(c); }
    }, wait);
  };

  /** Новый HTML: во время IN/OUT откладываем, чтобы не перезапускать слои. */
  SC.update = function (c, html) {
    if (c.html === html && c.pending == null) return;
    if (c.state === "in" || c.state === "out" || c.state === "wait") { c.pending = html; return; }
    c.pending = null;
    if (c.html === html) return;
    c.html = html;
    c.el.innerHTML = html;
    if (c.after) c.after(c.el);
  };
  SC.TIMING = {STEP, SUB, DUR_IN, DUR_OUT, OVERLAP};
})();

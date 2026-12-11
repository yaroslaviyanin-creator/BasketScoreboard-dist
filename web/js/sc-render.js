/* Отрисовка плашек в /gt-overlay.html: выбирает комплект по graphics.edition и ведёт жизненный цикл ячеек. */
(function () {
  const SC = window.SC;
  // какие плашки есть в каждом комплекте (нет макета — нет плашки)
  SC.PLATES = BS.PLATES;
  const SETS = [["supercup", "sc", () => SC.sc], ["kurchatov", "kb", () => SC.kb]];
  const root = document.getElementById("sc");

  SC.render = function (st, D) {
    const S = st.graphics && st.graphics.sc;
    if (!S) return;
    const edition = BS.graphicsEdition(st);
    const V = BS.gfxView(st, D);   // выбранная игра для титров; «Табло матча» (bug) остаётся живым
    const k = Math.max(0.2, (S.kb && +S.kb.scale ? +S.kb.scale : 100) / 100);
    root.style.setProperty("--kbk", k);
    for (const [ed, prefix, builders] of SETS) {
      const B = builders();
      for (const id of Object.keys(B)) {
        const key = prefix + "-" + id, c = SC.cell(key);
        if (prefix === "kb") c.el.classList.add("kbp");
        const want = ed === edition && S.live.includes(id) && SC.PLATES[ed].includes(id);
        if (want) {
          SC.update(c, id === "bug" ? B[id](st, S, D) : B[id](V.st, V.S, V.D));
          // высота плашки = высота содержимого (строки добавляются/убираются по числу игроков)
          const inner = !c.html ? null : c.el.querySelector(id === "schedule" && prefix === "sc" ? ".main" : id === "rosters2" && prefix === "sc" ? ".half" : null);
          if (inner) {
            const height = id === 'rosters2' ? Math.max(...Array.from(c.el.querySelectorAll('.half'), (n) => n.offsetHeight)) : inner.offsetHeight;
            const value = height + 'px';
            if (c.el.style.height !== value) c.el.style.height = value;
          }
          SC.show(c);
        } else SC.hide(c);
      }
    }
  };
  // что сейчас в эфире — для предпросмотра в пульте
  SC.liveNow = (st) => {
    const S = st.graphics && st.graphics.sc, ed = BS.graphicsEdition(st);
    return S ? S.live.filter((id) => SC.PLATES[ed].includes(id)) : [];
  };
})();

// Автоподгонка текста: если надпись шире своего блока, шрифт уменьшается, чтобы она не наезжала на соседей и не вылезала за край.
(function () {
  function textWidth(el) {
    const r = document.createRange();
    r.selectNodeContents(el);
    return r.getBoundingClientRect().width;
  }
  function fit(el) {
    el.style.fontSize = '';   // база берётся из CSS каждый раз, чтобы смена класса (например .ot) учитывалась
    const base = parseFloat(getComputedStyle(el).fontSize);
    el.style.fontSize = base + 'px';
    const box = el.getBoundingClientRect().width;
    if (!box) return;
    let w = textWidth(el);
    for (let i = 0; i < 3 && w > box + 0.5; i++) {
      const cur = parseFloat(el.style.fontSize);
      el.style.fontSize = Math.max(10, Math.floor((cur * box / w) * 100) / 100) + 'px';
      w = textWidth(el);
    }
  }
  function fitName(el) {
    const width = el.getBoundingClientRect().width;
    if (!width || !el.clientWidth) return;
    // Каждую строку измеряем отдельно; собственный flex-размер строки может быть шире родителя.
    const limit = width * (el.clientWidth - 2) / el.clientWidth;
    for (const line of el.children) {
      line.style.fontSize = '';
      if (textWidth(line) <= limit) continue;
      let lo = 0, hi = parseFloat(getComputedStyle(line).fontSize);
      for (let i = 0; i < 12; i++) {
        const mid = (lo + hi) / 2;
        line.style.fontSize = mid + 'px';
        if (textWidth(line) > limit) hi = mid; else lo = mid;
      }
      line.style.fontSize = lo + 'px';
    }
    // Блок с переносом (data-wrap): строки могут стать длиннее по высоте, тогда ужимаем все строки вместе.
    if (el.hasAttribute('data-wrap')) {
      for (let i = 0; i < 25 && el.scrollHeight > el.clientHeight + 1; i++) {
        for (const line of el.children) line.style.fontSize = parseFloat(getComputedStyle(line).fontSize) * 0.94 + 'px';
      }
    }
  }
  // Ряд колонок «подпись над значением» (.st-cols): все подписи получают один размер, максимально крупный из тех, при которых
  // четыре колонки (шире из подписи и значения) с минимальным зазором влезают в ряд.
  function fitRow(row) {
    const cols = [...row.querySelectorAll('.st-col')];
    if (!cols.length || !row.clientWidth) return;
    const lbs = cols.map((c) => c.querySelector('.lb')), vls = cols.map((c) => c.querySelector('.vl'));
    const width = (n) => { const r = document.createRange(); r.selectNodeContents(n); return r.getBoundingClientRect().width; };
    lbs.forEach((l) => { l.style.fontSize = ''; });
    const rowW = row.getBoundingClientRect().width, s = rowW / row.clientWidth;
    const lw = lbs.map(width), vw = vls.map(width), avail = rowW - 22 * s * (cols.length - 1);
    const need = (k) => lw.reduce((sum, w, i) => sum + Math.max(w * k, vw[i]), 0);
    let lo = 0.3, hi = 1;
    if (need(1) <= avail) lo = 1; else for (let i = 0; i < 14; i++) { const mid = (lo + hi) / 2; if (need(mid) > avail) hi = mid; else lo = mid; }
    const base = parseFloat(getComputedStyle(lbs[0]).fontSize);
    lbs.forEach((l) => { l.style.fontSize = (base * lo).toFixed(2) + 'px'; });
  }
  window.TFit = {
    fit,
    all(root) {
      root.querySelectorAll('.tx:not(.plus):not(.score)').forEach((el) => {
        if (el.matches('.ln') && el.closest('#side')) fitName(el); else fit(el);
      });
      root.querySelectorAll('.st-cols').forEach(fitRow);   // после общей подгонки: она сбрасывает размеры подписей
    },
  };
})();

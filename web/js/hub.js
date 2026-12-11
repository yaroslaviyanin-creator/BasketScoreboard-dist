(() => {
  const $ = BS.$;
  const links = [
    ['Расписание (для судей)', '/bracket.html'], ['Титровальщик', '/graphics.html'],
    ['Вывод для OBS / vMix', '/gt-overlay.html'], ['Основное LED-табло', '/tablo.html'],
    ['Боковая LED-лента', '/tablo-side.html'],
    ['Табло 16:9 для других кортов (1920×1080)', '/tablo-hd.html'],
  ];
  const note = $('#lan-note'), picker = $('#server-ip'), list = $('#lan-links');
  const lanAddress = (ip) => typeof ip === 'string' && /^\d{1,3}(\.\d{1,3}){3}$/.test(ip) &&
    ip.split('.').every(o => +o <= 255) && !/^(?:0|127)\.|^169\.254\.|^198\.(?:18|19)\./.test(ip) && +ip.split('.')[0] < 224;
  let port;

  function legacyCopy(value) {
    // На обычном HTTP по LAN Clipboard API может быть недоступен.
    const area = document.createElement('textarea');
    const previous = document.activeElement;
    area.value = value;
    area.readOnly = true;
    area.className = 'lan-copy-fallback';
    area.tabIndex = -1;
    document.body.append(area);
    area.focus({preventScroll: true});
    area.select();
    area.setSelectionRange(0, value.length);
    try { return document.execCommand('copy'); }
    catch (_) { return false; }
    finally { area.remove(); previous?.focus({preventScroll: true}); }
  }
  function copyButton(url, label) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.copy = url;
    button.textContent = 'Копировать';
    button.setAttribute('aria-label', `Копировать: ${label}`);
    let timer;
    button.onclick = async () => {
      let ok = false;
      try {
        if (window.isSecureContext && navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(url);
          ok = true;
        }
      } catch (_) { /* Пробуем обычное копирование при запрете Clipboard API. */ }
      ok ||= legacyCopy(url);
      clearTimeout(timer);
      button.classList.toggle('copied', ok);
      button.textContent = ok ? 'Скопировано' : 'Копировать';
      button.setAttribute('aria-label', `${ok ? 'Скопировано' : 'Копировать'}: ${label}`);
      $('#copy-feedback').textContent = ok ? `Скопировано: ${label}` : '';
      note.textContent = ok ? '' : 'Браузер заблокировал копирование. Скопируйте саму ссылку вручную.';
      note.hidden = ok;
      timer = setTimeout(() => {
        button.textContent = 'Копировать';
        button.classList.remove('copied');
        button.setAttribute('aria-label', `Копировать: ${label}`);
      }, 1500);
    };
    return button;
  }
  function render() {
    const ip = picker.value;
    list.replaceChildren();
    if (!lanAddress(ip) || !Number.isInteger(port) || port < 1 || port > 65535) return;
    note.hidden = true;
    for (const [label, path] of links) {
      const url = `http://${ip}:${port}${path}`;
      const line = document.createElement('li');
      const title = document.createElement('strong');
      const link = document.createElement('a');
      title.textContent = label;
      link.href = url;
      link.textContent = url;
      line.append(title, link, copyButton(url, label));
      list.append(line);
    }
  }
  picker.onchange = render;
  BS.connect(() => {});
  fetch('/api/info').then(r => {
    if (!r.ok) throw new Error('api/info');
    return r.json();
  }).then(info => {
    port = info.port;
    const ips = [...new Set([info.primaryIp, ...(Array.isArray(info.ips) ? info.ips : [])].filter(lanAddress))];
    if (!ips.length) {
      note.textContent = 'Сетевой IPv4 не найден. Подключите компьютер к Wi-Fi или Ethernet и обновите страницу.';
      return;
    }
    for (const ip of ips) picker.append(new Option(ip, ip));
    $('#ip-picker').hidden = ips.length < 2;
    render();
  }).catch(() => {
    note.textContent = 'Не удалось получить сетевой адрес. Проверьте связь с сервером и обновите страницу.';
  });
})();

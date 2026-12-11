const Shortcuts = {
  mount(role, actions, { ready, onChange = () => {}, numbers } = {}) {
    const store = "basket.shortcuts." + role;
    let overrides = {};
    try { overrides = JSON.parse(localStorage.getItem(store)) || {}; } catch {}
    const binding = id => overrides[id] ?? actions[id][1];
    const label = key => key ? key.split("+").map(part => ({
      Space: "Пробел", Escape: "Esc", ArrowUp: "↑", ArrowDown: "↓",
      ArrowLeft: "←", ArrowRight: "→", BracketLeft: "[", BracketRight: "]",
      Mod: "Ctrl/⌘"
    }[part] || part.replace(/^(Key|Digit)/, ""))).join("+") : "—";
    const dialog = document.createElement("dialog");
    dialog.className = "shortcut-dialog";
    document.body.append(dialog);
    let capture = null;
    let message = "";
    function render() {
      dialog.innerHTML = `<h2>Горячие клавиши пульта</h2>
        <p>Настройки сохраняются в этом браузере отдельно для каждого пульта.</p>
        ${numbers ? "<p>Цифры зарезервированы для выбора игрока по номеру.</p>" : ""}
        <p role="status">${BS.esc(message)}</p>
        <div class="shortcut-list">${Object.entries(actions).map(([id, [name]]) =>
          `<div><span>${BS.esc(name)}</span><button data-bind="${id}">${capture === id ? "Нажмите клавиши…" : BS.esc(label(binding(id)))}</button><button data-clear="${id}" aria-label="Отключить: ${BS.esc(name)}">×</button></div>`).join("")}</div>
        <div class="row shortcut-footer"><button data-reset>По умолчанию</button><button data-close autofocus>Готово</button></div>`;
    }
    function save() {
      try { localStorage.setItem(store, JSON.stringify(overrides)); message = ""; }
      catch { message = "Браузер не разрешил сохранить настройки. Изменения действуют до обновления страницы."; }
      render();
      dialog.querySelector("[data-close]").focus();
      onChange();
    }
    dialog.onclick = e => {
      const button = e.target.closest("button");
      if (!button) return;
      const { bind, clear, reset, close } = button.dataset;
      capture = bind || null;
      message = "";
      if (close !== undefined) dialog.close();
      else if (reset !== undefined) { overrides = {}; save(); }
      else if (clear) { overrides[clear] = ""; save(); }
      else render();
    };
    dialog.addEventListener("close", () => { capture = null; message = ""; });
    const open = document.createElement("button");
    open.textContent = "Горячие клавиши";
    const nav = document.querySelector("header nav");
    if (nav) nav.before(open); else document.querySelector("header").append(open);
    open.onclick = () => { render(); dialog.showModal(); };
    document.addEventListener("keydown", e => {
      if (e.isComposing || !e.code || /^(Shift|Control|Alt|Meta)(Left|Right)$/.test(e.code)) return;
      const code = e.code.replace(/^Numpad(\d)$/, "Digit$1");
      const key = [e.ctrlKey || e.metaKey ? "Mod" : "", e.altKey ? "Alt" : "", e.shiftKey ? "Shift" : "", code].filter(Boolean).join("+");
      if (dialog.open) {
        if (!capture) return;
        e.preventDefault();
        if (e.repeat) return;
        const existing = Object.keys(actions).find(id => id !== capture && binding(id) === key);
        if (existing || (numbers && /^Digit\d$/.test(key))) {
          message = existing ? "Уже назначено: " + actions[existing][0] : "Цифра используется для выбора игрока.";
          render();
          return;
        }
        overrides[capture] = key;
        capture = null;
        save();
        return;
      }
      if (!ready() || e.defaultPrevented || e.target.closest?.("input, textarea, select, [contenteditable]")) return;
      if (e.target.closest?.("button, a, summary") && ["Space", "Enter"].includes(key) && e.target.matches(":focus-visible")) return;
      const id = Object.keys(actions).find(id => binding(id) === key);
      if (id || (numbers && /^Digit\d$/.test(key))) {
        e.preventDefault();
        if (!e.repeat) {
          if (id) actions[id][2]();
          else numbers(key.slice(-1));
        }
      }
    });
    return id => label(binding(id));
  }
};

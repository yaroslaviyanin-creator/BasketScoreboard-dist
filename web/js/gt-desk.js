(() => {
  const $ = BS.$;
  const renderPlayer = GTPlayer.mount($("#gtPlayer"));
  let templates = [];
  let live = [];
  let busy = false;
  let loaded = false;
  let libraryRequest = 0;
  let lastState = null;
  const htmlLive = () => {
    const sc = lastState && lastState.graphics.sc;
    return sc ? sc.live.filter(id => BS.PLATES[BS.graphicsEdition(lastState)].includes(id)) : [];
  };
  const actions = {off: ["Снять всё с эфира", "Escape", () => offAll()]};
  const keyLabel = Shortcuts.mount("gtzip.graphics", actions, {
    ready: () => BS.online && !busy,
    onChange: render
  });

  function render() {
    $("#add").disabled = busy;
    const any = live.length + htmlLive().length;   // GTZIP + HTML-плашки
    $("#off").disabled = busy || !BS.online || !any;
    $("#off").classList.toggle("primary", !!any);
    $("#off-key").textContent = keyLabel("off");
    $("#blank").hidden = !!any;   // «Эфир пуст» только если нет ни одной плашки
    $("#current").textContent = any ? "В эфире: " + any : "";
    if (!loaded) return;
    $("#library").innerHTML = templates.length ? templates.map(item => `
      <article class="plate col ${live.includes(item.id) ? "live" : ""}">
        <div class="row panel-head"><strong>${BS.esc(item.name)}</strong>
          ${live.includes(item.id) ? '<span class="state small">В эфире</span>' : ""}
        </div>
        <div class="row">
          <span class="small muted">${item.width}×${item.height}</span>
          <a class="small" href="/gtzip.html?id=${encodeURIComponent(item.id)}">Привязки и предпросмотр</a>
          <button data-toggle="${item.id}" aria-pressed="${live.includes(item.id)}" ${busy || !BS.online ? "disabled" : ""}>${live.includes(item.id) ? "Снять" : "В эфир"} <span class="kbd">${BS.esc(keyLabel(item.id))}</span></button>
          <button class="delete" data-delete="${item.id}" ${busy ? "disabled" : ""}>Удалить</button>
        </div>
      </article>`).join("") : '<span class="muted">Плашек пока нет. Добавь файл .gtzip, чтобы начать.</span>';
  }

  function setLibrary(items) {
    templates = items;
    loaded = true;
    for (const id of Object.keys(actions)) if (id !== "off") delete actions[id];
    for (const item of templates) actions[item.id] = ["В эфир / снять · " + item.name, "", () => take(item.id, !live.includes(item.id))];
  }

  async function run(task) {
    if (busy) return;
    ++libraryRequest;
    busy = true;
    $("#status").textContent = "";
    render();
    try { await task(); }
    catch (error) { $("#status").textContent = error.message; }
    finally { busy = false; render(); }
  }

  function take(id, on = true) {
    if (!BS.online || (id ? live.includes(id) === on : !live.length)) return;
    run(async () => {
      await GT.post("/live", {id, on});
    });
  }

  $("#library").onclick = event => {
    const button = event.target.closest("[data-toggle], [data-delete]");
    if (button?.dataset.toggle) {
      const id = button.dataset.toggle;
      take(id, !live.includes(id));
    } else if (button?.dataset.delete) {
      const id = button.dataset.delete;
      const removed = templates.find(item => item.id === id);
      if (removed && confirm(`Удалить плашку «${removed.name}»?`)) run(async () => {
        await GT.post("/delete", {id});
        setLibrary(templates.filter(item => item.id !== id));
        $("#status").textContent = "Плашка удалена";
      });
    }
  };
  $("#add").onclick = () => $("#file").click();
  $("#file").onchange = event => {
    const file = event.target.files[0];
    event.target.value = "";
    if (!file) return;
    run(async () => {
      const template = await GT.importFile(file);
      setLibrary([...templates, template]);
      $("#status").textContent = "Плашка добавлена. Привязки можно настроить перед выводом.";
    });
  };
  // снимает всё: HTML-плашки (с анимацией выхода) и GTZIP
  function offAll() {
    if (!BS.online) return;
    if (htmlLive().length) BS.act("scLive", {id: ""}).catch(() => {});
    if (live.length) take("");
  }
  $("#off").onclick = offAll;
  async function refresh() {
    if (busy) return;
    const request = ++libraryRequest;
    try {
      const items = await GT.request();
      if (request !== libraryRequest) return;
      setLibrary(items);
      render();
    } catch (error) {
      if (request === libraryRequest) $("#status").textContent = error.message;
    }
  }
  window.addEventListener("focus", refresh);
  BS.connect(s => { lastState = s; renderPlayer(s); live = GT.liveIds(s.graphics); render(); });
  refresh();
})();

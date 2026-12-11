(() => {
  const $ = BS.$;
  const renderPlayer = GTPlayer.mount($("#gtPlayer"));
  const roster = GTRoster.mount($("#roster-panel"), () => {
    rosterDirty = true;
    controls();
  });
  let rosterDirty = false;
  const view = $("#view");
  let state, derived, doc, stage, selected, dirty = false, busy = false;
  const categories = {
    text: "Текст",
    color: "Цвета",
    logo: "Логотипы",
    photo: "Фото",
    background: "Фоны и декор"
  };
  const dimensions = ["x", "y", "w", "h"];
  new ResizeObserver(() => stage?.fit()).observe(view);
  BS.connect((s, d) => { renderPlayer(s);
    roster.render(s);
    if (doc && !rosterDirty) roster.set(s.graphics.gtzipRosters?.[doc.id]);
    state = s; derived = d; controls(); });
  setInterval(() => stage?.update(GT.values(state, derived, doc?.id, roster.get()), selected?.id), 80);

  function option(value, text) { return new Option(text, value); }
  function controls() {
    const live = GT.liveIds(state?.graphics).includes(doc?.id);
    $("#air").textContent = live ? "Этот шаблон в эфире" : "Шаблон вне эфира";
    $("#roster-panel").inert = busy || !state;
    $("#save").disabled = busy || !(dirty || rosterDirty) || !state;
    $("#roster-auto").disabled = busy || !doc?.layers.some(layer =>
      (!layer.bind || layer.bind.startsWith("player.")) && GTRoster.suggestedBinding(layer));
    $("#live").disabled = busy || !doc || !state || dirty || rosterDirty || live;
    $("#off").disabled = busy || !live;
    $("#file").disabled = $("#templates").disabled = busy;
  }
  async function run(task) {
    busy = true;
    controls();
    $("#status").textContent = "";
    try { await task(); }
    catch (error) { $("#status").textContent = error.message; }
    finally { busy = false; controls(); }
  }
  async function library() {
    const list = await GT.request();
    $("#templates").replaceChildren(option("", "Выбрать"), ...list.map(t => option(t.id, t.name)));
    $("#templates").value = doc?.id || "";
  }
  function category(layer) {
    if (layer.kind === "TextBlock") return "text";
    if (layer.kind === "Rectangle") return "color";

    // A data binding is a better hint than the designer's layer name.
    if (layer.bind?.endsWith(".logo")) return "logo";
    if (layer.bind?.endsWith(".photo")) return "photo";

    const name = layer.name.toLowerCase().trim();
    if (/^(фон|fon|background|bg|подложка)/u.test(name)) return "background";
    if (/лого|logo|эмблем/u.test(name)) return "logo";
    if (/фото|photo|portrait/u.test(name)) return "photo";
    return "background";
  }

  function groupLayers(layerId) {
    const select = $("#layer");
    const groups = new Map(Object.entries(categories).map(([key, label]) => {
      const group = document.createElement("optgroup");
      group.label = label;
      return [key, group];
    }));
    for (const layer of doc.layers) {
      groups.get(category(layer)).append(option(layer.id, layer.name));
    }
    select.replaceChildren(...[...groups.values()].filter(group => group.children.length));
    if (layerId != null) select.value = layerId;
    if (select.selectedIndex === -1 && select.options.length) select.selectedIndex = 0;
  }

  function show(template, layerId) {
    doc = template;
    $("#roster-panel").hidden = false;
    roster.set(state?.graphics.gtzipRosters?.[doc.id]);
    stage = GT.mount(view, doc);
    stage.fit();
    $("#canvas").textContent = `${doc.name} · ${doc.width}×${doc.height}`;
    const enter = doc.animations?.in.length || 0;
    const exit = doc.animations?.out.length || 0;
    $("#warnings").textContent = [
      `Переходы GTZIP · появление: ${enter}, уход: ${exit}`,
      ...doc.warnings
    ].join(". ");
    groupLayers(layerId);
    dirty = false;
    selectLayer();
  }
  function selectLayer() {
    selected = doc?.layers.find(l => l.id === $("#layer").value);
    $("#edit").hidden = !selected;
    if (!selected) return;
    const fields = selected.kind === "Image" ? GT.assets : selected.kind === "Rectangle" ? GT.colors : GT.fields;
    $("#binding").replaceChildren(option("", "Значение из GTZIP"), ...Object.entries(fields).map(([id, name]) => option(id, name)));
    const rosterFields = selected.kind === "Image" ? ["photo"] : selected.kind === "TextBlock" ? ["name", "num"] : [];
    for (const field of rosterFields) {
      const group = document.createElement("optgroup");
      group.label = "Состав · " + GTRoster.fields[field].toLowerCase();
      for (let i = 1; i <= GTRoster.size; i++) group.append(option(`roster.${i}.${field}`, `Игрок ${i} · ${GTRoster.fields[field].toLowerCase()}`));
      $("#binding").append(group);
    }
    $("#binding").value = selected.bind;
    $("#visible").checked = selected.visible;
    for (const key of dimensions) $("#" + key).value = selected[key];
  }
  function change(key, value) {
    if (!selected || busy) return;
    selected[key] = value;
    dirty = true;
    controls();
  }
  $("#layer").onchange = selectLayer;
  view.onclick = e => {
    if (e.target.dataset.layer === undefined) return;
    $("#layer").value = e.target.dataset.layer;
    selectLayer();
  };
  $("#binding").onchange = e => {
    if (!selected || busy) return;
    const previous = category(selected);
    change("bind", e.target.value);
    if (category(selected) !== previous) groupLayers(selected.id);
  };
  $("#visible").onchange = e => change("visible", e.target.checked);
  for (const key of dimensions) {
    $("#" + key).onchange = e => {
      const input = e.target;
      if (!input.checkValidity() || !Number.isFinite(input.valueAsNumber) || Math.abs(input.valueAsNumber) > 100000) {
        input.value = selected[key];
        return;
      }
      change(key, input.valueAsNumber);
    };
  }
  $("#roster-auto").onclick = () => {
    for (const layer of doc.layers) {
      const binding = GTRoster.suggestedBinding(layer);
      if (binding && (!layer.bind || layer.bind.startsWith("player."))) layer.bind = binding;
    }
    dirty = true;
    selectLayer();
    controls();
  };
  function canSwitch() { return !(dirty || rosterDirty) || confirm("Переключиться без сохранения правок?"); }
  $("#templates").onchange = e => {
    const id = e.target.value;
    e.target.value = doc?.id || "";
    if (!id || id === doc?.id || !canSwitch()) return;
    run(async () => {
      const template = await GT.request("/" + id);
      rosterDirty = false;
      show(template);
      e.target.value = id;
    });
  };
  $("#file").onchange = e => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file || !canSwitch()) return;
    run(async () => {
      const template = await GT.importFile(file);
      rosterDirty = false;
      show(template);
      await library();
    });
  };
  $("#save").onclick = () => run(async () => {
    if (rosterDirty) {
      const positions = roster.get();
      await BS.patch("graphics.gtzipRosters", {[doc.id]: positions});
      // The event stream may deliver the new assignment after the HTTP response.
      state.graphics.gtzipRosters = {...state.graphics.gtzipRosters, [doc.id]: positions};
      rosterDirty = false;
    }
    if (dirty) {
      const layers = Object.fromEntries(doc.layers.map(({id, bind, x, y, w, h, visible}) =>
        [id, {bind, x, y, w, h, visible}]));
      show(await GT.post("/save", {id: doc.id, layers}), selected?.id);
    }
    $("#status").textContent = "Состав и привязки сохранены";
  });
  $("#live").onclick = () => run(() => GT.post("/live", {id: doc.id}));
  $("#off").onclick = () => run(() => GT.post("/live", {id: doc.id, on: false}));
  window.addEventListener("beforeunload", e => { if (dirty || rosterDirty) { e.preventDefault(); e.returnValue = ""; } });
  run(async () => {
    await library();
    const id = new URLSearchParams(location.search).get("id");
    if (id) {
      show(await GT.request("/" + encodeURIComponent(id)));
      $("#templates").value = doc.id;
    }
  });
})();

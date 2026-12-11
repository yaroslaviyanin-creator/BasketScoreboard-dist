const GTRoster = {
  size: 16,
  fields: {name: "Имя", num: "Номер", photo: "Фото"},

  suggestedBinding(layer) {
    const name = layer.name.trim().toLowerCase();
    const patterns = layer.kind === "TextBlock"
      ? [["name", /^имя\s+(\d+)$/u], ["num", /^(\d+)\s+номер$/u]]
      : layer.kind === "Image" ? [["photo", /^№\s*(\d+)\s+фото$/u]] : [];
    for (const [field, pattern] of patterns) {
      const match = name.match(pattern);
      const slot = Number(match?.[1]);
      if (slot >= 1 && slot <= this.size) return `roster.${slot}.${field}`;
    }
    return "";
  },

  mount(root, markDirty) {
    const rows = root.querySelector("#rosterRows");
    const assignments = Array(this.size).fill(null);
    const selects = assignments.map((_, i) => {
      const label = document.createElement("label");
      label.className = "roster-row";
      label.append("Игрок " + (i + 1));
      const select = document.createElement("select");
      label.append(select);
      rows.append(label);
      select.onchange = () => {
        assignments[i] = choices.get(select.value) || null;
        markDirty();
      };
      return select;
    });
    let choices = new Map();
    let teams = [];
    let signature = "";
    const key = player => player ? JSON.stringify([player.team, player.player]) : "";
    const updateSelections = () => selects.forEach((select, i) => {
      const value = key(assignments[i]);
      const missing = select.querySelector("[data-missing]");
      if (missing?.value !== value) missing?.remove();
      if (value && !choices.has(value) && !select.querySelector("[data-missing]")) {
        const option = new Option("Игрок удалён из состава", value);
        option.dataset.missing = "";
        select.add(option);
      }
      select.value = value;
    });

    root.querySelectorAll("[data-fill-team]").forEach(button => {
      button.onclick = () => {
        const team = teams.find(team => team.side === button.dataset.fillTeam);
        if (!team?.players.length) return;
        const ordered = [...team.players].sort((a, b) => Number(b.starter) - Number(a.starter));
        for (let i = 0; i < assignments.length; i++) assignments[i] = ordered[i]?.choice || null;
        updateSelections();
        markDirty();
      };
    });

    return {
      set(positions) {
        for (let i = 0; i < assignments.length; i++) assignments[i] = positions?.[i] || null;
        updateSelections();
      },
      get() { return assignments.slice(); },
      render(state) {
        teams = ["home", "away"].map(side => ({
          side, name: state.teams[side].name || (side === "home" ? "Хозяева" : "Гости"),
          players: (state.teams[side].players || []).map(p => ({
            choice: {team: side, player: p.id}, starter: !!p.starter,
            label: [p.num != null && p.num !== "" ? "№" + p.num : "", BS.pname(p, true)].filter(Boolean).join(" ") || "Без имени"
          }))
        }));
        const next = JSON.stringify(teams);
        if (next === signature) return;
        signature = next;
        choices = new Map(teams.flatMap(team => team.players.map(p => [key(p.choice), p.choice])));
        for (const select of selects) {
          const groups = teams.filter(team => team.players.length).map(team => {
            const group = document.createElement("optgroup");
            group.label = team.name;
            group.append(...team.players.map(p => new Option(p.label, key(p.choice))));
            return group;
          });
          select.replaceChildren(new Option("Пустая строка", ""), ...groups);
        }
        root.querySelectorAll("[data-fill-team]").forEach(button => {
          button.disabled = !teams.find(team => team.side === button.dataset.fillTeam)?.players.length;
        });
        updateSelections();
      }
    };
  }
};

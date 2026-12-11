const GTPlayer = {
  mount(select) {
    let roster = new Map();
    let current = "";
    let fingerprint = "";
    let saving = false;
    select.onchange = async () => {
      const choice = roster.get(select.value);
      if (!choice) { select.value = current; return; }
      if (!BS.online) {
        select.value = current;
        BS.toast("Нет связи с сервером");
        return;
      }
      saving = true;
      select.disabled = true;
      try {
        await BS.patch("graphics.card", choice);
      } catch {
        select.value = current;
        BS.toast("Не удалось выбрать игрока");
      } finally {
        saving = false;
        select.disabled = roster.size <= 1;
      }
    };

    return state => {
      const teams = ["home", "away"].map(side => {
        const team = state.teams[side];
        return {side, name: team.name || (side === "home" ? "Хозяева" : "Гости"),
          players: (team.players || []).map(player => ({
            id: player.id,
            label: [player.num !== "" && player.num != null ? "№" + player.num : "", BS.pname(player, true)].filter(Boolean).join(" ") || "Без имени"
          }))};
      });
      const next = JSON.stringify(teams);
      const key = (team, player) => JSON.stringify([team, player]);
      if (next !== fingerprint) {
        fingerprint = next;
        const placeholder = teams.some(team => team.players.length) ? "Без игрока" : "Добавь игроков в «Подготовке»";
        roster = new Map([["", {player: ""}]]);
        const groups = teams.filter(team => team.players.length).map(({side, name, players}) => {
          const group = document.createElement("optgroup");
          group.label = name;
          for (const {id, label} of players) {
            const value = key(side, id);
            roster.set(value, {team: side, player: id});
            group.append(new Option(label, value));
          }
          return group;
        });
        select.replaceChildren(new Option(placeholder, ""), ...groups);
      }
      const card = state.graphics.card;
      const selected = key(card.team, card.player);
      const previous = current;
      current = roster.has(selected) ? selected : "";
      if (!saving || current !== previous) select.value = current;
      select.disabled = saving || roster.size <= 1;
    };
  }
};

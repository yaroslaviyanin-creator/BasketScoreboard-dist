// Coordinates are stored relative to a half court, basket at the top.
const ShotMap = {
  valid(p) {
    return p && [p.x, p.y].every(n => Number.isFinite(n) && n >= 0 && n <= 1);
  },
  draw(events, pending) {
    const markers = events.filter(e => e.kind === "shot" && !e.undone && this.valid(e.point)).map(e => {
      const x = e.point.x * 150, y = e.point.y * 140;
      const color = e.team === "home" ? "#db4c27" : "#2563eb";
      return e.made ? `<circle cx="${x}" cy="${y}" r="2" fill="${color}"/>` :
        `<path d="M${x-2} ${y-2}l4 4m0 -4l-4 4" stroke="${color}"/>`;
    }).join("");
    const cursor = this.valid(pending) ? `<circle cx="${pending.x*150}" cy="${pending.y*140}" r="3" fill="none" stroke="#151515"/>` : "";
    return `<svg viewBox="0 0 150 140" aria-label="Карта бросков" style="display:block;width:100%;background:#f3e3c5"><g stroke="#896e48" fill="none"><rect x="0.5" y="0.5" width="149" height="139"/><path d="M50.5 0v58h49V0M9 0v30a67.5 67.5 0 0 0 132 0V0M66 12h18"/><circle cx="75" cy="16" r="2.3"/><circle cx="75" cy="58" r="18"/></g>${markers}${cursor}</svg>`;
  }
};

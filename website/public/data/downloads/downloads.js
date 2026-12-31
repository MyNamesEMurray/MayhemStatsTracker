const rows = document.getElementById("downloads");

function cell(...children) {
  const td = document.createElement("td");
  td.append(...children);
  return td;
}

try {
  const res = await fetch("/data/files/index.json");
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const { patches } = await res.json();
  rows.replaceChildren(
    ...patches.map((p) => {
      const link = document.createElement("a");
      link.className = "button";
      link.href = `/data/files/${p.patch}.json`;
      link.download = `mayhemstats-${p.patch}.json`;
      link.textContent = "Download";
      link.setAttribute("aria-label", `Download patch ${p.patch}`);
      const row = document.createElement("tr");
      row.append(
        cell(p.patch),
        cell(p.matches.toLocaleString()),
        cell(`${(p.bytes / 1e6).toFixed(1)} MB`),
        cell(link),
      );
      row.firstChild.className = "strong";
      row.lastChild.className = "end";
      return row;
    }),
  );
} catch {
  rows.querySelector("td").textContent = "The files didn't load. Try again.";
}

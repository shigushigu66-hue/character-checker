import { adjust, cgStage, effectSummary, imageFile, owns } from "./model.mjs";
import { button, el, portrait } from "./ui.mjs";

const levels = [
  ["char", "本体", 5], ["equip", "専用装備", 5], ["progress", "開放", 6],
  ["total", "所持"], ["max", "完凸"], ...Array.from({ length: 5 }, (_, index) =>
    ["effect" + (index + 1), "効果 " + (index + 1)])
];
const fieldInfo = Object.fromEntries(levels.map(row => [row[0], row.slice(1)]));

export function stepper(type, item, field, change) {
  const [label, max] = fieldInfo[field];
  const row = el("div", undefined, { class: "stepper", role: "group", "aria-label": item.name + " " + label });
  const legend = el("span", field === "equip" ? "装備" : label, { class: "step-label" });
  const minus = button("−", { "aria-label": item.name + " " + label + "を減らす" });
  const plus = button("＋", { "aria-label": item.name + " " + label + "を増やす" });
  const output = el("output", undefined, { "aria-label": label });
  minus.onclick = () => change(item.id, field, -1);
  plus.onclick = () => change(item.id, field, 1);
  row.append(legend, minus, output, plus);
  return {
    row,
    render(record, readonly) {
      const value = record[field] === -1 ? "–" : record[field];
      output.textContent = max ? value + "/" + max : value;
      minus.hidden = plus.hidden = readonly;
      minus.disabled = adjust(type, record, field, -1) === record;
      plus.disabled = adjust(type, record, field, 1) === record;
      row.classList.toggle("readonly", readonly);
    }
  };
}

export function makeCard(type, item, change, openEquipment) {
  const card = el("article", undefined, { class: "collection-card", "data-id": item.id });
  const status = el("div", undefined, { class: "card-status" });
  const photo = portrait(imageFile(item.id), "");
  const heading = el("h2", item.name, { class: "card-title" });
  const summary = el("p", undefined, { class: "card-summary" });
  card.append(photo, status);
  status.append(heading);
  let controls = [];
  if (type === "equipment") {
    const details = button("詳細", { class: "card-open", "aria-label": item.name + "の詳細" });
    details.onclick = () => openEquipment(item);
    status.append(summary, details);
  } else {
    controls = (type === "cg" ? ["progress"] : ["char", "equip"]).map(field => stepper(type, item, field, change));
    status.append(...controls.map(step => step.row));
    if (type === "cg") status.append(summary);
  }
  return {
    card,
    render(record, readonly) {
      card.classList.toggle("unowned", !owns(type, record));
      card.classList.toggle("cg-complete", type === "cg" && record.progress === 6);
      card.classList.toggle("char-complete", type === "character" && record.char === 5);
      card.classList.toggle("both-complete", type === "character" && record.char === 5 && record.equip === 5);
      controls.forEach(control => control.render(record, readonly));
      if (type === "cg") summary.textContent = cgStage(record.progress);
      if (type === "equipment") {
        const effects = effectSummary(record);
        summary.textContent = "所持 " + record.total + " ・ 完凸 " + record.max + (effects.length ? "\n" + effects.join(" ") : "");
      }
    }
  };
}

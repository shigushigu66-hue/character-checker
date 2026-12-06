import { effectSummary, imageFile, orderedItems, PAGES, recordFor } from "./model.mjs";
import { download, localDate } from "./ui.mjs";

const BACKGROUND = "#f5f7fb";
const CARD = 130;
const GAP = 10;
const COLUMNS = 7;
const TOP = 121;

function loadImage(item) {
  return new Promise(resolve => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = imageFile(item.id);
  });
}

function display(type, data) {
  if (type === "character") {
    const level = number => number === -1 ? "--" : number;
    return {
      lines: ["本体 " + level(data.char) + "/5", "装備 " + level(data.equip) + "/5"],
      faded: data.char === -1 && data.equip === -1,
      border: data.char === 5 ? (data.equip === 5 ? "#ff4444" : "#3399ff") : ""
    };
  }
  if (type === "cg") return {
    lines: [data.progress + "/6"], faded: data.progress === 0,
    border: data.progress === 6 ? "#ff69b4" : ""
  };
  const effects = effectSummary(data);
  return { lines: ["所持" + data.total + "｜完凸" + data.max, ...(effects.length ? [effects.join(" ")] : [])] };
}

function drawCard(ctx, x, y, height, image, { lines, faded, border }) {
  ctx.save();
  ctx.globalAlpha = faded ? 0.45 : 1;
  ctx.beginPath();
  ctx.roundRect(x, y, CARD, height, 14);
  ctx.fillStyle = "#fff";
  ctx.shadowColor = "rgba(0,0,0,.18)";
  ctx.shadowBlur = 9;
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.clip();
  if (image) {
    const side = Math.min(image.naturalWidth, image.naturalHeight);
    if (faded) ctx.filter = "grayscale(1)";
    ctx.drawImage(image, (image.naturalWidth - side) / 2, (image.naturalHeight - side) / 2, side, side, x, y, CARD, CARD);
    ctx.filter = "none";
  } else {
    ctx.fillStyle = "#e0e5e9";
    ctx.fillRect(x, y, CARD, CARD);
    ctx.fillStyle = "#363f48";
    ctx.font = "14px sans-serif";
    ctx.fillText("画像なし", x + CARD / 2, y + CARD / 2);
  }
  ctx.fillStyle = "#20232b";
  ctx.font = "700 14px sans-serif";
  lines.forEach((line, index) => ctx.fillText(line, x + CARD / 2, y + CARD + 18 + 17 * index, CARD - 10));
  if (border) {
    ctx.strokeStyle = border;
    ctx.lineWidth = 6;
    ctx.stroke();
  }
  ctx.restore();
}

export async function exportPNG(type, items, records, name, hideComplete) {
  const ordered = type === "cg" ? items : orderedItems(type, items);
  const rows = ordered.map(item => ({ item, data: recordFor(type, records, item.id) }))
    .filter(({ data }) => !(type === "equipment" && data.total === 0)
      && !(type === "cg" && hideComplete && data.progress === 6));
  const date = localDate();
  const padding = type === "cg" ? 30 : 0;
  const width = 1024 + padding * 2;
  const cardHeight = type === "cg" ? 169 : 186;
  const top = TOP + padding;
  const height = top + Math.max(1, Math.ceil(rows.length / COLUMNS)) * (cardHeight + GAP) + padding;
  const scale = 2;
  const canvas = document.createElement("canvas");
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("PNG 描画を初期化できませんでした。");
  ctx.scale(scale, scale);
  ctx.fillStyle = BACKGROUND;
  ctx.fillRect(0, 0, width, height);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#20232b";
  ctx.font = "800 34px sans-serif";
  ctx.fillText(PAGES[type].title, width / 2, padding + 24);
  ctx.font = "700 20px sans-serif";
  ctx.fillText(name || "NoName", width / 2, padding + 57, width - 40);
  ctx.font = "14px sans-serif";
  ctx.fillStyle = "#666";
  ctx.fillText(date.label, width / 2, padding + 82);
  if (!rows.length) ctx.fillText("出力対象の項目はありません", width / 2, top + 40);

  let missing = 0;
  // Decode one row at a time to bound memory when portraits have large source dimensions.
  for (let index = 0; index < rows.length; index += COLUMNS) {
    const row = rows.slice(index, index + COLUMNS);
    const images = await Promise.all(row.map(({ item }) => loadImage(item)));
    row.forEach(({ data }, column) => {
      if (!images[column]) missing++;
      drawCard(ctx, padding + column * (CARD + GAP), top + (index / COLUMNS) * (cardHeight + GAP),
        cardHeight, images[column], display(type, data));
    });
  }
  const file = await new Promise(resolve => canvas.toBlob(resolve, "image/png"));
  if (!file) throw new Error("PNG を生成できませんでした。");
  download(file, type === "character" ? "character_checker.png" : type + "_" + date.filename + ".png");
  return missing;
}

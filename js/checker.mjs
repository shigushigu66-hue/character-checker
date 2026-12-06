import {
  imageFile, inspectSave, loadCatalogue, loadJSON, matchesName, NATIONS, orderedItems,
  owns, PAGES, recordFor, SLOTS, STATS, TYPES
} from "./model.mjs";
import { createStorage, readJSONFile } from "./storage.mjs";
import { decodeSnapshot, MAX_SHARE_BYTES, mergeSnapshot, parseSnapshot } from "./share.mjs";
import { openSharePublisher } from "./share-ui.mjs";
import { exportPNG } from "./png.mjs";
import { makeCard, stepper } from "./cards.mjs";
import { button, confirmAction, dialog, download, el, labeledSelect, localDate, portrait } from "./ui.mjs";

const type = document.body.dataset.checker;
const page = PAGES[type];
const storage = createStorage(window.localStorage);
const header = el("header", undefined, { class: "site-header" });
const headerInner = el("div", undefined, { class: "header-inner frame" });
const brand = el("div", undefined, { class: "brand" });
brand.append(el("span", "CharacterChecker"), el("h1", page.title));
const nav = el("nav", undefined, { class: "page-nav", "aria-label": "チェッカー" });
const navLinks = Object.fromEntries(TYPES.map(key => {
  const link = el("a", PAGES[key].label, { href: PAGES[key].file });
  if (key === type) link.setAttribute("aria-current", "page");
  nav.append(link);
  return [key, link];
}));
const menuButton = button("メニュー", { class: "menu-button" });
nav.append(menuButton);
headerInner.append(brand, nav);
header.append(headerInner);

const main = el("main", undefined, { class: "frame checker-main" });
const banner = el("section", undefined, { class: "share-banner", "aria-label": "共有データ" });
const bannerText = el("div");
const returnButton = button("自分のデータに戻る");
const applyShare = button("共有データを取り込む", { class: "primary" });
const bannerActions = el("div", undefined, { class: "actions" });
bannerActions.append(returnButton, applyShare);
banner.append(bannerText, bannerActions);
banner.hidden = true;
const notice = el("p", undefined, { class: "notice", role: "alert" });
notice.hidden = true;
const toast = el("div", undefined, { class: "toast", role: "status" });
toast.hidden = true;
let toastTimer;
function notify(message, error = false) {
  toast.textContent = message;
  toast.classList.toggle("error", error);
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; }, 5500);
}

const filters = el("section", undefined, { class: "filters", "aria-label": "絞り込みと表示設定" });
const searchBar = el("div", undefined, { class: "search-bar" });
const search = el("input", undefined, {
  id: "search", type: "search", placeholder: type === "equipment" ? "装備名で検索" : "キャラクター名で検索",
  "aria-label": type === "equipment" ? "装備名で検索" : "キャラクター名で検索"
});
const searchResults = el("output", "読み込み中", { class: "result-count", "aria-live": "polite" });
const details = el("details", undefined, { class: "filter-details" });
details.open = matchMedia("(min-width: 801px)").matches;
const controls = el("div", undefined, { class: "filter-controls" });
details.append(el("summary", "詳細フィルター"), controls);
const filterInputs = [];
function addFilter(label, options, id, predicate) {
  const { wrap, select } = labeledSelect(label, options, id);
  controls.append(wrap);
  filterInputs.push({ select, predicate });
}
if (type === "equipment") {
  addFilter("部位", [["all", "全部位"], ...Object.entries(SLOTS)], "slot-filter", (item, value) => item.slot === value);
  addFilter("能力", [["all", "全能力"], ...STATS.map(value => [value, value])], "stat-filter", (item, value) => item.stats.includes(value));
} else {
  addFilter("陣営", [["all", "全陣営"], ...Object.entries(NATIONS)], "nation-filter", (item, value) => item.nation === value);
  if (type === "character") addFilter("所持状況", [["all", "すべて"], ["owned", "所持のみ"], ["unowned", "未所持のみ"]],
    "ownership-filter", (item, value, record) => owns(type, record) === (value === "owned"));
}
const filterStatus = el("div", undefined, { class: "filter-status" });
const chips = el("div", undefined, { class: "chips", "aria-label": "適用中の条件" });
const clear = button("すべて解除", { class: "small" });
filterStatus.append(chips, clear);
filterStatus.hidden = true;
const densityOptions = [["compact", "コンパクト"], ["standard", "標準"], ["large", "大きめ"]];
const density = labeledSelect("表示密度", densityOptions, "density");
density.wrap.className = "density-control";
const toolbar = el("div", undefined, { class: "toolbar" });
const viewTools = el("div", undefined, { class: "actions" });
const png = button("PNG出力");
const publish = button("所持状況を共有", { class: "primary" });
const hideComplete = el("input", undefined, { id: "hide-complete-cg", type: "checkbox" });
if (type === "cg") {
  const label = el("label", undefined, { class: "check-line" });
  label.append(hideComplete, "PNGで完了CGを除外");
  viewTools.append(label);
}
viewTools.append(png, publish);
toolbar.append(density.wrap, viewTools);
searchBar.append(search, searchResults);
filters.append(searchBar, details, filterStatus);
const grid = el("div", undefined, { class: "collection-grid" });
const empty = el("p", undefined, { class: "empty" });
empty.hidden = true;
main.append(banner, notice, filters, toolbar, grid, empty);
document.body.append(header, main, toast);

let items = [];
let cards = [];
let records = {};
let snapshot = null;
let shareError = "";
let saveError = "";
let loadError = "";
let equipmentDetail;
let renderSequence = 0;
let loading = true;
const shareFileKey = "characterChecker.shareFile";
const readonly = () => Boolean(snapshot || shareError || location.hash.startsWith("#share"));
const hasScope = () => !readonly() || Boolean(snapshot?.records[type]);

function readLocal() {
  try {
    records = storage.read(type, items);
    saveError = "";
  } catch (error) {
    records = {};
    saveError = "保存データを読み込めません。メニューのJSON出力から保存内容を確保してください。 " + error.message;
  }
}

function showNotice() {
  const message = loadError || (!readonly() && saveError) || "";
  notice.textContent = message;
  notice.hidden = !message;
}

function availableItems() {
  return snapshot ? items.filter(item => Object.hasOwn(snapshot.records[type] ?? {}, item.id)) : items;
}

function showResults() {
  const active = filterInputs.filter(({ select }) => select.value !== "all");
  const counts = cards.reduce((count, { item, card }) => {
    const record = recordFor(type, records, item.id);
    const covered = hasScope() && (!snapshot || Object.hasOwn(records, item.id));
    const shown = covered && matchesName(item.name, search.value) && active.every(({ select, predicate }) => predicate(item, select.value, record));
    card.hidden = !shown;
    return count + Number(shown);
  }, 0);
  searchResults.textContent = loading ? "読み込み中" : counts + " / " + (hasScope() ? availableItems().length : 0) + "件";
  const conditions = active.map(({ select }) => select.selectedOptions[0].textContent);
  if (search.value.trim()) conditions.unshift("検索「" + search.value.trim() + "」");
  chips.replaceChildren(...conditions.map(value => el("span", value, { class: "chip" })));
  filterStatus.hidden = !conditions.length;
  empty.hidden = loading || Boolean(loadError) || !hasScope() || counts > 0;
  empty.textContent = conditions.length ? "該当する項目がありません。" : "表示する項目がありません。";
}
function render() {
  showNotice();
  const locked = readonly() || Boolean(saveError || loadError || loading);
  for (const view of cards) view.render(recordFor(type, records, view.item.id), locked);
  showResults();
  equipmentDetail?.refresh();
  png.disabled = !hasScope() || Boolean(loadError || (!readonly() && saveError) || loading) || pngBusy;
  publish.hidden = readonly();
  publish.disabled = Boolean(loadError || saveError || loading);
}
function withSaveLock(action) {
  return navigator.locks ? navigator.locks.request("characterChecker.ownership", action) : action();
}
async function change(id, field, delta) {
  if (readonly() || saveError || loadError || loading) return;
  try {
    await withSaveLock(() => {
      if (readonly() || saveError || loadError || loading) return;
      const { current, after } = storage.update(type, items, id, field, delta);
      records = current;
      cardsById.get(id).render(after, false);
      equipmentDetail?.refresh();
      if (type === "character" && document.getElementById("ownership-filter").value !== "all") showResults();
    });
  } catch (error) { notify(error.message, true); }
}
function openEquipment(item) {
  const { pane, content } = dialog("equipment-detail", item.name);
  const detail = el("div", undefined, { class: "equipment-detail" });
  const information = el("div");
  information.append(portrait(imageFile(item.id), item.name, { eager: true }),
    el("p", (SLOTS[item.slot] || item.slot) + " ／ " + item.stats.join("・"), { class: "muted" }));
  const controls = el("div", undefined, { class: "equipment-steps" });
  const steps = Object.keys(page.defaults).map(field => stepper(type, item, field, change));
  controls.append(...steps.map(step => step.row));
  detail.append(information, controls);
  content.append(detail);
  equipmentDetail = { pane, refresh: () => steps.forEach(step =>
    step.render(recordFor(type, records, item.id), readonly() || Boolean(saveError))) };
  equipmentDetail.refresh();
  pane.addEventListener("close", () => {
    if (equipmentDetail?.pane === pane) equipmentDetail = undefined;
    pane.remove();
  }, { once: true });
  pane.showModal();
}

function refreshBanner() {
  banner.hidden = !readonly();
  bannerText.replaceChildren();
  const title = snapshot?.name ? snapshot.name + " の共有データ" : "共有データ";
  bannerText.append(el("h2", title));
  const missing = snapshot?.records[type] ? Object.keys(snapshot.records[type]).length - availableItems().length : 0;
  const message = shareError || (!hasScope() ? "このページのデータは共有されていません。" :
    "閲覧専用" + (missing ? " ・ 現在のマスターにないIDが " + missing + " 件あります。" : ""));
  bannerText.append(el("p", message));
  applyShare.hidden = !snapshot;
  applyShare.disabled = loading || Boolean(loadError);
}

async function switchMode() {
  const sequence = ++renderSequence;
  snapshot = null;
  shareError = "";
  const hash = location.hash;
  for (const key of TYPES) navLinks[key].href = PAGES[key].file + (hash.startsWith("#share") ? hash : "");
  equipmentDetail?.pane.close();
  if (hash.startsWith("#share")) {
    records = {};
    refreshBanner();
    render();
    try {
      let data;
      if (hash === "#sharefile") {
        const text = sessionStorage.getItem(shareFileKey);
        if (!text) throw new Error("このタブで共有JSONを読み込んでください。");
        data = parseSnapshot(text);
      } else {
        if (!hash.startsWith("#share=")) throw new Error("共有URLの形式が不正です。");
        data = await decodeSnapshot(hash.slice(7));
      }
      if (sequence !== renderSequence) return;
      snapshot = data;
      records = snapshot.records[type] || {};
    } catch (error) {
      if (sequence !== renderSequence) return;
      shareError = error.message;
    }
  } else {
    readLocal();
  }
  refreshBanner();
  render();
}

let pngBusy = false;
png.onclick = async () => {
  pngBusy = true;
  png.disabled = true;
  png.textContent = "PNG作成中…";
  try {
    const failed = await exportPNG(type, availableItems(), records, snapshot ? snapshot.name : storage.name(), hideComplete.checked);
    notify(failed ? "画像 " + failed + " 件を代替表示にして出力しました。" : "PNGを出力しました。");
  } catch (error) { notify(error.message, true); }
  finally {
    pngBusy = false;
    png.textContent = "PNG出力";
    render();
  }
};
publish.onclick = () => openSharePublisher(storage, type);
returnButton.onclick = () => {
  history.replaceState(null, "", location.pathname + location.search);
  switchMode();
};
async function changeSaves(changes, reason, expectedSnapshot = null) {
  try {
    const saved = await withSaveLock(() => {
      if (expectedSnapshot ? snapshot !== expectedSnapshot : readonly()) return false;
      storage.replace(typeof changes === "function" ? changes() : changes, reason);
      return true;
    });
    if (!saved) return;
    if (!readonly()) readLocal();
    render();
    notify("保存しました。上書き前のデータはメニューから出力できます。");
  } catch (error) { notify(error.message, true); }
}
applyShare.onclick = () => {
  const incoming = snapshot;
  const types = Object.keys(incoming.records);
  const scope = types.map(key => PAGES[key].label + " " + Object.keys(incoming.records[key]).length + "件").join("・");
  confirmAction("共有データの取り込み",
    scope + "の共有IDに対応する所持値を上書きします。変更前のデータを復旧用に保存します。",
    async () => {
      if (snapshot !== incoming) return;
      try {
        const catalogues = Object.fromEntries(await Promise.all(types.map(async key => [key, await loadCatalogue(key)])));
        if (snapshot !== incoming) return;
        await changeSaves(() => mergeSnapshot(incoming, key => storage.read(key, catalogues[key])), "share", incoming);
      } catch (error) { notify(error.message, true); }
    });
};

function setDensity(value, persist) {
  const selected = densityOptions.some(([key]) => key === value) ? value : "standard";
  density.select.value = selected;
  document.body.dataset.density = selected;
  if (persist) storage.setDensity(selected);
}
density.select.onchange = () => {
  try { setDensity(density.select.value, !readonly()); }
  catch { notify("表示密度を保存できませんでした。", true); }
};
try { setDensity(storage.density(), false); } catch { setDensity("standard", false); }
search.oninput = showResults;
filterInputs.forEach(({ select }) => { select.onchange = showResults; });
clear.onclick = () => {
  search.value = "";
  filterInputs.forEach(({ select }) => { select.value = "all"; });
  showResults();
};

function showHistory() {
  const { pane, content } = dialog("history", "更新履歴");
  const pending = el("p", "読み込み中…");
  content.append(pending);
  pane.addEventListener("close", () => pane.remove(), { once: true });
  pane.showModal();
  loadJSON("data/history.json").then(historyEntries => {
    const list = el("ol", undefined, { class: "history-list" });
    for (const item of historyEntries) {
      const row = el("li");
      row.append(el("span", item.date, { class: "muted" }), el("p", item.text));
      list.append(row);
    }
    content.replaceChildren(list);
  }).catch(() => { pending.textContent = "更新履歴を読み込めませんでした。"; });
}

function editName() {
  const { pane, content } = dialog("username", "ユーザー名を変更");
  const form = el("form");
  const input = el("input", undefined, { type: "text", id: "username-input", maxlength: "25", required: "", autofocus: "" });
  input.value = storage.name().slice(0, 25);
  const label = el("label", "ユーザー名（25文字以内）", { for: input.id });
  form.append(label, input, el("button", "保存", { type: "submit", class: "primary" }));
  form.onsubmit = event => {
    event.preventDefault();
    if (!input.value.trim() || readonly()) return;
    try {
      storage.setName(input.value.trim());
      pane.close();
      notify("ユーザー名を保存しました。");
    } catch { notify("ユーザー名を保存できませんでした。", true); }
  };
  content.append(form);
  pane.addEventListener("close", () => pane.remove(), { once: true });
  pane.showModal();
}

const jsonInput = el("input", undefined, { id: "legacy-file", type: "file", accept: ".json,application/json", hidden: "" });
const shareInput = el("input", undefined, { id: "share-file", type: "file", accept: ".json,application/json", hidden: "" });
document.body.append(jsonInput, shareInput);
jsonInput.onchange = async () => {
  const file = jsonInput.files[0];
  jsonInput.value = "";
  if (!file || readonly() || loading || loadError) return;
  try {
    const parsed = await readJSONFile(file);
    const saved = parsed?.previous;
    const isRecovery = typeof parsed?.date === "string" && typeof parsed?.reason === "string" && saved;
    if (isRecovery && !Object.hasOwn(saved, type)) throw new Error("復旧用バックアップにこのページのデータがありません。");
    const restored = isRecovery && saved[type] === null ? null : isRecovery ? JSON.parse(saved[type]) : parsed;
    const data = restored === null && isRecovery ? null : inspectSave(type, restored, items);
    if (readonly()) return;
    confirmAction("JSONバックアップを読み込む", page.label + "の所持データを上書きします。",
      () => { if (!readonly()) changeSaves({ [type]: data }, "json"); });
  } catch (error) { notify(error.message, true); }
};
shareInput.onchange = async () => {
  const file = shareInput.files[0];
  shareInput.value = "";
  if (!file) return;
  try {
    if (file.size > MAX_SHARE_BYTES) throw new Error("共有JSONの容量が上限を超えています。");
    const text = await file.text();
    parseSnapshot(text);
    sessionStorage.setItem(shareFileKey, text);
    if (location.hash === "#sharefile") switchMode();
    else location.hash = "sharefile";
  } catch (error) { notify(error.message, true); }
};

menuButton.onclick = () => {
  const { pane, content } = dialog("menu", "メニュー");
  const actions = el("div", undefined, { class: "menu-actions" });
  const add = (label, callback, attributes) => {
    const control = button(label, attributes);
    control.onclick = () => { pane.close(); callback(); };
    actions.append(control);
  };
  if (!readonly()) {
    content.append(el("p", storage.name(), { class: "menu-name" }));
    add("ユーザー名を変更", editName);
    add("JSON出力", () => {
      const raw = storage.raw(type) ?? "{}";
      download(new Blob([raw], { type: "application/json" }), page.json + "_" + localDate().filename + ".json");
    });
    add("JSON読込", () => jsonInput.click(), loading || loadError ? { disabled: "" } : {});
    if (storage.recovery()) add("復旧用バックアップを出力", () => {
      const recovery = storage.recovery();
      if (recovery) download(new Blob([recovery], { type: "application/json" }), "checker-recovery_" + localDate().filename + ".json");
    });
    add("リセット", () => confirmAction(page.label + "のデータをリセット",
      "このページの所持データをすべて消去します。変更前のデータを復旧用に保存します。",
      () => { if (!readonly()) changeSaves({ [type]: null }, "reset"); }, "リセットする"), { class: "danger" });
  }
  add("共有JSONを開く", () => shareInput.click());
  add("更新履歴", showHistory);
  content.append(actions);
  pane.addEventListener("close", () => pane.remove(), { once: true });
  pane.showModal();
};

const cardsById = new Map();
render();
window.addEventListener("hashchange", switchMode);
window.addEventListener("storage", event => {
  if (!readonly() && (event.key === null || event.key === page.key)) {
    readLocal();
    render();
  }
});
try {
  items = orderedItems(type, await loadCatalogue(type));
  // CG's existing PNG follows the master order even though the page is grouped.
  const master = type === "cg" ? await loadCatalogue(type) : items;
  for (const item of items) {
    const view = { item, ...makeCard(type, item, change, openEquipment) };
    cards.push(view);
    cardsById.set(item.id, view);
  }
  items = master;
  grid.append(...cards.map(view => view.card));
} catch (error) {
  loadError = error.message;
} finally {
  loading = false;
  await switchMode();
}

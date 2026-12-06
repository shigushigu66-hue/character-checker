export const NATIONS = {
  "神霄帝国": "神霄帝国", "イズモ": "イズモの国", "ミスト": "ミスト王国",
  "エレン": "エレン連邦", "聖教会": "聖教会", "ウトピア": "ウトピア", "中立": "中立"
};
export const SLOTS = { weapon: "武器", head: "頭", armor: "防具", accessory: "装飾品" };
export const STATS = ["攻撃", "士気", "統率", "速度"];
export const EFFECTS = ["effect1", "effect2", "effect3", "effect4", "effect5"];
export const PAGES = {
  character: { key: "characterData", file: "index.html", label: "キャラクター", title: "キャラ装備所持率チェッカー", master: "characters", json: "backup", defaults: { char: -1, equip: -1 } },
  equipment: { key: "equipmentData", file: "equipment.html", label: "装備", title: "装備所持チェッカー", master: "equipment", json: "equipment", defaults: { total: 0, max: 0, ...Object.fromEntries(EFFECTS.map(field => [field, 0])) } },
  cg: { key: "cgData", file: "cg.html", label: "CG", title: "CGチェッカー", master: "characters", json: "cg", defaults: { progress: 0 } }
};
export const TYPES = Object.keys(PAGES);
export const isRecord = value => value !== null && typeof value === "object" && !Array.isArray(value);
export function validId(id) {
  return typeof id === "string" && /^[A-Za-z0-9][A-Za-z0-9 _-]{0,79}$/.test(id)
    && id === id.trim() && !["constructor", "prototype", "__proto__"].includes(id);
}
export const imageFile = id => "images/" + encodeURIComponent(id) + ".webp";
export const matchesName = (name, query) => name.normalize("NFKC").toLowerCase()
  .includes(query.trim().normalize("NFKC").toLowerCase());

export function validValue(type, value) {
  if (!Number.isSafeInteger(value)) return false;
  if (type === "character") return value >= -1 && value <= 5;
  if (type === "cg") return value >= 0 && value <= 6;
  return value >= 0;
}
export function recordFor(type, data, id) {
  const record = Object.hasOwn(data, id) && isRecord(data[id]) ? data[id] : {};
  return Object.fromEntries(Object.entries(PAGES[type].defaults).map(([key, fallback]) =>
    [key, validValue(type, record[key]) ? record[key] : fallback]));
}

export function inspectSave(type, data, items) {
  if (!isRecord(data)) throw new Error("所持データは ID ごとの JSON オブジェクトで指定してください。");
  const ids = new Set(items.map(item => item.id));
  const expected = Object.keys(PAGES[type].defaults);
  const others = new Set(TYPES.filter(key => key !== type).flatMap(key => Object.keys(PAGES[key].defaults)));
  let hasOtherType = false;
  let hasExpectedType = false;
  for (const [id, entry] of Object.entries(data)) {
    if (!isRecord(entry)) {
      if (ids.has(id)) throw new Error(id + " の所持データが不正です。");
      continue;
    }
    const fields = Object.keys(entry);
    hasExpectedType ||= fields.some(field => expected.includes(field));
    hasOtherType ||= fields.some(field => others.has(field));
    if (!ids.has(id)) continue;
    if (expected.some(field => Object.hasOwn(entry, field) && !validValue(type, entry[field]))) {
      throw new Error(id + " の保存値が範囲外です。");
    }
    if (type === "equipment" && validValue(type, entry.total) && entry.max > entry.total) {
      throw new Error(id + " の完凸数が所持数を超えています。");
    }
  }
  if (hasOtherType && !hasExpectedType) throw new Error("現在のページに対応する JSON を選んでください。");
  return data;
}

export function orderedItems(type, items) {
  const equipment = type === "equipment";
  const groups = Object.keys(equipment ? SLOTS : NATIONS);
  const field = equipment ? "slot" : "nation";
  const rank = name => groups.includes(name) ? groups.indexOf(name) : groups.length;
  const grouped = new Map();
  for (const item of items) {
    const group = item[field];
    if (!grouped.has(group)) grouped.set(group, []);
    grouped.get(group).push(item);
  }
  return [...grouped].sort(([a], [b]) => rank(a) - rank(b)).flatMap(([, rows]) => {
    if (equipment) rows.sort((a, b) => a.name.localeCompare(b.name, "ja"));
    const position = new Map(rows.map((item, index) => [item.id, index]));
    return rows.sort((a, b) =>
      (a.displayOrder ?? position.get(a.id)) - (b.displayOrder ?? position.get(b.id)));
  });
}

export function owns(type, record) {
  if (type === "character") return record.char !== -1 || record.equip !== -1;
  if (type === "cg") return record.progress > 0;
  return record.total > 0;
}
export function adjust(type, record, field, delta) {
  if (!Object.hasOwn(PAGES[type].defaults, field) || ![-1, 1].includes(delta)) return record;
  const next = record[field] + delta;
  if (!validValue(type, next)) return record;
  if (type === "equipment" && delta > 0) {
    if (field === "max" && next > record.total) return record;
    if (EFFECTS.includes(field) && EFFECTS.reduce((sum, name) => sum + record[name], 0) >= record.total) return record;
  }
  const updated = { ...record, [field]: next };
  if (type === "equipment" && field === "total") updated.max = Math.min(updated.max, next);
  return updated;
}
export function effectSummary(record) {
  return EFFECTS.flatMap((field, index) => record[field] ? ["E" + (index + 1) + ":" + record[field]] : []);
}
export function cgStage(value) {
  if (value >= 6) return "最終段階";
  if (value >= 3) return "第二段階";
  return value >= 1 ? "第一段階" : "未開放";
}

const masters = new Map();
export async function loadJSON(path, base = new URL("../", import.meta.url)) {
  const reply = await fetch(new URL(path, base), { cache: "no-cache" });
  if (!reply.ok) throw new Error(path + " を読み込めません (" + reply.status + ")。");
  return reply.json();
}
export function loadCatalogue(type) {
  const name = PAGES[type].master;
  if (!masters.has(name)) {
    masters.set(name, loadJSON("data/" + name + ".json").then(items => {
      if (!Array.isArray(items) || items.some(item => !isRecord(item) || !validId(item.id) ||
        typeof item.name !== "string" || (name === "equipment" ? !Array.isArray(item.stats) : typeof item.nation !== "string"))
        || new Set(items.map(item => item.id)).size !== items.length) {
        throw new Error("マスターデータの形式が不正です。");
      }
      return Object.freeze(items.map(item => Object.freeze({ ...item, ...(item.stats ? { stats: Object.freeze([...item.stats]) } : {}) })));
    }).catch(error => {
      masters.delete(name);
      throw error;
    }));
  }
  return masters.get(name);
}

export function roster(type, items, records) {
  return orderedItems(type, items).map(item => {
    const ownership = recordFor(type, records, item.id);
    return { ...item, owned: owns(type, ownership), ownership };
  });
}

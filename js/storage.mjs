import { adjust, inspectSave, isRecord, PAGES, recordFor } from "./model.mjs";

export const RECOVERY_KEY = "characterChecker.recovery.v1";
export const NAME_KEY = "userName";
const DENSITY_KEY = "characterChecker.density";
export const JSON_LIMIT = 5 * 1024 * 1024;

export function createStorage(storage) {
  const raw = type => storage.getItem(PAGES[type].key);
  const read = (type, items) => {
    const value = raw(type);
    return value === null ? {} : inspectSave(type, JSON.parse(value), items);
  };
  function replace(changes, reason) {
    const types = Object.keys(changes);
    const previous = Object.fromEntries(types.map(type => [type, raw(type)]));
    const prepared = Object.fromEntries(types.map(type => [type, changes[type] === null ? null : JSON.stringify(changes[type])]));
    const set = (type, data) => {
      const key = PAGES[type].key;
      if (data === null) storage.removeItem(key);
      else storage.setItem(key, data);
    };
    storage.setItem(RECOVERY_KEY, JSON.stringify({ date: new Date().toISOString(), reason, previous }));
    const written = [];
    try {
      for (const type of types) {
        set(type, prepared[type]);
        written.push(type);
      }
    } catch {
      for (const type of written.reverse()) {
        try { set(type, previous[type]); } catch { /* The recovery copy remains available. */ }
      }
      throw new Error("保存できませんでした。上書き前のデータは復旧用バックアップに記録されています。");
    }
  }
  return {
    raw, read, replace,
    update(type, items, id, field, delta) {
      const current = read(type, items);
      const before = recordFor(type, current, id);
      const after = adjust(type, before, field, delta);
      if (after === before) return { current, after };
      const old = Object.hasOwn(current, id) && isRecord(current[id]) ? current[id] : {};
      const next = { ...current, [id]: { ...old, ...after } };
      storage.setItem(PAGES[type].key, JSON.stringify(next));
      return { current: next, after };
    },
    name: () => storage.getItem(NAME_KEY) || "NoName",
    setName: value => storage.setItem(NAME_KEY, value),
    density: () => storage.getItem(DENSITY_KEY),
    setDensity: value => storage.setItem(DENSITY_KEY, value),
    recovery: () => storage.getItem(RECOVERY_KEY)
  };
}

export async function readJSONFile(file, max = JSON_LIMIT) {
  if (file.size > max) throw new Error("JSON ファイルの容量が上限を超えています。");
  try {
    return JSON.parse(await file.text());
  } catch {
    throw new Error("JSON ファイルの形式が正しくありません。");
  }
}

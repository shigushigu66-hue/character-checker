import { isRecord, PAGES, recordFor, TYPES, validId, validValue } from "./model.mjs";

export const SHARE_LENGTH_WARNING = 2000;
export const MAX_TOKEN = 32768;
export const MAX_SHARE_BYTES = 128 * 1024;
const MAX_ROWS = 1500;
const encoder = new TextEncoder();

function base64(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function validate(payload) {
  if (!Array.isArray(payload)) throw new Error("共有データの形式が不正です。");
  if (payload[0] !== 1) throw new Error("この共有データのバージョンには対応していません。");
  if (payload.length !== 3) throw new Error("共有データの形式が不正です。");
  const [, name, sections] = payload;
  if ((name !== null && (typeof name !== "string" || name.length > 25)) ||
      !Array.isArray(sections) || !sections.length || sections.length > TYPES.length) {
    throw new Error("共有データの形式が不正です。");
  }
  const records = {};
  for (const section of sections) {
    if (!Array.isArray(section) || section.length !== 2) throw new Error("共有対象が不正です。");
    const [code, rows] = section;
    if (!Number.isInteger(code) || code < 0 || code >= TYPES.length) throw new Error("共有対象が不正です。");
    const type = TYPES[code];
    if (Object.hasOwn(records, type) || !Array.isArray(rows) || rows.length > MAX_ROWS) {
      throw new Error("共有対象の件数または形式が不正です。");
    }
    const fields = Object.keys(PAGES[type].defaults);
    const entries = Object.create(null);
    for (const row of rows) {
      if (!Array.isArray(row) || row.length !== fields.length + 1) throw new Error("共有の所持データが不正です。");
      const [id, ...values] = row;
      if (!validId(id) || Object.hasOwn(entries, id) || values.some(value => !validValue(type, value))
          || (type === "equipment" && values[1] > values[0])) {
        throw new Error("共有データに無効な ID または所持値が含まれています。");
      }
      entries[id] = Object.fromEntries(fields.map((field, index) => [field, values[index]]));
    }
    records[type] = entries;
  }
  return { name, records, payload };
}

export function makeSnapshot(types, name, catalogues, saves) {
  const sections = types.map(type => [TYPES.indexOf(type), catalogues[type].map(({ id }) =>
    [id, ...Object.values(recordFor(type, saves[type], id))])]);
  return validate([1, name, sections]);
}

export async function encodeSnapshot(snapshot) {
  const bytes = encoder.encode(JSON.stringify(snapshot.payload));
  if (bytes.length > MAX_SHARE_BYTES) throw new Error("共有データが大きすぎます。共有対象を絞ってください。");
  let result = "j." + base64(bytes);
  if (typeof CompressionStream === "function") {
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate"));
    const compressed = "z." + base64(new Uint8Array(await new Response(stream).arrayBuffer()));
    if (compressed.length < result.length) result = compressed;
  }
  return result;
}

async function decompress(bytes) {
  if (typeof DecompressionStream !== "function") throw new Error("圧縮共有 URL に対応したブラウザーで開くか、共有 JSON を利用してください。");
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate")).getReader();
  const result = new Uint8Array(MAX_SHARE_BYTES);
  let count = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) return result.subarray(0, count);
      if (count + value.length > result.length) throw new Error("展開後の共有データが大きすぎます。");
      result.set(value, count);
      count += value.length;
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export async function decodeSnapshot(token) {
  if (token.length > MAX_TOKEN) throw new Error("共有 URL が長すぎます。");
  if (!/^[jz]\.[A-Za-z0-9_-]+$/.test(token)) throw new Error("共有 URL の形式が不正です。");
  let raw;
  try {
    const bytes = Uint8Array.from(atob(token.slice(2).replaceAll("-", "+").replaceAll("_", "/")), ch => ch.charCodeAt(0));
    if (base64(bytes) !== token.slice(2)) throw new Error();
    raw = token.startsWith("z.") ? await decompress(bytes) : bytes;
  } catch (error) {
    if (error instanceof Error && /共有/.test(error.message)) throw error;
    throw new Error("共有 URL のデータが壊れています。");
  }
  return parseSnapshot(new TextDecoder("utf-8", { fatal: true }).decode(raw));
}

export function parseSnapshot(text) {
  if (encoder.encode(text).length > MAX_SHARE_BYTES) throw new Error("共有 JSON の容量が上限を超えています。");
  let payload;
  try { payload = JSON.parse(text); }
  catch { throw new Error("共有 JSON の形式が正しくありません。"); }
  return validate(payload);
}

export function mergeSnapshot(snapshot, read) {
  return Object.fromEntries(Object.entries(snapshot.records).map(([type, incoming]) => {
    const saved = read(type);
    const merged = Object.fromEntries(Object.entries(incoming).map(([id, data]) => {
      const previous = Object.hasOwn(saved, id) && isRecord(saved[id]) ? saved[id] : {};
      return [id, { ...previous, ...data }];
    }));
    return [type, { ...saved, ...merged }];
  }));
}

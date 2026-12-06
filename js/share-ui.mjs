import { loadCatalogue, owns, PAGES, TYPES } from "./model.mjs";
import { encodeSnapshot, makeSnapshot, MAX_TOKEN, SHARE_LENGTH_WARNING } from "./share.mjs";
import { button, dialog, download, el, jsonBlob } from "./ui.mjs";

export function openSharePublisher(storage, type) {
  const { pane, content } = dialog("share-publish", "所持状況を共有");
  const form = el("form");
  const target = el("fieldset");
  target.append(el("legend", "共有するページ"));
  const scopes = TYPES.map(key => {
    const label = el("label", undefined, { class: "check-line" });
    const input = el("input", undefined, { type: "checkbox", value: key });
    input.checked = key === type;
    label.append(input, PAGES[key].label);
    target.append(label);
    return input;
  });
  const name = el("input", undefined, { type: "checkbox" });
  const withName = el("label", undefined, { class: "check-line" });
  withName.append(name, " ユーザー名を含める（" + storage.name().slice(0, 25) + "）");
  const generate = el("button", "共有URLを作成", { type: "submit", class: "primary" });
  const preview = el("p", undefined, { role: "status" });
  const caution = el("p", undefined, { class: "muted", role: "status" });
  const urlField = el("textarea", undefined, { rows: "3", readonly: "", "aria-label": "共有URL" });
  const actions = el("div", undefined, { class: "actions" });
  const open = el("a", "閲覧画面で確認", { target: "_blank", rel: "noopener" });
  const copy = button("コピー");
  const native = button("端末で共有");
  const json = button("共有JSONを保存");
  actions.append(copy, native, json, open);
  const result = el("div");
  result.hidden = true;
  result.append(preview, caution, urlField, actions);
  const feedback = el("p", undefined, { role: "status", class: "muted" });
  form.append(target, withName, generate, feedback);
  content.append(el("p", "発行時点の所持状況を記録します。発行後の変更は反映されません。URLを知っている人は内容を閲覧できます。"), form, result);
  let generated;
  let url;
  form.onchange = () => { result.hidden = true; };
  form.onsubmit = async event => {
    event.preventDefault();
    const types = scopes.filter(box => box.checked).map(box => box.value);
    feedback.textContent = "";
    if (!types.length) { feedback.textContent = "共有するページを選んでください。"; return; }
    generate.disabled = true;
    result.hidden = true;
    try {
      const catalogue = Object.fromEntries(await Promise.all(types.map(async key => [key, await loadCatalogue(key)])));
      const data = Object.fromEntries(types.map(key => [key, storage.read(key, catalogue[key])]));
      generated = makeSnapshot(types, name.checked ? storage.name().slice(0, 25) : null, catalogue, data);
      const token = await encodeSnapshot(generated);
      const link = new URL(location.href);
      link.hash = "share=" + token;
      url = link.href;
      const tooLong = token.length > MAX_TOKEN;
      urlField.value = tooLong ? "" : url;
      urlField.hidden = copy.hidden = open.hidden = tooLong;
      if (!tooLong) open.href = url;
      native.hidden = tooLong || typeof navigator.share !== "function";
      preview.textContent = types.map(key => {
        const rows = Object.values(generated.records[key]);
        const count = rows.filter(record => owns(key, record)).length;
        return PAGES[key].label + " " + (key === "cg" ? "開放 " : "所持 ") + count + "/" + rows.length + "件";
      }).join("・")
        + (generated.name !== null ? " ／ " + generated.name : " ／ 名前なし");
      caution.textContent = tooLong
        ? "URLの上限を超えています。対象を絞るか、共有JSONを保存してください。"
        : url.length + "文字" + (url.length > SHARE_LENGTH_WARNING
          ? "。一部のSNSで切れる可能性があります。対象を絞るか、共有JSONを保存してください。" : "");
      result.hidden = false;
    } catch (error) {
      preview.textContent = "";
      feedback.textContent = error.message;
    } finally {
      generate.disabled = false;
    }
  };
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(url);
      feedback.textContent = "共有URLをコピーしました。";
    } catch {
      urlField.focus();
      urlField.select();
      feedback.textContent = "選択したURLを手動でコピーしてください。";
    }
  };
  native.onclick = async () => {
    try { await navigator.share({ title: "所持状況チェック", url }); }
    catch (error) { if (error.name !== "AbortError") feedback.textContent = "端末の共有画面を開けませんでした。"; }
  };
  json.onclick = () => download(jsonBlob(generated.payload), "character-checker-share.json");
  pane.addEventListener("close", () => pane.remove(), { once: true });
  pane.showModal();
}


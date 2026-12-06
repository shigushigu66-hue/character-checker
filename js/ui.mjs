export function el(tag, text, attributes = {}) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  return node;
}
export function button(text, attributes = {}) {
  return el("button", text, { type: "button", ...attributes });
}
export function labeledSelect(label, choices, id) {
  const select = el("select", undefined, { id });
  for (const [value, text] of choices) select.append(el("option", text, { value }));
  const wrap = el("label", label);
  wrap.append(select);
  return { wrap, select };
}
export function download(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = el("a", undefined, { href: url, download: filename });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
export const jsonBlob = value => new Blob([JSON.stringify(value, null, 2) + "\n"], { type: "application/json" });
export function localDate(now = new Date()) {
  const pad = number => String(number).padStart(2, "0");
  const day = [now.getFullYear(), pad(now.getMonth() + 1), pad(now.getDate())];
  return { label: day.join("/"), filename: day.join("") + "_" + pad(now.getHours()) + pad(now.getMinutes()) };
}

export function dialog(id, title) {
  const pane = el("dialog", undefined, { id, "aria-labelledby": id + "-title" });
  const bar = el("div", undefined, { class: "dialog-head" });
  const close = button("閉じる", { class: "quiet", "aria-label": title + "を閉じる" });
  close.onclick = () => pane.close();
  bar.append(el("h2", title, { id: id + "-title" }), close);
  const content = el("div", undefined, { class: "dialog-content" });
  pane.append(bar, content);
  pane.addEventListener("click", event => {
    if (event.target !== pane) return;
    const bounds = pane.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right ||
        event.clientY < bounds.top || event.clientY > bounds.bottom) pane.close();
  });
  document.body.append(pane);
  return { pane, content };
}

export function confirmAction(title, description, action, actionLabel = "上書きする") {
  const { pane, content } = dialog("confirmation", title);
  const cancel = button("キャンセル", { autofocus: "" });
  const confirm = button(actionLabel, { class: "danger" });
  cancel.onclick = () => pane.close();
  confirm.onclick = () => {
    pane.close();
    action();
  };
  const actions = el("div", undefined, { class: "actions" });
  actions.append(cancel, confirm);
  content.append(el("p", description), actions);
  pane.addEventListener("close", () => pane.remove(), { once: true });
  pane.showModal();
}

export function portrait(url, alt, options = {}) {
  const wrapper = el("div", undefined, { class: "portrait" });
  const image = el("img", undefined, { alt, loading: options.eager ? "eager" : "lazy", decoding: "async" });
  image.addEventListener("error", () => {
    image.remove();
    wrapper.append(el("span", "画像なし", { class: "image-error" }));
  }, { once: true });
  image.src = url;
  wrapper.append(image);
  return wrapper;
}

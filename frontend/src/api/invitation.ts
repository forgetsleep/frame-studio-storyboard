import { pending } from "./workspace";
import { progress } from "./assets";

const key = "frame-invite";
let expiry: ReturnType<typeof setTimeout>;
function stored() {
  try {
    const data = JSON.parse(sessionStorage.getItem(key) || "null");
    if (data?.until > Date.now()) {
      clearTimeout(expiry);
      expiry = setTimeout(clearInvitation, data.until - Date.now());
      return data;
    }
  } catch {
    /* Discard damaged state. */
  }
  clearInvitation();
}
export function invitation() {
  const cached = stored();
  const [path, query] = location.hash.slice(1).split("?");
  const params = new URLSearchParams(query);
  const id = path.startsWith("/invite/") ? path.slice(8) : params.get("invite");
  if (id == null && !path.startsWith("/invite")) return;
  let token = params.get("key");
  const clean = /^[a-f0-9-]{36}$/.test(id || "") ? id! : "invalid";
  if (token !== null) {
    if (!/^[0-9a-f]{64}$/.test(token)) token = null;
    sessionStorage.setItem(
      key,
      JSON.stringify({ id: clean, token, until: Date.now() + 1800000 }),
    );
    stored();
    history.replaceState(null, "", location.pathname + "#/invite/" + clean);
  } else {
    if (cached?.id === clean && cached.until > Date.now()) token = cached.token;
  }
  return { id: clean, token };
}
export function clearInvitation() {
  sessionStorage.removeItem(key);
}
export const channel = new BroadcastChannel("frame-account");
let blocked = false;
function unsafe() {
  return (
    pending.value ||
    progress.value >= 0 ||
    /^#\/(board|script)\//.test(location.hash)
  );
}
channel.onmessage = ({ data }) => {
  if (data === "check" && unsafe()) channel.postMessage("busy");
  if (data === "busy") blocked = true;
  if (data === "changed") location.reload();
};
export async function checkTabs() {
  blocked = unsafe();
  channel.postMessage("check");
  await new Promise((resolve) => setTimeout(resolve, 350));
  if (blocked)
    alert("请先保存修改、完成上传并关闭其他标签页的编辑器，再切换账号。");
  return !blocked;
}

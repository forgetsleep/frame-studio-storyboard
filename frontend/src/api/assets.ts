import { ref } from "vue";
import { api } from "./client";
import { user } from "./auth";
import { workspaceId } from "./workspace";
import type { Asset } from "../storage/media";

export const progress = ref(-1);
let request: XMLHttpRequest | undefined;
export const cancelUpload = () => request?.abort();
export const content = (key: string, thumbnail = false) =>
  "/api/frame/assets/" +
  key.slice(6) +
  (thumbnail ? "/thumbnail" : "/content") +
  "?space=" +
  encodeURIComponent(workspaceId());
export async function uploadFile(file: Blob) {
  const { token } = await api<{ token: string }>("/auth/csrf");
  const form = new FormData();
  form.append("workspaceId", workspaceId());
  form.append(
    "file",
    file,
    file instanceof File
      ? file.name
      : file.type === "application/json"
        ? "画布.json"
        : "画面-" + Date.now() + "." + file.type.split("/")[1],
  );
  return new Promise<{ key: string; metadata: Asset }>((resolve, reject) => {
    const xhr = (request = new XMLHttpRequest());
    xhr.open("POST", "/api/frame/assets");
    xhr.setRequestHeader("X-CSRF-TOKEN", token);
    xhr.setRequestHeader("X-Workspace", workspaceId());
    if (user.value) xhr.setRequestHeader("X-Actor", user.value.id);
    xhr.responseType = "json";
    progress.value = 0;
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable)
        progress.value = Math.round((e.loaded * 100) / e.total);
    };
    xhr.onloadend = () => {
      if (request === xhr) {
        progress.value = -1;
        request = undefined;
      }
    };
    xhr.onabort = () => reject(Error("已取消上传"));
    xhr.onerror = () => reject(Error("无法连接绘镜服务"));
    xhr.onload = () =>
      xhr.status === 200 && xhr.response?.key
        ? resolve(xhr.response)
        : reject(
            Error(
              xhr.response?.message ||
                (xhr.status === 413
                  ? "文件超过上传限制"
                  : "上传失败，请检查登录状态及格式"),
            ),
          );
    xhr.send(form);
  });
}

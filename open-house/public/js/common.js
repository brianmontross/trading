// Small helpers shared by the dashboard and the tour page.

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

export async function api(path, { method = "GET", body, headers = {} } = {}) {
  const opts = { method, headers: { "X-Requested-With": "openhouse", ...headers }, credentials: "same-origin" };
  if (body !== undefined) {
    opts.headers["Content-Type"] = "application/json";
    opts.body = JSON.stringify(body);
  }
  const res = await fetch(path, opts);
  const isJson = (res.headers.get("content-type") || "").includes("json");
  const data = isJson ? await res.json() : await res.text();
  if (!res.ok) {
    const err = new Error((isJson && data.error) || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

/** PUT a file/blob as the raw request body with progress. Returns parsed JSON. */
export function uploadRaw(url, blob, { contentType, onProgress } = {}) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("Content-Type", contentType || blob.type || "application/octet-stream");
    xhr.setRequestHeader("X-Requested-With", "openhouse");
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total);
    xhr.onload = () => {
      let data = {};
      try { data = JSON.parse(xhr.responseText); } catch {}
      if (xhr.status >= 200 && xhr.status < 300) resolve(data);
      else reject(new Error(data.error || `Upload failed (${xhr.status})`));
    };
    xhr.onerror = () => reject(new Error("Upload failed — check your connection."));
    xhr.send(blob);
  });
}

/** Upload agent media (video/image/audio). Returns the /media/... URL. */
export async function uploadMedia(kind, blob, onProgress) {
  let type = (blob.type || "").split(";")[0];
  if (!type && blob.name) {
    const ext = blob.name.split(".").pop().toLowerCase();
    type = { mov: "video/quicktime", mp4: "video/mp4", m4v: "video/x-m4v", webm: "video/webm", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp" }[ext] || "";
  }
  const { url } = await uploadRaw(`/api/upload?kind=${kind}`, blob, { contentType: type, onProgress });
  return url;
}

let toastTimer;
export function toast(msg, bad = false) {
  let el = document.querySelector(".toast");
  if (!el) { el = document.createElement("div"); el.className = "toast"; el.setAttribute("role", "status"); document.body.appendChild(el); }
  el.textContent = msg;
  el.classList.toggle("bad", bad);
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), bad ? 6000 : 3000);
}

export function money(n) {
  const v = Number(String(n ?? "").replace(/[^\d.]/g, ""));
  return v ? "$" + v.toLocaleString("en-US", { maximumFractionDigits: 0 }) : "";
}

export function telHref(phone) {
  return String(phone || "").replace(/[^\d+]/g, "");
}

export function firstName(full) {
  return String(full || "").trim().split(/\s+/)[0] || "";
}

// Record a video with the device camera (for the agent's intro / thank-you /
// scheduling / offer clips). Returns a Blob, or null if cancelled.
import { esc } from "./common.js";
import { pickMime } from "./player.js";

export function recordVideo({ title = "Record video", script = "" } = {}) {
  return new Promise(async (resolve) => {
    const bg = document.createElement("div");
    bg.className = "modal-bg";
    bg.innerHTML = `
      <div class="modal" role="dialog" aria-label="${esc(title)}">
        <h2>${esc(title)}</h2>
        ${script ? `<div class="suggest" style="font-size:17px;line-height:1.5">${script}</div>` : ""}
        <div style="position:relative"><video playsinline autoplay muted></video><div class="countdown" hidden></div></div>
        <p class="muted rec-status" style="margin:8px 0">Look at the camera, smile, and press Record. Hold your phone sideways for a wide shot.</p>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn gold rec">● Record</button>
          <button class="btn stop" hidden>■ Stop</button>
          <button class="btn ghost retake" hidden>Retake</button>
          <button class="btn use" hidden>Use this video</button>
          <button class="btn ghost cancel">Cancel</button>
        </div>
      </div>`;
    document.body.appendChild(bg);
    const video = bg.querySelector("video");
    const status = bg.querySelector(".rec-status");
    const btn = (c) => bg.querySelector("." + c);
    let stream, recorder, chunks = [], blob = null, mime = pickMime("video");

    const close = (val) => {
      stream?.getTracks().forEach((t) => t.stop());
      if (video.src.startsWith("blob:")) URL.revokeObjectURL(video.src);
      bg.remove();
      resolve(val);
    };
    btn("cancel").onclick = () => close(null);

    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1920 }, height: { ideal: 1080 }, facingMode: "user" }, audio: true });
      video.srcObject = stream;
    } catch (e) {
      status.innerHTML = `<span class="error">Couldn't open the camera (${esc(e.message)}). Allow camera &amp; microphone access, or upload a video file instead.</span>`;
      btn("rec").disabled = true;
      return;
    }
    if (mime === null) { status.innerHTML = `<span class="error">This browser can't record video. Try Chrome or Safari, or upload a file.</span>`; btn("rec").disabled = true; return; }

    const show = (...names) => ["rec", "stop", "retake", "use"].forEach((n) => (btn(n).hidden = !names.includes(n)));

    btn("rec").onclick = async () => {
      const cd = bg.querySelector(".countdown");
      cd.hidden = false;
      for (const n of [3, 2, 1]) { cd.textContent = n; await new Promise((r) => setTimeout(r, 800)); }
      cd.hidden = true;
      chunks = [];
      recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      recorder.onstop = () => {
        blob = new Blob(chunks, { type: (recorder.mimeType || mime || "video/webm").split(";")[0] });
        video.srcObject = null;
        video.muted = false;
        video.controls = true;
        video.src = URL.createObjectURL(blob);
        video.play().catch(() => {});
        status.textContent = "Review your take. Retake it or use it.";
        show("retake", "use");
      };
      recorder.start(1000);
      status.innerHTML = `<span class="rec-dot"></span> Recording…`;
      show("stop");
    };
    btn("stop").onclick = () => recorder?.state === "recording" && recorder.stop();
    btn("retake").onclick = () => {
      if (video.src.startsWith("blob:")) URL.revokeObjectURL(video.src);
      video.removeAttribute("src");
      video.controls = false;
      video.muted = true;
      video.srcObject = stream;
      status.textContent = "Ready when you are.";
      show("rec");
    };
    btn("use").onclick = () => close(blob);
  });
}

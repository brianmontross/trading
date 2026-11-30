// Plays the walkthrough video with the agent's recorded voice-over for each
// room, so every line lands on the right part of the video. If the agent is
// still talking when the video reaches the end of a room, the video holds on
// that frame until they finish, then continues — just like pausing in a doorway.

export class TourPlayer {
  /**
   * @param {object} o
   * @param {HTMLVideoElement} o.video
   * @param {HTMLAudioElement} o.audio
   * @param {Array} o.segments  [{start,end,room,details,script,audio}]
   * @param {"mute"|"low"|"full"} [o.videoAudio]
   * @param {(i:number, seg:object)=>void} [o.onSegment]
   * @param {(t:number, seg:object, i:number)=>void} [o.onTick]
   * @param {(waiting:boolean)=>void} [o.onWait]
   * @param {()=>void} [o.onEnd]
   * @param {(err:any)=>void} [o.onBlocked] autoplay blocked; call resume() from a tap
   */
  constructor(o) {
    Object.assign(this, o);
    this.segments = (o.segments || []).slice().sort((a, b) => a.start - b.start);
    this.index = -1;
    this.waiting = false;
    this.paused = true;
    this.finished = false;
    this._raf = null;
    this._onAudioEnd = () => this._audioEnded();
    this._onVideoEnd = () => this._videoEnded();
    this.audio.addEventListener("ended", this._onAudioEnd);
    this.video.addEventListener("ended", this._onVideoEnd);
    applyVideoAudio(this.video, this.videoAudio || "mute");
  }

  destroy() {
    cancelAnimationFrame(this._raf);
    this.audio.removeEventListener("ended", this._onAudioEnd);
    this.video.removeEventListener("ended", this._onVideoEnd);
    this.audio.pause();
    this.video.pause();
  }

  segAt(t) {
    let i = this.segments.findIndex((s) => t >= s.start - 0.05 && t < s.end - 0.05);
    if (i < 0) i = t >= (this.segments.at(-1)?.end ?? 0) - 0.05 ? this.segments.length - 1 : 0;
    return i;
  }

  async start(fromIndex = 0) {
    this.finished = false;
    const seg = this.segments[fromIndex];
    this.video.currentTime = seg ? seg.start : 0;
    this.index = -1;
    this.paused = false;
    await this._play(this.video);
    this._loop();
  }

  async seekTo(i) {
    i = Math.max(0, Math.min(this.segments.length - 1, i));
    this.audio.pause();
    this.waiting = false;
    this.onWait?.(false);
    this.index = -1;
    this.finished = false;
    this.video.currentTime = this.segments[i]?.start ?? 0;
    if (!this.paused) await this._play(this.video);
  }

  pause() {
    this.paused = true;
    this.video.pause();
    this.audio.pause();
  }

  async resume() {
    this.paused = false;
    if (this.finished) return;
    if (this.waiting) await this._play(this.audio);
    else {
      await this._play(this.video);
      const seg = this.segments[this.index];
      if (seg?.audio && this.audio.src && !this.audio.ended && this.audio.currentTime > 0) await this._play(this.audio);
    }
    this._loop();
  }

  async _play(el) {
    try { await el.play(); }
    catch (e) {
      if (e?.name === "NotAllowedError") { this.paused = true; this.onBlocked?.(e); }
    }
  }

  _loop() {
    cancelAnimationFrame(this._raf);
    const tick = () => {
      if (this.paused || this.finished) return;
      const t = this.video.currentTime;
      const i = this.segAt(t);
      if (i !== this.index && !this.waiting) this._enter(i);
      const seg = this.segments[this.index];
      if (seg) {
        this.onTick?.(t, seg, this.index);
        // Reached the end of this room but the agent is still talking: hold the frame.
        const talking = seg.audio && !this.audio.paused && !this.audio.ended;
        if (talking && t >= seg.end - 0.08 && !this.waiting) {
          this.waiting = true;
          this.video.pause();
          this.onWait?.(true);
        }
      }
      this._raf = requestAnimationFrame(tick);
    };
    this._raf = requestAnimationFrame(tick);
  }

  _enter(i) {
    this.index = i;
    const seg = this.segments[i];
    this.audio.pause();
    if (seg?.audio) {
      this.audio.src = seg.audio;
      this.audio.currentTime = 0;
      this._play(this.audio);
    } else {
      this.audio.removeAttribute("src");
    }
    this.onSegment?.(i, seg);
  }

  _audioEnded() {
    if (this.waiting) {
      this.waiting = false;
      this.onWait?.(false);
      if (this.video.ended || this.video.currentTime >= this.video.duration - 0.1) return this._finish();
      if (!this.paused) this._play(this.video);
    }
  }

  _videoEnded() {
    const talking = !this.audio.paused && !this.audio.ended && this.audio.src;
    if (talking) { this.waiting = true; this.onWait?.(true); return; }
    this._finish();
  }

  _finish() {
    if (this.finished) return;
    this.finished = true;
    cancelAnimationFrame(this._raf);
    this.onEnd?.();
  }
}

/** iOS ignores video.volume, so "low" falls back to muted there. */
export function applyVideoAudio(video, mode) {
  if (mode === "full") { video.muted = false; video.volume = 1; return; }
  if (mode === "low") {
    video.muted = false;
    video.volume = 0.15;
    if (video.volume > 0.5) video.muted = true;
    return;
  }
  video.muted = true;
}

export function fmtTime(s) {
  s = Math.max(0, Number(s) || 0);
  const m = Math.floor(s / 60);
  const sec = s - m * 60;
  return `${m}:${sec < 10 ? "0" : ""}${sec.toFixed(1)}`;
}

export function wordBudget(seconds) {
  return Math.max(8, Math.round(seconds * 2.3));
}

export function wordCount(t) {
  return String(t || "").trim().split(/\s+/).filter(Boolean).length;
}

/** Pick a recording format that plays everywhere (mp4/AAC first for iPhone visitors). */
export function pickMime(kind) {
  const prefs = kind === "video"
    ? ["video/mp4;codecs=avc1,mp4a.40.2", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"]
    : ["audio/mp4;codecs=mp4a.40.2", "audio/mp4", "audio/webm;codecs=opus", "audio/webm"];
  if (typeof MediaRecorder === "undefined") return null;
  return prefs.find((m) => MediaRecorder.isTypeSupported?.(m)) || "";
}

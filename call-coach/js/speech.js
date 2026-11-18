// Live speech-to-text using the browser's built-in recognizer
// (Safari on iPhone/iPad, Chrome/Edge on desktop & Android).
// Recognition stops on its own after silences, so we auto-restart while active.

export function speechSupported() {
  return !!(window.SpeechRecognition || window.webkitSpeechRecognition);
}

export class LiveListener {
  constructor({ lang = "en-US", onInterim, onFinal, onState, onError } = {}) {
    this.lang = lang;
    this.onInterim = onInterim || (() => {});
    this.onFinal = onFinal || (() => {});
    this.onState = onState || (() => {});
    this.onError = onError || (() => {});
    this.active = false;
    this.rec = null;
    this._restartTimer = null;
    this._failures = 0;
  }

  _build() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    const rec = new SR();
    rec.lang = this.lang;
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    rec.onstart = () => { this._failures = 0; this.onState("listening"); };
    rec.onresult = (e) => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        const text = r[0].transcript.trim();
        if (!text) continue;
        if (r.isFinal) this.onFinal(text);
        else interim += " " + text;
      }
      this.onInterim(interim.trim());
    };
    rec.onerror = (e) => {
      if (e.error === "no-speech" || e.error === "aborted") return; // normal, will restart
      if (e.error === "not-allowed" || e.error === "service-not-allowed") {
        this.active = false;
        this.onError("Microphone permission denied. Allow mic access for this site in Settings, then try again.");
        this.onState("stopped");
        return;
      }
      this._failures++;
      this.onError(`Speech recognition: ${e.error}`);
    };
    rec.onend = () => {
      if (!this.active) { this.onState("stopped"); return; }
      this.onState("restarting");
      clearTimeout(this._restartTimer);
      const delay = Math.min(3000, 150 * Math.pow(2, this._failures));
      this._restartTimer = setTimeout(() => this._startRec(), delay);
    };
    return rec;
  }

  _startRec() {
    if (!this.active) return;
    try {
      this.rec = this._build();
      this.rec.start();
    } catch (err) {
      this._failures++;
      this._restartTimer = setTimeout(() => this._startRec(), 1000);
    }
  }

  start() {
    if (!speechSupported()) {
      this.onError("This browser doesn't support live speech recognition. Use Safari on iPhone/iPad or Chrome on a computer.");
      return false;
    }
    this.active = true;
    this._startRec();
    return true;
  }

  stop() {
    this.active = false;
    clearTimeout(this._restartTimer);
    try { this.rec && this.rec.stop(); } catch {}
    this.onState("stopped");
  }
}

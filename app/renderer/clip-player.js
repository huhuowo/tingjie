'use strict';

// The full recording and every excerpt use this same native audio element.
// Media time decides when a pass finishes, including after seeking or buffering.
class ClipPlayer {
  constructor(audio, onChange, onError) {
    this.audio = audio;
    this.onChange = onChange;
    this.onError = onError;
    this.active = null;
    this.message = '';
    this.timer = null;
    for (const name of ['playing', 'seeked', 'ratechange', 'timeupdate']) {
      audio.addEventListener(name, () => this.scheduleBoundary());
    }
    for (const name of ['seeking', 'waiting']) {
      audio.addEventListener(name, () => clearTimeout(this.timer));
    }
    audio.addEventListener('ended', () => {
      if (audio.ended && this.active) this.finishPass(this.active);
    });
    audio.addEventListener('pause', () => {
      if (!this.active?.started || !audio.paused || audio.ended) return;
      if (this.active.key === 'manual') clearTimeout(this.timer);
      else this.stop();
    });
  }

  valid(clip) {
    return !!clip && Number.isFinite(clip.start) && Number.isFinite(clip.end) &&
      clip.start >= 0 && clip.end > clip.start + 0.3 && clip.end <= this.audio.duration;
  }

  async start(clip, total, label, key) {
    if (!this.valid(clip) || ![1, 3, Infinity].includes(total)) return;
    this.stop();
    const run = {start:clip.start, end:clip.end, pass:1, total, label, key};
    this.active = run;
    this.message = '';
    await this.playPass(run);
  }

  async playPass(run) {
    try {
      this.audio.currentTime = run.start;
      this.onChange();
      await this.audio.play();
      if (this.active === run) {
        run.started = true;
        this.scheduleBoundary();
      }
    } catch (err) {
      if (this.active === run) {
        this.stop('回听未完成');
        this.onError(err);
      }
    }
  }

  scheduleBoundary() {
    clearTimeout(this.timer);
    const run = this.active;
    const audio = this.audio;
    if (!run || audio.paused || audio.seeking || audio.readyState < 2) return;
    const remaining = run.end - audio.currentTime;
    if (remaining <= 0) {
      this.finishPass(run);
      return;
    }
    this.timer = setTimeout(() => this.scheduleBoundary(), Math.max(4, remaining * 1000 / audio.playbackRate));
  }

  finishPass(run) {
    if (this.active !== run) return;
    clearTimeout(this.timer);
    if (run.pass >= run.total) {
      this.active = null;
      this.audio.pause();
      this.audio.currentTime = run.end;
      this.message = '回听完成 · ' + run.label + ' · ' + run.pass + '/' + run.total;
      this.onChange();
      return;
    }
    run.pass++;
    this.playPass(run);
  }

  release(message = '') {
    clearTimeout(this.timer);
    this.active = null;
    this.message = message;
    this.onChange();
  }

  stop(message = '') {
    if (this.active) this.audio.pause();
    this.release(message);
  }
}

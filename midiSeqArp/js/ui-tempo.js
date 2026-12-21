import { activeNotes, app, el, modes } from "./state.js";
import { cancelCountIn, syncMetronome } from "./metronome.js";
import { cancelScheduledOutput } from "./step-output.js";
import { restartManualScheduler, startManualScheduler, stopManualScheduler } from "./scheduler.js";
import { resetExtClock } from "./midi-clock.js";
import { restartFreehandTestPlayback } from "./freehand.js";
import { updateTransportUI } from "./ui-sync.js";
import { log } from "./state.js";

export function adjustNumberInput(id, dir) {
    const i = el(id);
    if (!i || i.disabled) return;
    const prev = i.value;
    dir > 0 ? i.stepUp() : i.stepDown();
    if (i.value === prev) return;
    i.dispatchEvent(new Event("input", { bubbles: true }));
    i.dispatchEvent(new Event("change", { bubbles: true }));
}

export function setTempoSource(src) {
    if (src === app.tempoSource) return;
    if (app.countInActive) cancelCountIn(false);
    app.isRunning ? stopManualScheduler() : cancelScheduledOutput();
    app.tempoSource = src;
    resetExtClock(false);
    app.currentStepIndex = -1;
    if (src === "manual" && (activeNotes().length || app.testPlaybackActive)) startManualScheduler();
    updateTransportUI();
    log(`Tempo source: ${src === "midi" ? "MIDI clock" : "manual"}`);
}

export function tapTempo() {
    const now = performance.now();
    if (app.tapTimes.length && now - app.tapTimes[app.tapTimes.length - 1] > 3500) app.tapTimes = [];
    app.tapTimes.push(now);
    if (app.tapTimes.length > 5) app.tapTimes.shift();
    if (app.tapTimes.length < 2) { el("transportState").textContent = "Tap again to set tempo"; return; }
    const intervals = app.tapTimes.slice(1).map((t, idx) => t - app.tapTimes[idx]);
    const bpm = 60000 / (intervals.reduce((s, v) => s + v, 0) / intervals.length);
    if (!isFinite(bpm) || bpm < 20 || bpm > 300) { el("transportState").textContent = "Outside 20–300 BPM"; return; }
    el("tempo").value = bpm.toFixed(1);
    el("tempo").setCustomValidity("");
    syncMetronome(true);
    if (modes.freehand.quantize) restartFreehandTestPlayback();
    if (app.isRunning) restartManualScheduler();
    updateTransportUI();
    log(`Tap tempo set to ${bpm.toFixed(1)} BPM.`);
}

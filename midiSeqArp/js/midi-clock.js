import { activeStepState, app, el } from "./state.js";
import { activeTestOscillators, stopAudition } from "./audio.js";
import { playMetronomeClick } from "./metronome.js";
import { midiClocksPerStep, stepDurationMs } from "./patterns.js";
import { cancelScheduledOutput, scheduleStep } from "./step-output.js";

let updateTransportUIFn = () => {};
let logFn = () => {};

export function registerClockDependencies({ updateTransportUI, log }) {
    updateTransportUIFn = updateTransportUI;
    logFn = log;
}

export const resetExtClock = run => {
    cancelScheduledOutput();
    app.externalClockRunning = run;
    app.externalClockStarted = run;
    app.externalClockTicks = 0;
    app.externalMetronomeTicks = 0;
    app.externalStepCount = 0;
    app.lastClockTimestamp = null;
    app.clockIntervals = [];
};

function processExternalStep(timestamp) {
    const pat = activeStepState().pattern;
    const step = app.externalStepCount;
    const idx = step % pat.length;
    scheduleStep(idx, timestamp, stepDurationMs(), step);
    app.externalStepCount++;
    app.currentStepIndex = idx;
    updateTransportUIFn();
}

function updateClockTempo(timestamp) {
    if (app.lastClockTimestamp === null) return;
    const diff = timestamp - app.lastClockTimestamp;
    if (diff <= 0 || diff > 250) return;
    app.clockIntervals.push(diff);
    if (app.clockIntervals.length > 24) app.clockIntervals.shift();
    const bpm = 60000 / ((app.clockIntervals.reduce((s, v) => s + v, 0) / app.clockIntervals.length) * 24);
    if (bpm >= 20 && bpm <= 300) {
        el("tempo").value = bpm.toFixed(1);
        el("tempo").setCustomValidity("");
    }
}

export function handleMidiClockMessage(status, timestamp) {
    if (app.tempoSource !== "midi") return;
    if (status === 0xfa) { resetExtClock(true); processExternalStep(timestamp); logFn("MIDI clock started."); updateTransportUIFn(); return; }
    if (status === 0xfb) { app.externalClockRunning = true; if (!app.externalClockStarted) { resetExtClock(true); processExternalStep(timestamp); } updateTransportUIFn(); return; }
    if (status === 0xfc) { app.externalClockRunning = false; app.lastClockTimestamp = null; stopAudition(activeTestOscillators); cancelScheduledOutput(); app.currentStepIndex = -1; logFn("MIDI clock stopped."); updateTransportUIFn(); return; }

    let started = false;
    if (!app.externalClockRunning) { app.externalClockRunning = true; if (!app.externalClockStarted) { resetExtClock(true); processExternalStep(timestamp); started = true; } updateTransportUIFn(); }
    updateClockTempo(timestamp);
    app.lastClockTimestamp = timestamp;
    if (!started) {
        app.externalClockTicks++;
        app.externalMetronomeTicks++;
        if (app.externalClockTicks % midiClocksPerStep() === 0) processExternalStep(timestamp);
        if (app.externalMetronomeTicks % 24 === 0 && app.testPlaybackActive && app.metronomeOptions.play) playMetronomeClick(Math.floor(app.externalMetronomeTicks / 24) - 1, timestamp);
    }
}

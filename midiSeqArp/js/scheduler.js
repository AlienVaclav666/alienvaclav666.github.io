import { activeNotes, activeStepState, app, dom, el, isManualNotesMode, setStatus, parseNoteList } from "./state.js";
import { activeTestOscillators, playFreq, prepareTestAudio, stopAudition } from "./audio.js";
import { cancelCountIn, startCountIn, syncMetronome } from "./metronome.js";
import { notesForStep, renderPattern, stepDurationMs } from "./patterns.js";
import { cancelScheduledOutput, ghostLeadMs, scheduleStep } from "./step-output.js";

let updateTransportUIFn = () => {};
let logFn = () => {};

export function registerSchedulerDependencies({ updateTransportUI, log }) {
    updateTransportUIFn = updateTransportUI;
    logFn = log;
}

export function schedulerLoop() {
    if (!app.isRunning) return;
    const state = activeStepState();
    const now = performance.now();
    const dur = stepDurationMs();
    const len = state.pattern.length;
    const horizon = now + Math.max(100, (state.ghostProb > 0 ? ghostLeadMs(state) + 10 : 0) + state.humanizeMs + 40);

    while (app.transportStartTime + app.nextStep * dur < horizon) {
        scheduleStep(app.nextStep % len, app.transportStartTime + app.nextStep * dur, dur, app.nextStep);
        app.nextStep++;
    }

    const elSteps = Math.max(0, Math.floor((now - app.transportStartTime) / dur)) % len;
    if (elSteps !== app.currentStepIndex) {
        app.currentStepIndex = elSteps;
        updateTransportUIFn();
    }
    app.schedulerTimer = window.setTimeout(schedulerLoop, 25);
}

export function startManualScheduler(customStartTime = null) {
    if (app.tempoSource !== "manual" || (!activeNotes().length && !app.testPlaybackActive) || app.isRunning) return false;
    if (!app.activeOutput && !app.testPlaybackActive) {
        setStatus("Select a MIDI output to hear the arpeggiator.", false);
        return false;
    }
    const bpm = Number(el("tempo").value);
    if (!isFinite(bpm) || bpm < 20 || bpm > 300) {
        el("tempo").setCustomValidity("Enter tempo 20-300.");
        el("tempo").reportValidity();
        return false;
    }
    el("tempo").setCustomValidity("");
    app.isRunning = true;
    const state = activeStepState();
    const lead = Math.max(40, (state.ghostProb > 0 ? ghostLeadMs(state) + 10 : 0) + state.humanizeMs + 10);
    app.transportStartTime = customStartTime !== null ? Math.max(customStartTime, performance.now() + lead) : performance.now() + lead;
    app.nextStep = 0;
    app.currentStepIndex = 0;
    schedulerLoop();
    syncMetronome(true, app.transportStartTime);
    updateTransportUIFn();
    return true;
}

export function stopManualScheduler() {
    if (app.schedulerTimer !== null) {
        window.clearTimeout(app.schedulerTimer);
        app.schedulerTimer = null;
    }
    stopAudition(activeTestOscillators);
    cancelScheduledOutput();
    app.isRunning = false;
    app.currentStepIndex = -1;
    syncMetronome(true);
    updateTransportUIFn();
}

export const restartManualScheduler = () => {
    if (app.isRunning && (activeNotes().length || app.testPlaybackActive) && app.tempoSource === "manual") {
        if (app.schedulerTimer !== null) window.clearTimeout(app.schedulerTimer);
        app.schedulerTimer = null;
        cancelScheduledOutput();
        app.isRunning = false;
        startManualScheduler();
    }
};

export const restartExternalPattern = () => {
    if (app.tempoSource === "midi" && app.externalClockRunning) {
        cancelScheduledOutput();
        app.externalClockTicks = 0;
        app.externalStepCount = 0;
        app.currentStepIndex = -1;
        updateTransportUIFn();
    }
};

export const triggerTransportReset = () => {
    app.isRunning ? restartManualScheduler() : restartExternalPattern();
    renderPattern();
};

function beginStepTestNow(startTime = null) {
    if (!app.testPlaybackActive) return;
    if (!activeStepState().pattern.some(Boolean)) {
        if (isManualNotesMode()) {
            notesForStep(0, 0).forEach(n => playFreq(440 * Math.pow(2, (n.number - 69) / 12), performance.now(), 120, activeTestOscillators));
        } else {
            playFreq(261.63, performance.now(), 120, activeTestOscillators);
        }
    }
    if (app.tempoSource === "manual" && !app.isRunning) startManualScheduler(startTime);
    updateTransportUIFn();
    logFn(isManualNotesMode() ? "Test playback manual notes." : "Test playback C4.");
}

export async function toggleTestPlayback() {
    if (app.countInActive && app.countInTarget === "step-test") {
        cancelCountIn();
        app.testPlaybackActive = false;
        updateTransportUIFn();
        return;
    }
    if (app.testPlaybackActive) {
        stopAudition(activeTestOscillators);
        app.testPlaybackActive = false;
        if (app.tempoSource === "manual") stopManualScheduler();
        else cancelScheduledOutput();
        if (activeNotes().length && app.tempoSource === "manual") startManualScheduler();
        updateTransportUIFn();
        logFn("Test playback stopped.");
        return;
    }
    if (activeNotes().length || app.isRunning) cancelScheduledOutput();
    app.testPlaybackActive = true;
    updateTransportUIFn();
    try {
        await prepareTestAudio();
    } catch (e) {
        app.testPlaybackActive = false;
        updateTransportUIFn();
        setStatus(`Audio unavailable: ${e.message || e}`, false);
        return;
    }
    if (!app.testPlaybackActive) return;
    if (app.metronomeOptions["count-in"] && app.tempoSource === "manual" && !app.isRunning) {
        startCountIn("step-test", () => beginStepTestNow(null));
        updateTransportUIFn();
        return;
    }
    beginStepTestNow(null);
}

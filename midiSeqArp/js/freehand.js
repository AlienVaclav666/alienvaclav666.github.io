import { app, dom } from "./state.js";
import { cancelCountIn, startCountIn, syncMetronome } from "./metronome.js";
import { prepareTestAudio } from "./audio.js";
import { bindTimelineEvents, renderFreehandTimeline } from "./freehand-timeline.js";
import { restartFreehandPlaybackEngine, startFreehandPlaybackEngine, stopFreehandPlaybackEngine } from "./freehand-playback.js";
import { clearFreehandData, duplicateLastFreehandEvent, removeLastFreehandEvent } from "./freehand-edit.js";
import { updateTestPlaybackButton } from "./ui-sync.js";

let deps = { updateTransportUI: () => {}, updateTransportStatus: () => {} };
export function registerFreehandDependencies(d) { Object.assign(deps, d); }

export const isFreehandPlaying = () => app.freehandTestPlaybackActive;
export const isFreehandRecording = () => app.freehandRecordingActive;
export const getFreehandEventCount = () => app.freehandEvents.length;
export const isFreehandBusy = () => app.freehandRecordingActive || app.freehandRecordingPending || app.freehandTestPlaybackActive || app.freehandTestPlaybackPending;

export function updateFreehandRecorderUI() {
    const count = app.freehandEvents.length;
    const countingInRec = app.countInActive && app.countInTarget === "record";
    const recActive = app.freehandRecordingActive || countingInRec;

    dom.freehandRecordButton.textContent = recActive ? "Stop" : "Record";
    dom.freehandRecordButton.setAttribute("aria-pressed", String(recActive));
    dom.freehandRecordButton.classList.toggle("recording", recActive);
    dom.freehandRecordButton.disabled = app.freehandRecordingPending || app.freehandTestPlaybackPending;
    dom.freehandTapButton.disabled = !app.freehandRecordingActive;
    dom.freehandClearSequenceButton.disabled = (!count && !recActive) || app.freehandTestPlaybackPending;

    const stepButtonsDisabled = recActive || app.freehandRecordingPending || app.freehandTestPlaybackPending || !count;
    dom.freehandRemoveStepButton.disabled = stepButtonsDisabled;
    dom.freehandDuplicateStepButton.disabled = stepButtonsDisabled;
    updateTestPlaybackButton();

    if (app.freehandRecordingPending || app.freehandTestPlaybackPending) dom.freehandRecordStatus.textContent = "Preparing audio...";
    else if (app.countInActive) dom.freehandRecordStatus.textContent = `Count-in: ${app.countInBeat} / 4...`;
    else if (app.freehandTestPlaybackActive) dom.freehandRecordStatus.textContent = "Testing the recorded sequence.";
    else if (app.freehandRecordingActive) dom.freehandRecordStatus.textContent = `Recording armed · ${count} event${count === 1 ? "" : "s"}. Press R to stop.`;
    else if (count) dom.freehandRecordStatus.textContent = `Recorded ${count} event${count === 1 ? "" : "s"} over ${(app.freehandRecordingDuration / 1000).toFixed(2)} s. Drag markers to adjust timing or press R to record again.`;
    else dom.freehandRecordStatus.textContent = "Press R or Record to arm, then use Tap, Space, or a MIDI note to add events.";

    renderFreehandTimeline();
    deps.updateTransportStatus();
}

function startFreehandRecordingNow() {
    app.freehandRecordingPending = false;
    app.freehandEvents = [];
    app.freehandRecordingDuration = 0;
    app.freehandRecordingStartedAt = performance.now();
    app.freehandRecordingActive = true;
    updateFreehandRecorderUI();
    syncMetronome(true);
}

export async function toggleFreehandRecording() {
    if (!app.testPlaybackActive) return;
    if (app.freehandTestPlaybackPending || app.freehandRecordingPending) return;
    if (app.countInActive && app.countInTarget === "record") {
        cancelCountIn(false);
        updateFreehandRecorderUI();
        return;
    }
    if (app.freehandRecordingActive) {
        app.freehandRecordingActive = false;
        if (app.freehandEvents.length) {
            const first = app.freehandEvents[0].time;
            app.freehandRecordingDuration = Math.max(0, app.freehandEvents[app.freehandEvents.length - 1].time - first);
            app.freehandEvents = app.freehandEvents.map(e => ({ ...e, time: e.time - first }));
        } else {
            app.freehandRecordingDuration = 0;
        }
        updateFreehandRecorderUI();
        syncMetronome(true);
        return;
    }

    if (app.freehandTestPlaybackActive) stopFreehandTestPlayback();
    const useCountIn = app.metronomeOptions["count-in"] && app.tempoSource === "manual";
    app.freehandRecordingPending = app.metronomeOptions.record || useCountIn;
    updateFreehandRecorderUI();

    if (app.freehandRecordingPending) {
        try { await prepareTestAudio(); }
        catch (e) {
            app.freehandRecordingPending = false;
            updateFreehandRecorderUI();
            return;
        }
    }
    app.freehandRecordingPending = false;

    if (useCountIn) {
        startCountIn("record", () => startFreehandRecordingNow());
        updateFreehandRecorderUI();
    } else {
        startFreehandRecordingNow();
    }
}

export const recordFreehandEvent = src => {
    if (app.freehandRecordingActive) {
        app.freehandEvents.push({ time: Math.max(0, performance.now() - app.freehandRecordingStartedAt), source: src });
        updateFreehandRecorderUI();
    }
};

export function stopFreehandTestPlayback() {
    if (!app.testPlaybackActive) return;
    if (app.countInActive && app.countInTarget === "freehand-test") cancelCountIn(false);
    stopFreehandPlaybackEngine();
    updateFreehandRecorderUI();
    syncMetronome(true);
}

export async function toggleFreehandTestPlayback() {
    if (app.freehandTestPlaybackActive || (app.countInActive && app.countInTarget === "freehand-test")) {
        stopFreehandTestPlayback();
        return;
    }
    if (app.freehandTestPlaybackPending || app.freehandRecordingActive || !app.freehandEvents.length) return;

    app.freehandTestPlaybackPending = true;
    updateFreehandRecorderUI();
    try { await prepareTestAudio(); }
    catch (e) {
        app.freehandTestPlaybackPending = false;
        updateFreehandRecorderUI();
        return;
    }
    app.freehandTestPlaybackPending = false;

    const useCountIn = app.metronomeOptions["count-in"] && app.tempoSource === "manual";
    if (useCountIn) {
        startCountIn("freehand-test", () => {
            startFreehandPlaybackEngine();
            updateFreehandRecorderUI();
            syncMetronome(true);
        });
        updateFreehandRecorderUI();
    } else {
        startFreehandPlaybackEngine();
        updateFreehandRecorderUI();
        syncMetronome(true);
    }
}

export function restartFreehandTestPlayback() {
    if (!app.freehandTestPlaybackActive) return;
    restartFreehandPlaybackEngine();
    syncMetronome(true);
}

export function bindFreehandEvents() {
    bindTimelineEvents({
        onUpdateUI: updateFreehandRecorderUI,
        onRestartPlayback: restartFreehandTestPlayback
    });

    dom.freehandRecordButton.addEventListener("click", toggleFreehandRecording);
    dom.freehandTapButton.addEventListener("pointerdown", e => {
        if (!app.freehandRecordingActive) return;
        e.preventDefault();
        recordFreehandEvent("Tap");
    });
    dom.freehandClearSequenceButton.addEventListener("click", () => {
        if (app.freehandTestPlaybackPending) return;
        if (app.freehandTestPlaybackActive) stopFreehandTestPlayback();
        clearFreehandData();
        updateFreehandRecorderUI();
        syncMetronome(true);
        dom.freehandRecordStatus.textContent = "Sequence cleared. Press R or Record to arm a new recording.";
    });
    dom.freehandRemoveStepButton.addEventListener("click", () => {
        if (removeLastFreehandEvent()) {
            updateFreehandRecorderUI();
            if (app.freehandTestPlaybackActive) {
                app.freehandEvents.length ? restartFreehandTestPlayback() : stopFreehandTestPlayback();
            }
        }
    });
    dom.freehandDuplicateStepButton.addEventListener("click", () => {
        if (duplicateLastFreehandEvent()) {
            updateFreehandRecorderUI();
            if (app.freehandTestPlaybackActive) restartFreehandTestPlayback();
        }
    });

    document.addEventListener("keydown", e => {
        if (e.repeat || (e.target instanceof Element && e.target.closest("input, select, textarea, [contenteditable='true']"))) return;
        if (e.code === "KeyR" && (app.freehandRecordingActive || (app.countInActive && app.countInTarget === "record") || !dom.freehandPanel.hidden)) {
            e.preventDefault();
            toggleFreehandRecording();
            return;
        }
        if (e.code === "Space" && app.freehandRecordingActive) {
            e.preventDefault();
            recordFreehandEvent("Spacebar");
        }
    });
}

import { activeMode, activeNotes, app, dom, el, isManualNotesMode, noteName, parseNoteList, syncModeUI } from "./state.js";
import { cancelCountIn } from "./metronome.js";
import { refreshRandomNoteQueue, renderPattern } from "./patterns.js";
import { cancelScheduledOutput } from "./step-output.js";
import { restartExternalPattern, restartManualScheduler, startManualScheduler, stopManualScheduler } from "./scheduler.js";
import { getFreehandEventCount, isFreehandBusy, isFreehandPlaying, isFreehandRecording } from "./freehand.js";
import {log} from "./state.js";

export function log(msg) {
    const e = document.createElement("div");
    e.className = "log-entry";
    e.textContent = `[${new Date().toLocaleTimeString()}] ${msg}`;
    dom.logBox.prepend(e);
    while (dom.logBox.childElementCount > 100) dom.logBox.lastElementChild.remove();
}

export function updateTestPlaybackButton() {
    const countingInFreehandTest = app.countInActive && app.countInTarget === "freehand-test";
    const playbackActive = freehandActive ? (isFreehandPlaying() || countingInFreehandTest) : app.testPlaybackActive;
    dom.testPlaybackButton.textContent = freehandActive ? (playbackActive ? "Stop test" : "Test sequence") : "Play";
    dom.testPlaybackButton.setAttribute("aria-pressed", String(playbackActive));
    dom.testPlaybackButton.disabled = freehandActive && (
        app.freehandTestPlaybackPending || app.freehandRecordingPending ||
        (!playbackActive && (!getFreehandEventCount() || isFreehandRecording() || app.countInActive)));
}

export function updateNotesSourceUI() {
    if (app.activeInput) el("selectedMidiDevice").textContent = `Listening to: ${app.activeInput.name || "MIDI input"}`;
    el("midiNotesDisplay").value = Array.from(app.heldNotes.values()).map(n => noteName(n.number)).join(", ");
    el("midiNotesPanel").hidden = isManualNotesMode();
    el("manualNotesPanel").hidden = !isManualNotesMode();
    el("manualNotesFeedback").hidden = !isManualNotesMode() || !el("manualNotesFeedback").textContent;
}

export function updateTransportStatus() {
    const ts = el("transportState");
    if (app.countInActive) { ts.textContent = `Count-in: ${app.countInBeat} / ${app.countInTotal}...`; return; }
    if (activeMode() === "freehand") {
        const count = getFreehandEventCount();
        ts.textContent = (app.freehandRecordingPending || app.freehandTestPlaybackPending) ? "Preparing freehand audio..."
            : isFreehandPlaying() ? "Testing the freehand sequence."
            : isFreehandRecording() ? `Recording freehand sequence · ${count} event${count === 1 ? "" : "s"}`
            : count ? `Freehand sequence ready · ${count} event${count === 1 ? "" : "s"}`
            : "Record a freehand sequence to test it.";
        return;
    }
    const notes = activeNotes();
    const hasNotes = notes.length > 0;
    const summary = app.testPlaybackActive
        ? (isManualNotesMode() ? (notes.map(n => noteName(n.number)).join(", ") || "no manual notes") : "C4 test sound")
        : (notes.length === 1 ? noteName(notes[0].number) : `${notes.length} notes`);

    if (app.tempoSource === "midi") {
        ts.textContent = app.externalClockRunning
            ? `MIDI clock · ${hasNotes || app.testPlaybackActive ? summary : "waiting for note"}`
            : `Waiting for MIDI clock${hasNotes || app.testPlaybackActive ? ` · ${summary} held` : ""}`;
    } else {
        ts.textContent = hasNotes || app.testPlaybackActive
            ? (app.isRunning ? `Running · step ${app.currentStepIndex + 1} · ${summary}` : (app.testPlaybackActive ? "Test sound ready" : (isManualNotesMode() ? "" : (app.activeOutput ? "Key held · waiting for arpeggiator" : "Key held · select MIDI output"))))
            : (isManualNotesMode() ? "Waiting for manual notes" : "Waiting for a held note");
    }
}

export function updateTransportUI() {
    updateTestPlaybackButton();
    const tempoDisabled = app.tempoSource === "midi";
    el("tempo").disabled = tempoDisabled;
    el("decreaseTempoButton").disabled = tempoDisabled;
    el("increaseTempoButton").disabled = tempoDisabled;
    el("tapTempoButton").disabled = tempoDisabled;

    dom.sourceButtons.forEach(b => { const s = b.dataset.source === app.tempoSource; b.classList.toggle("selected", s); b.setAttribute("aria-pressed", String(s)); });
    dom.metronomeButtons.forEach(b => { const m = Boolean(app.metronomeOptions[b.dataset.metronomeOption]); b.classList.toggle("selected", m); b.setAttribute("aria-pressed", String(m)); });
    dom.metronomeVolumeButtons.forEach(b => { const s = Number(b.dataset.metronomeGain) === app.metronomeGain; b.classList.toggle("selected", s); b.setAttribute("aria-pressed", String(s)); });

    syncModeUI();
    updateTransportStatus();
    updateNotesSourceUI();
    renderPattern();
}

export function updateManualNotes(startPlayback = true) {
    const res = parseNoteList(el("manualNotes").value, { maxNotes: 8, allowEmpty: true });
    const fb = el("manualNotesFeedback");
    app.manualNotes = res.notes;
    fb.textContent = res.error;
    fb.classList.toggle("error", Boolean(res.error));
    fb.hidden = !res.error;
    el("manualNotes").setAttribute("aria-invalid", String(Boolean(res.error)));
    refreshRandomNoteQueue();

    if (startPlayback && isManualNotesMode()) {
        if (app.isRunning) app.manualNotes.length && app.tempoSource === "manual" ? restartManualScheduler() : stopManualScheduler();
        else if (app.manualNotes.length && app.tempoSource === "manual") startManualScheduler();
        else if (!app.manualNotes.length) {
            if (app.countInActive) cancelCountIn(false);
            cancelScheduledOutput();
            if (app.tempoSource === "midi" && app.externalClockRunning) restartExternalPattern();
        } else if (app.tempoSource === "midi" && app.externalClockRunning) restartExternalPattern();
    }
    updateTransportUI();
}

import { activeNotes, app, dom, isManualNotesMode, setStatus } from "./state.js";
import { activeTestOscillators, stopAudition } from "./audio.js";
import { cancelCountIn } from "./metronome.js";
import { refreshRandomNoteQueue } from "./patterns.js";
import { cancelScheduledOutput } from "./step-output.js";
import { restartExternalPattern, startManualScheduler, stopManualScheduler } from "./scheduler.js";
import { resetExtClock } from "./midi-clock.js";

let updateTransportUIFn = () => {};
let logFn = () => {};
let handleMIDIMessageFn = () => {};

export function registerDeviceDependencies({ updateTransportUI, log, handleMIDIMessage }) {
    updateTransportUIFn = updateTransportUI;
    logFn = log;
    handleMIDIMessageFn = handleMIDIMessage;
}

export function handleNotesSourceChange(prevInput) {
    if (Boolean(prevInput) === Boolean(app.activeInput)) return;
    if (app.countInActive) cancelCountIn(false);
    app.isRunning ? stopManualScheduler() : cancelScheduledOutput();
    if (app.testPlaybackActive) {
        stopAudition(activeTestOscillators);
        app.testPlaybackActive = false;
    }
    refreshRandomNoteQueue();
    if (activeNotes().length) {
        if (app.tempoSource === "manual") startManualScheduler();
        else if (app.tempoSource === "midi" && app.externalClockRunning) restartExternalPattern();
    }
    logFn(`Notes source: ${isManualNotesMode() ? "manual" : "MIDI input"}`);
}

export function updateDevices() {
    const inId = dom.midiInSelect.value || (app.activeInput && app.activeInput.id) || "";
    const outId = dom.midiOutSelect.value || (app.activeOutput && app.activeOutput.id) || "";
    dom.midiInSelect.innerHTML = '<option value="">Select an input...</option>';
    dom.midiOutSelect.innerHTML = '<option value="">Select an output...</option>';
    for (const input of app.midiAccess.inputs.values()) dom.midiInSelect.add(new Option(input.name || "MIDI input", input.id));
    for (const output of app.midiAccess.outputs.values()) dom.midiOutSelect.add(new Option(output.name || "MIDI output", output.id));

    const prevInput = app.activeInput;
    const input = app.midiAccess.inputs.get(inId) || null;
    if (app.activeInput && app.activeInput !== input) app.activeInput.onmidimessage = null;
    app.activeInput = input;
    if (app.activeInput) {
        app.activeInput.onmidimessage = handleMIDIMessageFn;
        dom.midiInSelect.value = app.activeInput.id;
    }
    if (prevInput && prevInput !== app.activeInput) {
        if (app.heldNotes.size) {
            app.heldNotes.clear();
            refreshRandomNoteQueue();
            if (!isManualNotesMode() && !app.testPlaybackActive) {
                app.tempoSource === "manual" ? stopManualScheduler() : cancelScheduledOutput();
            }
            logFn("Held notes released.");
        }
        if (app.tempoSource === "midi") resetExtClock(false);
    }
    handleNotesSourceChange(prevInput);

    const output = app.midiAccess.outputs.get(outId) || null;
    if (app.activeOutput && app.activeOutput !== output) app.isRunning ? stopManualScheduler() : cancelScheduledOutput();
    app.activeOutput = output;
    if (app.activeOutput) dom.midiOutSelect.value = app.activeOutput.id;
    if (app.activeOutput && (activeNotes().length || app.testPlaybackActive) && app.tempoSource === "manual" && !app.isRunning) startManualScheduler();
    updateTransportUIFn();
    setStatus(!app.midiAccess.inputs.size && !app.midiAccess.outputs.size
        ? "Web MIDI API ready. Connect devices."
        : `Web MIDI API ready · ${app.midiAccess.inputs.size} input(s), ${app.midiAccess.outputs.size} output(s).`, true);
}

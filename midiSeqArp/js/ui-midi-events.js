import { activeNotes, app, dom, isManualNotesMode } from "./state.js";
import { refreshRandomNoteQueue } from "./patterns.js";
import { cancelScheduledOutput } from "./step-output.js";
import { startManualScheduler, stopManualScheduler } from "./scheduler.js";
import { resetExtClock } from "./midi-clock.js";
import { handleMIDIMessage } from "./midi-messages.js";
import { handleNotesSourceChange } from "./midi-devices.js";
import { updateTransportUI } from "./ui-sync.js";
import { log } from "./state.js";

export function bindMidiEvents() {
    dom.midiInSelect.addEventListener("change", event => {
        const prevInput = app.activeInput;
        if (app.heldNotes.size) {
            app.heldNotes.clear();
            refreshRandomNoteQueue();
            if (!isManualNotesMode() && !app.testPlaybackActive) {
                app.tempoSource === "manual" ? stopManualScheduler() : cancelScheduledOutput();
            }
            updateTransportUI();
            log("Held notes released.");
        }
        if (app.tempoSource === "midi") resetExtClock(false);
        if (app.activeInput) app.activeInput.onmidimessage = null;
        app.activeInput = app.midiAccess.inputs.get(event.target.value) || null;
        if (app.activeInput) {
            app.activeInput.onmidimessage = handleMIDIMessage;
            log(`Input: ${app.activeInput.name}`);
        }
        handleNotesSourceChange(prevInput);
        if (app.activeInput) {
            const match = Array.from(app.midiAccess.outputs.values()).find(o => o.id === app.activeInput.id || (o.name === app.activeInput.name && o.manufacturer === app.activeInput.manufacturer))
                || Array.from(app.midiAccess.outputs.values()).find(o => o.name === app.activeInput.name);
            if (match) {
                if (app.activeOutput !== match) app.isRunning ? stopManualScheduler() : cancelScheduledOutput();
                app.activeOutput = match;
                dom.midiOutSelect.value = match.id;
                if ((activeNotes().length || app.testPlaybackActive) && app.tempoSource === "manual" && !app.isRunning) startManualScheduler();
                log(`Output auto-selected: ${match.name}`);
            }
        }
        updateTransportUI();
    });

    dom.midiOutSelect.addEventListener("change", event => {
        app.isRunning ? stopManualScheduler() : cancelScheduledOutput();
        app.activeOutput = app.midiAccess.outputs.get(event.target.value) || null;
        if (app.activeOutput && (activeNotes().length || app.testPlaybackActive) && app.tempoSource === "manual" && !app.isRunning) startManualScheduler();
        if (app.activeOutput) log(`Output: ${app.activeOutput.name}`);
        updateTransportUI();
    });
}

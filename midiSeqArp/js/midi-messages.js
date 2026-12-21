import { activeNotes, activeStepState, app, isManualNotesMode, modes, noteIdentity, noteName } from "./state.js";
import { activeTestOscillators, stopAudition } from "./audio.js";
import { cancelCountIn } from "./metronome.js";
import { refreshRandomNoteQueue } from "./patterns.js";
import { cancelScheduledOutput } from "./step-output.js";
import { restartExternalPattern, restartManualScheduler, startManualScheduler, stopManualScheduler } from "./scheduler.js";
import { isFreehandPlaying, recordFreehandEvent, restartFreehandTestPlayback } from "./freehand.js";
import { handleMidiClockMessage } from "./midi-clock.js";

let updateTransportUIFn = () => {};
let logFn = () => {};

export function registerMessageDependencies({ updateTransportUI, log }) {
    updateTransportUIFn = updateTransportUI;
    logFn = log;
}

export function handleMIDIMessage(event) {
    const [status, num, vel] = event.data;
    if (status === 0xf8 || status === 0xfa || status === 0xfb || status === 0xfc) {
        handleMidiClockMessage(status, event.timeStamp);
        return;
    }
    const cmd = status & 0xf0;
    const ch = status & 0x0f;

    if (cmd === 0x90 && vel > 0) {
        recordFreehandEvent(`MIDI ${noteName(num)}`);
        const note = { number: num, velocity: vel, channel: ch };
        const id = noteIdentity(note);
        const isNew = !app.heldNotes.has(id);
        const hadNotes = activeNotes().length > 0;

        if (!isManualNotesMode() && app.testPlaybackActive) {
            if (app.countInActive) cancelCountIn(false);
            stopAudition(activeTestOscillators);
            app.testPlaybackActive = false;
            if (app.isRunning) stopManualScheduler();
            else cancelScheduledOutput();
        }
        app.heldNotes.set(id, note);
        if (isNew) refreshRandomNoteQueue();
        else app.randomNoteQueue = app.randomNoteQueue.map(qn => noteIdentity(qn) === id ? note : qn);
        if (isNew && modes.freehand.resetOnNewNote && isFreehandPlaying()) restartFreehandTestPlayback();

        const shouldReset = !isManualNotesMode() && !app.testPlaybackActive && (activeStepState().resetOnNewNote && (hadNotes || (app.tempoSource === "midi" && app.externalClockRunning)));
        if (!isManualNotesMode() && !app.testPlaybackActive) {
            if (app.tempoSource === "manual") {
                shouldReset && app.isRunning ? restartManualScheduler() : (!app.isRunning ? startManualScheduler() : cancelScheduledOutput());
            } else if (app.tempoSource === "midi") {
                shouldReset && app.externalClockRunning ? restartExternalPattern() : cancelScheduledOutput();
            }
        }
        updateTransportUIFn();
        logFn(`Key held: ${noteName(num)} · velocity ${vel}`);
        return;
    }
    if ((cmd === 0x80 || (cmd === 0x90 && vel === 0)) && app.heldNotes.has(noteIdentity({ number: num, channel: ch }))) {
        app.heldNotes.delete(noteIdentity({ number: num, channel: ch }));
        refreshRandomNoteQueue();
        if (!isManualNotesMode() && !app.testPlaybackActive) {
            !app.heldNotes.size && app.tempoSource === "manual" ? stopManualScheduler() : cancelScheduledOutput();
        }
        updateTransportUIFn();
        logFn(`Key released: ${noteName(num)}`);
    }
}

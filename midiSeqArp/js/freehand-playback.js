import { activeNotes, app, el, isManualNotesMode, modes } from "./state.js";
import { freehandTestOscillators, playFreq, stopAudition } from "./audio.js";
import { notesForPlayMode } from "./patterns.js";

let playbackTimer = null;

const defaultTailMs = () => Math.max(100, Math.min((60000 / Number(el("tempo").value)) * 0.25, 500));
const gridMs = () => 60000 / Number(el("tempo").value) / 4;

export function quantizeTime(time) {
    const q = modes.freehand.quantize;
    if (!q) return time;
    const grid = gridMs();
    return time + q * (Math.round(time / grid) * grid - time);
}

function buildShuffledQueue(notes) {
    const queue = notes.slice().sort((a, b) => a.number - b.number || a.channel - b.channel);
    for (let i = queue.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [queue[i], queue[j]] = [queue[j], queue[i]];
    }
    return queue;
}

export function scheduleFreehandLoop(passStart = performance.now() + 10, passIndex = 0) {
    if (!app.freehandTestPlaybackActive || !app.freehandEvents.length) return;

    const notes = activeNotes();
    const randomQueue = buildShuffledQueue(notes);
    const q = modes.freehand.quantize;
    const qEvents = app.freehandEvents.map(e => ({ ...e, time: quantizeTime(e.time) }));
    const tail = defaultTailMs();
    let loopDuration = Math.max(120, Math.max(app.freehandRecordingDuration, qEvents[qEvents.length - 1].time) + tail);
    if (q) loopDuration = Math.ceil(loopDuration / gridMs() - 1e-6) * gridMs();

    qEvents.forEach((event, idx) => {
        const nextTime = qEvents[idx + 1] ? qEvents[idx + 1].time : event.time + tail;
        const duration = Math.max(40, nextTime - event.time);
        if (isManualNotesMode()) {
            notesForPlayMode(modes.freehand.playMode, notes, idx, passIndex, randomQueue).forEach(n =>
                playFreq(440 * Math.pow(2, (n.number - 69) / 12), passStart + event.time, duration * 0.85, freehandTestOscillators)
            );
        } else {
            playFreq(261.63, passStart + event.time, duration * 0.85, freehandTestOscillators);
        }
    });

    const nextPassStart = passStart + loopDuration;
    playbackTimer = window.setTimeout(
        () => scheduleFreehandLoop(nextPassStart, passIndex + 1),
        Math.max(10, nextPassStart - performance.now() - 40)
    );
}

export function startFreehandPlaybackEngine(startTime = performance.now() + 10) {
    app.freehandTestPlaybackActive = true;
    scheduleFreehandLoop(startTime, 0);
}

export function stopFreehandPlaybackEngine() {
    if (!app.freehandTestPlaybackActive) return;
    app.freehandTestPlaybackActive = false;
    if (playbackTimer !== null) {
        window.clearTimeout(playbackTimer);
        playbackTimer = null;
    }
    stopAudition(freehandTestOscillators);
}

export function restartFreehandPlaybackEngine() {
    if (!app.freehandTestPlaybackActive) return;
    if (playbackTimer !== null) {
        window.clearTimeout(playbackTimer);
        playbackTimer = null;
    }
    stopAudition(freehandTestOscillators);
    scheduleFreehandLoop();
}

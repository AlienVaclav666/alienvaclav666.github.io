import { activeNotes, app, el, isManualNotesMode, modes } from "./state.js";
import { freehandTestOscillators, playFreq, stopAudition } from "./audio.js";
import { buildShuffledQueue, resolvePlaybackEvents } from "./patterns.js";

let playbackTimer = null;

const defaultTailMs = () => Math.max(100, Math.min((60000 / Number(el("tempo").value)) * 0.25, 500));
const gridMs = () => 60000 / Number(el("tempo").value) / 4;

export function quantizeTime(time) {
    const q = modes.freehand.quantize;
    if (!q) return time;
    const grid = gridMs();
    return time + q * (Math.round(time / grid) * grid - time);
}

export function scheduleFreehandLoop(passStart = performance.now() + 10, passIndex = 0) {
    if (!app.freehandTestPlaybackActive || !app.freehandEvents.length) return;

    const notes = activeNotes();
    const randomQueue = buildShuffledQueue(notes);
    const { quantize: q, playMode, noteAdvance } = modes.freehand;
    const qEvents = app.freehandEvents.map(e => ({ ...e, time: quantizeTime(e.time) }));
    const tail = defaultTailMs();
    let loopDuration = Math.max(120, Math.max(app.freehandRecordingDuration, qEvents[qEvents.length - 1].time) + tail);
    if (q) loopDuration = Math.ceil(loopDuration / gridMs() - 1e-6) * gridMs();

    qEvents.forEach((event, idx) => {
        const nextTime = qEvents[idx + 1] ? qEvents[idx + 1].time : event.time + tail;
        const duration = Math.max(40, nextTime - event.time);
        const totalHitIndex = passIndex * qEvents.length + idx;

        if (isManualNotesMode()) {
            resolvePlaybackEvents({
                playMode,
                noteAdvance,
                notes,
                hitIndex: totalHitIndex,
                cycleIndex: passIndex,
                randomQueue,
                maxWindowMs: duration
            }).forEach(({ note, offsetMs = 0 }) =>
                playFreq(440 * Math.pow(2, (note.number - 69) / 12), passStart + event.time + offsetMs, duration * 0.85, freehandTestOscillators)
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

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

function isFreehandSlotFree(qEvents, idx, startMs, endMs, loopDuration) {
    for (let i = 0; i < qEvents.length; i++) {
        if (i === idx) continue;
        const evTime = qEvents[i].time;
        const nextEvTime = qEvents[i + 1] ? qEvents[i + 1].time : evTime + defaultTailMs();
        const evEnd = evTime + Math.max(40, nextEvTime - evTime) * 0.85;

        for (const offset of [-loopDuration, 0, loopDuration]) {
            if (startMs < evEnd + offset && endMs > evTime + offset) return false;
        }
    }
    return true;
}

export function scheduleFreehandLoop(passStart = performance.now() + 10, passIndex = 0) {
    if (!app.freehandTestPlaybackActive || !app.freehandEvents.length) return;

    const notes = activeNotes();
    const randomQueue = buildShuffledQueue(notes);
    const { quantize: q, playMode, noteAdvance, ghostProb, modifiers } = modes.freehand;
    const qEvents = app.freehandEvents.map(e => ({ ...e, time: quantizeTime(e.time) }));
    const tail = defaultTailMs();
    const g = gridMs();
    let loopDuration = Math.max(120, Math.max(app.freehandRecordingDuration, qEvents[qEvents.length - 1].time) + tail);
    if (q) loopDuration = Math.ceil(loopDuration / g - 1e-6) * g;

    const emitNotes = (noteEvents, timeMs, gateMs, gainScale = 1) => {
        const gain = 0.16 * gainScale;
        if (isManualNotesMode()) {
            noteEvents.forEach(({ note, offsetMs = 0 }) =>
                playFreq(440 * Math.pow(2, (note.number - 69) / 12), timeMs + offsetMs, gateMs, freehandTestOscillators, gain)
            );
        } else {
            playFreq(261.63, timeMs, gateMs, freehandTestOscillators, gain);
        }
    };

    qEvents.forEach((event, idx) => {
        const nextTime = qEvents[idx + 1] ? qEvents[idx + 1].time : event.time + tail;
        const duration = Math.max(40, nextTime - event.time);
        const totalHitIndex = passIndex * qEvents.length + idx;
        const hitTime = passStart + event.time;

        const noteEvents = isManualNotesMode()
            ? resolvePlaybackEvents({
                playMode,
                noteAdvance,
                notes,
                hitIndex: totalHitIndex,
                cycleIndex: passIndex,
                randomQueue,
                maxWindowMs: duration
            })
            : [];

        const mod = modifiers[idx % modifiers.length];
        const hasGhost = ghostProb > 0 && mod && mod.ghost < ghostProb;

        if (!hasGhost) {
            emitNotes(noteEvents, hitTime, duration * 0.85, 1);
            return;
        }

        const ghostGate = Math.min(g * 0.75, duration * 0.45);
        const beforeAbsTime = hitTime - g;
        const slotFree = {
            before: beforeAbsTime >= performance.now() + 4 && isFreehandSlotFree(qEvents, idx, event.time - g, event.time - g + ghostGate, loopDuration),
            after: isFreehandSlotFree(qEvents, idx, event.time + g, event.time + g + ghostGate, loopDuration)
        };
        const side = (mod.before < 0.5 ? ["before", "after"] : ["after", "before"]).find(s => slotFree[s]);

        if (!side) {
            emitNotes(noteEvents, hitTime, duration * 0.85, 1);
            return;
        }

        const ghostEvents = noteEvents.length ? [{ note: noteEvents[0].note, offsetMs: 0 }] : [];
        if (side === "before") {
            emitNotes(noteEvents, hitTime, duration * 0.85, 1);
            emitNotes(ghostEvents, beforeAbsTime, ghostGate, 0.55);
        } else {
            emitNotes(noteEvents, hitTime, Math.min(duration * 0.85, g * 0.76), 1);
            emitNotes(ghostEvents, hitTime + g, ghostGate, 0.55);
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

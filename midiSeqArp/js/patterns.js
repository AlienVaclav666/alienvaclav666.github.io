import { activeMode, activeNotes, activeStepState, app, dom, el, modes, validInteger } from "./state.js";

export function buildShuffledQueue(notes) {
    const queue = notes.slice().sort((a, b) => a.number - b.number || a.channel - b.channel);
    for (let i = queue.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [queue[i], queue[j]] = [queue[j], queue[i]];
    }
    return queue;
}

export function refreshRandomNoteQueue() {
    app.randomNoteQueue = buildShuffledQueue(activeNotes());
}

export function orderNotesForPlayMode(playMode, notes, randomQueue = notes) {
    if (!notes.length) return [];
    const asc = notes.slice().sort((a, b) => a.number - b.number || a.channel - b.channel);
    if (playMode === "ascend") return asc;
    if (playMode === "descend") return asc.slice().reverse();
    if (playMode === "random-mono1") return randomQueue.length ? randomQueue : asc;
    if (playMode === "random-mono3") return buildShuffledQueue(notes);
    return asc;
}

export function resolvePlaybackEvents({ playMode, noteAdvance = "hit", notes, hitIndex = 0, cycleIndex = 0, randomQueue = notes, maxWindowMs = Infinity }) {
    if (!notes.length) return [];
    const ordered = orderNotesForPlayMode(playMode, notes, randomQueue);

    if (noteAdvance === "chord") {
        return ordered.map(note => ({ note, offsetMs: 0 }));
    }

    if (noteAdvance === "strum") {
        const sixteenthMs = 60000 / Number(el("tempo").value) / 4;
        const spreadMs = Math.min(sixteenthMs, maxWindowMs * 0.85);
        const stepOffset = ordered.length > 1 ? spreadMs / ordered.length : 0;
        return ordered.map((note, i) => ({ note, offsetMs: i * stepOffset }));
    }

    const index = noteAdvance === "cycle" ? cycleIndex : hitIndex;
    const picked = playMode === "random-mono3"
        ? notes[Math.floor(Math.random() * notes.length)]
        : ordered[index % ordered.length];

    return [{ note: picked, offsetMs: 0 }];
}

export const eventsForStep = (idx, step, dur) => {
    const state = activeStepState();
    const pat = state.pattern;
    const pass = Math.floor(step / pat.length);
    const hitsPerPass = pat.filter(Boolean).length;
    const hitInPass = pat.slice(0, idx).filter(Boolean).length;
    const totalHitIndex = pass * hitsPerPass + hitInPass;

    return resolvePlaybackEvents({
        playMode: state.playMode,
        noteAdvance: state.noteAdvance,
        notes: activeNotes(),
        hitIndex: totalHitIndex,
        cycleIndex: pass,
        randomQueue: app.randomNoteQueue,
        maxWindowMs: dur
    });
};

export const notesForStep = (idx, step) => eventsForStep(idx, step, stepDurationMs()).map(e => e.note);

export const stepDurationMs = () => {
    const s = activeStepState();
    return (60000 / Number(el("tempo").value)) * (s.baseStepDuration * (s.tripletsEnabled ? 2 / 3 : 1));
};

export const midiClocksPerStep = () => {
    const s = activeStepState();
    return Math.round(24 * s.baseStepDuration * (s.tripletsEnabled ? 2 / 3 : 1));
};

export function renderPattern(state = activeStepState()) {
    const { grid, pattern: pat, groupingEnabled: grp, tripletsEnabled: trip } = state;
    const size = trip ? 3 : 4;
    const count = Math.ceil(pat.length / size);
    const key = `${grp}:${size}:${pat.length}`;

    if (grid.dataset.layoutKey !== key) {
        let html = "";
        const btn = i => `<button class="pattern-step" type="button" data-step="${i}">${String(i + 1).padStart(2, "0")}</button>`;
        if (grp) {
            for (let g = 0; g < count; g++) {
                const start = g * size;
                const end = Math.min(start + size, pat.length);
                const steps = Array.from({ length: end - start }, (_, o) => btn(start + o)).join("");
                html += `<div class="step-group size-${size}" role="group" aria-label="Steps ${start + 1} to ${end}">${steps}</div>`;
            }
            if (count % 2 !== 0) html += `<div class="step-group size-${size} filler" aria-hidden="true"></div>`;
        } else {
            html = pat.map((_, i) => btn(i)).join("");
        }
        grid.innerHTML = html;
        grid.classList.toggle("ungrouped", !grp);
        grid.dataset.layoutKey = key;
    }

    const isActiveGrid = state === activeStepState() && activeMode() !== "freehand";
    pat.forEach((active, i) => {
        const b = grid.querySelector(`[data-step="${i}"]`);
        b.classList.toggle("active", active);
        b.classList.toggle("current", isActiveGrid && i === app.currentStepIndex && (app.isRunning || app.externalClockRunning));
        b.setAttribute("aria-pressed", String(active));
        b.setAttribute("aria-label", `Step ${i + 1}, ${active ? "active" : "rest"}`);
    });
}

export function generateEuclideanPattern(steps, pulses, rotation = 0) {
    const clampedPulses = Math.max(0, Math.min(steps, pulses));
    const base = Array.from({ length: steps }, (_, i) => clampedPulses > 0 && ((i * clampedPulses) % steps) < clampedPulses);
    const rot = ((rotation % steps) + steps) % steps;
    return base.map((_, i) => base[(i - rot + steps) % steps]);
}

export function updateEuclideanPattern(restartTransport = true, onRestart = () => {}) {
    if (!validInteger(dom.euclideanStepsInput.value, 1, 64)) {
        dom.euclideanStepsInput.setCustomValidity("Enter a number of steps from 1 to 64.");
        return;
    }
    dom.euclideanStepsInput.setCustomValidity("");
    const steps = Number(dom.euclideanStepsInput.value);
    dom.euclideanPulsesInput.max = String(steps);

    if (!validInteger(dom.euclideanPulsesInput.value, 0, steps)) {
        const clamped = Math.max(0, Math.min(steps, Math.round(Number(dom.euclideanPulsesInput.value) || 0)));
        dom.euclideanPulsesInput.value = String(clamped);
    }
    dom.euclideanPulsesInput.setCustomValidity("");

    const state = modes.euclidean;
    state.pattern = generateEuclideanPattern(steps, Number(dom.euclideanPulsesInput.value), 0);
    if (activeMode() === "euclidean") {
        if (app.currentStepIndex >= steps) app.currentStepIndex = steps - 1;
        app.externalStepCount %= steps;
        renderPattern(state);
        if (restartTransport) onRestart();
    } else {
        renderPattern(state);
    }
}

export function resizePattern(onRestart = () => {}) {
    if (!validInteger(el("stepCount").value, 1, 64)) {
        el("stepCount").setCustomValidity("Enter a number of steps from 1 to 64.");
        return;
    }
    el("stepCount").setCustomValidity("");
    const count = Number(el("stepCount").value);
    const state = modes.advanced;
    state.pattern = state.pattern.slice(0, count);
    while (state.pattern.length < count) state.pattern.push(false);
    if (activeMode() === "advanced") {
        if (app.currentStepIndex >= count) app.currentStepIndex = count - 1;
        app.externalStepCount %= count;
        renderPattern(state);
        if (app.isRunning) onRestart();
    } else {
        renderPattern(state);
    }
}

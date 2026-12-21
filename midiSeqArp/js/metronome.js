import { app, dom, el, parseNoteList } from "./state.js";
import { playFreq, stopAudition } from "./audio.js";

let deps = { updateTransportStatus: () => {} };
export function registerMetronomeDependencies(d) { Object.assign(deps, d); }

export function updateMetronomeNotes() {
    const res = parseNoteList(dom.metronomeNotes.value, { maxNotes: 2, allowEmpty: false });
    const fb = dom.metronomeNotesFeedback;
    fb.textContent = res.error;
    fb.classList.toggle("error", Boolean(res.error));
    fb.hidden = !res.error;
    dom.metronomeNotes.setAttribute("aria-invalid", String(Boolean(res.error)));
    if (!res.error && res.notes.length) {
        const accent = 440 * Math.pow(2, (res.notes[0].number - 69) / 12);
        const beat = res.notes[1] ? 440 * Math.pow(2, (res.notes[1].number - 69) / 12) : accent;
        app.metronomeFreqs = [accent, beat];
    }
}

export function playMetronomeClick(beatIndex, time) {
    const freq = beatIndex % 4 === 0 ? app.metronomeFreqs[0] : app.metronomeFreqs[1];
    playFreq(freq, time, 55, app.metronomeOscillators, app.metronomeGain);
}

export function shouldMetronomeRun() {
    if (app.tempoSource === "midi" || app.countInActive) return false;
    if (!dom.freehandPanel.hidden) {
        return (app.freehandRecordingActive && app.metronomeOptions.record) ||
               (app.freehandTestPlaybackActive && app.metronomeOptions.play);
    }
    return app.isRunning && app.testPlaybackActive && app.metronomeOptions.play;
}

export function syncMetronome(restart = false, startTime = performance.now() + 40) {
    if (restart && app.metronomeTimer !== null) {
        window.clearTimeout(app.metronomeTimer);
        app.metronomeTimer = null;
    }
    if (!shouldMetronomeRun()) {
        if (app.metronomeTimer !== null) {
            window.clearTimeout(app.metronomeTimer);
            app.metronomeTimer = null;
        }
        app.nextMetronomeTime = 0;
        app.metronomeBeat = 0;
        return;
    }
    if (restart || !app.nextMetronomeTime) {
        app.nextMetronomeTime = startTime;
        app.metronomeBeat = 0;
    }
    if (app.metronomeTimer === null) runMetronomeLoop();
}

function runMetronomeLoop() {
    if (!shouldMetronomeRun()) { syncMetronome(); return; }
    const beatDur = 60000 / Number(el("tempo").value);
    const horizon = performance.now() + 60;
    while (app.nextMetronomeTime < horizon) {
        playMetronomeClick(app.metronomeBeat, app.nextMetronomeTime);
        app.nextMetronomeTime += beatDur;
        app.metronomeBeat++;
    }
    app.metronomeTimer = window.setTimeout(() => {
        app.metronomeTimer = null;
        runMetronomeLoop();
    }, 25);
}

export function cancelCountIn(stopAudio = true) {
    app.countInTimers.forEach(t => window.clearTimeout(t));
    app.countInTimers = [];
    app.countInActive = false;
    app.countInTarget = null;
    app.countInBeat = 0;
    if (stopAudio) stopAudition(app.metronomeOscillators);
}

export function startCountIn(target, onComplete) {
    cancelCountIn(true);
    app.countInActive = true;
    app.countInTarget = target;
    const beatDur = 60000 / Number(el("tempo").value);
    const startTime = performance.now() + 40;

    for (let i = 0; i < 4; i++) {
        const beatTime = startTime + i * beatDur;
        playMetronomeClick(i, beatTime);
        app.countInTimers.push(window.setTimeout(() => {
            if (!app.countInActive) return;
            app.countInBeat = i + 1;
            deps.updateTransportStatus();
        }, Math.max(0, beatTime - performance.now())));
    }

    app.countInTimers.push(window.setTimeout(() => {
        if (!app.countInActive) return;
        cancelCountIn(false);
        onComplete();
    }, Math.max(0, startTime + 4 * beatDur - performance.now())));
}

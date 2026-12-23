export const noteNames = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
export const MAX_PATTERN_STEPS = 64;

export const el = id => document.getElementById(id);

export const dom = {
    statusDiv: el("status"),
    statusMessage: el("statusMessage"),
    setupSummaryStatus: el("setupSummaryStatus"),
    midiInSelect: el("midiIn"),
    midiOutSelect: el("midiOut"),
    sequenceGrid: el("sequenceGrid"),
    euclideanGrid: el("euclideanGrid"),
    tempo: el("tempo"),
    logBox: el("log"),
    sourceButtons: Array.from(document.querySelectorAll("#tempoSourceControl button")),
    metronomeButtons: Array.from(document.querySelectorAll("#metronomeControl button")),
    metronomeVolumeButtons: Array.from(document.querySelectorAll("#metronomeVolumeControl button")),
    metronomeNotes: el("metronomeNotes"),
    metronomeNotesFeedback: el("metronomeNotesFeedback"),
    modeTabs: Array.from(document.querySelectorAll(".mode-tabs [role='tab']")),
    freehandPanel: el("freehand-panel"),
    euclideanPanel: el("euclidean-panel"),
    testPlaybackButton: el("testPlaybackButton"),
    euclideanStepsInput: el("euclideanSteps"),
    euclideanPulsesInput: el("euclideanPulses"),
    freehandRecordButton: el("freehandRecordButton"),
    freehandTapButton: el("freehandTapButton"),
    freehandClearSequenceButton: el("freehandClearSequenceButton"),
    freehandRemoveStepButton: el("freehandRemoveStepButton"),
    freehandDuplicateStepButton: el("freehandDuplicateStepButton"),
    freehandRecordStatus: el("freehandRecordStatus"),
    freehandTimeline: el("freehandTimeline"),
    freehandTimelineMarkers: el("freehandTimelineMarkers"),
    freehandTimelineDuration: el("freehandTimelineDuration")
};

export function rollModifiers() {
    return Array.from({ length: MAX_PATTERN_STEPS }, () => ({
        offset: Math.random() * 2 - 1,
        ghost: Math.random(),
        before: Math.random()
    }));
}

export const modes = {
    advanced: {
        grid: dom.sequenceGrid,
        pattern: Array.from({ length: 16 }, (_, i) => i % 4 === 0),
        modifiers: rollModifiers(),
        groupingEnabled: true,
        baseStepDuration: 0.25,
        tripletsEnabled: false,
        resetOnNewNote: true,
        humanizeMs: 10,
        ghostProb: 0,
        playMode: "ascend",
        noteAdvance: "chord"
    },
    euclidean: {
        grid: dom.euclideanGrid,
        pattern: [],
        modifiers: rollModifiers(),
        groupingEnabled: false,
        baseStepDuration: 0.25,
        tripletsEnabled: false,
        resetOnNewNote: true,
        humanizeMs: 10,
        ghostProb: 0,
        playMode: "ascend",
        noteAdvance: "chord"
    },
    freehand: {
    resetOnNewNote: true,
    quantize: 0,
    playMode: "ascend",
    noteAdvance: "hit",
    ghostProb: 0,
    modifiers: rollModifiers()
}
};

export const app = {
    midiAccess: null,
    activeInput: null,
    activeOutput: null,
    manualNotes: [],
    tempoSource: "manual",
    isRunning: false,
    transportStartTime: 0,
    nextStep: 0,
    schedulerTimer: null,
    currentStepIndex: -1,
    heldNotes: new Map(),
    randomNoteQueue: [],
    testPlaybackActive: false,
    activeOutputNotes: new Map(),
    noteToken: 0,
    tapTimes: [],
    externalClockRunning: false,
    externalClockStarted: false,
    externalClockTicks: 0,
    externalMetronomeTicks: 0,
    externalStepCount: 0,
    lastClockTimestamp: null,
    clockIntervals: [],
    metronomeOptions: { "count-in": false, record: false, play: false },
    metronomeGain: 0.06,
    metronomeFreqs: [1318.51, 880], // E6 (accent), A5 (beat)
    metronomeOscillators: new Set(),
    metronomeTimer: null,
    nextMetronomeTime: 0,
    metronomeBeat: 0,
    countInActive: false,
    countInTarget: null,
    countInBeat: 0,
    countInTotal: 4,
    countInTimers: [],
    freehandRecordingActive: false,
    freehandRecordingPending: false,
    freehandRecordingStartedAt: 0,
    freehandRecordingDuration: 0,
    freehandEvents: [],
    freehandTestPlaybackActive: false,
    freehandTestPlaybackPending: false,
    freehandTestPlaybackTimer: null
};

export const activeMode = () => !dom.freehandPanel.hidden ? "freehand" : (!dom.euclideanPanel.hidden ? "euclidean" : "advanced");
export const currentModeState = () => modes[activeMode()];
export const activeStepState = () => modes[activeMode() === "euclidean" ? "euclidean" : "advanced"];

export const noteName = n => `${noteNames[n % 12]}${Math.floor(n / 12) - 1}`;
export const validInteger = (v, min, max) => { const n = Number(v); return Number.isInteger(n) && n >= min && n <= max; };
export const noteIdentity = n => `${n.channel}:${n.number}`;
export const isManualNotesMode = () => !app.activeInput;
export const activeNotes = () => isManualNotesMode() ? app.manualNotes : Array.from(app.heldNotes.values());

export function parseNoteList(value, { maxNotes = 8, allowEmpty = true } = {}) {
    const tokens = value.trim().split(/[\s,]+/).filter(Boolean);
    if (!tokens.length && !allowEmpty) {
        return { notes: [], error: "Enter 1 or 2 notes (e.g. E6, A5)." };
    }
    if (tokens.length > maxNotes) {
        return { notes: [], error: maxNotes === 2 ? "Enter no more than 2 notes (accent, beat)." : `Enter no more than ${maxNotes} notes.` };
    }
    const notes = [];
    for (const t of tokens) {
        const m = /^([A-G])([#b]?)(-?\d+)$/i.exec(t);
        if (!m) return { notes: [], error: `Invalid note "${t}". Use notation such as C4, Bb4 or G#5.` };
        const basePitch = noteNames.indexOf(m[1].toUpperCase());
        const accidental = m[2] === "#" ? 1 : (m[2].toLowerCase() === "b" ? -1 : 0);
        const num = (Number(m[3]) + 1) * 12 + basePitch + accidental;
        if (num < 0 || num > 127) return { notes: [], error: `Note "${t}" is outside the MIDI note range.` };
        notes.push({ number: num, velocity: 100, channel: 0 });
    }
    return { notes, error: "" };
}

export function log(msg) {
    const e = document.createElement("div");
    e.className = "log-entry";
    e.textContent = `[${new Date().toLocaleTimeString()}] ${msg}`;
    dom.logBox.prepend(e);
    while (dom.logBox.childElementCount > 100) dom.logBox.lastElementChild.remove();
}

export function setStatus(msg, conn) {
    dom.statusMessage.textContent = msg;
    dom.statusDiv.classList.toggle("connected", Boolean(conn));
    if (dom.setupSummaryStatus) {
        dom.setupSummaryStatus.textContent = msg;
        dom.setupSummaryStatus.classList.toggle("connected", Boolean(conn));
    }
}

export function syncModeUI() {
    document.querySelectorAll("[data-mode]").forEach(panel => {
        const state = modes[panel.dataset.mode];
        if (!state) return;

        panel.querySelectorAll("[data-setting]").forEach(group => {
            const key = group.dataset.setting;
            const currentVal = String(state[key]);
            group.querySelectorAll("button").forEach(btn => {
                const isSelected = btn.dataset.value === currentVal;
                btn.classList.toggle("selected", isSelected);
                btn.setAttribute("aria-pressed", String(isSelected));
            });
        });

        panel.querySelectorAll("[data-toggle]").forEach(btn => {
            const isPressed = Boolean(state[btn.dataset.toggle]);
            btn.setAttribute("aria-pressed", String(isPressed));
        });

        panel.querySelectorAll("[data-select]").forEach(sel => {
            sel.value = state[sel.dataset.select];
        });
    });
}

const noteNames = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const el = id => document.getElementById(id);
const statusDiv = el("status"), statusMessage = el("statusMessage"), setupSummaryStatus = el("setupSummaryStatus");
const midiInSelect = el("midiIn"), midiOutSelect = el("midiOut"), sequenceGrid = el("sequenceGrid"), euclideanGrid = el("euclideanGrid"), logBox = el("log");
const sourceButtons = Array.from(document.querySelectorAll("#tempoSourceControl button"));
const metronomeButtons = Array.from(document.querySelectorAll("#metronomeControl button"));
const humanizeButtons = Array.from(document.querySelectorAll("#humanizeControl button"));
const ghostButtons = Array.from(document.querySelectorAll("#ghostControl button"));
const modeTabs = Array.from(document.querySelectorAll(".mode-tabs [role='tab']"));
const freehandPanel = el("freehand-panel"), euclideanPanel = el("euclidean-panel"), playModeSelect = el("playMode"), testPlaybackButton = el("testPlaybackButton");
const freehandPlayModeSelect = el("freehandPlayMode");
const freehandQuantizeButtons = Array.from(document.querySelectorAll("#freehandQuantizeControl button"));
const euclideanStepsInput = el("euclideanSteps"), euclideanPulsesInput = el("euclideanPulses");
const freehandRecordButton = el("freehandRecordButton"), freehandTapButton = el("freehandTapButton"), freehandClearSequenceButton = el("freehandClearSequenceButton");
const freehandRemoveStepButton = el("freehandRemoveStepButton"), freehandDuplicateStepButton = el("freehandDuplicateStepButton");
const freehandRecordStatus = el("freehandRecordStatus"), freehandTimeline = el("freehandTimeline");
const freehandTimelineMarkers = el("freehandTimelineMarkers"), freehandTimelineDuration = el("freehandTimelineDuration");

const activeMode = () => !freehandPanel.hidden ? "freehand" : (!euclideanPanel.hidden ? "euclidean" : "advanced");
const activeStepState = () => stepModes[activeMode() === "euclidean" ? "euclidean" : "advanced"];

function activateModeTab(selectedTab) {
    const prevMode = activeMode();
    const nextMode = selectedTab.getAttribute("aria-controls").replace("-panel", "");
    if (prevMode !== nextMode) {
        if (prevMode === "freehand" && freehandTestPlaybackActive) stopFreehandTestPlayback();
        if (prevMode !== "freehand" && testPlaybackActive) toggleTestPlayback();
    }
    modeTabs.forEach(tab => {
        const selected = tab === selectedTab;
        tab.setAttribute("aria-selected", String(selected));
        tab.tabIndex = selected ? 0 : -1;
        el(tab.getAttribute("aria-controls")).hidden = !selected;
    });
    if (prevMode !== nextMode && nextMode !== "freehand") {
        const len = activeStepState().pattern.length;
        if (currentStepIndex >= len) currentStepIndex = 0;
        externalStepCount %= len;
        if (isRunning) restartManualScheduler();
        else if (tempoSource === "midi" && externalClockRunning) restartExternalPattern();
    }
    updateTransportUI();
}

let midiAccess = null, activeInput = null, activeOutput = null;

// Humanization and ghost notes use per-step "modifiers" that are rolled once and replayed on every pass,
// so the groove stays identical from loop to loop until the user recalculates it.
//   offset: timing offset as a fraction (-1..1) of the selected humanization range
//   ghost:  ghost note is played when this roll (0..1) is below the selected probability
//   before: ghost note goes before the hit when this roll is below 0.5 (and there is room), otherwise after
const MAX_PATTERN_STEPS = 64;
function rollModifiers() {
    return Array.from({ length: MAX_PATTERN_STEPS }, () => ({ offset: Math.random() * 2 - 1, ghost: Math.random(), before: Math.random() }));
}

const stepModes = {
    advanced: {
        grid: sequenceGrid,
        pattern: Array(16).fill(false),
        modifiers: rollModifiers(),
        groupingEnabled: true,
        baseStepDuration: 0.25,
        tripletsEnabled: false,
        resetOnNewNote: true
    },
    euclidean: {
        grid: euclideanGrid,
        pattern: [],
        modifiers: rollModifiers(),
        groupingEnabled: false,
        baseStepDuration: 0.25,
        tripletsEnabled: false,
        resetOnNewNote: true
    }
};
let freehandResetOnNewNote = true, manualNotes = [], tempoSource = "manual", humanizeMs = 10, ghostProbability = 0, freehandQuantize = 0;
let isRunning = false, transportStartTime = 0, nextStep = 0, schedulerTimer = null, currentStepIndex = -1;
let freehandRecordingActive = false, freehandRecordingPending = false, freehandRecordingStartedAt = 0, freehandRecordingDuration = 0, freehandEvents = [];
let freehandTestPlaybackActive = false, freehandTestPlaybackPending = false, freehandTestPlaybackTimer = null, freehandTestOscillators = new Set();
let freehandMetronomeTimer = null, nextFreehandMetronomeTime = 0, freehandMetronomeBeat = 1;
let heldNotes = new Map(), randomNoteQueue = [];
let testPlaybackActive = false, nextMetronomeTime = 0, metronomeBeat = 1;
const metronomeOptions = { "count-in": true, record: true, play: false };
let testAudioContext = null, activeTestOscillators = new Set(), activeOutputNotes = new Map(), noteToken = 0, tapTimes = [];
let externalClockRunning = false, externalClockStarted = false, externalClockTicks = 0, externalMetronomeTicks = 0, externalStepCount = 0;
let lastClockTimestamp = null, clockIntervals = [];

const formatFreehandTime = ms => `${(ms / 1000).toFixed(2)} s`;

const canEditFreehandMarkers = () => !freehandRecordingActive && freehandEvents.length > 1 && freehandRecordingDuration > 0;
let freehandMarkerDrag = null;

function renderFreehandTimeline() {
    const first = freehandEvents[0] ? freehandEvents[0].time : 0;
    const last = freehandEvents.length ? freehandEvents[freehandEvents.length - 1].time : first;
    const duration = freehandRecordingActive ? Math.max(0, last - first) : freehandRecordingDuration;
    const scale = Math.max(duration, 1), editable = canEditFreehandMarkers(), eventTimes = [];
    freehandTimeline.classList.toggle("is-editable", editable);
    freehandTimelineMarkers.replaceChildren();

    freehandEvents.forEach(({ time, source }, idx) => {
        const marker = document.createElement("span");
        const t = time - (freehandRecordingActive ? first : 0);
        marker.className = "freehand-timeline-marker";
        marker.dataset.index = String(idx);
        marker.style.left = `${(t / scale) * 100}%`;
        marker.title = formatFreehandTime(t);
        if (editable) {
            marker.tabIndex = 0;
            marker.setAttribute("role", "slider");
            marker.setAttribute("aria-valuemin", "0");
            marker.setAttribute("aria-valuemax", String(Math.round(duration)));
            marker.setAttribute("aria-valuenow", String(Math.round(t)));
            marker.setAttribute("aria-label", `Event ${idx + 1} at ${formatFreehandTime(t)}`);
        }
        freehandTimelineMarkers.appendChild(marker);
        eventTimes.push(formatFreehandTime(t));
    });

    freehandTimelineDuration.textContent = formatFreehandTime(duration);
    freehandTimeline.setAttribute("aria-label", freehandEvents.length 
        ? `${freehandEvents.length} events at ${eventTimes.join(", ")} on a ${formatFreehandTime(duration)} timeline`
        : `No freehand events recorded on a ${formatFreehandTime(duration)} timeline`);
}

function updateTestPlaybackButton() {
    const freehandActive = !freehandPanel.hidden;
    const playbackActive = freehandActive ? freehandTestPlaybackActive : testPlaybackActive;
    testPlaybackButton.textContent = freehandActive ? (playbackActive ? "Stop test" : "Test sequence") : "Play";
    testPlaybackButton.setAttribute("aria-pressed", String(playbackActive));
    testPlaybackButton.disabled = freehandActive && (freehandTestPlaybackPending || (!playbackActive && (!freehandEvents.length || freehandRecordingActive || freehandRecordingPending)));
}

function updateFreehandRecorderUI() {
    const count = freehandEvents.length;
    freehandRecordButton.textContent = freehandRecordingActive ? "Stop" : "Record";
    freehandRecordButton.setAttribute("aria-pressed", String(freehandRecordingActive));
    freehandRecordButton.classList.toggle("recording", freehandRecordingActive);
    freehandRecordButton.disabled = freehandRecordingPending || freehandTestPlaybackPending;
    freehandTapButton.disabled = !freehandRecordingActive;
    freehandClearSequenceButton.disabled = (!count && !freehandRecordingActive) || freehandTestPlaybackPending;
    const stepButtonsDisabled = freehandRecordingActive || freehandRecordingPending || freehandTestPlaybackPending || !count;
    freehandRemoveStepButton.disabled = stepButtonsDisabled;
    freehandDuplicateStepButton.disabled = stepButtonsDisabled;
    updateTestPlaybackButton();

    if (freehandRecordingPending || freehandTestPlaybackPending) freehandRecordStatus.textContent = "Preparing audio...";
    else if (freehandTestPlaybackActive) freehandRecordStatus.textContent = "Testing the recorded sequence.";
    else if (freehandRecordingActive) freehandRecordStatus.textContent = `Recording armed · ${count} event${count === 1 ? "" : "s"}. Press R to stop.`;
    else if (count) freehandRecordStatus.textContent = `Recorded ${count} event${count === 1 ? "" : "s"} over ${formatFreehandTime(freehandRecordingDuration)}.${canEditFreehandMarkers() ? " Drag markers to adjust timing or press R to record again." : " Press R to record again."}`;
    else freehandRecordStatus.textContent = "Press R or Record to arm, then use Tap, Space, or a MIDI note to add events.";
    
    renderFreehandTimeline();
    updateTransportStatus();
}

function bindKeySyncToggle(buttonId, getEnabled, setEnabled) {
    const button = el(buttonId);
    button.addEventListener("click", () => {
        setEnabled(!getEnabled());
        button.setAttribute("aria-pressed", String(getEnabled()));
    });
}

async function toggleFreehandRecording() {
    if (freehandTestPlaybackPending || freehandRecordingPending) return;
    if (freehandRecordingActive) {
        freehandRecordingActive = false;
        if (freehandEvents.length) {
            const first = freehandEvents[0].time;
            freehandRecordingDuration = Math.max(0, freehandEvents[freehandEvents.length - 1].time - first);
            freehandEvents = freehandEvents.map(e => ({ ...e, time: e.time - first }));
        } else freehandRecordingDuration = 0;
        updateFreehandRecorderUI();
        updateFreehandMetronome(true);
        return;
    }

    if (freehandTestPlaybackActive) stopFreehandTestPlayback();
    freehandRecordingPending = metronomeOptions.record;
    updateFreehandRecorderUI();
    if (freehandRecordingPending) {
        try { await prepareTestAudio(); } 
        catch (e) {
            freehandRecordingPending = false;
            updateFreehandRecorderUI();
            setStatus(`Freehand metronome unavailable: ${e.message || e}`, false);
            return;
        }
    }

    freehandRecordingPending = false; freehandEvents = []; freehandRecordingDuration = 0;
    freehandRecordingStartedAt = performance.now(); freehandRecordingActive = true;
    updateFreehandRecorderUI(); updateFreehandMetronome(true);
}

const recordFreehandEvent = src => {
    if (freehandRecordingActive) {
        freehandEvents.push({ time: Math.max(0, performance.now() - freehandRecordingStartedAt), source: src });
        updateFreehandRecorderUI();
    }
};

function removeLastFreehandStep() {
    if (freehandRecordingActive || freehandRecordingPending || freehandTestPlaybackPending || !freehandEvents.length) return;
    freehandEvents.pop();
    freehandRecordingDuration = freehandEvents.length ? Math.max(0, freehandEvents[freehandEvents.length - 1].time) : 0;
    updateFreehandRecorderUI();
    if (freehandTestPlaybackActive) {
        if (!freehandEvents.length) stopFreehandTestPlayback();
        else restartFreehandTestPlayback();
    }
}

function duplicateLastFreehandStep() {
    if (freehandRecordingActive || freehandRecordingPending || freehandTestPlaybackPending || !freehandEvents.length) return;
    const last = freehandEvents[freehandEvents.length - 1];
    const prev = freehandEvents.length >= 2 ? freehandEvents[freehandEvents.length - 2] : null;
    const rawInterval = prev ? last.time - prev.time : 0;
    const interval = rawInterval > 0 ? rawInterval : Math.max(100, Math.min(stepDurationMs(), 500));
    const nextTime = last.time + interval;
    freehandEvents.push({ time: nextTime, source: last.source });
    freehandRecordingDuration = Math.max(freehandRecordingDuration, nextTime);
    updateFreehandRecorderUI();
    if (freehandTestPlaybackActive) restartFreehandTestPlayback();
}

function clearFreehandSequence() {
    if (freehandTestPlaybackPending) return;
    if (freehandTestPlaybackActive) stopFreehandTestPlayback();
    freehandRecordingActive = false; freehandRecordingDuration = 0; freehandEvents = [];
    updateFreehandRecorderUI(); updateFreehandMetronome(true);
    freehandRecordStatus.textContent = "Sequence cleared. Press R or Record to arm a new recording.";
}

function stopFreehandTestPlayback() {
    if (!freehandTestPlaybackActive) return;
    freehandTestPlaybackActive = false;
    if (freehandTestPlaybackTimer !== null) { window.clearTimeout(freehandTestPlaybackTimer); freehandTestPlaybackTimer = null; }
    stopAudition(freehandTestOscillators); updateFreehandRecorderUI(); updateFreehandMetronome(true);
}

async function toggleFreehandTestPlayback() {
    if (freehandTestPlaybackActive) { stopFreehandTestPlayback(); return; }
    if (freehandTestPlaybackPending || freehandRecordingActive || !freehandEvents.length) return;

    freehandTestPlaybackPending = true; updateFreehandRecorderUI();
    try { await prepareTestAudio(); } 
    catch (e) {
        freehandTestPlaybackPending = false; updateFreehandRecorderUI();
        setStatus(`Freehand test audio unavailable: ${e.message || e}`, false);
        return;
    }
    freehandTestPlaybackPending = false; freehandTestPlaybackActive = true;
    scheduleFreehandTestPlayback(); updateFreehandRecorderUI(); updateFreehandMetronome(true);
}

// Quantization is applied at playback only, so Off always restores the recorded timing.
// Grid: 1/16 notes at the current tempo, anchored on the first recorded event. Low moves a step halfway to the nearest grid line, High snaps it.
const freehandGridMs = () => 60000 / Number(el("tempo").value) / 4;
function quantizeFreehandTime(time) {
    if (!freehandQuantize) return time;
    const grid = freehandGridMs();
    return time + freehandQuantize * (Math.round(time / grid) * grid - time);
}

function scheduleFreehandTestPlayback(passStart = performance.now() + 10, passIndex = 0) {
    if (!freehandTestPlaybackActive || !freehandEvents.length) return;
    const notes = activeNotes();
    const randomQueue = notes.slice().sort((a, b) => a.number - b.number || a.channel - b.channel);
    for (let i = randomQueue.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [randomQueue[i], randomQueue[j]] = [randomQueue[j], randomQueue[i]];
    }
    const events = freehandEvents.map(e => ({ ...e, time: quantizeFreehandTime(e.time) }));
    const tail = Math.max(100, Math.min(stepDurationMs(), 500));
    let loopDuration = Math.max(120, Math.max(freehandRecordingDuration, events[events.length - 1].time) + tail);
    if (freehandQuantize) loopDuration = Math.ceil(loopDuration / freehandGridMs() - 1e-6) * freehandGridMs();   // keep the loop a whole number of grid cells
    events.forEach((event, idx) => {
        const nextTime = events[idx + 1] ? events[idx + 1].time : event.time + tail;
        const duration = Math.max(40, nextTime - event.time);
        if (isManualNotesMode()) {
            notesForPlayMode(playModeSelect.value, notes, idx, passIndex, randomQueue).forEach(n =>
                playFreq(440 * Math.pow(2, (n.number - 69) / 12), passStart + event.time, duration * 0.85, freehandTestOscillators)
            );
        } else playFreq(261.63, passStart + event.time, duration * 0.85, freehandTestOscillators);
    });
    const nextPassStart = passStart + loopDuration;
    freehandTestPlaybackTimer = window.setTimeout(
        () => scheduleFreehandTestPlayback(nextPassStart, passIndex + 1),
        Math.max(10, nextPassStart - performance.now() - 40)
    );
}

function restartFreehandTestPlayback() {
    if (!freehandTestPlaybackActive) return;
    if (freehandTestPlaybackTimer !== null) { window.clearTimeout(freehandTestPlaybackTimer); freehandTestPlaybackTimer = null; }
    stopAudition(freehandTestOscillators); scheduleFreehandTestPlayback(); updateFreehandMetronome(true);
}

const noteName = n => `${noteNames[n % 12]}${Math.floor(n / 12) - 1}`;
const validInteger = (v, min, max) => { const n = Number(v); return Number.isInteger(n) && n >= min && n <= max; };
const noteIdentity = n => `${n.channel}:${n.number}`;
const activeNotes = () => isManualNotesMode() ? manualNotes : Array.from(heldNotes.values());
const isManualNotesMode = () => !activeInput;

function parseManualNotes(value) {
    const tokens = value.trim().split(/[\s,]+/).filter(Boolean);
    if (tokens.length > 8) return { notes: [], error: "Enter no more than 8 notes." };
    const notes = [];
    for (const t of tokens) {
        const m = /^([A-G])(#?)(-?\d+)$/i.exec(t);
        if (!m) return { notes: [], error: `Invalid note "${t}". Use notation such as C4 or G#5.` };
        const pitch = noteNames.indexOf(`${m[1].toUpperCase()}${m[2]}`);
        const num = (Number(m[3]) + 1) * 12 + pitch;
        if (num < 0 || num > 127) return { notes: [], error: `Note "${t}" is outside the MIDI note range.` };
        notes.push({ number: num, velocity: 100, channel: 0 });
    }
    return { notes, error: "" };
}

function refreshRandomNoteQueue() {
    randomNoteQueue = activeNotes();
    for (let i = randomNoteQueue.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [randomNoteQueue[i], randomNoteQueue[j]] = [randomNoteQueue[j], randomNoteQueue[i]];
    }
}

function notesForPlayMode(mode, notes, orderIndex, sequencePass, randomQueue = notes) {
    if (!notes.length) return [];
    if (mode === "chord") return notes;
    const asc = notes.slice().sort((a, b) => a.number - b.number || a.channel - b.channel);
    if (mode === "ascend" || mode === "descend") {
        return [asc[mode === "ascend" ? (orderIndex % asc.length) : (asc.length - 1 - (orderIndex % asc.length))]];
    }
    const q = randomQueue.length ? randomQueue : notes;
    if (mode === "random-mono1") return [q[sequencePass % q.length]];
    if (mode === "random-mono3") return [notes[Math.floor(Math.random() * notes.length)]];
    return notes;
}

const notesForStep = (idx, step) => {
    const pat = activeStepState().pattern;
    return notesForPlayMode(playModeSelect.value, activeNotes(), pat.slice(0, idx).filter(Boolean).length, Math.floor(step / pat.length), randomNoteQueue);
};
const stepDurationMs = () => {
    const s = activeStepState();
    return (60000 / Number(el("tempo").value)) * (s.baseStepDuration * (s.tripletsEnabled ? 2 / 3 : 1));
};
const midiClocksPerStep = () => {
    const s = activeStepState();
    return Math.round(24 * s.baseStepDuration * (s.tripletsEnabled ? 2 / 3 : 1));
};

function renderPattern(state = activeStepState()) {
    const { grid, pattern: pat, groupingEnabled: grp, tripletsEnabled: trip } = state;
    const size = trip ? 3 : 4, count = Math.ceil(pat.length / size), key = `${grp}:${size}:${pat.length}`;
    if (grid.dataset.layoutKey !== key) {
        let html = "";
        const btn = i => `<button class="pattern-step" type="button" data-step="${i}">${String(i + 1).padStart(2, "0")}</button>`;
        if (grp) {
            for (let g = 0; g < count; g++) {
                const start = g * size, end = Math.min(start + size, pat.length);
                const steps = Array.from({ length: end - start }, (_, o) => btn(start + o)).join("");
                html += `<div class="step-group size-${size}" role="group" aria-label="Steps ${start + 1} to ${end}">${steps}</div>`;
            }
            if (count % 2 !== 0) html += `<div class="step-group size-${size} filler" aria-hidden="true"></div>`;
        } else html = pat.map((_, i) => btn(i)).join("");
        grid.innerHTML = html; grid.classList.toggle("ungrouped", !grp); grid.dataset.layoutKey = key;
    }
    const isActiveGrid = state === activeStepState() && activeMode() !== "freehand";
    pat.forEach((active, i) => {
        const b = grid.querySelector(`[data-step="${i}"]`);
        b.classList.toggle("active", active); b.classList.toggle("current", isActiveGrid && i === currentStepIndex && (isRunning || externalClockRunning));
        b.setAttribute("aria-pressed", String(active)); b.setAttribute("aria-label", `Step ${i + 1}, ${active ? "active" : "rest"}`);
    });
}

function generateEuclideanPattern(steps, pulses, rotation) {
    const clampedPulses = Math.max(0, Math.min(steps, pulses));
    const base = Array.from({ length: steps }, (_, i) => clampedPulses > 0 && ((i * clampedPulses) % steps) < clampedPulses);
    const rot = ((rotation % steps) + steps) % steps;
    return base.map((_, i) => base[(i - rot + steps) % steps]);
}

function updateEuclideanPattern(restartTransport = true) {
    if (!validInteger(euclideanStepsInput.value, 1, 64)) {
        euclideanStepsInput.setCustomValidity("Enter a number of steps from 1 to 64.");
        return;
    }
    euclideanStepsInput.setCustomValidity("");
    const steps = Number(euclideanStepsInput.value);
    euclideanPulsesInput.max = String(steps);

    if (!validInteger(euclideanPulsesInput.value, 0, steps)) {
        const clamped = Math.max(0, Math.min(steps, Math.round(Number(euclideanPulsesInput.value) || 0)));
        euclideanPulsesInput.value = String(clamped);
    }
    euclideanPulsesInput.setCustomValidity("");

    const state = stepModes.euclidean;
    state.pattern = generateEuclideanPattern(steps, Number(euclideanPulsesInput.value), 0);
    if (activeMode() === "euclidean") {
        if (currentStepIndex >= steps) currentStepIndex = steps - 1;
        externalStepCount %= steps;
        renderPattern(state);
        if (restartTransport) {
            if (isRunning) restartManualScheduler();
            else if (tempoSource === "midi" && externalClockRunning) restartExternalPattern();
        }
    } else {
        renderPattern(state);
    }
}

function log(msg) {
    const e = document.createElement("div"); e.className = "log-entry"; e.textContent = `[${new Date().toLocaleTimeString()}] ${msg}`;
    logBox.prepend(e);
    while (logBox.childElementCount > 100) logBox.lastElementChild.remove();
}

const setStatus = (msg, conn) => {
    statusMessage.textContent = msg;
    statusDiv.classList.toggle("connected", Boolean(conn));
    if (setupSummaryStatus) {
        setupSummaryStatus.textContent = msg;
        setupSummaryStatus.classList.toggle("connected", Boolean(conn));
    }
};

function updateNotesSourceUI() {
    if (activeInput) el("selectedMidiDevice").textContent = `Listening to: ${activeInput.name || "MIDI input"}`;
    el("midiNotesDisplay").value = Array.from(heldNotes.values()).map(n => noteName(n.number)).join(", ");
    el("midiNotesPanel").hidden = isManualNotesMode(); el("manualNotesPanel").hidden = !isManualNotesMode();
    el("manualNotesFeedback").hidden = !isManualNotesMode() || !el("manualNotesFeedback").textContent;
}

function handleNotesSourceChange(prevInput) {
    if (Boolean(prevInput) === Boolean(activeInput)) return;
    isRunning ? stopManualScheduler() : cancelScheduledOutput();
    if (testPlaybackActive) { stopAudition(activeTestOscillators); testPlaybackActive = false; }
    refreshRandomNoteQueue();
    if (activeNotes().length) {
        if (tempoSource === "manual") startManualScheduler();
        else if (tempoSource === "midi" && externalClockRunning) restartExternalPattern();
    }
    log(`Notes source: ${isManualNotesMode() ? "manual" : "MIDI input"}`);
}

function updateManualNotes(startPlayback = true) {
    const res = parseManualNotes(el("manualNotes").value), fb = el("manualNotesFeedback");
    manualNotes = res.notes; fb.textContent = res.error; fb.classList.toggle("error", Boolean(res.error)); fb.hidden = !res.error;
    el("manualNotes").setAttribute("aria-invalid", String(Boolean(res.error))); refreshRandomNoteQueue();

    if (startPlayback && isManualNotesMode()) {
        if (isRunning) manualNotes.length && tempoSource === "manual" ? restartManualScheduler() : stopManualScheduler();
        else if (manualNotes.length && tempoSource === "manual") startManualScheduler();
        else if (!manualNotes.length) { cancelScheduledOutput(); if (tempoSource === "midi" && externalClockRunning) restartExternalPattern(); }
        else if (tempoSource === "midi" && externalClockRunning) restartExternalPattern();
    }
    updateTransportUI();
}

const triggerTransportReset = () => { isRunning ? restartManualScheduler() : restartExternalPattern(); renderPattern(); };

function updateTransportUI() {
    updateTestPlaybackButton();
    el("tempo").disabled = tempoSource === "midi";
    el("decreaseTempoButton").disabled = el("tempo").disabled; el("increaseTempoButton").disabled = el("tempo").disabled; el("tapTempoButton").disabled = el("tempo").disabled;
    sourceButtons.forEach(b => { const s = b.dataset.source === tempoSource; b.classList.toggle("selected", s); b.setAttribute("aria-pressed", String(s)); });
    metronomeButtons.forEach(b => { const m = Boolean(metronomeOptions[b.dataset.metronomeOption]); b.classList.toggle("selected", m); b.setAttribute("aria-pressed", String(m)); });
    updateTransportStatus(); updateNotesSourceUI(); renderPattern();
}

function updateTransportStatus() {
    const ts = el("transportState");
    if (!freehandPanel.hidden) {
        ts.textContent = freehandTestPlaybackPending ? "Preparing freehand test audio..." : freehandTestPlaybackActive ? "Testing the freehand sequence." : freehandRecordingPending ? "Preparing freehand recording audio..." : freehandRecordingActive ? `Recording freehand sequence · ${freehandEvents.length} event${freehandEvents.length === 1 ? "" : "s"}` : freehandEvents.length ? `Freehand sequence ready · ${freehandEvents.length} event${freehandEvents.length === 1 ? "" : "s"}` : "Record a freehand sequence to test it.";
        return;
    }
    const notes = activeNotes(), hasNotes = notes.length > 0;
    const summary = testPlaybackActive ? (isManualNotesMode() ? (notes.map(n => noteName(n.number)).join(", ") || "no manual notes") : "C4 test sound") : (notes.length === 1 ? noteName(notes[0].number) : `${notes.length} notes`);
    if (tempoSource === "midi") ts.textContent = externalClockRunning ? `MIDI clock · ${hasNotes || testPlaybackActive ? summary : "waiting for note"}` : `Waiting for MIDI clock${hasNotes || testPlaybackActive ? ` · ${summary} held` : ""}`;
    else ts.textContent = hasNotes || testPlaybackActive ? (isRunning ? `Running · step ${currentStepIndex + 1} · ${summary}` : (testPlaybackActive ? "Test sound ready" : (isManualNotesMode() ? "" : (activeOutput ? "Key held · waiting for arpeggiator" : "Key held · select MIDI output")))) : (isManualNotesMode() ? "Waiting for manual notes" : "Waiting for a held note");
}

function resizePattern() {
    if (!validInteger(el("stepCount").value, 1, 64)) { el("stepCount").setCustomValidity("Enter a number of steps from 1 to 64."); return; }
    el("stepCount").setCustomValidity(""); const count = Number(el("stepCount").value);
    const state = stepModes.advanced;
    state.pattern = state.pattern.slice(0, count); while (state.pattern.length < count) state.pattern.push(false);
    if (activeMode() === "advanced") {
        if (currentStepIndex >= count) currentStepIndex = count - 1;
        externalStepCount %= count; renderPattern(state); if (isRunning) restartManualScheduler();
    } else renderPattern(state);
}

function adjustNumberInput(id, dir) {
    const i = el(id); if (i.disabled) return; const prev = i.value;
    dir > 0 ? i.stepUp() : i.stepDown(); if (i.value === prev) return;
    i.dispatchEvent(new Event("input", { bubbles: true })); i.dispatchEvent(new Event("change", { bubbles: true }));
}

function handleMIDIMessage(event) {
    const [status, num, vel] = event.data;
    if (status === 0xf8 || status === 0xfa || status === 0xfb || status === 0xfc) { handleMidiClockMessage(status, event.timeStamp); return; }
    const cmd = status & 0xf0, ch = status & 0x0f;

    if (cmd === 0x90 && vel > 0) {
        recordFreehandEvent(`MIDI ${noteName(num)}`);
        const note = { number: num, velocity: vel, channel: ch }, id = noteIdentity(note), isNew = !heldNotes.has(id), hadNotes = activeNotes().length > 0;
        if (!isManualNotesMode() && testPlaybackActive) { stopAudition(activeTestOscillators); testPlaybackActive = false; if (isRunning) stopManualScheduler(); else cancelScheduledOutput(); }
        heldNotes.set(id, note);
        if (isNew) refreshRandomNoteQueue();
        else randomNoteQueue = randomNoteQueue.map(qn => noteIdentity(qn) === id ? note : qn);
        if (isNew && freehandResetOnNewNote && freehandTestPlaybackActive) restartFreehandTestPlayback();

        const shouldReset = !isManualNotesMode() && !testPlaybackActive && (activeStepState().resetOnNewNote && (hadNotes || (tempoSource === "midi" && externalClockRunning)));
        if (!isManualNotesMode() && !testPlaybackActive) {
            if (tempoSource === "manual") { shouldReset && isRunning ? restartManualScheduler() : (!isRunning ? startManualScheduler() : cancelScheduledOutput()); }
            else if (tempoSource === "midi") { shouldReset && externalClockRunning ? restartExternalPattern() : cancelScheduledOutput(); }
        }
        updateTransportUI(); log(`Key held: ${noteName(num)} · velocity ${vel}`); return;
    }
    if ((cmd === 0x80 || (cmd === 0x90 && vel === 0)) && heldNotes.has(noteIdentity({ number: num, channel: ch }))) {
        heldNotes.delete(noteIdentity({ number: num, channel: ch })); refreshRandomNoteQueue();
        if (!isManualNotesMode() && !testPlaybackActive) { !heldNotes.size && tempoSource === "manual" ? stopManualScheduler() : cancelScheduledOutput(); }
        updateTransportUI(); log(`Key released: ${noteName(num)}`);
    }
}

const resetExtClock = (run) => { cancelScheduledOutput(); externalClockRunning = run; externalClockStarted = run; externalClockTicks = 0; externalMetronomeTicks = 0; externalStepCount = 0; lastClockTimestamp = null; clockIntervals = []; };

function handleMidiClockMessage(status, timestamp) {
    if (tempoSource !== "midi") return;
    if (status === 0xfa) { resetExtClock(true); processExternalStep(timestamp); log("MIDI clock started."); updateTransportUI(); return; }
    if (status === 0xfb) { externalClockRunning = true; if (!externalClockStarted) { resetExtClock(true); processExternalStep(timestamp); } updateTransportUI(); return; }
    if (status === 0xfc) { externalClockRunning = false; lastClockTimestamp = null; stopAudition(activeTestOscillators); cancelScheduledOutput(); currentStepIndex = -1; log("MIDI clock stopped."); updateTransportUI(); return; }

    let started = false;
    if (!externalClockRunning) { externalClockRunning = true; if (!externalClockStarted) { resetExtClock(true); processExternalStep(timestamp); started = true; } updateTransportUI(); }
    if (lastClockTimestamp !== null && timestamp - lastClockTimestamp > 0 && timestamp - lastClockTimestamp <= 250) {
        clockIntervals.push(timestamp - lastClockTimestamp); if (clockIntervals.length > 24) clockIntervals.shift();
        const bpm = 60000 / ((clockIntervals.reduce((s, v) => s + v, 0) / clockIntervals.length) * 24);
        if (bpm >= 20 && bpm <= 300) { el("tempo").value = bpm.toFixed(1); el("tempo").setCustomValidity(""); }
    }
    lastClockTimestamp = timestamp;
    if (!started) {
        externalClockTicks++; externalMetronomeTicks++;
        if (externalClockTicks % midiClocksPerStep() === 0) processExternalStep(timestamp);
        if (externalMetronomeTicks % 24 === 0 && testPlaybackActive && metronomeOptions.play) playFreq(externalMetronomeTicks % 96 === 0 ? 1320 : 880, timestamp, 55, activeTestOscillators);
    }
}

function processExternalStep(timestamp) {
    const pat = activeStepState().pattern, step = externalStepCount, idx = step % pat.length;
    scheduleStep(idx, timestamp, stepDurationMs(), step); externalStepCount++; currentStepIndex = idx; updateTransportUI();
}

function updateDevices() {
    const inId = midiInSelect.value || (activeInput && activeInput.id) || "", outId = midiOutSelect.value || (activeOutput && activeOutput.id) || "";
    midiInSelect.innerHTML = '<option value="">Select an input...</option>'; midiOutSelect.innerHTML = '<option value="">Select an output...</option>';
    for (const input of midiAccess.inputs.values()) midiInSelect.add(new Option(input.name || "MIDI input", input.id));
    for (const output of midiAccess.outputs.values()) midiOutSelect.add(new Option(output.name || "MIDI output", output.id));

    const prevInput = activeInput; const input = midiAccess.inputs.get(inId) || null;
    if (activeInput && activeInput !== input) activeInput.onmidimessage = null;
    activeInput = input; if (activeInput) { activeInput.onmidimessage = handleMIDIMessage; midiInSelect.value = activeInput.id; }
    if (prevInput && prevInput !== activeInput) {
        if (heldNotes.size) { heldNotes.clear(); refreshRandomNoteQueue(); !isManualNotesMode() && !testPlaybackActive ? (tempoSource === "manual" ? stopManualScheduler() : cancelScheduledOutput()) : null; log("Held notes released."); }
        if (tempoSource === "midi") { externalClockRunning = externalClockStarted = false; externalClockTicks = externalStepCount = 0; lastClockTimestamp = null; clockIntervals = []; updateTransportUI(); }
    }
    handleNotesSourceChange(prevInput);

    const output = midiAccess.outputs.get(outId) || null;
    if (activeOutput && activeOutput !== output) isRunning ? stopManualScheduler() : cancelScheduledOutput();
    activeOutput = output; if (activeOutput) midiOutSelect.value = activeOutput.id;
    if (activeOutput && (activeNotes().length || testPlaybackActive) && tempoSource === "manual" && !isRunning) startManualScheduler();
    updateTransportUI();
    setStatus(!midiAccess.inputs.size && !midiAccess.outputs.size ? "Web MIDI API ready. Connect devices." : `Web MIDI API ready · ${midiAccess.inputs.size} input(s), ${midiAccess.outputs.size} output(s).`, true);
}

function scheduler() {
    if (!isRunning) return;
    const now = performance.now(), dur = stepDurationMs(), len = activeStepState().pattern.length;
    const horizon = now + Math.max(100, (ghostProbability > 0 ? ghostLeadMs() + 10 : 0) + humanizeMs + 40);
    while (transportStartTime + nextStep * dur < horizon) {
        scheduleStep(nextStep % len, transportStartTime + nextStep * dur, dur, nextStep); nextStep++;
    }
    if (testPlaybackActive && metronomeOptions.play) {
        const bDur = 60000 / Number(el("tempo").value);
        if (!nextMetronomeTime) { nextMetronomeTime = Math.max(transportStartTime + bDur, performance.now() + 10); metronomeBeat = 1; }
        while (nextMetronomeTime < horizon) { playFreq(metronomeBeat % 4 === 0 ? 1320 : 880, nextMetronomeTime, 55, activeTestOscillators); nextMetronomeTime += bDur; metronomeBeat++; }
    } else nextMetronomeTime = 0;

    const elSteps = Math.max(0, Math.floor((now - transportStartTime) / dur)) % len;
    if (elSteps !== currentStepIndex) { currentStepIndex = elSteps; updateTransportUI(); }
    schedulerTimer = window.setTimeout(scheduler, 25);
}

function recalculateModifiers() {
    Object.values(stepModes).forEach(state => { state.modifiers = rollModifiers(); });
    log("Humanization and ghost note modifiers recalculated.");
}

function emitStepHit(notes, schTime, gateMs, gainScale = 1, velocityScale = 1) {
    const safeTime = Math.max(performance.now() + 2, schTime);
    if (testPlaybackActive) {
        const gain = 0.16 * gainScale;
        if (isManualNotesMode()) notes.forEach(n => playFreq(440 * Math.pow(2, (n.number - 69) / 12), safeTime, gateMs, activeTestOscillators, gain));
        else playFreq(261.63, safeTime, gateMs, activeTestOscillators, gain);
    } else if (activeOutput) {
        notes.forEach(n => {
            const tok = ++noteToken, off = safeTime + gateMs;
            const vel = Math.max(1, Math.min(127, Math.round(n.velocity * velocityScale)));
            activeOutput.send([0x90 | n.channel, n.number, vel], safeTime);
            activeOutput.send([0x80 | n.channel, n.number, 0], off);
            const timer = window.setTimeout(() => activeOutputNotes.delete(tok), Math.max(0, off - performance.now()) + 20);
            activeOutputNotes.set(tok, { ...n, timer });
        });
    }
}

function scheduleStep(idx, schTime, dur, step) {
    const { pattern: pat, modifiers } = activeStepState();
    if (!pat[idx]) return;
    const notes = isManualNotesMode() || !testPlaybackActive ? notesForStep(idx, step) : [];
    const mod = modifiers[idx];
    const hitTime = schTime + mod.offset * humanizeMs;
    const hasGhost = ghostProbability > 0 && mod.ghost < ghostProbability;

    if (!hasGhost) {
        emitStepHit(notes, hitTime, dur * 0.85, 1, 1);
        return;
    }

    // Ghost notes always sit a 1/16 note before or after the hit, whatever the step length.
    // The slot must not overlap another active step (steps wrap around the loop, so pass 0 behaves like every later pass).
    const g = ghostOffsetMs(), u = g / dur, ghostGate = Math.min(g * 0.75, dur * 0.45), gateU = ghostGate / dur;
    const beforeTime = hitTime - g;
    const slotFree = {
        before: beforeTime >= performance.now() + 4 && ghostSlotFree(pat, idx, -u, -u + gateU),
        after: ghostSlotFree(pat, idx, u, u + gateU)
    };
    const side = (mod.before < 0.5 ? ["before", "after"] : ["after", "before"]).find(s => slotFree[s]);

    if (!side) {
        emitStepHit(notes, hitTime, dur * 0.85, 1, 1);
        return;
    }
    if (side === "before") {
        emitStepHit(notes, hitTime, dur * 0.85, 1, 1);
        emitStepHit(notes, beforeTime, ghostGate, 0.55, 0.5);
    } else {
        emitStepHit(notes, hitTime, Math.min(dur * 0.85, g * 0.76), 1, 1);
        emitStepHit(notes, hitTime + g, ghostGate, 0.55, 0.5);
    }
}

const ghostOffsetMs = () => 60000 / Number(el("tempo").value) / 4;
const ghostLeadMs = () => ghostProbability > 0 ? ghostOffsetMs() : 0;

// A ghost slot spans [startU, endU] in steps relative to its hit; it is free when no other active step's hit overlaps it.
function ghostSlotFree(pat, idx, startU, endU) {
    const reach = Math.ceil(Math.max(Math.abs(startU), Math.abs(endU))) + 1;
    for (let j = -reach; j <= reach; j++) {
        if (j === 0 || !pat[((idx + j) % pat.length + pat.length) % pat.length]) continue;
        if (startU < j + 0.85 && endU > j) return false;
    }
    return true;
}

function updateFreehandMetronome(restart = false) {
    if (restart && freehandMetronomeTimer !== null) { window.clearTimeout(freehandMetronomeTimer); freehandMetronomeTimer = null; }
    const active = (freehandRecordingActive && metronomeOptions.record) || (freehandTestPlaybackActive && metronomeOptions.play);
    if (!active) { if (freehandMetronomeTimer !== null) { window.clearTimeout(freehandMetronomeTimer); freehandMetronomeTimer = null; } nextFreehandMetronomeTime = 0; freehandMetronomeBeat = 1; return; }
    if (restart || !nextFreehandMetronomeTime) { nextFreehandMetronomeTime = performance.now() + 40; freehandMetronomeBeat = 0; }
    if (freehandMetronomeTimer === null) scheduleFreehandMetronome();
}

function scheduleFreehandMetronome() {
    const active = (freehandRecordingActive && metronomeOptions.record) || (freehandTestPlaybackActive && metronomeOptions.play);
    if (!active) { updateFreehandMetronome(); return; }
    const bDur = 60000 / Number(el("tempo").value), horizon = performance.now() + 60;
    while (nextFreehandMetronomeTime < horizon) { playFreq(freehandMetronomeBeat % 4 === 0 ? 1320 : 880, nextFreehandMetronomeTime, 55, freehandTestOscillators); nextFreehandMetronomeTime += bDur; freehandMetronomeBeat++; }
    freehandMetronomeTimer = window.setTimeout(() => { freehandMetronomeTimer = null; scheduleFreehandMetronome(); }, 25);
}

function cancelScheduledOutput() {
    if (!activeOutput) { for (const n of activeOutputNotes.values()) window.clearTimeout(n.timer); activeOutputNotes.clear(); return; }
    if (typeof activeOutput.clear === "function") activeOutput.clear();
    const toRelease = new Map();
    for (const [tok, n] of activeOutputNotes) { window.clearTimeout(n.timer); toRelease.set(`${n.channel}:${n.number}`, n); activeOutputNotes.delete(tok); }
    for (const n of toRelease.values()) activeOutput.send([0x80 | n.channel, n.number, 0]);
}

function startManualScheduler() {
    if (tempoSource !== "manual" || (!activeNotes().length && !testPlaybackActive) || isRunning) return false;
    if (!activeOutput && !testPlaybackActive) { setStatus("Select a MIDI output to hear the arpeggiator.", false); return false; }
    const bpm = Number(el("tempo").value); if (!isFinite(bpm) || bpm < 20 || bpm > 300) { el("tempo").setCustomValidity("Enter tempo 20-300."); el("tempo").reportValidity(); return false; }
    el("tempo").setCustomValidity(""); isRunning = true;
    transportStartTime = performance.now() + Math.max(40, (ghostProbability > 0 ? ghostLeadMs() + 10 : 0) + humanizeMs + 10);
    nextStep = 0; currentStepIndex = 0;
    nextMetronomeTime = (testPlaybackActive && metronomeOptions.play) ? transportStartTime : 0; metronomeBeat = testPlaybackActive ? 0 : 1;
    scheduler(); updateTransportUI(); return true;
}

function stopManualScheduler() {
    if (schedulerTimer !== null) { window.clearTimeout(schedulerTimer); schedulerTimer = null; }
    stopAudition(activeTestOscillators); cancelScheduledOutput(); isRunning = false; currentStepIndex = -1; nextMetronomeTime = 0; updateTransportUI();
}

const restartManualScheduler = () => { if (isRunning && (activeNotes().length || testPlaybackActive) && tempoSource === "manual") { if (schedulerTimer !== null) window.clearTimeout(schedulerTimer); schedulerTimer = null; cancelScheduledOutput(); isRunning = false; startManualScheduler(); } };
const restartExternalPattern = () => { if (tempoSource === "midi" && externalClockRunning) { cancelScheduledOutput(); externalClockTicks = externalStepCount = 0; currentStepIndex = -1; updateTransportUI(); } };
const stopAudition = set => { set.forEach(o => o.stop()); set.clear(); };

async function prepareTestAudio() {
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) throw new Error("Web Audio unsupported.");
    const wasCold = !testAudioContext || testAudioContext.state !== "running";
    if (!testAudioContext) testAudioContext = new AC();
    if (testAudioContext.state !== "running") await testAudioContext.resume();
    if (wasCold) await new Promise(resolve => window.setTimeout(resolve, 40));
}

function playFreq(freq, schTime, durMs, oscSet, peakGain = 0.16) {
    if (!testAudioContext || testAudioContext.state !== "running") return;
    const osc = testAudioContext.createOscillator(), gain = testAudioContext.createGain();
    const start = testAudioContext.currentTime + Math.max(0.005, (schTime - performance.now()) / 1000), dur = Math.max(0.025, durMs / 1000);
    osc.type = "sine"; osc.frequency.setValueAtTime(freq, start); gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(peakGain, start + 0.01); gain.gain.setValueAtTime(peakGain, start + Math.max(0.02, dur - 0.02)); gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    osc.connect(gain); gain.connect(testAudioContext.destination);
    osc.onended = () => { oscSet.delete(osc); osc.disconnect(); gain.disconnect(); };
    oscSet.add(osc); osc.start(start); osc.stop(start + dur);
}

async function toggleTestPlayback() {
    if (testPlaybackActive) { stopAudition(activeTestOscillators); testPlaybackActive = false; if (tempoSource === "manual") stopManualScheduler(); else cancelScheduledOutput(); if (activeNotes().length && tempoSource === "manual") startManualScheduler(); updateTransportUI(); log("Test playback stopped."); return; }
    if (activeNotes().length || isRunning) cancelScheduledOutput();
    testPlaybackActive = true; updateTransportUI();
    try { await prepareTestAudio(); } catch (e) { testPlaybackActive = false; updateTransportUI(); setStatus(`Audio unavailable: ${e.message || e}`, false); return; }
    if (!testPlaybackActive) return;
    if (!activeStepState().pattern.some(Boolean)) { isManualNotesMode() ? notesForStep(0, 0).forEach(n => playFreq(440 * Math.pow(2, (n.number - 69) / 12), performance.now(), 120, activeTestOscillators)) : playFreq(261.63, performance.now(), 120, activeTestOscillators); }
    if (tempoSource === "manual" && !isRunning) startManualScheduler();
    updateTransportUI(); log(isManualNotesMode() ? "Test playback manual notes." : "Test playback C4.");
}

function setTempoSource(src) {
    if (src === tempoSource) return;
    isRunning ? stopManualScheduler() : cancelScheduledOutput();
    tempoSource = src; resetExtClock(false); currentStepIndex = -1;
    if (src === "manual" && (activeNotes().length || testPlaybackActive)) startManualScheduler();
    updateTransportUI(); log(`Tempo source: ${src === "midi" ? "MIDI clock" : "manual"}`);
}

function tapTempo() {
    const now = performance.now(); if (tapTimes.length && now - tapTimes[tapTimes.length - 1] > 3500) tapTimes = [];
    tapTimes.push(now); if (tapTimes.length > 5) tapTimes.shift();
    if (tapTimes.length < 2) { el("transportState").textContent = "Tap again to set tempo"; return; }
    const intervals = tapTimes.slice(1).map((t, idx) => t - tapTimes[idx]);
    const bpm = 60000 / (intervals.reduce((s, v) => s + v, 0) / intervals.length);
    if (!isFinite(bpm) || bpm < 20 || bpm > 300) { el("transportState").textContent = "Outside 20–300 BPM"; return; }
    el("tempo").value = bpm.toFixed(1); el("tempo").setCustomValidity("");
    updateFreehandMetronome(true); if (freehandQuantize) restartFreehandTestPlayback(); if (isRunning) restartManualScheduler(); updateTransportUI(); log(`Tap tempo set to ${bpm.toFixed(1)} BPM.`);
}

sequenceGrid.addEventListener("click", event => {
    const b = event.target.closest(".pattern-step"); if (!b) return; const idx = Number(b.dataset.step);
    const state = stepModes.advanced;
    if (!Number.isInteger(idx) || idx < 0 || idx >= state.pattern.length) return;
    state.pattern[idx] = !state.pattern[idx]; renderPattern(state);
});

document.querySelectorAll("[data-adjust-target]").forEach(btn => {
    btn.addEventListener("click", () => adjustNumberInput(btn.dataset.adjustTarget, Number(btn.dataset.adjustDir)));
});
[euclideanStepsInput, euclideanPulsesInput].forEach(input => {
    input.addEventListener("change", () => updateEuclideanPattern());
});

el("stepCount").addEventListener("change", resizePattern);
el("decreaseTempoButton").addEventListener("click", () => adjustNumberInput("tempo", -1));
el("increaseTempoButton").addEventListener("click", () => adjustNumberInput("tempo", 1));
el("decreaseStepCountButton").addEventListener("click", () => adjustNumberInput("stepCount", -1));
el("increaseStepCountButton").addEventListener("click", () => adjustNumberInput("stepCount", 1));
el("tempo").addEventListener("input", () => { const bpm = Number(el("tempo").value); if (isFinite(bpm) && bpm >= 20 && bpm <= 300) el("tempo").setCustomValidity(""); });
modeTabs.forEach((tab, idx) => {
    tab.addEventListener("click", () => activateModeTab(tab));
    tab.addEventListener("keydown", e => {
        let nIdx; if (e.key === "ArrowRight") nIdx = (idx + 1) % modeTabs.length; else if (e.key === "ArrowLeft") nIdx = (idx + modeTabs.length - 1) % modeTabs.length; else if (e.key === "Home") nIdx = 0; else if (e.key === "End") nIdx = modeTabs.length - 1; else return;
        e.preventDefault(); const nTab = modeTabs[nIdx]; activateModeTab(nTab); nTab.focus();
    });
});
el("tempo").addEventListener("change", () => {
    const bpm = Number(el("tempo").value); if (!isFinite(bpm) || bpm < 20 || bpm > 300) { el("tempo").setCustomValidity("Enter tempo 20-300."); el("tempo").reportValidity(); return; }
    el("tempo").setCustomValidity(""); tapTimes = []; updateFreehandMetronome(true); if (freehandQuantize) restartFreehandTestPlayback(); if (isRunning) restartManualScheduler(); updateTransportUI();
});
el("tapTempoButton").addEventListener("click", tapTempo);
testPlaybackButton.addEventListener("click", () => freehandPanel.hidden ? toggleTestPlayback() : toggleFreehandTestPlayback());
el("clearSequenceButton").addEventListener("click", () => { stepModes.advanced.pattern.fill(false); renderPattern(stepModes.advanced); log("Sequence cleared."); });
function bindStepModeControls(modeKey, ids) {
    const state = stepModes[modeKey];
    const buttons = Array.from(document.querySelectorAll(`#${ids.stepLengthControl} button`));
    buttons.forEach(b => b.addEventListener("click", () => {
        state.baseStepDuration = Number(b.dataset.stepBeats);
        buttons.forEach(o => { const s = o === b; o.classList.toggle("selected", s); o.setAttribute("aria-pressed", String(s)); });
        triggerTransportReset();
    }));
    el(ids.triplets).addEventListener("click", e => {
        state.tripletsEnabled = !state.tripletsEnabled;
        e.currentTarget.setAttribute("aria-pressed", String(state.tripletsEnabled));
        triggerTransportReset();
    });
    if (ids.groupSteps) {
        el(ids.groupSteps).addEventListener("click", e => {
            state.groupingEnabled = !state.groupingEnabled;
            e.currentTarget.setAttribute("aria-pressed", String(state.groupingEnabled));
            renderPattern(state);
        });
    }
    bindKeySyncToggle(ids.resetOnNewNote, () => state.resetOnNewNote, v => state.resetOnNewNote = v);
}
bindStepModeControls("advanced", { stepLengthControl: "stepLengthControl", triplets: "triplets", groupSteps: "groupSteps", resetOnNewNote: "resetOnNewNote" });
bindStepModeControls("euclidean", { stepLengthControl: "euclideanStepLengthControl", triplets: "euclideanTriplets", resetOnNewNote: "euclideanResetOnNewNote" });
bindKeySyncToggle("freehandResetOnNewNote", () => freehandResetOnNewNote, v => freehandResetOnNewNote = v);
function applyPlayMode(mode) {
    playModeSelect.value = mode; freehandPlayModeSelect.value = mode;
    isRunning ? restartManualScheduler() : restartExternalPattern();
}
playModeSelect.addEventListener("change", () => applyPlayMode(playModeSelect.value));
freehandPlayModeSelect.addEventListener("change", () => applyPlayMode(freehandPlayModeSelect.value));
function bindSegmentedSelector(buttons, attr, onSelect) {
    buttons.forEach(b => b.addEventListener("click", () => {
        buttons.forEach(o => { const s = o === b; o.classList.toggle("selected", s); o.setAttribute("aria-pressed", String(s)); });
        onSelect(Number(b.dataset[attr]));
    }));
}
bindSegmentedSelector(humanizeButtons, "humanizeMs", v => humanizeMs = v);
bindSegmentedSelector(ghostButtons, "ghostProb", v => ghostProbability = v);
bindSegmentedSelector(freehandQuantizeButtons, "quantize", v => { freehandQuantize = v; restartFreehandTestPlayback(); });
["recalcModifiersButton", "recalcGhostButton"].forEach(id => el(id).addEventListener("click", recalculateModifiers));
metronomeButtons.forEach(b => {
    b.addEventListener("click", () => {
        const opt = b.dataset.metronomeOption;
        metronomeOptions[opt] = !metronomeOptions[opt];
        nextMetronomeTime = (testPlaybackActive && metronomeOptions.play && tempoSource === "manual" && isRunning) ? performance.now() + 60000 / Number(el("tempo").value) : 0;
        metronomeBeat = 1; updateTransportUI(); updateFreehandMetronome(true);
    });
});
freehandRecordButton.addEventListener("click", toggleFreehandRecording);
freehandTapButton.addEventListener("pointerdown", e => {
    if (!freehandRecordingActive) return;
    e.preventDefault();
    recordFreehandEvent("Tap");
});
freehandClearSequenceButton.addEventListener("click", clearFreehandSequence);
freehandRemoveStepButton.addEventListener("click", removeLastFreehandStep);
freehandDuplicateStepButton.addEventListener("click", duplicateLastFreehandStep);

const updateDraggedMarker = clientX => {
    if (!freehandMarkerDrag) return;
    const rect = freehandTimelineMarkers.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const time = ratio * freehandRecordingDuration;
    freehandMarkerDrag.eventObj.time = time;
    freehandMarkerDrag.marker.style.left = `${ratio * 100}%`;
    freehandMarkerDrag.marker.title = formatFreehandTime(time);
    freehandMarkerDrag.marker.setAttribute("aria-valuenow", String(Math.round(time)));
    freehandRecordStatus.textContent = `Adjusting event · ${formatFreehandTime(time)} / ${formatFreehandTime(freehandRecordingDuration)}`;
};

const commitFreehandMarkerEdit = (focusEventObj = null) => {
    freehandEvents.sort((a, b) => a.time - b.time);
    updateFreehandRecorderUI();
    if (focusEventObj) {
        const nextIdx = freehandEvents.indexOf(focusEventObj);
        const nextMarker = nextIdx >= 0 ? freehandTimelineMarkers.children[nextIdx] : null;
        if (nextMarker) nextMarker.focus();
    }
    if (freehandTestPlaybackActive) restartFreehandTestPlayback();
};

freehandTimelineMarkers.addEventListener("pointerdown", e => {
    if (!canEditFreehandMarkers()) return;
    const marker = e.target.closest(".freehand-timeline-marker");
    if (!marker) return;
    const eventObj = freehandEvents[Number(marker.dataset.index)];
    if (!eventObj) return;
    e.preventDefault();
    freehandMarkerDrag = { marker, eventObj, pointerId: e.pointerId };
    marker.classList.add("is-dragging");
    marker.setPointerCapture(e.pointerId);
    updateDraggedMarker(e.clientX);
});

freehandTimelineMarkers.addEventListener("pointermove", e => {
    if (!freehandMarkerDrag || e.pointerId !== freehandMarkerDrag.pointerId) return;
    updateDraggedMarker(e.clientX);
});

const finishMarkerDrag = e => {
    if (!freehandMarkerDrag || e.pointerId !== freehandMarkerDrag.pointerId) return;
    const { marker } = freehandMarkerDrag;
    marker.classList.remove("is-dragging");
    if (marker.hasPointerCapture(e.pointerId)) marker.releasePointerCapture(e.pointerId);
    freehandMarkerDrag = null;
    commitFreehandMarkerEdit();
};

freehandTimelineMarkers.addEventListener("pointerup", finishMarkerDrag);
freehandTimelineMarkers.addEventListener("pointercancel", finishMarkerDrag);

freehandTimelineMarkers.addEventListener("keydown", e => {
    if (!canEditFreehandMarkers() || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
    const marker = e.target.closest(".freehand-timeline-marker");
    if (!marker) return;
    const eventObj = freehandEvents[Number(marker.dataset.index)];
    if (!eventObj) return;
    e.preventDefault();
    const delta = (e.key === "ArrowRight" ? 1 : -1) * (e.shiftKey ? 50 : 10);
    eventObj.time = Math.max(0, Math.min(freehandRecordingDuration, eventObj.time + delta));
    commitFreehandMarkerEdit(eventObj);
});
document.addEventListener("keydown", e => {
    if (e.repeat || (e.target instanceof Element && e.target.closest("input, select, textarea, [contenteditable='true']"))) return;
    if (e.code === "KeyR" && (freehandRecordingActive || !freehandPanel.hidden)) { e.preventDefault(); toggleFreehandRecording(); return; }
    if (e.code === "Space" && freehandRecordingActive) { e.preventDefault(); recordFreehandEvent("Spacebar"); }
});
sourceButtons.forEach(b => b.addEventListener("click", () => setTempoSource(b.dataset.source)));
el("manualNotes").addEventListener("input", () => updateManualNotes());

midiInSelect.addEventListener("change", event => {
    const prevInput = activeInput;
    if (heldNotes.size) { heldNotes.clear(); refreshRandomNoteQueue(); !isManualNotesMode() && !testPlaybackActive ? (tempoSource === "manual" ? stopManualScheduler() : cancelScheduledOutput()) : null; updateTransportUI(); log("Held notes released."); }
    if (tempoSource === "midi") { externalClockRunning = externalClockStarted = false; externalClockTicks = externalStepCount = 0; lastClockTimestamp = null; clockIntervals = []; }
    if (activeInput) activeInput.onmidimessage = null;
    activeInput = midiAccess.inputs.get(event.target.value) || null;
    if (activeInput) { activeInput.onmidimessage = handleMIDIMessage; log(`Input: ${activeInput.name}`); }
    handleNotesSourceChange(prevInput);
    if (activeInput) {
        const match = Array.from(midiAccess.outputs.values()).find(o => o.id === activeInput.id || (o.name === activeInput.name && o.manufacturer === activeInput.manufacturer)) || Array.from(midiAccess.outputs.values()).find(o => o.name === activeInput.name);
        if (match) { if (activeOutput !== match) isRunning ? stopManualScheduler() : cancelScheduledOutput(); activeOutput = match; midiOutSelect.value = match.id; if ((activeNotes().length || testPlaybackActive) && tempoSource === "manual" && !isRunning) startManualScheduler(); log(`Output auto-selected: ${match.name}`); }
    }
    updateTransportUI();
});

midiOutSelect.addEventListener("change", event => {
    isRunning ? stopManualScheduler() : cancelScheduledOutput();
    activeOutput = midiAccess.outputs.get(event.target.value) || null;
    if (activeOutput && (activeNotes().length || testPlaybackActive) && tempoSource === "manual" && !isRunning) startManualScheduler();
    if (activeOutput) log(`Output: ${activeOutput.name}`);
    updateTransportUI();
});

updateEuclideanPattern(false);
updateManualNotes(false);
if (navigator.requestMIDIAccess) {
    navigator.requestMIDIAccess({ sysex: false }).then(access => { midiAccess = access; updateDevices(); midiAccess.onstatechange = updateDevices; })
    .catch(e => setStatus(`MIDI error: ${e.message || e}`, false));
} else setStatus("Web MIDI API unsupported.", false);

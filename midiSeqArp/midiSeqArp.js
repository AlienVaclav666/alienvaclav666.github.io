        const noteNames = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
        const el = id => document.getElementById(id);
        const statusDiv = el("status");
        const statusMessage = el("statusMessage");
        const midiInSelect = el("midiIn");
        const midiOutSelect = el("midiOut");
        const sequenceGrid = el("sequenceGrid");
        const logBox = el("log");
        const durationButtons = Array.from(document.querySelectorAll("#stepLengthControl button"));
        const sourceButtons = Array.from(document.querySelectorAll("#tempoSourceControl button"));
        const metronomeButtons = Array.from(document.querySelectorAll("#metronomeControl button"));
        const modeTabs = Array.from(document.querySelectorAll(".mode-tabs [role='tab']"));
        const freehandPanel = el("freehand-panel");
        const playModeSelect = el("playMode");
        const testPlaybackButton = el("testPlaybackButton");
        const freehandRecordButton = el("freehandRecordButton");
        const freehandClearSequenceButton = el("freehandClearSequenceButton");
        const freehandRecordStatus = el("freehandRecordStatus");
        const freehandTimeline = el("freehandTimeline");
        const freehandTimelineMarkers = el("freehandTimelineMarkers");
        const freehandTimelineDuration = el("freehandTimelineDuration");

        function activateModeTab(selectedTab) {
            const wasFreehandActive = !freehandPanel.hidden;
            const willBeFreehandActive =
                selectedTab.getAttribute("aria-controls") === "freehand-panel";
            if (wasFreehandActive !== willBeFreehandActive) {
                if (wasFreehandActive && freehandTestPlaybackActive) stopFreehandTestPlayback();
                if (!wasFreehandActive && testPlaybackActive) toggleTestPlayback();
            }
            modeTabs.forEach(tab => {
                const selected = tab === selectedTab;
                tab.setAttribute("aria-selected", String(selected));
                tab.tabIndex = selected ? 0 : -1;
                el(tab.getAttribute("aria-controls")).hidden = !selected;
            });
            updateTransportUI();
        }

        let midiAccess = null;
        let activeInput = null;
        let activeOutput = null;
        let pattern = Array(16).fill(false);
        let groupingEnabled = true;
        let baseStepDuration = 0.25;
        let tripletsEnabled = false;
        let resetOnNewNote = true;
        let freehandResetOnNewNote = true;
        let manualNotes = [];
        let tempoSource = "manual";
        let isRunning = false;
        let transportStartTime = 0;
        let nextStep = 0;
        let schedulerTimer = null;
        let currentStepIndex = -1;
        let recordingActive = false;
        let freehandRecordingActive = false;
        let freehandRecordingPending = false;
        let freehandRecordingStartedAt = 0;
        let freehandRecordingDuration = 0;
        let freehandEvents = [];
        let freehandTestPlaybackActive = false;
        let freehandTestPlaybackPending = false;
        let freehandTestPlaybackTimer = null;
        let freehandTestOscillators = new Set();
        let freehandMetronomeTimer = null;
        let nextFreehandMetronomeTime = 0;
        let freehandMetronomeBeat = 1;
        let recordCountInActive = false;
        let recordCountInBeat = 0;
        let recordCountInStartTime = 0;
        let recordCountInToken = 0;
        let recordCountInTimers = [];
        let heldNotes = new Map();
        let randomNoteQueue = [];
        let testPlaybackActive = false;
        let testPlaybackOnce = false;
        let metronomeMode = "count-rec";
        let nextMetronomeTime = 0;
        let metronomeBeat = 1;
        let testAudioContext = null;
        let activeTestOscillators = new Set();
        let activeOutputNotes = new Map();
        let noteToken = 0;
        let tapTimes = [];
        let externalClockRunning = false;
        let externalClockStarted = false;
        let externalClockTicks = 0;
        let externalMetronomeTicks = 0;
        let externalStepCount = 0;
        let lastClockTimestamp = null;
        let clockIntervals = [];

        function formatFreehandTime(milliseconds) {
            return `${(milliseconds / 1000).toFixed(2)} s`;
        }

        function renderFreehandTimeline() {
            const firstEventTime = freehandEvents[0] ? freehandEvents[0].time : 0;
            const lastEventTime = freehandEvents.length
                ? freehandEvents[freehandEvents.length - 1].time
                : firstEventTime;
            const duration = freehandRecordingActive
                ? Math.max(0, lastEventTime - firstEventTime)
                : freehandRecordingDuration;
            const scaleDuration = Math.max(duration, 1);
            const eventTimes = [];
            const eventWord = freehandEvents.length === 1 ? "event" : "events";
            freehandTimelineMarkers.replaceChildren();

            freehandEvents.forEach(({ time, source }) => {
                const marker = document.createElement("span");
                const timelineTime = time - (freehandRecordingActive ? firstEventTime : 0);
                const position = timelineTime / scaleDuration * 100;
                marker.className = "freehand-timeline-marker";
                marker.style.left = `${position}%`;
                marker.title = `${source} · ${formatFreehandTime(timelineTime)}`;
                freehandTimelineMarkers.appendChild(marker);
                eventTimes.push(formatFreehandTime(timelineTime));
            });

            freehandTimelineDuration.textContent = formatFreehandTime(duration);
            freehandTimeline.setAttribute(
                "aria-label",
                freehandEvents.length
                    ? `${freehandEvents.length} ${eventWord} at ${eventTimes.join(", ")} on a ${formatFreehandTime(duration)} timeline`
                    : `No freehand events recorded on a ${formatFreehandTime(duration)} timeline`
            );
        }

        function updateTestPlaybackButton() {
            const freehandActive = !freehandPanel.hidden;
            const playbackActive = freehandActive ? freehandTestPlaybackActive : testPlaybackActive;
            testPlaybackButton.textContent = freehandActive
                ? playbackActive ? "Stop test" : "Test sequence"
                : "Play";
            testPlaybackButton.setAttribute("aria-pressed", String(playbackActive));
            testPlaybackButton.disabled = freehandActive
                ? freehandTestPlaybackPending ||
                    (!playbackActive && (!freehandEvents.length || freehandRecordingActive || freehandRecordingPending))
                : recordingActive || recordCountInActive;
        }

        function updateFreehandRecorderUI() {
            const eventCount = freehandEvents.length;
            freehandRecordButton.textContent = freehandRecordingActive ? "Stop (R)" : "Record (R)";
            freehandRecordButton.setAttribute("aria-pressed", String(freehandRecordingActive));
            freehandRecordButton.classList.toggle("recording", freehandRecordingActive);
            freehandRecordButton.disabled = freehandRecordingPending || freehandTestPlaybackPending;
            freehandClearSequenceButton.disabled =
                (!eventCount && !freehandRecordingActive) || freehandTestPlaybackPending;
            updateTestPlaybackButton();

            if (freehandRecordingPending || freehandTestPlaybackPending) {
                freehandRecordStatus.textContent = "Preparing audio...";
            } else if (freehandTestPlaybackActive) {
                freehandRecordStatus.textContent = "Testing the recorded sequence.";
            } else if (freehandRecordingActive) {
                freehandRecordStatus.textContent =
                    `Recording armed · ${eventCount} event${eventCount === 1 ? "" : "s"}. Press R to stop.`;
            } else if (eventCount) {
                freehandRecordStatus.textContent =
                    `Recorded ${eventCount} event${eventCount === 1 ? "" : "s"} over ${formatFreehandTime(freehandRecordingDuration)}. Press R to record again.`;
            } else {
                freehandRecordStatus.textContent =
                    "Press R or Record to arm, then use Space or a MIDI note to add events.";
            }
            renderFreehandTimeline();
            updateTransportStatus();
        }

        function bindKeySyncToggle(buttonId, getEnabled, setEnabled) {
            const button = el(buttonId);
            button.addEventListener("click", () => {
                const enabled = !getEnabled();
                setEnabled(enabled);
                button.setAttribute("aria-pressed", String(enabled));
            });
        }

        async function toggleFreehandRecording() {
            if (freehandTestPlaybackPending) return;
            if (freehandRecordingActive) {
                freehandRecordingActive = false;
                if (freehandEvents.length) {
                    const firstEventTime = freehandEvents[0].time;
                    const lastEventTime = freehandEvents[freehandEvents.length - 1].time;
                    freehandRecordingDuration = Math.max(0, lastEventTime - firstEventTime);
                    freehandEvents = freehandEvents.map(event => ({
                        ...event,
                        time: event.time - firstEventTime
                    }));
                } else {
                    freehandRecordingDuration = 0;
                }
                updateFreehandRecorderUI();
                updateFreehandMetronome(true);
                return;
            }

            if (freehandRecordingPending) return;
            if (freehandTestPlaybackActive) stopFreehandTestPlayback();
            freehandRecordingPending = metronomeMode !== "count-in";
            updateFreehandRecorderUI();
            if (freehandRecordingPending) {
                try {
                    await prepareTestAudio();
                } catch (error) {
                    freehandRecordingPending = false;
                    updateFreehandRecorderUI();
                    setStatus(`Freehand metronome unavailable: ${error.message || error}`, false);
                    return;
                }
            }

            freehandRecordingPending = false;
            freehandEvents = [];
            freehandRecordingDuration = 0;
            freehandRecordingStartedAt = performance.now();
            freehandRecordingActive = true;
            updateFreehandRecorderUI();
            updateFreehandMetronome(true);
        }

        function recordFreehandEvent(source) {
            if (!freehandRecordingActive) return;
            freehandEvents.push({
                time: Math.max(0, performance.now() - freehandRecordingStartedAt),
                source
            });
            updateFreehandRecorderUI();
        }

        function clearFreehandSequence() {
            if (freehandTestPlaybackPending) return;
            if (freehandTestPlaybackActive) stopFreehandTestPlayback();
            freehandRecordingActive = false;
            freehandRecordingDuration = 0;
            freehandEvents = [];
            updateFreehandRecorderUI();
            updateFreehandMetronome(true);
            freehandRecordStatus.textContent = "Sequence cleared. Press R or Record to arm a new recording.";
        }

        function stopFreehandTestPlayback() {
            if (!freehandTestPlaybackActive) return;
            freehandTestPlaybackActive = false;
            if (freehandTestPlaybackTimer !== null) {
                window.clearTimeout(freehandTestPlaybackTimer);
                freehandTestPlaybackTimer = null;
            }
            stopFreehandAudition();
            updateFreehandRecorderUI();
            updateFreehandMetronome(true);
        }

        async function toggleFreehandTestPlayback() {
            if (freehandTestPlaybackActive) {
                stopFreehandTestPlayback();
                return;
            }
            if (freehandTestPlaybackPending || freehandRecordingActive || !freehandEvents.length) return;

            freehandTestPlaybackPending = true;
            updateFreehandRecorderUI();
            try {
                await prepareTestAudio();
            } catch (error) {
                freehandTestPlaybackPending = false;
                updateFreehandRecorderUI();
                setStatus(`Freehand test audio unavailable: ${error.message || error}`, false);
                return;
            }

            freehandTestPlaybackPending = false;
            freehandTestPlaybackActive = true;
            scheduleFreehandTestPlayback();
            updateFreehandRecorderUI();
            updateFreehandMetronome(true);
        }

        function scheduleFreehandTestPlayback() {
            const notes = activeNotes();
            const randomQueue = notes.slice().sort((first, second) =>
                first.number - second.number || first.channel - second.channel
            );
            for (let index = randomQueue.length - 1; index > 0; index--) {
                const swapIndex = Math.floor(Math.random() * (index + 1));
                [randomQueue[index], randomQueue[swapIndex]] =
                    [randomQueue[swapIndex], randomQueue[index]];
            }
            const playbackStart = performance.now() + 40;
            const events = freehandEvents.slice();
            events.forEach((event, index) => {
                const nextEventTime = events[index + 1]
                    ? events[index + 1].time
                    : event.time + Math.max(100, Math.min(stepDurationMs(), 500));
                const duration = Math.max(40, nextEventTime - event.time);
                const scheduledTime = playbackStart + event.time;
                if (isManualNotesMode()) {
                    notesForFreehandEvent(index, notes, randomQueue).forEach(note =>
                        playBrowserNote(note, scheduledTime, duration * 0.85, freehandTestOscillators)
                    );
                } else {
                    playBrowserTestTone(scheduledTime, duration * 0.85, freehandTestOscillators);
                }
            });
            const playbackDuration = events[events.length - 1].time +
                Math.max(100, Math.min(stepDurationMs(), 500));
            freehandTestPlaybackTimer = window.setTimeout(
                stopFreehandTestPlayback,
                playbackDuration + 80
            );
        }

        function restartFreehandTestPlayback() {
            if (!freehandTestPlaybackActive) return;
            if (freehandTestPlaybackTimer !== null) {
                window.clearTimeout(freehandTestPlaybackTimer);
                freehandTestPlaybackTimer = null;
            }
            stopFreehandAudition();
            scheduleFreehandTestPlayback();
            updateFreehandMetronome(true);
        }

        function noteName(note) {
            return `${noteNames[note % 12]}${Math.floor(note / 12) - 1}`;
        }

        function validInteger(value, minimum, maximum) {
            const number = Number(value);
            return Number.isInteger(number) && number >= minimum && number <= maximum;
        }

        function noteIdentity(note) {
            return `${note.channel}:${note.number}`;
        }

        function activeNotes() {
            return isManualNotesMode() ? manualNotes : Array.from(heldNotes.values());
        }

        function isManualNotesMode() {
            return !activeInput;
        }

        function parseManualNotes(value) {
            const tokens = value.trim().split(/[\s,]+/).filter(Boolean);
            if (tokens.length > 8) return { notes: [], error: "Enter no more than 8 notes." };

            const notes = [];
            for (const token of tokens) {
                const match = /^([A-G])(#?)(-?\d+)$/i.exec(token);
                if (!match) {
                    return { notes: [], error: `Invalid note "${token}". Use notation such as C4 or G#5.` };
                }
                const pitchClass = noteNames.indexOf(`${match[1].toUpperCase()}${match[2]}`);
                const octave = Number(match[3]);
                const number = (octave + 1) * 12 + pitchClass;
                if (number < 0 || number > 127) {
                    return { notes: [], error: `Note "${token}" is outside the MIDI note range.` };
                }
                notes.push({ number, velocity: 100, channel: 0 });
            }
            return { notes, error: "" };
        }

        function refreshRandomNoteQueue() {
            randomNoteQueue = activeNotes();
            for (let index = randomNoteQueue.length - 1; index > 0; index--) {
                const swapIndex = Math.floor(Math.random() * (index + 1));
                [randomNoteQueue[index], randomNoteQueue[swapIndex]] =
                    [randomNoteQueue[swapIndex], randomNoteQueue[index]];
            }
        }

        function notesForPlayMode(mode, notes, orderIndex, sequencePass, randomQueue = notes) {
            if (!notes.length) return [];
            if (mode === "chord") return notes;

            const ascendingNotes = notes.slice().sort((first, second) =>
                first.number - second.number || first.channel - second.channel
            );
            if (mode === "ascend" || mode === "descend") {
                const noteIndex = orderIndex % ascendingNotes.length;
                return [ascendingNotes[mode === "ascend"
                    ? noteIndex
                    : ascendingNotes.length - 1 - noteIndex]];
            }

            const queue = randomQueue.length ? randomQueue : notes;
            if (mode === "random-mono1") return [queue[sequencePass % queue.length]];
            if (mode === "random-mono3") {
                return [notes[Math.floor(Math.random() * notes.length)]];
            }
            return notes;
        }

        function notesForStep(stepIndex, sequenceStep) {
            const notes = activeNotes();
            const orderIndex = pattern.slice(0, stepIndex).filter(Boolean).length;
            const sequencePass = Math.floor(sequenceStep / pattern.length);
            return notesForPlayMode(
                playModeSelect.value,
                notes,
                orderIndex,
                sequencePass,
                randomNoteQueue
            );
        }

        function notesForFreehandEvent(eventIndex, notes, randomQueue) {
            return notesForPlayMode(
                playModeSelect.value,
                notes,
                eventIndex,
                Math.floor(eventIndex / 16),
                randomQueue
            );
        }

        function stepDurationMs() {
            const bpm = Number(el("tempo").value);
            const beatsPerStep = baseStepDuration * (tripletsEnabled ? 2 / 3 : 1);
            return (60000 / bpm) * beatsPerStep;
        }

        function midiClocksPerStep() {
            return Math.round(24 * baseStepDuration * (tripletsEnabled ? 2 / 3 : 1));
        }

        function renderPattern() {
            const groupSize = tripletsEnabled ? 3 : 4;
            const groupCount = Math.ceil(pattern.length / groupSize);
            const layoutKey = `${groupingEnabled}:${groupSize}:${pattern.length}`;
            if (sequenceGrid.dataset.layoutKey !== layoutKey) {
                const stepButton = index => `<button class="pattern-step" type="button" data-step="${index}">
                    ${String(index + 1).padStart(2, "0")}
                </button>`;
                const groups = [];
                if (groupingEnabled) {
                    for (let groupIndex = 0; groupIndex < groupCount; groupIndex++) {
                        const firstStep = groupIndex * groupSize;
                        const lastStep = Math.min(firstStep + groupSize, pattern.length);
                        const steps = Array.from({ length: lastStep - firstStep }, (_, offset) =>
                            stepButton(firstStep + offset)
                        ).join("");
                        groups.push(`<div class="step-group size-${groupSize}" role="group" aria-label="Steps ${firstStep + 1} to ${lastStep}">${steps}</div>`);
                    }
                    if (groupCount % 2 !== 0) {
                        groups.push(`<div class="step-group size-${groupSize} filler" aria-hidden="true"></div>`);
                    }
                } else {
                    groups.push(pattern.map((_, index) => stepButton(index)).join(""));
                }
                sequenceGrid.innerHTML = groups.join("");
                sequenceGrid.classList.toggle("ungrouped", !groupingEnabled);
                sequenceGrid.dataset.layoutKey = layoutKey;
            }

            pattern.forEach((isActive, index) => {
                const button = sequenceGrid.querySelector(`[data-step="${index}"]`);
                button.classList.toggle("active", isActive);
                button.classList.toggle("current", index === currentStepIndex && (isRunning || externalClockRunning));
                button.setAttribute("aria-pressed", String(isActive));
                button.setAttribute("aria-label", `Step ${index + 1}, ${isActive ? "active" : "rest"}`);
            });
        }

        function log(message) {
            const entry = document.createElement("div");
            entry.className = "log-entry";
            entry.textContent = `[${new Date().toLocaleTimeString()}] ${message}`;
            logBox.prepend(entry);
            while (logBox.childElementCount > 100) {
                logBox.lastElementChild.remove();
            }
        }

        function setStatus(message, connected) {
            statusMessage.textContent = message;
            statusDiv.classList.toggle("connected", Boolean(connected));
        }

        function updateNotesSourceUI() {
            const selectedInput = activeInput;
            const manualMode = isManualNotesMode();
            if (selectedInput) {
                el("selectedMidiDevice").textContent = `Listening to: ${selectedInput.name || "MIDI input"}`;
            }
            el("midiNotesDisplay").value = Array.from(heldNotes.values())
                .map(note => noteName(note.number)).join(", ");
            el("midiNotesPanel").hidden = manualMode;
            el("manualNotesPanel").hidden = !manualMode;
            el("manualNotesFeedback").hidden = !manualMode || !el("manualNotesFeedback").textContent;
        }

        function handleNotesSourceChange(previousInput) {
            if (Boolean(previousInput) === Boolean(activeInput)) return;
            if (recordCountInActive) cancelRecordingCountIn();
            if (recordingActive) finishRecording();
            if (testPlaybackOnce) finishTestPlayback(false);
            if (isRunning) stopManualScheduler();
            else cancelScheduledOutput();
            if (testPlaybackActive) {
                stopTestAudition();
                testPlaybackActive = false;
                testPlaybackOnce = false;
            }
            refreshRandomNoteQueue();
            if (activeNotes().length && tempoSource === "manual") {
                startManualScheduler();
            } else if (activeNotes().length && tempoSource === "midi" && externalClockRunning) {
                restartExternalPattern();
            }
            log(`Notes source: ${isManualNotesMode() ? "manual" : "MIDI input"}`);
        }

        function updateManualNotes(startPlayback = true) {
            const result = parseManualNotes(el("manualNotes").value);
            const feedback = el("manualNotesFeedback");
            manualNotes = result.notes;
            feedback.textContent = result.error;
            feedback.classList.toggle("error", Boolean(result.error));
            feedback.hidden = !result.error;
            el("manualNotes").setAttribute("aria-invalid", String(Boolean(result.error)));
            refreshRandomNoteQueue();

            if (startPlayback && isManualNotesMode()) {
                if (isRunning) {
                    if (manualNotes.length && tempoSource === "manual") restartManualScheduler();
                    else stopManualScheduler();
                } else if (manualNotes.length && tempoSource === "manual") {
                    startManualScheduler();
                } else if (!manualNotes.length) {
                    cancelScheduledOutput();
                    if (tempoSource === "midi" && externalClockRunning) restartExternalPattern();
                } else if (tempoSource === "midi" && externalClockRunning) {
                    restartExternalPattern();
                }
            }
            updateTransportUI();
        }

        function updateTransportUI() {
            updateTestPlaybackButton();
            el("recordButton").textContent = recordCountInActive ? "Count-in..." : recordingActive ? "Recording..." : "Record";
            el("recordButton").setAttribute("aria-pressed", String(recordingActive || recordCountInActive));
            el("recordButton").classList.toggle("recording", recordingActive || recordCountInActive);
            const midiTempo = tempoSource === "midi";
            el("tempo").disabled = midiTempo || recordingActive || recordCountInActive;
            el("decreaseTempoButton").disabled = el("tempo").disabled;
            el("increaseTempoButton").disabled = el("tempo").disabled;
            el("tapTempoButton").disabled = midiTempo || recordingActive || recordCountInActive;
            sourceButtons.forEach(button => {
                const selected = button.dataset.source === tempoSource;
                button.classList.toggle("selected", selected);
                button.setAttribute("aria-pressed", String(selected));
            });
            metronomeButtons.forEach(button => {
                const selected = button.dataset.metronomeMode === metronomeMode;
                button.classList.toggle("selected", selected);
                button.setAttribute("aria-pressed", String(selected));
            });
            updateTransportStatus();
            updateNotesSourceUI();
            renderPattern();
        }

        function updateTransportStatus() {
            const transportState = el("transportState");
            if (!freehandPanel.hidden) {
                transportState.textContent = freehandTestPlaybackPending
                    ? "Preparing freehand test audio..."
                    : freehandTestPlaybackActive
                        ? "Testing the freehand sequence."
                        : freehandRecordingPending
                            ? "Preparing freehand recording audio..."
                            : freehandRecordingActive
                                ? `Recording freehand sequence · ${freehandEvents.length} event${freehandEvents.length === 1 ? "" : "s"}`
                                : freehandEvents.length
                                    ? `Freehand sequence ready · ${freehandEvents.length} event${freehandEvents.length === 1 ? "" : "s"}`
                                    : "Record a freehand sequence to test it.";
                return;
            }

            const currentNotes = activeNotes();
            const hasHeldNotes = currentNotes.length > 0;
            const heldNoteSummary = testPlaybackActive
                ? isManualNotesMode()
                    ? activeNotes().map(note => noteName(note.number)).join(", ") || "no manual notes"
                    : "C4 test sound"
                : currentNotes.length === 1
                    ? noteName(currentNotes[0].number)
                    : `${currentNotes.length} notes`;

            if (recordCountInActive) {
                transportState.textContent = `Count-in · beat ${Math.max(1, recordCountInBeat)} of 4`;
            } else if (recordingActive) {
                transportState.textContent = tempoSource === "midi" && !externalClockRunning
                    ? "Recording · waiting for MIDI clock"
                    : tempoSource === "midi" && currentStepIndex < 0
                        ? "Recording · waiting for next step"
                        : `Recording · step ${currentStepIndex + 1} of ${pattern.length}`;
            } else if (tempoSource === "midi") {
                transportState.textContent = externalClockRunning
                    ? `MIDI clock · ${hasHeldNotes || testPlaybackActive ? heldNoteSummary : "waiting for note"}`
                    : `Waiting for MIDI clock${hasHeldNotes || testPlaybackActive ? ` · ${heldNoteSummary} held` : ""}`;
            } else {
                transportState.textContent = hasHeldNotes || testPlaybackActive
                    ? isRunning
                        ? `Running · step ${currentStepIndex + 1} · ${heldNoteSummary}`
                        : testPlaybackActive ? "Test sound ready"
                            : isManualNotesMode()
                            ? ""
                                : activeOutput ? "Key held · waiting for arpeggiator" : "Key held · select MIDI output"
                    : isManualNotesMode() ? "Waiting for manual notes" : "Waiting for a held note";
            }
        }

        function resizePattern() {
            if (!validInteger(el("stepCount").value, 1, 64)) {
                el("stepCount").setCustomValidity("Enter a number of steps from 1 to 64.");
                return;
            }
            el("stepCount").setCustomValidity("");
            const count = Number(el("stepCount").value);
            if (testPlaybackOnce) finishTestPlayback(false);
            pattern = pattern.slice(0, count);
            while (pattern.length < count) pattern.push(false);
            if (currentStepIndex >= count) currentStepIndex = count - 1;
            externalStepCount %= count;
            if (recordCountInActive) cancelRecordingCountIn();
            if (recordingActive) finishRecording();
            renderPattern();
            if (isRunning) restartManualScheduler();
        }

        function adjustNumberInput(inputId, direction) {
            const input = el(inputId);
            if (input.disabled) return;
            const previousValue = input.value;
            if (direction > 0) input.stepUp();
            else input.stepDown();
            if (input.value === previousValue) return;
            input.dispatchEvent(new Event("input", { bubbles: true }));
            input.dispatchEvent(new Event("change", { bubbles: true }));
        }

        function shiftPattern(direction) {
            if (direction > 0) pattern.unshift(pattern.pop());
            else pattern.push(pattern.shift());
            renderPattern();
        }

        function beginRecordingFromInput() {
            if (recordCountInActive) {
                if (!recordCountInStartTime || performance.now() < recordCountInStartTime) return false;
                startRecordingPass(recordCountInToken, recordCountInStartTime);
            }
            return recordingActive;
        }

        function recordCurrentStep() {
            if (!recordingActive) return;
            let stepIndex = currentStepIndex;
            if (tempoSource === "manual" && isRunning) {
                const elapsedMs = performance.now() - transportStartTime;
                if (elapsedMs >= 0) {
                    stepIndex = Math.floor(elapsedMs / stepDurationMs());
                    if (stepIndex >= pattern.length) {
                        finishRecording(true);
                        return;
                    }
                }
            }
            if (stepIndex < 0 || stepIndex >= pattern.length) return;

            if (stepIndex !== currentStepIndex) {
                const previousButton = sequenceGrid.querySelector(`[data-step="${currentStepIndex}"]`);
                if (previousButton) previousButton.classList.remove("current");
                currentStepIndex = stepIndex;
            }
            pattern[stepIndex] = true;
            const button = sequenceGrid.querySelector(`[data-step="${stepIndex}"]`);
            button.classList.add("active");
            button.classList.toggle("current", isRunning || externalClockRunning);
            button.setAttribute("aria-pressed", "true");
            button.setAttribute("aria-label", `Step ${stepIndex + 1}, active`);

            const duration = Math.min(120, stepDurationMs() * 0.85);
            const scheduledTime = performance.now();
            if (isManualNotesMode()) {
                notesForStep(stepIndex, stepIndex).forEach(note =>
                    playBrowserNote(note, scheduledTime, duration)
                );
            } else {
                playBrowserTestTone(scheduledTime, duration);
            }
        }

        function handleMIDIMessage(event) {
            const [status, noteNumber, velocity] = event.data;
            if (status === 0xf8 || status === 0xfa || status === 0xfb || status === 0xfc) {
                handleMidiClockMessage(status, event.timeStamp);
                return;
            }

            const command = status & 0xf0;
            const channel = status & 0x0f;

            if (command === 0x90 && velocity > 0) {
                recordFreehandEvent(`MIDI ${noteName(noteNumber)}`);
                if (recordCountInActive) beginRecordingFromInput();
                const note = { number: noteNumber, velocity, channel };
                const identity = noteIdentity(note);
                const isNewNote = !heldNotes.has(identity);
                const hadHeldNotes = activeNotes().length > 0;
                const wasTestPlayback = !isManualNotesMode() && testPlaybackActive;
                const wasFreehandTestPlayback = freehandTestPlaybackActive;
                if (wasTestPlayback) {
                    stopTestAudition();
                    testPlaybackActive = false;
                    testPlaybackOnce = false;
                    if (isRunning) stopManualScheduler();
                    else cancelScheduledOutput();
                }
                heldNotes.set(identity, note);
                if (isNewNote) refreshRandomNoteQueue();
                else randomNoteQueue = randomNoteQueue.map(queuedNote =>
                    noteIdentity(queuedNote) === identity ? note : queuedNote
                );
                if (isNewNote && freehandResetOnNewNote && wasFreehandTestPlayback) {
                    restartFreehandTestPlayback();
                }

                const shouldResetSequence = wasTestPlayback ||
                    (resetOnNewNote && (hadHeldNotes || (tempoSource === "midi" && externalClockRunning)));
                if (!isManualNotesMode() && !recordingActive && !recordCountInActive) {
                    if (tempoSource === "manual") {
                        if (shouldResetSequence && isRunning) restartManualScheduler();
                        else if (!isRunning) startManualScheduler();
                        else cancelScheduledOutput();
                    } else if (shouldResetSequence && externalClockRunning) {
                        restartExternalPattern();
                    } else {
                        cancelScheduledOutput();
                    }
                }
                updateTransportUI();
                if (recordingActive) recordCurrentStep();
                log(`Key held: ${noteName(noteNumber)} · velocity ${velocity}`);
                return;
            }

            if ((command === 0x80 || (command === 0x90 && velocity === 0)) &&
                heldNotes.has(noteIdentity({ number: noteNumber, channel }))) {
                heldNotes.delete(noteIdentity({ number: noteNumber, channel }));
                refreshRandomNoteQueue();
                if (!isManualNotesMode() && !testPlaybackActive) {
                    if (!heldNotes.size && tempoSource === "manual" && !recordingActive && !recordCountInActive) {
                        stopManualScheduler();
                    } else {
                        cancelScheduledOutput();
                    }
                }
                updateTransportUI();
                log(`Key released: ${noteName(noteNumber)}`);
            }
        }

        function handleMidiClockMessage(status, timestamp) {
            if (tempoSource !== "midi") return;

            if (status === 0xfa) {
                cancelScheduledOutput();
                externalClockRunning = true;
                externalClockStarted = true;
                externalClockTicks = 0;
                externalMetronomeTicks = 0;
                externalStepCount = 0;
                lastClockTimestamp = null;
                clockIntervals = [];
                processExternalStep(timestamp);
                log("MIDI clock started.");
                updateTransportUI();
                return;
            }

            if (status === 0xfb) {
                externalClockRunning = true;
                if (!externalClockStarted) {
                    externalClockStarted = true;
                    externalClockTicks = 0;
                    externalMetronomeTicks = 0;
                    externalStepCount = 0;
                    processExternalStep(timestamp);
                }
                updateTransportUI();
                return;
            }

            if (status === 0xfc) {
                if (recordingActive) finishRecording();
                if (testPlaybackOnce) finishTestPlayback(false);
                externalClockRunning = false;
                lastClockTimestamp = null;
                stopTestAudition();
                cancelScheduledOutput();
                currentStepIndex = -1;
                log("MIDI clock stopped.");
                updateTransportUI();
                return;
            }

            let startedNow = false;
            if (!externalClockRunning) {
                externalClockRunning = true;
                if (!externalClockStarted) {
                    externalClockStarted = true;
                    externalClockTicks = 0;
                    externalStepCount = 0;
                    processExternalStep(timestamp);
                    startedNow = true;
                }
                updateTransportUI();
            }

            if (lastClockTimestamp !== null) updateClockTempo(timestamp - lastClockTimestamp);
            lastClockTimestamp = timestamp;

            if (!startedNow) {
                externalClockTicks++;
                externalMetronomeTicks++;
                if (externalClockTicks % midiClocksPerStep() === 0) processExternalStep(timestamp);
                if (externalMetronomeTicks % 24 === 0 && shouldPlayMetronome()) {
                    playBrowserMetronomeClick(timestamp, Math.floor(externalMetronomeTicks / 24) % 4 === 0);
                }
            }
        }

        function updateClockTempo(interval) {
            if (interval <= 0 || interval > 250) return;
            clockIntervals.push(interval);
            if (clockIntervals.length > 24) clockIntervals.shift();
            const averageInterval = clockIntervals.reduce((sum, value) => sum + value, 0) / clockIntervals.length;
            const bpm = 60000 / (averageInterval * 24);
            if (bpm >= 20 && bpm <= 300) {
                el("tempo").value = bpm.toFixed(1);
                el("tempo").setCustomValidity("");
            }
        }

        function processExternalStep(timestamp) {
            if (recordingActive && externalStepCount >= pattern.length) {
                finishRecording(true);
                return;
            }
            if (testPlaybackOnce && externalStepCount >= pattern.length) {
                finishTestPlayback(true);
                return;
            }
            const sequenceStep = externalStepCount;
            const stepIndex = sequenceStep % pattern.length;
            scheduleStep(stepIndex, timestamp, stepDurationMs(), sequenceStep);
            externalStepCount++;
            currentStepIndex = stepIndex;
            updateTransportUI();
        }

        function updateDevices() {
            const selectedInputId = midiInSelect.value || (activeInput && activeInput.id) || "";
            const selectedOutputId = midiOutSelect.value || (activeOutput && activeOutput.id) || "";

            midiInSelect.innerHTML = '<option value="">Select an input...</option>';
            midiOutSelect.innerHTML = '<option value="">Select an output...</option>';
            for (const input of midiAccess.inputs.values()) {
                midiInSelect.add(new Option(input.name || "MIDI input", input.id));
            }
            for (const output of midiAccess.outputs.values()) {
                midiOutSelect.add(new Option(output.name || "MIDI output", output.id));
            }

            const previousInput = activeInput;
            const input = midiAccess.inputs.get(selectedInputId) || null;
            if (activeInput && activeInput !== input) activeInput.onmidimessage = null;
            activeInput = input;
            if (activeInput) {
                activeInput.onmidimessage = handleMIDIMessage;
                midiInSelect.value = activeInput.id;
            }
            if (previousInput && previousInput !== activeInput) {
                if (heldNotes.size) {
                    heldNotes.clear();
                    refreshRandomNoteQueue();
                    if (!isManualNotesMode() && !testPlaybackActive) {
                        if (tempoSource === "manual" && !recordingActive) stopManualScheduler();
                        else cancelScheduledOutput();
                    }
                    log("Held notes released because the MIDI input disconnected.");
                }
                if (tempoSource === "midi") {
                    if (recordCountInActive) cancelRecordingCountIn();
                    if (recordingActive) finishRecording();
                    if (testPlaybackOnce) finishTestPlayback(false);
                    externalClockRunning = false;
                    externalClockStarted = false;
                    externalClockTicks = 0;
                    externalStepCount = 0;
                    lastClockTimestamp = null;
                    clockIntervals = [];
                    updateTransportUI();
                }
            }
            handleNotesSourceChange(previousInput);

            const output = midiAccess.outputs.get(selectedOutputId) || null;
            if (activeOutput && activeOutput !== output) {
                if (testPlaybackOnce) finishTestPlayback(false);
                else if (isRunning && !recordingActive) stopManualScheduler();
                else cancelScheduledOutput();
            }
            activeOutput = output;
            if (activeOutput) midiOutSelect.value = activeOutput.id;
            if (activeOutput && (activeNotes().length || testPlaybackActive) && tempoSource === "manual" && !isRunning) startManualScheduler();
            updateTransportUI();

            if (!midiAccess.inputs.size && !midiAccess.outputs.size) {
                setStatus("Web MIDI API ready. Connect a MIDI input and output device.", true);
            } else {
                setStatus(`Web MIDI API ready · ${midiAccess.inputs.size} input(s), ${midiAccess.outputs.size} output(s) available.`, true);
            }
        }

        function scheduler() {
            if (!isRunning) return;
            const now = performance.now();
            const horizon = now + 50;
            const duration = stepDurationMs();
            const singlePass = recordingActive || testPlaybackOnce;

            while (transportStartTime + nextStep * duration < horizon &&
                (!singlePass || nextStep < pattern.length)) {
                const stepIndex = singlePass ? nextStep : nextStep % pattern.length;
                const scheduledTime = transportStartTime + nextStep * duration;
                scheduleStep(stepIndex, scheduledTime, duration, nextStep);
                nextStep++;
            }

            const metronomeHorizon = singlePass
                ? Math.min(horizon, transportStartTime + pattern.length * duration)
                : horizon;
            scheduleMetronomeClicks(metronomeHorizon);

            const elapsedSteps = Math.max(0, Math.floor((now - transportStartTime) / duration));
            if (recordingActive && elapsedSteps >= pattern.length) {
                finishRecording(true);
                return;
            }
            if (testPlaybackOnce && elapsedSteps >= pattern.length) {
                finishTestPlayback(true);
                return;
            }
            const visibleStep = singlePass ? elapsedSteps : elapsedSteps % pattern.length;
            if (visibleStep !== currentStepIndex) {
                currentStepIndex = visibleStep;
                updateTransportUI();
            }
            schedulerTimer = window.setTimeout(scheduler, 25);
        }

        function scheduleStep(stepIndex, scheduledTime, duration, sequenceStep) {
            if (!pattern[stepIndex]) return;
            if (testPlaybackActive || (recordingActive && isManualNotesMode())) {
                if (isManualNotesMode()) {
                    notesForStep(stepIndex, sequenceStep).forEach(note =>
                        playBrowserNote(note, scheduledTime, duration * 0.85)
                    );
                } else {
                    playBrowserTestTone(scheduledTime, duration * 0.85);
                }
                return;
            }
            if (!activeOutput) return;

            notesForStep(stepIndex, sequenceStep).forEach(note =>
                scheduleOutputNote(note, scheduledTime, duration)
            );
        }

        function shouldPlayMetronome() {
            return (recordingActive && metronomeMode !== "count-in") ||
                (testPlaybackActive && metronomeMode === "count-rec-play");
        }

        function shouldPlayFreehandMetronome() {
            return (freehandRecordingActive && metronomeMode === "count-rec") ||
                (freehandTestPlaybackActive && metronomeMode === "count-rec-play");
        }

        function updateFreehandMetronome(restart = false) {
            if (restart && freehandMetronomeTimer !== null) {
                window.clearTimeout(freehandMetronomeTimer);
                freehandMetronomeTimer = null;
            }
            if (!shouldPlayFreehandMetronome()) {
                if (freehandMetronomeTimer !== null) {
                    window.clearTimeout(freehandMetronomeTimer);
                    freehandMetronomeTimer = null;
                }
                nextFreehandMetronomeTime = 0;
                freehandMetronomeBeat = 1;
                return;
            }
            if (restart || !nextFreehandMetronomeTime) {
                nextFreehandMetronomeTime = performance.now() + 60000 / Number(el("tempo").value);
                freehandMetronomeBeat = 1;
            }
            if (freehandMetronomeTimer === null) scheduleFreehandMetronome();
        }

        function scheduleFreehandMetronome() {
            if (!shouldPlayFreehandMetronome()) {
                updateFreehandMetronome();
                return;
            }

            const beatDuration = 60000 / Number(el("tempo").value);
            const horizon = performance.now() + 60;
            while (nextFreehandMetronomeTime < horizon) {
                playBrowserMetronomeClick(
                    nextFreehandMetronomeTime,
                    freehandMetronomeBeat % 4 === 0,
                    freehandTestOscillators
                );
                nextFreehandMetronomeTime += beatDuration;
                freehandMetronomeBeat++;
            }
            freehandMetronomeTimer = window.setTimeout(() => {
                freehandMetronomeTimer = null;
                scheduleFreehandMetronome();
            }, 25);
        }

        function scheduleMetronomeClicks(horizon) {
            if (!shouldPlayMetronome()) {
                nextMetronomeTime = 0;
                return;
            }

            const beatDuration = 60000 / Number(el("tempo").value);
            if (!nextMetronomeTime) {
                nextMetronomeTime = Math.max(
                    transportStartTime + beatDuration,
                    performance.now() + 10
                );
                metronomeBeat = 1;
            }
            while (nextMetronomeTime < horizon) {
                playBrowserMetronomeClick(nextMetronomeTime, metronomeBeat % 4 === 0);
                nextMetronomeTime += beatDuration;
                metronomeBeat++;
            }
        }

        function scheduleOutputNote(note, scheduledTime, duration) {
            const token = ++noteToken;
            const noteOffTime = scheduledTime + duration * 0.85;
            activeOutput.send([0x90 | note.channel, note.number, note.velocity], scheduledTime);
            activeOutput.send([0x80 | note.channel, note.number, 0], noteOffTime);

            const timer = window.setTimeout(() => {
                activeOutputNotes.delete(token);
            }, Math.max(0, noteOffTime - performance.now()) + 20);
            activeOutputNotes.set(token, { ...note, timer });
        }

        function cancelScheduledOutput() {
            if (!activeOutput) {
                for (const note of activeOutputNotes.values()) window.clearTimeout(note.timer);
                activeOutputNotes.clear();
                return;
            }

            if (typeof activeOutput.clear === "function") activeOutput.clear();
            const notesToRelease = new Map();
            for (const [token, note] of activeOutputNotes) {
                window.clearTimeout(note.timer);
                notesToRelease.set(`${note.channel}:${note.number}`, note);
                activeOutputNotes.delete(token);
            }
            for (const note of notesToRelease.values()) {
                activeOutput.send([0x80 | note.channel, note.number, 0]);
            }
        }

        function startManualScheduler() {
            if (tempoSource !== "manual" || (!activeNotes().length && !testPlaybackActive) || isRunning) return false;
            if (!activeOutput && !testPlaybackActive) {
                setStatus("Select a MIDI output to hear the arpeggiator.", false);
                return false;
            }
            const bpm = Number(el("tempo").value);
            if (!Number.isFinite(bpm) || bpm < 20 || bpm > 300) {
                el("tempo").setCustomValidity("Enter a tempo from 20 to 300 BPM.");
                el("tempo").reportValidity();
                return false;
            }
            el("tempo").setCustomValidity("");

            isRunning = true;
            transportStartTime = performance.now() + 40;
            nextStep = 0;
            currentStepIndex = 0;
            nextMetronomeTime = shouldPlayMetronome()
                ? transportStartTime + (testPlaybackActive ? 0 : 60000 / bpm)
                : 0;
            metronomeBeat = testPlaybackActive ? 0 : 1;
            scheduler();
            updateTransportUI();
            return true;
        }

        function stopManualScheduler() {
            if (schedulerTimer !== null) {
                window.clearTimeout(schedulerTimer);
                schedulerTimer = null;
            }
            stopTestAudition();
            cancelScheduledOutput();
            isRunning = false;
            currentStepIndex = -1;
            nextMetronomeTime = 0;
            updateTransportUI();
        }

        function restartManualScheduler() {
            if (!isRunning || (!activeNotes().length && !testPlaybackActive) || tempoSource !== "manual" || recordingActive) return;
            if (schedulerTimer !== null) window.clearTimeout(schedulerTimer);
            schedulerTimer = null;
            cancelScheduledOutput();
            isRunning = false;
            startManualScheduler();
        }

        function restartExternalPattern() {
            if (tempoSource !== "midi" || !externalClockRunning) return;
            cancelScheduledOutput();
            externalClockTicks = 0;
            externalStepCount = 0;
            currentStepIndex = -1;
            updateTransportUI();
        }

        function finishRecording(completed = false) {
            if (!recordingActive) return;
            recordingActive = false;
            if (schedulerTimer !== null) {
                window.clearTimeout(schedulerTimer);
                schedulerTimer = null;
            }
            isRunning = false;
            currentStepIndex = -1;
            nextMetronomeTime = 0;
            stopTestAudition();
            cancelScheduledOutput();
            updateTransportUI();
            log(completed ? "Sequence recording completed." : "Sequence recording stopped.");
            if (completed) startRecordedSequencePlayback();
        }

        function startRecordedSequencePlayback() {
            testPlaybackActive = true;
            testPlaybackOnce = true;
            if (tempoSource === "manual") {
                if (!startManualScheduler()) {
                    testPlaybackActive = false;
                    testPlaybackOnce = false;
                    updateTransportUI();
                    return;
                }
            } else {
                externalStepCount = 0;
                externalClockTicks = externalClockRunning ? midiClocksPerStep() - 1 : 0;
                currentStepIndex = -1;
                updateTransportUI();
            }
            log("Recorded sequence test playback started.");
        }

        function finishTestPlayback(completed = false) {
            if (!testPlaybackOnce) return;
            testPlaybackActive = false;
            testPlaybackOnce = false;
            stopManualScheduler();
            if (activeNotes().length && tempoSource === "manual") startManualScheduler();
            log(completed ? "Recorded sequence test playback completed." : "Recorded sequence test playback stopped.");
        }

        function clearRecordCountInTimers() {
            for (const timer of recordCountInTimers) window.clearTimeout(timer);
            recordCountInTimers = [];
        }

        function cancelRecordingCountIn() {
            if (!recordCountInActive) return;
            recordCountInToken++;
            recordCountInActive = false;
            recordCountInBeat = 0;
            recordCountInStartTime = 0;
            clearRecordCountInTimers();
            stopTestAudition();
            updateTransportUI();
            log("Recording count-in canceled.");
        }

        function startRecordingPass(token, startTime) {
            if (!recordCountInActive || token !== recordCountInToken) return;
            clearRecordCountInTimers();
            recordCountInActive = false;
            recordCountInBeat = 0;
            recordCountInStartTime = 0;
            recordingActive = true;
            if (tempoSource === "manual") {
                isRunning = true;
                transportStartTime = startTime;
                nextStep = 0;
                currentStepIndex = 0;
                nextMetronomeTime = startTime + 60000 / Number(el("tempo").value);
                metronomeBeat = 1;
                scheduler();
            } else {
                externalStepCount = 0;
                externalClockTicks = externalClockRunning ? midiClocksPerStep() - 1 : 0;
                currentStepIndex = -1;
            }
            updateTransportUI();
            log("Sequence recording started.");
        }

        function scheduleRecordCountIn(token, bpm) {
            const beatDuration = 60000 / bpm;
            const startTime = performance.now() + 40;
            const recordingStartTime = startTime + 4 * beatDuration;
            recordCountInStartTime = recordingStartTime;
            recordCountInBeat = 1;
            updateTransportUI();

            for (let beat = 0; beat < 4; beat++) {
                const beatTime = startTime + beat * beatDuration;
                playBrowserMetronomeClick(beatTime, beat === 0);
                if (beat === 0) continue;
                const timer = window.setTimeout(() => {
                    if (!recordCountInActive || token !== recordCountInToken) return;
                    recordCountInBeat = beat + 1;
                    updateTransportUI();
                }, Math.max(0, beatTime - performance.now()));
                recordCountInTimers.push(timer);
            }

            playBrowserMetronomeClick(recordingStartTime, true);
            const startTimer = window.setTimeout(
                () => startRecordingPass(token, recordingStartTime),
                Math.max(0, recordingStartTime - performance.now())
            );
            recordCountInTimers.push(startTimer);
        }

        async function startRecording() {
            if (recordCountInActive) {
                cancelRecordingCountIn();
                return;
            }
            if (recordingActive) {
                finishRecording(false);
                return;
            }

            const bpm = Number(el("tempo").value);
            if (!Number.isFinite(bpm) || bpm < 20 || bpm > 300) {
                el("tempo").setCustomValidity("Enter a tempo from 20 to 300 BPM.");
                el("tempo").reportValidity();
                return;
            }
            el("tempo").setCustomValidity("");

            if (testPlaybackActive) {
                stopTestAudition();
                testPlaybackActive = false;
                testPlaybackOnce = false;
                cancelScheduledOutput();
            }
            if (isRunning) {
                stopManualScheduler();
            }

            const token = ++recordCountInToken;
            recordCountInActive = true;
            recordCountInBeat = 0;
            recordCountInStartTime = 0;
            updateTransportUI();
            try {
                await prepareTestAudio();
                if (!recordCountInActive || token !== recordCountInToken) return;
                scheduleRecordCountIn(token, bpm);
            } catch (error) {
                if (token !== recordCountInToken) return;
                recordCountInToken++;
                recordCountInActive = false;
                recordCountInBeat = 0;
                recordCountInStartTime = 0;
                clearRecordCountInTimers();
                stopTestAudition();
                updateTransportUI();
                setStatus(`Test audio unavailable: ${error.message || error}`, false);
            }
        }

        function stopTestAudition() {
            for (const oscillator of activeTestOscillators) oscillator.stop();
            activeTestOscillators.clear();
        }

        function stopFreehandAudition() {
            for (const oscillator of freehandTestOscillators) oscillator.stop();
            freehandTestOscillators.clear();
        }

        async function prepareTestAudio() {
            const AudioContextConstructor = window.AudioContext || window.webkitAudioContext;
            if (!AudioContextConstructor) throw new Error("Web Audio is not supported by this browser.");
            if (!testAudioContext) testAudioContext = new AudioContextConstructor();
            if (testAudioContext.state !== "running") await testAudioContext.resume();
        }

        function playBrowserTestTone(scheduledTime, durationMs, oscillatorSet = activeTestOscillators) {
            playBrowserFrequency(261.63, scheduledTime, durationMs, oscillatorSet);
        }

        function playBrowserMetronomeClick(scheduledTime, accented = false, oscillatorSet = activeTestOscillators) {
            playBrowserFrequency(accented ? 1320 : 880, scheduledTime, 55, oscillatorSet);
        }

        function playBrowserNote(note, scheduledTime, durationMs, oscillatorSet = activeTestOscillators) {
            const frequency = 440 * Math.pow(2, (note.number - 69) / 12);
            playBrowserFrequency(frequency, scheduledTime, durationMs, oscillatorSet);
        }

        function playBrowserFrequency(frequency, scheduledTime, durationMs, oscillatorSet = activeTestOscillators) {
            if (!testAudioContext || testAudioContext.state !== "running") return;
            const oscillator = testAudioContext.createOscillator();
            const gain = testAudioContext.createGain();
            const startTime = testAudioContext.currentTime + Math.max(0, (scheduledTime - performance.now()) / 1000);
            const duration = Math.max(0.025, durationMs / 1000);

            oscillator.type = "sine";
            oscillator.frequency.setValueAtTime(frequency, startTime);
            gain.gain.setValueAtTime(0.0001, startTime);
            gain.gain.exponentialRampToValueAtTime(0.16, startTime + 0.01);
            gain.gain.setValueAtTime(0.16, startTime + Math.max(0.02, duration - 0.02));
            gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);
            oscillator.connect(gain);
            gain.connect(testAudioContext.destination);
            oscillator.onended = () => {
                oscillatorSet.delete(oscillator);
                oscillator.disconnect();
                gain.disconnect();
            };
            oscillatorSet.add(oscillator);
            oscillator.start(startTime);
            oscillator.stop(startTime + duration);
        }

        async function toggleTestPlayback() {
            if (testPlaybackOnce) {
                finishTestPlayback(false);
                return;
            }
            if (testPlaybackActive) {
                stopTestAudition();
                testPlaybackActive = false;
                testPlaybackOnce = false;
                if (tempoSource === "manual") stopManualScheduler();
                else cancelScheduledOutput();
                if (activeNotes().length && tempoSource === "manual") startManualScheduler();
                updateTransportUI();
                log("Test playback stopped.");
                return;
            }

            if (activeNotes().length || isRunning) cancelScheduledOutput();
            testPlaybackActive = true;
            updateTransportUI();
            try {
                await prepareTestAudio();
            } catch (error) {
                testPlaybackActive = false;
                updateTransportUI();
                setStatus(`Test audio unavailable: ${error.message || error}`, false);
                return;
            }
            if (!testPlaybackActive) return;
            if (!pattern.some(Boolean)) {
                if (isManualNotesMode()) {
                    notesForStep(0, 0).forEach(note =>
                        playBrowserNote(note, performance.now(), 120)
                    );
                } else {
                    playBrowserTestTone(performance.now(), 120);
                }
            }
            if (tempoSource === "manual" && !isRunning) startManualScheduler();
            updateTransportUI();
            log(isManualNotesMode()
                ? "Test playback started with manual notes."
                : "Test playback started with C4.");
        }

        function setTempoSource(source) {
            if (source === tempoSource) return;
            if (recordCountInActive) cancelRecordingCountIn();
            if (recordingActive) finishRecording();
            if (testPlaybackOnce) finishTestPlayback(false);
            if (isRunning) stopManualScheduler();
            else cancelScheduledOutput();
            tempoSource = source;
            externalClockRunning = false;
            externalClockStarted = false;
            externalClockTicks = 0;
            externalStepCount = 0;
            lastClockTimestamp = null;
            clockIntervals = [];
            currentStepIndex = -1;
            if (source === "manual" && (activeNotes().length || testPlaybackActive)) startManualScheduler();
            updateTransportUI();
            log(`Tempo source: ${source === "midi" ? "MIDI clock" : "manual"}`);
        }

        function tapTempo() {
            const now = performance.now();
            if (tapTimes.length && now - tapTimes[tapTimes.length - 1] > 3500) tapTimes = [];
            tapTimes.push(now);
            if (tapTimes.length > 5) tapTimes.shift();

            if (tapTimes.length < 2) {
                el("transportState").textContent = "Tap again to set tempo";
                return;
            }

            const intervals = tapTimes.slice(1).map((time, index) => time - tapTimes[index]);
            const averageInterval = intervals.reduce((sum, interval) => sum + interval, 0) / intervals.length;
            const bpm = 60000 / averageInterval;
            if (!Number.isFinite(bpm) || bpm < 20 || bpm > 300) {
                el("transportState").textContent = "Tap interval is outside 20–300 BPM";
                return;
            }

            el("tempo").value = bpm.toFixed(1);
            el("tempo").setCustomValidity("");
            updateFreehandMetronome(true);
            if (recordCountInActive) cancelRecordingCountIn();
            if (recordingActive) finishRecording();
            else if (isRunning) restartManualScheduler();
            updateTransportUI();
            log(`Tap tempo set to ${bpm.toFixed(1)} BPM.`);
        }

        sequenceGrid.addEventListener("click", event => {
            const button = event.target.closest(".pattern-step");
            if (!button) return;
            const index = Number(button.dataset.step);
            if (!Number.isInteger(index) || index < 0 || index >= pattern.length) return;
            pattern[index] = !pattern[index];
            renderPattern();
        });

        el("stepCount").addEventListener("change", resizePattern);
        el("decreaseTempoButton").addEventListener("click", () => adjustNumberInput("tempo", -1));
        el("increaseTempoButton").addEventListener("click", () => adjustNumberInput("tempo", 1));
        el("decreaseStepCountButton").addEventListener("click", () => adjustNumberInput("stepCount", -1));
        el("increaseStepCountButton").addEventListener("click", () => adjustNumberInput("stepCount", 1));
        el("moveStepsRightButton").addEventListener("click", () => shiftPattern(1));
        el("moveStepsLeftButton").addEventListener("click", () => shiftPattern(-1));
        el("tempo").addEventListener("input", () => {
            const bpm = Number(el("tempo").value);
            if (Number.isFinite(bpm) && bpm >= 20 && bpm <= 300) el("tempo").setCustomValidity("");
        });
        modeTabs.forEach((tab, index) => {
            tab.addEventListener("click", () => activateModeTab(tab));
            tab.addEventListener("keydown", event => {
                let nextIndex;
                if (event.key === "ArrowRight") nextIndex = (index + 1) % modeTabs.length;
                else if (event.key === "ArrowLeft") nextIndex = (index + modeTabs.length - 1) % modeTabs.length;
                else if (event.key === "Home") nextIndex = 0;
                else if (event.key === "End") nextIndex = modeTabs.length - 1;
                else return;
                event.preventDefault();
                const nextTab = modeTabs[nextIndex];
                activateModeTab(nextTab);
                nextTab.focus();
            });
        });
        el("tempo").addEventListener("change", () => {
            const bpm = Number(el("tempo").value);
            if (!Number.isFinite(bpm) || bpm < 20 || bpm > 300) {
                el("tempo").setCustomValidity("Enter a tempo from 20 to 300 BPM.");
                el("tempo").reportValidity();
                return;
            }
            el("tempo").setCustomValidity("");
            tapTimes = [];
            updateFreehandMetronome(true);
            if (recordCountInActive) cancelRecordingCountIn();
            if (recordingActive) finishRecording();
            if (isRunning) restartManualScheduler();
        });
        el("tapTempoButton").addEventListener("click", tapTempo);
        testPlaybackButton.addEventListener("click", () => {
            if (freehandPanel.hidden) toggleTestPlayback();
            else toggleFreehandTestPlayback();
        });
        el("recordButton").addEventListener("click", startRecording);
        el("clearSequenceButton").addEventListener("click", () => {
            pattern.fill(false);
            renderPattern();
            log("Sequence cleared.");
        });
        el("groupSteps").addEventListener("click", event => {
            groupingEnabled = !groupingEnabled;
            event.currentTarget.setAttribute("aria-pressed", String(groupingEnabled));
            renderPattern();
        });
        bindKeySyncToggle(
            "resetOnNewNote",
            () => resetOnNewNote,
            enabled => { resetOnNewNote = enabled; }
        );
        bindKeySyncToggle(
            "freehandResetOnNewNote",
            () => freehandResetOnNewNote,
            enabled => { freehandResetOnNewNote = enabled; }
        );
        playModeSelect.addEventListener("change", () => {
            if (recordingActive || recordCountInActive) return;
            if (isRunning) restartManualScheduler();
            else if (externalClockRunning) restartExternalPattern();
        });
        metronomeButtons.forEach(button => {
            button.addEventListener("click", () => {
                metronomeMode = button.dataset.metronomeMode;
                nextMetronomeTime = shouldPlayMetronome() && tempoSource === "manual" && isRunning
                    ? performance.now() + 60000 / Number(el("tempo").value)
                    : 0;
                metronomeBeat = 1;
                updateTransportUI();
                updateFreehandMetronome(true);
            });
        });
        freehandRecordButton.addEventListener("click", toggleFreehandRecording);
        freehandClearSequenceButton.addEventListener("click", clearFreehandSequence);
        document.addEventListener("keydown", event => {
            if (event.repeat) return;
            if (event.target instanceof Element &&
                event.target.closest("input, select, textarea, [contenteditable='true']")) return;
            if (event.code === "KeyR" && (freehandRecordingActive || !freehandPanel.hidden)) {
                event.preventDefault();
                toggleFreehandRecording();
                return;
            }
            if (event.code !== "Space") return;
            if (freehandRecordingActive) {
                event.preventDefault();
                recordFreehandEvent("Spacebar");
            }
            if (!recordingActive && !recordCountInActive) return;
            event.preventDefault();
            if (beginRecordingFromInput()) recordCurrentStep();
        });
        sourceButtons.forEach(button => {
            button.addEventListener("click", () => setTempoSource(button.dataset.source));
        });
        el("manualNotes").addEventListener("input", updateManualNotes);
        durationButtons.forEach(button => {
            button.addEventListener("click", () => {
                if (recordCountInActive) cancelRecordingCountIn();
                if (recordingActive) finishRecording();
                baseStepDuration = Number(button.dataset.stepBeats);
                durationButtons.forEach(option => {
                    const selected = option === button;
                    option.classList.toggle("selected", selected);
                    option.setAttribute("aria-pressed", String(selected));
                });
                renderPattern();
                if (isRunning) restartManualScheduler();
                else restartExternalPattern();
            });
        });
        el("triplets").addEventListener("click", event => {
            if (recordCountInActive) cancelRecordingCountIn();
            if (recordingActive) finishRecording();
            tripletsEnabled = !tripletsEnabled;
            event.currentTarget.setAttribute("aria-pressed", String(tripletsEnabled));
            renderPattern();
            if (isRunning) restartManualScheduler();
            else restartExternalPattern();
        });

        midiInSelect.addEventListener("change", event => {
            const previousInput = activeInput;
            if (heldNotes.size) {
                heldNotes.clear();
                refreshRandomNoteQueue();
                if (!isManualNotesMode() && !testPlaybackActive) {
                    if (tempoSource === "manual") stopManualScheduler();
                    else cancelScheduledOutput();
                }
                updateTransportUI();
                log("Held notes released because the MIDI input changed.");
            }
            if (tempoSource === "midi") {
                externalClockRunning = false;
                externalClockStarted = false;
                externalClockTicks = 0;
                externalStepCount = 0;
                lastClockTimestamp = null;
                clockIntervals = [];
            }
            if (activeInput) activeInput.onmidimessage = null;
            activeInput = midiAccess.inputs.get(event.target.value) || null;
            if (activeInput) {
                activeInput.onmidimessage = handleMIDIMessage;
                log(`Input selected: ${activeInput.name || "MIDI input"}`);
            }
            handleNotesSourceChange(previousInput);
            if (activeInput) {
                const matchingOutput = Array.from(midiAccess.outputs.values()).find(output =>
                    output.id === activeInput.id ||
                    (output.name === activeInput.name && output.manufacturer === activeInput.manufacturer)
                ) || Array.from(midiAccess.outputs.values()).find(output => output.name === activeInput.name);
                if (matchingOutput) {
                    if (activeOutput !== matchingOutput) {
                        if (isRunning) stopManualScheduler();
                        else cancelScheduledOutput();
                    }
                    activeOutput = matchingOutput;
                    midiOutSelect.value = matchingOutput.id;
                    if ((activeNotes().length || testPlaybackActive) && tempoSource === "manual" && !isRunning) startManualScheduler();
                    log(`Output selected automatically: ${matchingOutput.name || "MIDI output"}`);
                }
            }
            updateTransportUI();
        });

        midiOutSelect.addEventListener("change", event => {
            if (isRunning) stopManualScheduler();
            else cancelScheduledOutput();
            activeOutput = midiAccess.outputs.get(event.target.value) || null;
            if (activeOutput && (activeNotes().length || testPlaybackActive) && tempoSource === "manual" && !isRunning) startManualScheduler();
            if (activeOutput) log(`Output selected: ${activeOutput.name || "MIDI output"}`);
            updateTransportUI();
        });

        updateManualNotes(false);
        if (navigator.requestMIDIAccess) {
            navigator.requestMIDIAccess({ sysex: false }).then(access => {
                midiAccess = access;
                updateDevices();
                midiAccess.onstatechange = updateDevices;
            }).catch(error => {
                setStatus(`MIDI access error: ${error.message || error}`, false);
            });
        } else {
            setStatus("This browser does not support the Web MIDI API. Try a Chromium-based browser over HTTPS or localhost.", false);
        }

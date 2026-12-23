import { app, dom, el, modes, rollModifiers } from "./state.js";
import { renderPattern, resizePattern, updateEuclideanPattern } from "./patterns.js";
import { restartExternalPattern, restartManualScheduler, triggerTransportReset } from "./scheduler.js";
import { isFreehandPlaying, restartFreehandTestPlayback } from "./freehand.js";
import { updateTransportUI } from "./ui-sync.js";
import { adjustNumberInput } from "./ui-tempo.js";
import { log } from "./state.js";

export function bindModeEvents() {
    document.addEventListener("click", e => {
        const adjustBtn = e.target.closest("[data-adjust-target]");
        if (adjustBtn) { adjustNumberInput(adjustBtn.dataset.adjustTarget, Number(adjustBtn.dataset.adjustDir)); return; }

        const panel = e.target.closest("[data-mode]");
        if (!panel) return;
        const modeKey = panel.dataset.mode;
        const state = modes[modeKey];

        const segBtn = e.target.closest("[data-setting] button");
        if (segBtn) {
            const key = segBtn.closest("[data-setting]").dataset.setting;
            state[key] = Number(segBtn.dataset.value);
            updateTransportUI();
            if (key === "ghostProb" && isFreehandPlaying()) restartFreehandTestPlayback();
            if (key === "baseStepDuration") triggerTransportReset();
            if (key === "quantize" && isFreehandPlaying()) restartFreehandTestPlayback();
            return;
        }

        const toggleBtn = e.target.closest("[data-toggle]");
        if (toggleBtn) {
            const key = toggleBtn.dataset.toggle;
            state[key] = !state[key];
            updateTransportUI();
            if (key === "tripletsEnabled") triggerTransportReset();
            if (key === "groupingEnabled") renderPattern(state);
            return;
        }

        if (e.target.closest("[data-action='recalcModifiers']")) {
            state.modifiers = rollModifiers();
            log(`Modifiers recalculated for ${modeKey}.`);
            if (modeKey === "freehand" && isFreehandPlaying()) restartFreehandTestPlayback();
        }
    });

    document.addEventListener("change", e => {
        const sel = e.target.closest("[data-mode] [data-select]");
        if (!sel) return;
        const modeKey = sel.closest("[data-mode]").dataset.mode;
        modes[modeKey][sel.dataset.select] = sel.value;
        if (modeKey === "freehand") { if (isFreehandPlaying()) restartFreehandTestPlayback(); }
        else { app.isRunning ? restartManualScheduler() : restartExternalPattern(); }
    });

    dom.sequenceGrid.addEventListener("click", event => {
        const b = event.target.closest(".pattern-step");
        if (!b) return;
        const idx = Number(b.dataset.step);
        const state = modes.advanced;
        if (!Number.isInteger(idx) || idx < 0 || idx >= state.pattern.length) return;
        state.pattern[idx] = !state.pattern[idx];
        renderPattern(state);
    });

    [dom.euclideanStepsInput, dom.euclideanPulsesInput].forEach(input => {
        input.addEventListener("change", () => updateEuclideanPattern(true, () => {
            if (app.isRunning) restartManualScheduler();
            else if (app.tempoSource === "midi" && app.externalClockRunning) restartExternalPattern();
        }));
    });

    el("stepCount").addEventListener("change", () => resizePattern(restartManualScheduler));
    el("clearSequenceButton").addEventListener("click", () => { modes.advanced.pattern.fill(false); renderPattern(modes.advanced); log("Sequence cleared."); });
}

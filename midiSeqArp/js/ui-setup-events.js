import { activeMode, app, dom, el, modes } from "./state.js";
import { cancelCountIn, syncMetronome, updateMetronomeNotes } from "./metronome.js";
import { restartManualScheduler, toggleTestPlayback } from "./scheduler.js";
import { restartFreehandTestPlayback, toggleFreehandTestPlayback } from "./freehand.js";
import { updateManualNotes, updateTransportUI } from "./ui-sync.js";
import { activateModeTab } from "./ui-tabs.js";
import { setTempoSource, tapTempo } from "./ui-tempo.js";

export function bindSetupEvents() {
    el("tempo").addEventListener("input", () => {
        const bpm = Number(el("tempo").value);
        if (isFinite(bpm) && bpm >= 20 && bpm <= 300) el("tempo").setCustomValidity("");
    });

    el("tempo").addEventListener("change", () => {
        const bpm = Number(el("tempo").value);
        if (!isFinite(bpm) || bpm < 20 || bpm > 300) {
            el("tempo").setCustomValidity("Enter tempo 20-300.");
            el("tempo").reportValidity();
            return;
        }
        el("tempo").setCustomValidity("");
        app.tapTimes = [];
        syncMetronome(true);
        if (modes.freehand.quantize) restartFreehandTestPlayback();
        if (app.isRunning) restartManualScheduler();
        updateTransportUI();
    });

    dom.modeTabs.forEach((tab, idx) => {
        tab.addEventListener("click", () => activateModeTab(tab));
        tab.addEventListener("keydown", e => {
            let nIdx;
            if (e.key === "ArrowRight") nIdx = (idx + 1) % dom.modeTabs.length;
            else if (e.key === "ArrowLeft") nIdx = (idx + dom.modeTabs.length - 1) % dom.modeTabs.length;
            else if (e.key === "Home") nIdx = 0;
            else if (e.key === "End") nIdx = dom.modeTabs.length - 1;
            else return;
            e.preventDefault();
            const nTab = dom.modeTabs[nIdx];
            activateModeTab(nTab);
            nTab.focus();
        });
    });

    el("tapTempoButton").addEventListener("click", tapTempo);
    dom.testPlaybackButton.addEventListener("click", () => activeMode() !== "freehand" ? toggleTestPlayback() : toggleFreehandTestPlayback());

    dom.metronomeButtons.forEach(b => b.addEventListener("click", () => {
        const opt = b.dataset.metronomeOption;
        app.metronomeOptions[opt] = !app.metronomeOptions[opt];
        if (opt === "count-in" && !app.metronomeOptions["count-in"] && app.countInActive) cancelCountIn(false);
        updateTransportUI();
        syncMetronome(true);
    }));

    dom.metronomeVolumeButtons.forEach(b => b.addEventListener("click", () => {
        app.metronomeGain = Number(b.dataset.metronomeGain);
        updateTransportUI();
    }));

    el("metronomeNotes").addEventListener("input", () => updateMetronomeNotes());
    dom.sourceButtons.forEach(b => b.addEventListener("click", () => setTempoSource(b.dataset.source)));
    el("manualNotes").addEventListener("input", () => updateManualNotes());
}

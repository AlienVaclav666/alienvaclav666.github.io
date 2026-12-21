import { activeMode, activeStepState, app, dom, el } from "./state.js";
import { cancelCountIn } from "./metronome.js";
import { restartExternalPattern, restartManualScheduler, toggleTestPlayback } from "./scheduler.js";
import { isFreehandPlaying, stopFreehandTestPlayback } from "./freehand.js";
import { updateTransportUI } from "./ui-sync.js";

export function activateModeTab(selectedTab) {
    const prevMode = activeMode();
    const nextMode = selectedTab.getAttribute("aria-controls").replace("-panel", "");
    if (prevMode !== nextMode) {
        if (app.countInActive) cancelCountIn(false);
        if (prevMode === "freehand" && isFreehandPlaying()) stopFreehandTestPlayback();
        if (prevMode !== "freehand" && app.testPlaybackActive) toggleTestPlayback();
    }
    dom.modeTabs.forEach(tab => {
        const selected = tab === selectedTab;
        tab.setAttribute("aria-selected", String(selected));
        tab.tabIndex = selected ? 0 : -1;
        el(tab.getAttribute("aria-controls")).hidden = !selected;
    });
    if (prevMode !== nextMode && nextMode !== "freehand") {
        const len = activeStepState().pattern.length;
        if (app.currentStepIndex >= len) app.currentStepIndex = 0;
        app.externalStepCount %= len;
        if (app.isRunning) restartManualScheduler();
        else if (app.tempoSource === "midi" && app.externalClockRunning) restartExternalPattern();
    }
    updateTransportUI();
}

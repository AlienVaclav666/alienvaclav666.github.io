import { app, el } from "./state.js";

const defaultStepIntervalMs = () => Math.max(100, Math.min((60000 / Number(el("tempo").value)) * 0.25, 500));

export function clearFreehandData() {
    app.freehandRecordingActive = false;
    app.freehandRecordingDuration = 0;
    app.freehandEvents = [];
}

export function removeLastFreehandEvent() {
    if (app.freehandRecordingActive || app.freehandRecordingPending || app.freehandTestPlaybackPending || !app.freehandEvents.length) return false;
    app.freehandEvents.pop();
    app.freehandRecordingDuration = app.freehandEvents.length ? Math.max(0, app.freehandEvents[app.freehandEvents.length - 1].time) : 0;
    return true;
}

export function duplicateLastFreehandEvent() {
    if (app.freehandRecordingActive || app.freehandRecordingPending || app.freehandTestPlaybackPending || !app.freehandEvents.length) return false;
    const last = app.freehandEvents[app.freehandEvents.length - 1];
    const prev = app.freehandEvents.length >= 2 ? app.freehandEvents[app.freehandEvents.length - 2] : null;
    const rawInterval = prev ? last.time - prev.time : 0;
    const interval = rawInterval > 0 ? rawInterval : defaultStepIntervalMs();
    const nextTime = last.time + interval;
    app.freehandEvents.push({ time: nextTime, source: last.source });
    app.freehandRecordingDuration = Math.max(app.freehandRecordingDuration, nextTime);
    return true;
}

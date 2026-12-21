import { app, dom } from "./state.js";

export const formatTime = ms => `${(ms / 1000).toFixed(2)} s`;

export const canEditMarkers = () =>
    !app.freehandRecordingActive && app.freehandEvents.length > 1 && app.freehandRecordingDuration > 0;

export function createTimelineMarker(idx, t, scale, duration, editable) {
    const marker = document.createElement("span");
    marker.className = "timeline-marker";
    marker.dataset.index = String(idx);
    marker.style.left = `${(t / scale) * 100}%`;
    marker.title = formatTime(t);

    if (editable) {
        marker.tabIndex = 0;
        marker.setAttribute("role", "slider");
        marker.setAttribute("aria-valuemin", "0");
        marker.setAttribute("aria-valuemax", String(Math.round(duration)));
        marker.setAttribute("aria-valuenow", String(Math.round(t)));
        marker.setAttribute("aria-label", `Event ${idx + 1} at ${formatTime(t)}`);
    }
    return marker;
}

export function clientXToTimelineTime(clientX, container, duration) {
    const rect = container.getBoundingClientRect();
    if (rect.width <= 0) return null;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return ratio * duration;
}

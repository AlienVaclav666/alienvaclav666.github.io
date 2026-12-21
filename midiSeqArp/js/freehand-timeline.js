import { app, dom } from "./state.js";
import { canEditMarkers, clientXToTimelineTime, createTimelineMarker, formatTime } from "./freehand-timeline-helpers.js";

let markerDrag = null;

export function renderFreehandTimeline() {
    const first = app.freehandEvents[0] ? app.freehandEvents[0].time : 0;
    const last = app.freehandEvents.length ? app.freehandEvents[app.freehandEvents.length - 1].time : first;
    const duration = app.freehandRecordingActive ? Math.max(0, last - first) : app.freehandRecordingDuration;
    const scale = Math.max(duration, 1);
    const editable = canEditMarkers();
    const eventTimes = [];

    dom.freehandTimeline.classList.toggle("is-editable", editable);
    dom.freehandTimelineMarkers.replaceChildren();

    app.freehandEvents.forEach(({ time }, idx) => {
        const t = time - (app.freehandRecordingActive ? first : 0);
        dom.freehandTimelineMarkers.appendChild(createTimelineMarker(idx, t, scale, duration, editable));
        eventTimes.push(formatTime(t));
    });

    dom.freehandTimelineDuration.textContent = formatTime(duration);
    dom.freehandTimeline.setAttribute("aria-label", app.freehandEvents.length
        ? `${app.freehandEvents.length} events at ${eventTimes.join(", ")} on a ${formatTime(duration)} timeline`
        : `No freehand events recorded on a ${formatTime(duration)} timeline`);
}

export function bindTimelineEvents({ onUpdateUI, onRestartPlayback }) {
    const updateDraggedMarker = clientX => {
        if (!markerDrag) return;
        const time = clientXToTimelineTime(clientX, dom.freehandTimelineMarkers, app.freehandRecordingDuration);
        if (time === null) return;
        markerDrag.eventObj.time = time;
        markerDrag.marker.style.left = `${(time / Math.max(app.freehandRecordingDuration, 1)) * 100}%`;
        markerDrag.marker.title = formatTime(time);
        markerDrag.marker.setAttribute("aria-valuenow", String(Math.round(time)));
        dom.freehandRecordStatus.textContent = `Adjusting event · ${formatTime(time)} / ${formatTime(app.freehandRecordingDuration)}`;
    };

    const commitMarkerEdit = (focusEventObj = null) => {
        app.freehandEvents.sort((a, b) => a.time - b.time);
        onUpdateUI();
        if (focusEventObj) {
            const nextIdx = app.freehandEvents.indexOf(focusEventObj);
            const nextMarker = nextIdx >= 0 ? dom.freehandTimelineMarkers.children[nextIdx] : null;
            if (nextMarker) nextMarker.focus();
        }
        if (app.freehandTestPlaybackActive) onRestartPlayback();
    };

    dom.freehandTimelineMarkers.addEventListener("pointerdown", e => {
        if (!canEditMarkers()) return;
        const marker = e.target.closest(".timeline-marker");
        if (!marker) return;
        const eventObj = app.freehandEvents[Number(marker.dataset.index)];
        if (!eventObj) return;
        e.preventDefault();
        markerDrag = { marker, eventObj, pointerId: e.pointerId };
        marker.classList.add("is-dragging");
        marker.setPointerCapture(e.pointerId);
        updateDraggedMarker(e.clientX);
    });

    dom.freehandTimelineMarkers.addEventListener("pointermove", e => {
        if (!markerDrag || e.pointerId !== markerDrag.pointerId) return;
        updateDraggedMarker(e.clientX);
    });

    const finishMarkerDrag = e => {
        if (!markerDrag || e.pointerId !== markerDrag.pointerId) return;
        const { marker } = markerDrag;
        marker.classList.remove("is-dragging");
        if (marker.hasPointerCapture(e.pointerId)) marker.releasePointerCapture(e.pointerId);
        markerDrag = null;
        commitMarkerEdit();
    };

    dom.freehandTimelineMarkers.addEventListener("pointerup", finishMarkerDrag);
    dom.freehandTimelineMarkers.addEventListener("pointercancel", finishMarkerDrag);

    dom.freehandTimelineMarkers.addEventListener("keydown", e => {
        if (!canEditMarkers() || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
        const marker = e.target.closest(".freehand-timeline-marker");
        if (!marker) return;
        const eventObj = app.freehandEvents[Number(marker.dataset.index)];
        if (!eventObj) return;
        e.preventDefault();
        const delta = (e.key === "ArrowRight" ? 1 : -1) * (e.shiftKey ? 50 : 10);
        eventObj.time = Math.max(0, Math.min(app.freehandRecordingDuration, eventObj.time + delta));
        commitMarkerEdit(eventObj);
    });
}

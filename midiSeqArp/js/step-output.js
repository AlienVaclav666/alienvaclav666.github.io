import { activeStepState, app, el, isManualNotesMode } from "./state.js";
import { activeTestOscillators, playFreq } from "./audio.js";
import { notesForStep } from "./patterns.js";

export const ghostOffsetMs = () => 60000 / Number(el("tempo").value) / 4;
export const ghostLeadMs = (state = activeStepState()) => state.ghostProb > 0 ? ghostOffsetMs() : 0;

function ghostSlotFree(pat, idx, startU, endU) {
    const reach = Math.ceil(Math.max(Math.abs(startU), Math.abs(endU))) + 1;
    for (let j = -reach; j <= reach; j++) {
        if (j === 0 || !pat[((idx + j) % pat.length + pat.length) % pat.length]) continue;
        if (startU < j + 0.85 && endU > j) return false;
    }
    return true;
}

export function emitStepHit(notes, schTime, gateMs, gainScale = 1, velocityScale = 1) {
    const safeTime = Math.max(performance.now() + 2, schTime);
    if (app.testPlaybackActive) {
        const gain = 0.16 * gainScale;
        if (isManualNotesMode()) {
            notes.forEach(n => playFreq(440 * Math.pow(2, (n.number - 69) / 12), safeTime, gateMs, activeTestOscillators, gain));
        } else {
            playFreq(261.63, safeTime, gateMs, activeTestOscillators, gain);
        }
    } else if (app.activeOutput) {
        notes.forEach(n => {
            const tok = ++app.noteToken;
            const off = safeTime + gateMs;
            const vel = Math.max(1, Math.min(127, Math.round(n.velocity * velocityScale)));
            app.activeOutput.send([0x90 | n.channel, n.number, vel], safeTime);
            app.activeOutput.send([0x80 | n.channel, n.number, 0], off);
            const timer = window.setTimeout(() => app.activeOutputNotes.delete(tok), Math.max(0, off - performance.now()) + 20);
            app.activeOutputNotes.set(tok, { ...n, timer });
        });
    }
}

export function scheduleStep(idx, schTime, dur, step) {
    const state = activeStepState();
    const { pattern: pat, modifiers, humanizeMs, ghostProb } = state;
    if (!pat[idx]) return;
    const notes = isManualNotesMode() || !app.testPlaybackActive ? notesForStep(idx, step) : [];
    const mod = modifiers[idx];
    const hitTime = schTime + mod.offset * humanizeMs;
    const hasGhost = ghostProb > 0 && mod.ghost < ghostProb;

    if (!hasGhost) {
        emitStepHit(notes, hitTime, dur * 0.85, 1, 1);
        return;
    }

    const g = ghostOffsetMs();
    const u = g / dur;
    const ghostGate = Math.min(g * 0.75, dur * 0.45);
    const gateU = ghostGate / dur;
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

export function cancelScheduledOutput() {
    if (!app.activeOutput) {
        for (const n of app.activeOutputNotes.values()) window.clearTimeout(n.timer);
        app.activeOutputNotes.clear();
        return;
    }
    if (typeof app.activeOutput.clear === "function") app.activeOutput.clear();
    const toRelease = new Map();
    for (const [tok, n] of app.activeOutputNotes) {
        window.clearTimeout(n.timer);
        toRelease.set(`${n.channel}:${n.number}`, n);
        app.activeOutputNotes.delete(tok);
    }
    for (const n of toRelease.values()) {
        app.activeOutput.send([0x80 | n.channel, n.number, 0]);
    }
}

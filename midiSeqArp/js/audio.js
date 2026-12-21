let testAudioContext = null;

export const activeTestOscillators = new Set();
export const freehandTestOscillators = new Set();

export async function prepareTestAudio() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) throw new Error("Web Audio unsupported.");
    const wasCold = !testAudioContext || testAudioContext.state !== "running";
    if (!testAudioContext) testAudioContext = new AC();
    if (testAudioContext.state !== "running") await testAudioContext.resume();
    if (wasCold) await new Promise(resolve => window.setTimeout(resolve, 40));
}

export function playFreq(freq, schTime, durMs, oscSet = activeTestOscillators, peakGain = 0.16) {
    if (!testAudioContext || testAudioContext.state !== "running") return;
    const osc = testAudioContext.createOscillator();
    const gain = testAudioContext.createGain();
    const start = testAudioContext.currentTime + Math.max(0.005, (schTime - performance.now()) / 1000);
    const dur = Math.max(0.025, durMs / 1000);

    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, start);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(peakGain, start + 0.01);
    gain.gain.setValueAtTime(peakGain, start + Math.max(0.02, dur - 0.02));
    gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);

    osc.connect(gain);
    gain.connect(testAudioContext.destination);
    osc.onended = () => {
        oscSet.delete(osc);
        osc.disconnect();
        gain.disconnect();
    };
    oscSet.add(osc);
    osc.start(start);
    osc.stop(start + dur);
}

export const stopAudition = set => {
    set.forEach(o => {
        try { o.stop(); } catch {}
    });
    set.clear();
};

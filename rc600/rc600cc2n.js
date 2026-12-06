let midiAccess = null;
let activeInput = null;
let activeOutput = null;
const totalRules = 10;
const NOTE_DURATION_MS = 100;
const noteNames = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

function getNoteSelectOptions() {
    return Array.from({ length: 128 }, (_, i) =>
        `<option value="${i}">${noteNames[i % 12]}${Math.floor(i / 12) - 1} (MIDI ${i})</option>`
    ).join("");
}
const templateSettings = {
    globalVolume: 100,
    volumeRandomization: 10,
    rules: [
        { inCC: 1, outType: "NOTE", outNote: 38, outCC: 0 },
        { inCC: 5, outType: "NOTE", outNote: 38, outCC: 0 },
        { inCC: 6, outType: "NOTE", outNote: 41, outCC: 0 },
        { inCC: 8, outType: "NOTE", outNote: 69, outCC: 0 },
        { inCC: 0, outType: "NOTE", outNote: 0, outCC: 0 },
        { inCC: 0, outType: "NOTE", outNote: 0, outCC: 0 },
        { inCC: 0, outType: "NOTE", outNote: 0, outCC: 0 },
        { inCC: 0, outType: "NOTE", outNote: 0, outCC: 0 },
        { inCC: 0, outType: "NOTE", outNote: 0, outCC: 0 },
        { inCC: 0, outType: "NOTE", outNote: 0, outCC: 0 }
    ]
};

const statusDiv = document.getElementById('status');
const midiInSelect = document.getElementById('midiIn');
const midiOutSelect = document.getElementById('midiOut');
const matrixContainer = document.getElementById('mappingMatrix');
const logBox = document.getElementById('log');
const el = id => document.getElementById(id);

const noteOptionsHTML = getNoteSelectOptions();
el('globalVolume').value = templateSettings.globalVolume;
el('volumeRandomization').value = String(templateSettings.volumeRandomization);

for (let i = 0; i < totalRules; i++) {
    const rule = templateSettings.rules[i] || {};
    matrixContainer.insertAdjacentHTML('beforeend', `
        <div class="settings-card mapping-rule" id="rule-card-${i}">
            <h3>Rule ${i + 1}</h3>
            <div class="mapping-rule__fields">
                <div>
                    <label>Input CC#:</label>
                    <input type="number" id="inCC-${i}" min="0" max="127" value="${rule.inCC ?? i}">
                </div>
                <div>
                    <label>Output type:</label>
                    <select id="outType-${i}" onchange="updateRuleUI(${i})">
                        <option value="NOTE" ${rule.outType === "NOTE" ? 'selected' : ''}>Note (Note ON/OFF)</option>
                        <option value="CC" ${rule.outType === "CC" ? 'selected' : ''}>Other CC</option>
                    </select>
                </div>
            </div>

            <div class="mapping-rule__output" id="row-note-${i}">
                <label>Output Note:</label>
                <select id="outNote-${i}">${noteOptionsHTML}</select>
            </div>

            <div class="mapping-rule__output" id="row-cc-${i}" hidden>
                <label>Output CC#:</label>
                <input type="number" id="outCC-${i}" min="0" max="127" value="${rule.outCC ?? i + 10}">
            </div>

            <div class="mapping-rule__output" id="row-volume-${i}">
                <label for="outVolume-${i}">Note velocity (0–127):</label>
                <input type="number" id="outVolume-${i}" min="0" max="127" value="" placeholder="Default">
            </div>
        </div>
    `);
    el(`outNote-${i}`).value = rule.outNote ?? (i === 0 ? 57 : i === 1 ? 71 : 60);
}
function updateRuleUI(i) {
    const isNote = el(`outType-${i}`).value === "NOTE";
    el(`row-note-${i}`).hidden = !isNote;
    el(`row-cc-${i}`).hidden = isNote;
    el(`row-volume-${i}`).hidden = !isNote;
}

for (let i = 0; i < totalRules; i++) { updateRuleUI(i); }

function randomizeNoteVelocity(volume) {
    const range = parseInt(el('volumeRandomization').value, 10);
    const variation = Math.floor(Math.random() * ((range * 2) + 1)) - range;
    return Math.max(0, Math.min(127, volume + variation));
}

function log(message) {
    const time = new Date().toLocaleTimeString();
    logBox.innerHTML = `[${time}] ${message}<br>` + logBox.innerHTML;
}
if (navigator.requestMIDIAccess) {
    navigator.requestMIDIAccess({ sysex: false }).then(onMIDISuccess, onMIDIFailure);
} else {
    statusDiv.innerText = "Error: This browser does not support the Web MIDI API.";
}

function onMIDISuccess(midi) {
    midiAccess = midi;
    statusDiv.innerText = "Web MIDI API ready. Connect your USB controller.";
    statusDiv.classList.add('is-connected');
    updateDevices();
    midiAccess.onstatechange = updateDevices;
}

function onMIDIFailure(msg) { statusDiv.innerText = "MIDI error: " + msg; }

function updateDevices() {
    const selectedInputId = midiInSelect.value || (activeInput && activeInput.id) || "";
    const selectedOutputId = midiOutSelect.value || (activeOutput && activeOutput.id) || "";
    midiInSelect.innerHTML = '<option value="">Select input...</option>';
    midiOutSelect.innerHTML = '<option value="">Select output...</option>';
    for (const input of midiAccess.inputs.values()) {
        midiInSelect.innerHTML += `<option value="${input.id}">${input.name}</option>`;
    }
    for (const output of midiAccess.outputs.values()) {
        midiOutSelect.innerHTML += `<option value="${output.id}">${output.name}</option>`;
    }

    const input = midiAccess.inputs.get(selectedInputId);
    if (input) {
        midiInSelect.value = input.id;
        if (activeInput && activeInput !== input) activeInput.onmidimessage = null;
        activeInput = input;
        activeInput.onmidimessage = handleMIDIMessage;
    } else {
        if (activeInput) activeInput.onmidimessage = null;
        activeInput = null;
    }

    activeOutput = midiAccess.outputs.get(selectedOutputId) || null;
    if (activeOutput) midiOutSelect.value = activeOutput.id;
}

midiInSelect.addEventListener('change', (e) => {
    if (activeInput) activeInput.onmidimessage = null;
    activeInput = midiAccess.inputs.get(e.target.value);
    if (activeInput) {
        activeInput.onmidimessage = handleMIDIMessage;
        log(`Input: ${activeInput.name}`);

        const outputs = Array.from(midiAccess.outputs.values());
        const matchingOutput = outputs.find(output => output.id === activeInput.id)
            || outputs.find(output =>
                output.name === activeInput.name &&
                output.manufacturer === activeInput.manufacturer
            )
            || outputs.find(output => output.name === activeInput.name);

        if (matchingOutput) {
            midiOutSelect.value = matchingOutput.id;
            activeOutput = matchingOutput;
            log(`Output set automatically: ${activeOutput.name}`);
        } else {
            midiOutSelect.value = "";
            activeOutput = null;
            log(`No matching output found for device: ${activeInput.name}`);
        }
    } else {
        activeOutput = null;
        midiOutSelect.value = "";
    }
});

midiOutSelect.addEventListener('change', (e) => {
    activeOutput = midiAccess.outputs.get(e.target.value);
    if (activeOutput) log(`Output: ${activeOutput.name}`);
});
function handleMIDIMessage(event) {
    const data = event.data;
    const cmd = data[0] & 0xf0;
    const channel = data[0] & 0x0f;

    if (cmd === 0xB0) {
        const ccNumber = data[1];
        const ccValue = data[2];

        log(`📥 CC ${ccNumber} | Value: ${ccValue}`);
        for (let i = 0; i < totalRules; i++) {
            const targetInCC = parseInt(el(`inCC-${i}`).value);
            if (ccNumber === targetInCC) {
                const outType = el(`outType-${i}`).value;
                if (!activeOutput) return;

                if (outType === "CC") {
                    const outCCNumber = parseInt(el(`outCC-${i}`).value);
                    activeOutput.send([0xB0 | channel, outCCNumber, ccValue]);
                    log(`👉 CC output: ${outCCNumber} | Value: ${ccValue}`);
                } else if (outType === "NOTE") {
                    if (ccValue > 0) {
                        const noteNumber = parseInt(el(`outNote-${i}`).value);
                        const customVolume = el(`outVolume-${i}`).value.trim();
                        const globalVolume = parseInt(el('globalVolume').value);
                        const volumeValue = customVolume === ""
                            ? (Number.isFinite(globalVolume) ? globalVolume : 100)
                            : parseInt(customVolume);
                        const baseVelocity = Math.max(0, Math.min(127, Number.isFinite(volumeValue) ? volumeValue : 100));
                        const velocity = randomizeNoteVelocity(baseVelocity);

                        if (velocity === 0) {
                            log(`🔇 Note ${noteNumber} skipped (velocity: 0)`);
                            return;
                        }

                        activeOutput.send([0x90 | channel, noteNumber, velocity]);
                        log(`🎵 NOTE ON: ${noteNumber} (CC: ${ccValue}, Vel: ${velocity}) [Duration: ${NOTE_DURATION_MS}ms]`);

                        setTimeout(() => {
                            if (activeOutput) {
                                activeOutput.send([0x80 | channel, noteNumber, 0]);
                                log(`🔇 NOTE OFF: ${noteNumber}`);
                            }
                        }, NOTE_DURATION_MS);
                    }
                }
                return;
            }
        }
    }
    if (activeOutput) {
        activeOutput.send(data);
    }
}

if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
        navigator.serviceWorker.register("./sw.js").catch(error => {
            console.error("Service worker registration failed:", error);
        });
    });
}

import { app, setStatus } from "./js/state.js";
import { registerMetronomeDependencies, updateMetronomeNotes } from "./js/metronome.js";
import { updateEuclideanPattern } from "./js/patterns.js";
import { registerSchedulerDependencies } from "./js/scheduler.js";
import { registerClockDependencies } from "./js/midi-clock.js";
import { handleMIDIMessage, registerMessageDependencies } from "./js/midi-messages.js";
import { registerDeviceDependencies, updateDevices } from "./js/midi-devices.js";
import { bindFreehandEvents, registerFreehandDependencies } from "./js/freehand.js";
import { updateManualNotes, updateTransportStatus, updateTransportUI } from "./js/ui-sync.js";
import { bindModeEvents } from "./js/ui-mode-events.js";
import { bindSetupEvents } from "./js/ui-setup-events.js";
import { bindMidiEvents } from "./js/ui-midi-events.js";
import { log } from "./js/state.js";

registerMetronomeDependencies({ updateTransportStatus });
registerSchedulerDependencies({ updateTransportUI, log });
registerClockDependencies({ updateTransportUI, log });
registerMessageDependencies({ updateTransportUI, log });
registerDeviceDependencies({ updateTransportUI, log, handleMIDIMessage });
registerFreehandDependencies({ updateTransportUI, updateTransportStatus });

bindModeEvents();
bindSetupEvents();
bindMidiEvents();
bindFreehandEvents();

updateMetronomeNotes();
updateEuclideanPattern(false);
updateManualNotes(false);

if (navigator.requestMIDIAccess) {
    navigator.requestMIDIAccess({ sysex: false })
        .then(access => {
            app.midiAccess = access;
            updateDevices();
            app.midiAccess.onstatechange = updateDevices;
        })
        .catch(e => setStatus(`MIDI error: ${e.message || e}`, false));
} else {
    setStatus("Web MIDI API unsupported.", false);
}

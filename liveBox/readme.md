HYBRID MIDI GROOVEBOX, 4-TRACK LOOPER & DJ MIXER (ARCHITECTURE V2.2)

A standalone, cross-platform modular audio engine built in Pure Data (Pd) Vanilla utilizing Mutable Instruments Plaits (else/plaits~) C++ DSP models. Designed for low-latency live performance on single-board computers (Raspberry Pi OS), mobile environments (libpd for Android/iOS), web browsers (WebPd), and desktop workstations (Windows/macOS).

======================================================================
1. SYSTEM ARCHITECTURE & SIGNAL FLOW
======================================================================

All modules communicate via wireless audio (throw~/catch~, s~/r~) and control (s/r) buses, decoupling the DSP audio core from any hardware controller or visual UI layer.

Signal Chain Overview:
1. Control Layer (MIDI / UI) sends Notes, CC, Program Change, and TAP Tempo into [clock_core.pd], [main.pd], and [preset_core.pd].
2. [clock_core.pd] broadcasts floating-point BPM (gbox_bpm), beat pulses (gbox_beat), and bar triggers (gbox_bar) to the looper, LFOs, and FX rack.
3. [main.pd] routes incoming MIDI messages to [clone voice 32], handling note-splitting and block CC decoding for percussion, legato logic for mono/poly synths, and dual 8-voice polyphonic allocation.
4. [preset_core.pd] tracks parameter states (gbox_state_tracker) and handles Save/Recall operations across persistent text files (drum_kits.txt and synth_presets.txt).
5. [clone voice 32] outputs summed live audio to [looper_core.pd] and directly to [mixer_core.pd].
6. [looper_core.pd] records bar-quantized loops into 4 tracks (with Overdub/Replace and selectable inputs) and outputs two summed stereo pairs: Deck A (Tracks 1+2) and Deck B (Tracks 3+4).
7. [mixer_core.pd] blends Deck A and Deck B via Crossfader, mixes Live Synths and Microphone directly to the master bus, routes Aux FX sends to [fx_core.pd], and applies a bipolar Master Sweep Filter before [dac~].

======================================================================
2. MODULAR FILE STRUCTURE
======================================================================

Keep all 7 patch files and 2 data files inside the same project directory and launch main.pd:

1. main.pd: Master MIDI router, block CC percussion decoder, legato processor, voice allocator ([clone voice 32]), and module loader.
2. voice.pd: Single Plaits synthesis instance featuring velocity-sensitive LPG, custom Attack envelope, tempo-syncable LFO, 7-mode analog drift simulator, and [switch~] DSP auto-sleep.
3. clock_core.pd: Central metronome generating floating-point BPM (gbox_bpm), beat pulses (gbox_beat), and measure triggers (gbox_bar) with TAP Tempo.
4. preset_core.pd: Central memory manager storing 10 full 8-voice Drum Kits and 4 presets per melodic/poly synthesizer with automatic disk persistence.
5. looper_core.pd: 4-track bar-quantized audio recorder supporting Overdub/Replace modes, selectable input routing (any synth zone or mic), and pair summing (Tracks 1+2 and Tracks 3+4).
6. mixer_core.pd: 4-channel DJ performance console (Deck A, Deck B, Live Synths, Microphone) with crossfader, 2-band EQs, Aux FX sends, and bipolar Master Filter Sweep.
7. fx_core.pd: Wireless auxiliary effects rack providing a BPM-synced feedback delay and stereo reverb.
8. drum_kits.txt: Persistent storage file for 10 full 8-voice Drum Kits (create empty file before first run).
9. synth_presets.txt: Persistent storage file for 40 melodic/poly presets (create empty file before first run).

======================================================================
3. 32-VOICE SYNTHESIS MATRIX ([clone voice 32])
======================================================================

The 32 independent Plaits engines are strictly isolated into four performance zones:

- Percussion Bank (Voice IDs 0 - 7):
  MIDI Channel 1. Note-split across MIDI Notes 36 - 43. Uses Block CC Addressing (CC 10 - 41 on Ch 1) so each of the 8 drum voices has completely independent parameters.
- Mono Melodic Synths (Voice IDs 8 - 15):
  MIDI Channels 2 - 9 (1 voice per MIDI channel). Supports true legato (overlapping notes update pitch without re-triggering the LPG envelope).
- Polyphonic Synth A (Voice IDs 16 - 23):
  MIDI Channel 15. Identical 8-voice [poly 8 1] architecture with legato/note-off protection. Supports any Plaits synthesis engine.
- Polyphonic Synth B (Voice IDs 24 - 31):
  MIDI Channel 16. Identical 8-voice [poly 8 1] architecture with legato/note-off protection for two-handed polyphonic playing.

Per-Voice DSP Features (voice.pd):
- Velocity-Sensitive LPG + Attack: Incoming note velocity (0-127 scaled to 0.0-1.0) drives the Plaits trigger input, naturally darkening quiet notes via the virtual vactrol Low Pass Gate. Extended with a [line~] Attack stage.
- LFO Matrix: Independent LFO per voice (Sine, Triangle, Sawtooth, Sample & Hold) routable to Pitch, Harmonics, Timbre, or Morph, with Free (Hz) or Clock-Synced rhythmic divisions.
- 7-Mode Analog Drift Simulator:
  Mode 0: Bypass (digital precision).
  Modes 1 - 3: Per-trigger stepped random variations in pitch and timbre (subtle to worn-out vintage).
  Modes 4 - 6: Continuous thermal/voltage Brownian noise modulation (slow warm-up to unstable power supply).
- CPU Optimization ([switch~]): Each voice automatically powers down its DSP processing after its Attack + Decay envelope finishes, reducing idle CPU usage to near 0%.

======================================================================
4. PERCUSSION BLOCK CC ADDRESSING (MIDI CHANNEL 1 ONLY)
======================================================================

On MIDI Channel 1, CC numbers 10 through 41 are divided into 8 blocks of 4 parameters each (Model, Timbre, Morph, Decay) using integer division (div 4) and modulo (mod 4):

- Drum 1 (Voice 0, Note 36): Model = CC 10 | Timbre = CC 11 | Morph = CC 12 | Decay = CC 13
- Drum 2 (Voice 1, Note 37): Model = CC 14 | Timbre = CC 15 | Morph = CC 16 | Decay = CC 17
- Drum 3 (Voice 2, Note 38): Model = CC 18 | Timbre = CC 19 | Morph = CC 20 | Decay = CC 21
- Drum 4 (Voice 3, Note 39): Model = CC 22 | Timbre = CC 23 | Morph = CC 24 | Decay = CC 25
- Drum 5 (Voice 4, Note 40): Model = CC 26 | Timbre = CC 27 | Morph = CC 28 | Decay = CC 29
- Drum 6 (Voice 5, Note 41): Model = CC 30 | Timbre = CC 31 | Morph = CC 32 | Decay = CC 33
- Drum 7 (Voice 6, Note 42): Model = CC 34 | Timbre = CC 35 | Morph = CC 36 | Decay = CC 37
- Drum 8 (Voice 7, Note 43): Model = CC 38 | Timbre = CC 39 | Morph = CC 40 | Decay = CC 41

Note: Global Looper and Mixer CCs in the 20-41 range should be transmitted on MIDI Channels 2-16 to avoid overlapping with Channel 1 drum controls.

======================================================================
5. MELODIC & POLYPHONIC SYNTH CC CONTROLS (CHANNELS 2 - 16)
======================================================================

Sent on the target synthesizer's MIDI channel (Ch 2-9 for Mono, Ch 15 for Poly A, Ch 16 for Poly B):
- CC 10: Timbre (0.0 to 1.0)
- CC 11: Morph (0.0 to 1.0)
- CC 12: Plaits Engine Model (0 - 15)
- CC 80: LPG Attack Time (0 to 3000 ms)
- CC 81: LFO Rate
- CC 82: LFO Amount
- CC 84: Analog Drift Mode (0 - 6)

======================================================================
6. PRESET & DRUM KIT SYSTEM (preset_core.pd)
======================================================================

Stores 12 parameters per voice: model, harmonics, timbre, morph, decay, resonance, att (LPG Attack), lfo_shape, lfo_rate, lfo_amt, lfo_sync, drift.

- Drum Kits (MIDI Channel 1, Voices 0 - 7):
  10 full Drum Kits (Slots 0 - 9). Each kit stores all 96 parameters across all 8 drum voices simultaneously. Saved to disk as drum_kits.txt.
- Synthesizer Presets (MIDI Channels 2 - 9, 15, 16):
  4 presets (Slots 0 - 3) per synthesizer (10 synths x 4 presets = 40 total presets). Saved to disk as synth_presets.txt.
- Recall & Save Logic:
  Recall via MIDI Program Change (PC 0-9 on Ch 1; PC 0-3 on Ch 2-9, 15, 16) or dedicated CC buttons (CC 114-123).
  Hold Store Shift button (CC 118 = 127) + press any Preset/Kit slot to overwrite RAM and save immediately to disk.

======================================================================
7. GLOBAL CLOCK, LOOPER, MIXER & FX CC SPECIFICATION
======================================================================

Central Clock & Effects (clock_core.pd & fx_core.pd):
- CC 100: Master BPM Coarse (60.0 to 180.0 BPM)
- CC 101: Master BPM Fine Tune (+/- 2.0 BPM float precision)
- CC 102: TAP Tempo (Value 127 taps tempo interval)
- CC 110: Delay Feedback (0% to 85%)
- CC 111: Delay Wet Level (0.0 to 1.0)
- CC 112: Reverb Room Size (0.0 to 1.0)
- CC 113: Reverb Wet Level (0.0 to 1.0)

4-Track Quantized Looper (looper_core.pd):
Recording arms on button press and automatically starts/stops on the nearest full measure boundary (gbox_bar).
- Track 1: Record/Overdub = CC 20 | Length (0=1 Bar, 1=2 Bars, 2=4 Bars) = CC 30 | Input Select = CC 34 | Mode (Replace/Overdub) = CC 38 -> Routed to Deck A
- Track 2: Record/Overdub = CC 21 | Length = CC 31 | Input Select = CC 35 | Mode = CC 39 -> Routed to Deck A
- Track 3: Record/Overdub = CC 22 | Length = CC 32 | Input Select = CC 36 | Mode = CC 41 -> Routed to Deck B
- Track 4: Record/Overdub = CC 23 | Length = CC 33 | Input Select = CC 37 | Mode = CC 42 -> Routed to Deck B

4-Channel DJ Performance Mixer (mixer_core.pd):
- Deck A (Looper Tracks 1 + 2): Gain = CC 50 | EQ Low = CC 51 | Level = CC 52 | Aux FX Send = CC 53 -> Crossfader Left (0)
- Deck B (Looper Tracks 3 + 4): Gain = CC 54 | EQ Low = CC 55 | Level = CC 56 | Aux FX Send = CC 57 -> Crossfader Right (127)
- Live Synths (Real-time Mono + Poly A/B): Gain = CC 70 | EQ Low = CC 71 | Level = CC 73 | Aux FX Send = CC 74 -> Bypasses Crossfader (Direct to Master)
- Microphone (Hardware adc~ 1): Gain = CC 60 | EQ Low = CC 61 | Level = CC 63 | Aux FX Send = CC 64 -> Bypasses Crossfader (Direct to Master)
- DJ Crossfader: CC 45 (Blends smoothly between Deck A and Deck B)
- Bipolar Master Sweep Filter: CC 40 (0-63 = Low-Pass Filter sweep, 64 = Neutral Bypass, 65-127 = High-Pass Filter sweep)

======================================================================
6. SETUP & DEPLOYMENT
======================================================================

Desktop Prototyping (Windows / macOS / Linux):
1. Install Pure Data Vanilla (v0.55+).
2. Open Help -> Find Externals, search for "else", and install the package (provides else/plaits~ and else/freeverb~).
3. On Windows, install ASIO4ALL and select ASIO in Media -> Audio Settings for low-latency performance.
4. Open main.pd and enable the DSP checkbox.

Headless Embedded Execution (Raspberry Pi OS):
sudo apt-get update && sudo apt-get install puredata pd-else -y
pd -nogui -rt -audiobuf 5 -alsamidi /path/to/project/main.pd &

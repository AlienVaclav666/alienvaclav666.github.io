# 🎛️ Hybrid MIDI Groovebox, 4-Track Looper & DJ Mixer (Architecture V2.1)

A standalone, cross-platform modular audio engine built in **Pure Data (Pd) Vanilla** utilizing **Mutable Instruments Plaits** (`else/plaits~`) C++ DSP models. Designed for low-latency live performance on single-board computers (Raspberry Pi OS), mobile environments (`libpd` for Android/iOS), web browsers (`WebPd`), and desktop workstations (Windows/macOS).

---

## 🏗️ System Architecture & Signal Flow

All modules communicate via wireless audio (`[throw~]`/`[catch~]`, `[s~]`/`[r~]`) and control (`[s]`/`[r]`) buses, decoupling the DSP audio core from any hardware controller or visual UI layer.


                     ┌─────────────────────────────────────────┐
                     │         CONTROL LAYER (MIDI / UI)       │
                     └────────────────────┬────────────────────┘
                                          │
        ┌─────────────────────────────────┼─────────────────────────────────┐
        │                                 ▼                                 │
        │                   ┌───────────────────────────┐                   │
        │                   │      [clock_core.pd]      │                   │
        │                   │ Float BPM + TAP Tempo     │                   │
        │                   │ Broadcasts: gbox_bpm/bar  │                   │
        │                   └─────────────┬─────────────┘                   │
        │                                 │ (Sync Pulses)                   │
        ▼                                 ▼                                 ▼
┌─────────────────┐               ┌─────────────────┐               ┌─────────────────┐
│    [main.pd]    │               │[looper_core.pd] │               │  [fx_core.pd]   │
│  MIDI Router    │               │ 4-Track Buffers │               │ Synced Delay +  │
│  & Voice Alloc  │               │ Bar-Quantized   │               │ Freeverb Engine │
└────────┬────────┘               │ Overdub/Replace │               └────────▲────────┘
         │                        └────────▲────────┘                        │
         ▼                                 │                                 │
┌─────────────────┐                        │ (Track 1+2 / 3+4 Pairs)         │ (Aux Send/
│[clone voice 32] │                        ▼                                 │  Return)
│ 16x Mono Plaits │──────────────►┌─────────────────┐◄───────────────────────┘
│  8x Poly A      │ (Live Bus)    │ [mixer_core.pd] │
│  8x Poly B      │──────────────►│ Deck A / Deck B │───► [dac~] Stereo Master Out
└─────────────────┘               │ Crossfader + Mic│
                                  └─────────────────┘

---

## 📂 Modular File Structure

Keep all **6 files** inside the same project directory and launch **`main.pd`**:

1. **`main.pd`**: Master MIDI router, voice allocator (`[clone voice 32]`), and module loader.
2. **`voice.pd`**: Single Plaits synthesis instance featuring velocity-sensitive LPG, custom Attack envelope, tempo-syncable LFO, 7-mode analog drift simulator, and `[switch~]` DSP auto-sleep.
3. **`clock_core.pd`**: Central metronome generating floating-point BPM (`gbox_bpm`), beat pulses (`gbox_beat`), and measure triggers (`gbox_bar`) with TAP Tempo.
4. **`looper_core.pd`**: 4-track bar-quantized audio recorder supporting Overdub/Replace modes, selectable input routing, and stereo pair summing (Tracks 1+2 and Tracks 3+4).
5. **`mixer_core.pd`**: 4-channel DJ performance console (Deck A, Deck B, Live Synths, Microphone) with crossfader, 2-band EQs, Aux FX sends, and bipolar Master Filter Sweep.
6. **`fx_core.pd`**: Wireless auxiliary effects rack providing a BPM-synced feedback delay and stereo reverb.

---

## 🎹 32-Voice Synthesis Matrix (`[clone voice 32]`)

The 32 independent Plaits engines are strictly isolated into three performance zones:

| Zone | Voice IDs | MIDI Channel | Allocation Behavior | Intended Use |
| **Percussion Bank (8x)** | `0 - 7` | **Channel 1** | Note-split (MIDI Notes `36 - 43`) | Individual drum synthesis models with isolated per-voice CC parameters |
| **Mono Melodic (8x)** | `8 - 15` | **Channels 2 - 9** | 1 voice per MIDI channel (Legato) | Independent monophonic basslines, leads, and acid sequences |
| **Polyphonic Synth A** | `16 - 23` | **Channel 15** | 8-voice `[poly 8 1]` allocator | Defaulted to Plaits Model 6 (Chord Generator) or lush pads |
| **Polyphonic Synth B** | `24 - 31` | **Channel 16** | 8-voice `[poly 8 1]` allocator | Traditional two-handed polyphonic keyboard playing |

### Per-Voice DSP Features (`voice.pd`)
* **Velocity-Sensitive LPG + Attack:** Incoming note velocity (`0–127` scaled to `0.0–1.0`) drives the Plaits trigger input, naturally darkening quiet notes via the virtual vactrol Low Pass Gate. Extended with a `[line~]` Attack stage.
* **LFO Matrix:** Each voice contains an independent LFO (Sine, Triangle, Sawtooth, Sample & Hold) routable to Pitch, Harmonics, Timbre, or Morph, with Free (Hz) or Clock-Synced rhythmic divisions.
* **7-Mode Analog Drift Simulator:**
  * `0`: Bypass (digital precision).
  * `1 - 3`: Per-trigger stepped random variations in pitch and timbre (subtle to worn-out vintage).
  * `4 - 6`: Continuous thermal/voltage Brownian noise modulation (slow warm-up to unstable power supply).
* **CPU Optimization (`[switch~]`):** Each voice automatically powers down its DSP processing after its Attack + Decay envelope finishes, reducing idle CPU usage to near 0%.

---

## 🎛️ Complete MIDI Control Specification

### 1. Central Clock & Effects (`clock_core.pd` & `fx_core.pd`)

| Parameter | MIDI CC | Range / Behavior |
| **Master BPM Coarse** | **CC 100** | `60.0` to `180.0` BPM |
| **Master BPM Fine Tune** | **CC 101** | `±2.0` BPM (float precision) |
| **TAP Tempo** | **CC 102** | Value `127` taps tempo interval |
| **Delay Feedback** | **CC 110** | `0%` to `85%` |
| **Delay Wet Level** | **CC 111** | `0.0` to `1.0` |
| **Reverb Room Size** | **CC 112** | `0.0` to `1.0` |
| **Reverb Wet Level** | **CC 113** | `0.0` to `1.0` |

### 2. 4-Track Quantized Looper (`looper_core.pd`)
Recording arms on button press and automatically starts/stops on the nearest full measure boundary (`gbox_bar`).

| Track | Record / Overdub Gate | Loop Length (`0`=1 Bar, `1`=2 Bars, `2`=4 Bars) | Output Bus Assignment |
| **Track 1** | **CC 20** | **CC 30** | Summed to **Deck A** (Mixer Ch 1) |
| **Track 2** | **CC 21** | **CC 31** | Summed to **Deck A** (Mixer Ch 1) |
| **Track 3** | **CC 22** | **CC 32** | Summed to **Deck B** (Mixer Ch 2) |
| **Track 4** | **CC 23** | **CC 33** | Summed to **Deck B** (Mixer Ch 2) |

### 3. 4-Channel DJ Performance Mixer (`mixer_core.pd`)

| Channel Strip | Input Source | Gain | EQ Low | Level Fader | Aux FX Send | Crossfader Routing |
| **Deck A** | Looper Tracks 1 + 2 | **CC 50** | **CC 51** | **CC 52** | **CC 53** | Crossfader Left (`0`) |
| **Deck B** | Looper Tracks 3 + 4 | **CC 54** | **CC 55** | **CC 56** | **CC 57** | Crossfader Right (`127`) |
| **Live Synths** | Real-time Mono + Poly A/B | **CC 70** | **CC 71** | **CC 73** | **CC 74** | Bypasses Crossfader (Direct to Master) |
| **Microphone** | Hardware Input (`adc~ 1`) | **CC 60** | **CC 61** | **CC 63** | **CC 64** | Bypasses Crossfader (Direct to Master) |

* **DJ Crossfader:** **CC 45** (Blends smoothly between Deck A and Deck B).
* **Bipolar Master Sweep Filter:** **CC 40** (`0–63` = Low-Pass Filter sweep, `64` = Neutral Bypass, `65–127` = High-Pass Filter sweep).

---

## 🚀 Setup & Deployment

### Desktop Prototyping (Windows / macOS / Linux)
1. Install **Pure Data Vanilla** (v0.55+).
2. Open **Help -> Find Externals**, search for **`else`**, and install the package (provides `else/plaits~` and `else/freeverb~`).
3. On Windows, install **ASIO4ALL** and select **ASIO** in **Media -> Audio Settings** for low-latency performance.
4. Open **`main.pd`** and enable the **DSP** checkbox.

### Headless Embedded Execution (Raspberry Pi OS)
```bash
sudo apt-get update && sudo apt-get install puredata pd-else -y
pd -nogui -rt -audiobuf 5 -alsamidi /path/to/project/main.pd &
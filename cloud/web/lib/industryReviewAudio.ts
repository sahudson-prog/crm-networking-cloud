"use client";

const key = "coffeecito:industry-review-sound";
const clips = {
  yes: "/audio/asignar-industrias/Si-taza.wav",
  no: "/audio/asignar-industrias/No-tuc.wav",
};
type Clip = keyof typeof clips;

let context: AudioContext | undefined;
const buffers: Partial<Record<Clip, Promise<AudioBuffer | null>>> = {};

export function readIndustrySound(): boolean {
  try { return window.localStorage.getItem(key) !== "off"; }
  catch { return true; }
}

export function writeIndustrySound(enabled: boolean): void {
  try { window.localStorage.setItem(key, enabled ? "on" : "off"); }
  catch { /* The current session keeps the preference if storage is unavailable. */ }
}

// Call directly from a user gesture, before navigation or any awaited save.
export function prepareIndustryAudio(): void {
  try {
    const Context = window.AudioContext ?? (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Context) return;
    const client = context ??= new Context();
    if (client.state !== "running") void client.resume().catch(() => {});
    for (const clip of Object.keys(clips) as Clip[]) {
      buffers[clip] ??= fetch(clips[clip])
        .then(response => response.ok ? response.arrayBuffer() : Promise.reject())
        .then(bytes => client.decodeAudioData(bytes))
        .catch(() => { delete buffers[clip]; return null; });
    }
  } catch { /* Autoplay or Web Audio may be unavailable. Never block the game. */ }
}

export function playIndustryAudio(clip: Clip): void {
  const client = context;
  if (!client) return;
  void buffers[clip]?.then(buffer => {
    if (!buffer || client.state !== "running" || !readIndustrySound()) return;
    const source = client.createBufferSource();
    source.buffer = buffer;
    source.connect(client.destination);
    source.start();
  }).catch(() => {});
}

export function playIndustryClosure(): void {
  try {
    const client = context;
    if (!client || client.state !== "running" || !readIndustrySound()) return;
    const buffer = client.createBuffer(1, Math.round(client.sampleRate * 0.76), client.sampleRate);
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < samples.length; i++) {
      const t = i / client.sampleRate;
      const note = (frequency: number, start: number, duration: number) => {
        const phase = t - start;
        if (phase < 0 || phase >= duration) return 0;
        const envelope = Math.min(phase / 0.018, 1) * (1 - phase / duration) ** 2;
        return Math.sin(2 * Math.PI * frequency * phase) * envelope;
      };
      samples[i] = (note(523.25, 0, 0.47) + note(659.25, 0.20, 0.56)) * 0.075;
    }
    const source = client.createBufferSource();
    source.buffer = buffer;
    source.connect(client.destination);
    source.start();
  } catch { /* Sound must never block a transition. */ }
}

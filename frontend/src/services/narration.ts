import type { Doc, Track } from "../service";
// Build positions from stable shot IDs each time, so moves and retiming never detach speech.
export function playbackTracks(doc: Doc): Track[] {
  let start = 0;
  const narration: Track[] = [];
  for (const shot of doc.shots) {
    const audio = shot.narration;
    const length = audio ? Math.min(audio.duration, Math.max(0, shot.sec - 0.1)) : 0;
    if (audio?.key && length > 0) narration.push({
      id: "narration-" + shot.id + "-" + audio.key,
      key: audio.key, kind: "旁白", name: shot.title || "镜头旁白",
      start: Math.round((start + 0.1) * 100) / 100, trim: 0, end: length,
      duration: audio.duration, volume: 100, mute: false,
      fadeIn: 0, fadeOut: 0, peaks: [],
    });
    start += shot.sec;
  }
  return [...(doc.tracks || []), ...narration];
}
export const narrationLength = (duration: number) => Math.ceil((duration + 0.3) * 100) / 100;

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    sharedAudioCtx = new AudioCtx();
  }
  return sharedAudioCtx;
}

/**
 * Call inside a user gesture (e.g., clicking "Solve Exam Question") so browsers
 * permit playing the completion chime once the async request finishes.
 */
export function unlockNotificationAudio(): void {
  try {
    const ctx = getAudioContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume();
    }
  } catch {
    // Ignore audio initialization failures
  }
}

/**
 * Plays a gentle, warm ascending triad chime (C5 -> E5 -> G5) when solving completes.
 */
export function playCompletionChime(): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    const triggerNotes = () => {
      const now = ctx.currentTime;
      const notes = [
        { freq: 523.25, delay: 0, duration: 0.48, gain: 0.12 }, // C5
        { freq: 659.25, delay: 0.12, duration: 0.52, gain: 0.11 }, // E5
        { freq: 783.99, delay: 0.25, duration: 0.72, gain: 0.1 }, // G5
      ];

      for (const note of notes) {
        const osc = ctx.createOscillator();
        const overtone = ctx.createOscillator();
        const env = ctx.createGain();
        const overtoneGain = ctx.createGain();

        osc.type = 'sine';
        osc.frequency.setValueAtTime(note.freq, now + note.delay);

        // Soft octave harmonic for a subtle desk-bell shimmer
        overtone.type = 'triangle';
        overtone.frequency.setValueAtTime(note.freq * 2, now + note.delay);
        overtoneGain.gain.setValueAtTime(0.18, now + note.delay);

        env.gain.setValueAtTime(0.0001, now + note.delay);
        env.gain.exponentialRampToValueAtTime(note.gain, now + note.delay + 0.025);
        env.gain.exponentialRampToValueAtTime(0.0001, now + note.delay + note.duration);

        osc.connect(env);
        overtone.connect(overtoneGain);
        overtoneGain.connect(env);
        env.connect(ctx.destination);

        osc.start(now + note.delay);
        overtone.start(now + note.delay);
        osc.stop(now + note.delay + note.duration + 0.03);
        overtone.stop(now + note.delay + note.duration + 0.03);
      }
    };

    if (ctx.state === 'suspended') {
      void ctx.resume().then(triggerNotes).catch(() => {});
    } else {
      triggerNotes();
    }
  } catch {
    // Ignore audio playback errors
  }
}

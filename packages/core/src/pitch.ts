const A4_MIDI = 69;

/** Equal-tempered frequency of a (possibly fractional) MIDI note. */
export function midiToHz(midi: number, a4Hz = 440): number {
  return a4Hz * 2 ** ((midi - A4_MIDI) / 12);
}

/** Fractional MIDI note for a frequency; the decimals are cents / 100. */
export function hzToMidi(hz: number, a4Hz = 440): number {
  return A4_MIDI + 12 * Math.log2(hz / a4Hz);
}

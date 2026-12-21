//! Pitch and onset detection, shared by the browser (WASM) and native tools.

/// Number of samples needed to hold `periods` full cycles of `min_hz`.
pub fn window_len(sample_rate: f32, min_hz: f32, periods: f32) -> usize {
    (sample_rate / min_hz * periods).ceil() as usize
}

/// C ABI entry point for the AudioWorklet.
#[unsafe(no_mangle)]
pub extern "C" fn bassup_window_len(sample_rate: f32, min_hz: f32, periods: f32) -> u32 {
    window_len(sample_rate, min_hz, periods) as u32
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_window_holds_two_periods_of_the_lowest_pilot_note() {
        let b_flat_0 = 29.135;
        assert!(window_len(48_000.0, b_flat_0, 2.0) <= 4096);
    }

    #[test]
    fn lower_notes_need_longer_windows() {
        assert!(window_len(48_000.0, 30.0, 2.0) > window_len(48_000.0, 60.0, 2.0));
    }
}

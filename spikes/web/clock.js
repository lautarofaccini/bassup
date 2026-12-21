// The worklet has no high resolution clock: this worker publishes microseconds.
self.onmessage = ({ data }) => {
  const clock = new Int32Array(data);
  for (;;) Atomics.store(clock, 0, performance.now() * 1000);
};

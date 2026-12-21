let worker;
window.acked = 0;

/** Same guard the app would use: sahpool allows a single tab. */
window.lock = () =>
  new Promise((resolve) => {
    navigator.locks.request("bassup-db", { ifAvailable: true }, (lock) => {
      resolve(!!lock);
      return lock ? new Promise(() => {}) : undefined;
    });
  });

window.call = (op, args = {}) => {
  worker ??= new Worker("/db-worker.js", { type: "module" });
  return new Promise((resolve, reject) => {
    worker.onmessage = ({ data }) => {
      if (data.ack) {
        window.acked = data.ack;
        window.onAck?.(data.ack);
      } else if (data.error) reject(new Error(data.error));
      else resolve(data.result);
    };
    worker.onerror = (e) => reject(new Error(e.message));
    worker.postMessage({ op, args });
  });
};
window.ready = true;

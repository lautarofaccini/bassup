export interface Camera {
  readonly deviceId: string;
  readonly label: string;
  readonly stream: MediaStream;
  close(): void;
}

/** Frets need detail, and fingers move fast. */
const VIDEO = { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } };

export async function openCamera(deviceId: string): Promise<Camera> {
  const open = (device: MediaTrackConstraints) =>
    navigator.mediaDevices.getUserMedia({ video: { ...VIDEO, ...device } });
  // Next to a phone, the player looks at the screen.
  const usual = { facingMode: { ideal: "user" } };
  const stream = await (deviceId
    ? open({ deviceId: { exact: deviceId } }).catch((error: Error) => {
        // It may be unplugged. Any other error would repeat itself.
        if (error.name !== "OverconstrainedError" && error.name !== "NotFoundError") throw error;
        return open(usual);
      })
    : open(usual));
  const [track] = stream.getVideoTracks();
  return {
    deviceId: track?.getSettings().deviceId ?? "",
    label: track?.label ?? "",
    stream,
    close: () => {
      for (const each of stream.getTracks()) each.stop();
    },
  };
}

export async function listCameras(): Promise<MediaDeviceInfo[]> {
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices.filter(({ kind }) => kind === "videoinput");
}

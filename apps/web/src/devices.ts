import { isDesktop, nativeDevices } from "@bassup/audio";
import { setSettings, settings } from "./settings.ts";

export type DeviceKind = "microphone" | "camera";
export type Devices = readonly (readonly [id: string, name: string])[];

const ID = { microphone: "deviceId", camera: "cameraId" } as const;
const NAME = { microphone: "deviceName", camera: "cameraName" } as const;

/** The browser repeats the one of the system under these names. */
const REPEATED = ["default", "communications"];

/** Names are only known after the permission was given once. */
export async function findDevices(kind: DeviceKind): Promise<Devices> {
  if (kind === "microphone" && isDesktop()) {
    return (await nativeDevices()).map(({ id, name }) => [id, name]);
  }
  const all = (await navigator.mediaDevices?.enumerateDevices()) ?? [];
  return all
    .filter((each) => each.kind === (kind === "camera" ? "videoinput" : "audioinput"))
    .filter(({ label, deviceId }) => label && !REPEATED.includes(deviceId))
    .map(({ deviceId, label }) => [deviceId, label]);
}

/** Without a name, the one of the system. */
export function chooseDevice(kind: DeviceKind, id: string, name: string) {
  setSettings({ [ID[kind]]: id, [NAME[kind]]: name });
}

/** The one that was chosen, among those that there are. A browser may give it another id. */
export function chosenAmong(kind: DeviceKind, devices: Devices): string {
  const [id, name] = [settings[ID[kind]], settings[NAME[kind]]];
  if (!id && !name) return "";
  if (devices.some(([each]) => each === id)) return id;
  return devices.find(([, each]) => each === name)?.[0] ?? "";
}

/** The id to open now. Empty for the one of the system. */
export async function chosenDevice(kind: DeviceKind): Promise<string> {
  if (!settings[ID[kind]] && !settings[NAME[kind]]) return "";
  try {
    return chosenAmong(kind, await findDevices(kind)) || settings[ID[kind]];
  } catch {
    return settings[ID[kind]];
  }
}

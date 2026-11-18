const STORAGE_KEY = 'kommex.barcodeCamera';

export interface CameraOption {
  deviceId: string;
  label: string;
}

export function savedCameraId(): string | null {
  try {
    const value = window.localStorage.getItem(STORAGE_KEY);
    return value && value.trim() ? value : null;
  } catch {
    return null;
  }
}

export function saveCameraId(deviceId: string | null): void {
  try {
    if (!deviceId) window.localStorage.removeItem(STORAGE_KEY);
    else window.localStorage.setItem(STORAGE_KEY, deviceId);
  } catch {
    // O navegador pode recusar o armazenamento. A leitura segue com a câmera padrão.
  }
}

export function cameraConstraint(): MediaTrackConstraints {
  const deviceId = savedCameraId();
  return deviceId ? { deviceId: { exact: deviceId } } : { facingMode: 'environment' };
}

export async function listCameras(): Promise<CameraOption[]> {
  const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices
      .filter((device) => device.kind === 'videoinput' && device.deviceId)
      .map((device, index) => ({
        deviceId: device.deviceId,
        label: device.label.trim() || `Câmera ${index + 1}`,
      }));
  } finally {
    stream.getTracks().forEach((track) => track.stop());
  }
}

import type {
  Camera,
} from "@scandit/web-datacapture-core";

/**
 * The part of the SDK's internal camera manager used here. It is not public API, so
 * it is checked at runtime, and a test pins it to the installed SDK.
 */
interface CameraManager {
  videoElement: HTMLVideoElement;
  connectedCallback(placeholder: Element): void;
  disconnectedCallback(): void;
}

function cameraManagerOf(
  camera: Camera,
): CameraManager | null {
  const manager = (
    camera as unknown as {
      cameraManager?: Partial<CameraManager> | null;
    }
  ).cameraManager;

  return manager?.videoElement instanceof
    HTMLVideoElement &&
    typeof manager.connectedCallback ===
      "function" &&
    typeof manager.disconnectedCallback ===
      "function"
    ? (manager as CameraManager)
    : null;
}

function isIos(): boolean {
  // iPadOS reports itself as a Mac, but only an iPad has a touch screen.
  return (
    /iPhone|iPad|iPod/.test(
      navigator.userAgent,
    ) ||
    (/Macintosh/.test(navigator.userAgent) &&
      navigator.maxTouchPoints > 1)
  );
}

/**
 * Gives the next camera start a new <video>.
 *
 * The SDK keeps one <video> for the whole page and puts every new stream on it. On
 * iOS 27, WebKit can then paint the picture at 9/16 of its size (WebKit bug 330932),
 * and only a new element clears it. Without a known camera manager nothing changes,
 * and the camera starts as before.
 */
export function renewCameraVideo(
  camera: Camera,
): void {
  if (!isIos()) return;

  const manager = cameraManagerOf(camera);
  if (!manager) return;

  const used = manager.videoElement;
  const fresh =
    used.cloneNode(false) as HTMLVideoElement;

  // Cloning copies attributes only, and iOS plays inline video by itself only when
  // it is muted.
  fresh.muted = true;

  if (!used.isConnected) {
    manager.videoElement = fresh;
    return;
  }

  // The SDK's own callbacks move its listeners from the old element to the new one.
  const placeholder =
    document.createElement("div");
  used.before(placeholder);
  manager.disconnectedCallback();
  manager.videoElement = fresh;
  manager.connectedCallback(placeholder);
}

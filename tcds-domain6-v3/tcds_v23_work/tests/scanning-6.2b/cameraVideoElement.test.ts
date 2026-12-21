import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock(
  "@scandit/web-datacapture-core",
  async () => {
    const { createCoreModule } =
      await import(
        "./support/scanditSdkFake"
      );

    return createCoreModule();
  },
);

vi.mock(
  "@scandit/web-datacapture-barcode",
  async () => {
    const { createBarcodeModule } =
      await import(
        "./support/scanditSdkFake"
      );

    return createBarcodeModule();
  },
);

import {
  ScanditBarcodeCaptureController,
} from "../../src/lib/scanning/providers/scandit/ScanditBarcodeCaptureController";
import {
  sdk,
} from "./support/scanditSdkFake";

const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1";
const IPAD =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Safari/605.1.15";
const ANDROID =
  "Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Mobile Safari/537.36";

const originalUserAgent =
  navigator.userAgent;

function useBrowser(
  userAgent: string,
  touchPoints = 0,
): void {
  Object.defineProperty(
    navigator,
    "maxTouchPoints",
    {
      configurable: true,
      value: touchPoints,
    },
  );
  Object.defineProperty(
    navigator,
    "userAgent",
    {
      configurable: true,
      value: userAgent,
    },
  );
}

function createScanner() {
  const context = sdk.createContext();
  const viewportElement =
    document.createElement("div");
  document.body.append(viewportElement);

  return {
    viewportElement,
    controller:
      new ScanditBarcodeCaptureController(
        () => context as never,
      ),
  };
}

beforeEach(() => {
  sdk.reset();
  document.body.replaceChildren();
});

afterEach(() => {
  useBrowser(originalUserAgent);
  vi.restoreAllMocks();
});

describe("CAM-03 camera video element", () => {
  it("never puts a second camera stream on the same video element on iOS", async () => {
    useBrowser(IPHONE);
    const { controller, viewportElement } =
      createScanner();

    for (let start = 0; start < 3; start += 1) {
      await controller.start({
        viewportElement,
      });
      await controller.stop();
    }

    expect(sdk.streamedVideos).toHaveLength(3);
    expect(
      new Set(sdk.streamedVideos).size,
    ).toBe(3);
  });

  it("shows the new video element, muted and inline, in the viewport", async () => {
    useBrowser(IPHONE);
    const { controller, viewportElement } =
      createScanner();

    await controller.start({
      viewportElement,
    });
    await controller.stop();
    await controller.start({
      viewportElement,
    });

    const shown =
      viewportElement.querySelectorAll(
        "video",
      );

    expect(shown).toHaveLength(1);
    expect(shown[0]).toBe(
      sdk.streamedVideos[1],
    );
    expect(shown[0]?.muted).toBe(true);
    expect(
      shown[0]?.getAttribute("playsinline"),
    ).toBe("true");
  });

  it("uses a new video element when a browser tab restores the camera after a background", async () => {
    useBrowser(IPHONE);
    const { controller, viewportElement } =
      createScanner();

    await controller.start({
      viewportElement,
    });
    await controller.suspendForBackground();
    await controller.resumeFromBackground();

    expect(sdk.views).toHaveLength(1);
    expect(sdk.streamedVideos).toHaveLength(2);
    expect(sdk.streamedVideos[1]).not.toBe(
      sdk.streamedVideos[0],
    );
    expect(
      viewportElement.querySelector("video"),
    ).toBe(sdk.streamedVideos[1]);
  });

  it("does the same on an iPad, which reports itself as a Mac with a touch screen", async () => {
    useBrowser(IPAD, 5);
    const { controller, viewportElement } =
      createScanner();

    await controller.start({
      viewportElement,
    });
    await controller.stop();
    await controller.start({
      viewportElement,
    });

    expect(sdk.streamedVideos[1]).not.toBe(
      sdk.streamedVideos[0],
    );
  });

  it("leaves the SDK video element alone outside iOS", async () => {
    useBrowser(ANDROID);
    const { controller, viewportElement } =
      createScanner();

    await controller.start({
      viewportElement,
    });
    await controller.stop();
    await controller.start({
      viewportElement,
    });

    expect(sdk.streamedVideos[1]).toBe(
      sdk.streamedVideos[0],
    );
  });

  it("still starts the camera when the SDK does not expose its camera manager", async () => {
    useBrowser(IPHONE);
    sdk.exposesCameraManager = false;
    const { controller, viewportElement } =
      createScanner();

    await controller.start({
      viewportElement,
    });

    expect(controller.getStatus().phase).toBe(
      "CAPTURING",
    );
  });

  it("matches the camera manager shape of the installed SDK", async () => {
    // jsdom has no canvas; the SDK reads null as "no WebGL".
    vi.spyOn(
      HTMLCanvasElement.prototype,
      "getContext",
    ).mockReturnValue(null);

    const core = await vi.importActual<
      typeof import("@scandit/web-datacapture-core")
    >("@scandit/web-datacapture-core");

    const manager = (
      core.Camera.pickBestGuess() as unknown as {
        cameraManager: Record<string, unknown>;
      }
    ).cameraManager;

    expect(manager.videoElement).toBeInstanceOf(
      HTMLVideoElement,
    );
    expect(typeof manager.connectedCallback).toBe(
      "function",
    );
    expect(typeof manager.disconnectedCallback).toBe(
      "function",
    );
  });
});

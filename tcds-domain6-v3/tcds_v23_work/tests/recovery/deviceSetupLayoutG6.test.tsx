// G6-HF04: iPhone device setup. iOS zooms the page when an editable field's text is under 16px, and the zoomed page
// then scrolls sideways. Found in G5 (installed app, 7 Dec 2026). Every editable field must be text-base (16px).
import React from "react";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../src/features/auth/storage/deviceCredentialStore", () => ({
  deviceCredentialStore: { profile: vi.fn(async () => null), provision: vi.fn(), clear: vi.fn() },
}));

const PUBLIC_KEY = "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE" + "A".repeat(88);

/** Minimal IndexedDB: the page finds a pending device key, so both setup steps are shown. */
function fakeIndexedDb() {
  const request = (result: unknown) => {
    const r: any = { result };
    queueMicrotask(() => r.onsuccess?.());
    return r;
  };
  return {
    open: () => {
      const store = { get: () => request({ publicKey: PUBLIC_KEY }), put: () => request(undefined), delete: () => request(undefined) };
      const db = { objectStoreNames: { contains: () => true }, transaction: () => ({ objectStore: () => store }), close: () => undefined };
      return request(db);
    },
  };
}

import { DeviceSetupPage } from "../../src/features/auth/pages/DeviceSetupPage";

beforeEach(() => { vi.stubGlobal("indexedDB", fakeIndexedDb()); });

describe("G6-HF04 device setup on iPhone", () => {
  it("every editable field and the public key box use at least 16px text, so iOS does not zoom the page", async () => {
    render(<MemoryRouter><DeviceSetupPage /></MemoryRouter>);
    await screen.findByText("2. Enter the details from registration");
    const fields = Array.from(document.querySelectorAll("input, textarea"));
    expect(fields.length).toBe(5); // public key + device, credential, facility, station
    for (const f of fields) {
      expect(f.className).toMatch(/\btext-base\b/);
      expect(f.className).not.toMatch(/\btext-(xs|sm)\b/);
      expect(f.className).toMatch(/\bmax-w-full\b/); // never wider than the card
    }
  });

  it("all registration fields and the buttons are present and labelled; the page cannot scroll sideways", async () => {
    render(<MemoryRouter><DeviceSetupPage /></MemoryRouter>);
    await screen.findByText("2. Enter the details from registration");
    for (const name of ["Device id", "Credential id", "Facility id", "Station id (optional)"]) {
      expect(screen.getByLabelText(name)).toBeTruthy();
    }
    expect((screen.getByLabelText("Device public key") as HTMLTextAreaElement).value).toBe(PUBLIC_KEY);
    expect(screen.getByRole("button", { name: "Copy public key" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Save device" })).toBeTruthy();
    expect(document.querySelector("main")!.className).toMatch(/\boverflow-x-hidden\b/);
    expect(document.querySelector("main")!.className).toMatch(/\bmin-w-0\b/);
  });
});

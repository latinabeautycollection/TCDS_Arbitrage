// Login V2 Face ID offer: a passkey this phone already holds is not an enrollment failure.
// Found on LV2TEST 3 Dec 2026: after iOS cleared the browser's site data, "Turn On Face ID" showed
// "Passkey enrollment could not be completed ... contact a warehouse administrator" although Face ID sign-in still worked.
import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AuthApiError } from "../../src/features/auth/services/authApi";
import { passkeyEnrollmentError } from "../../src/features/auth/security/passkeyEnrollmentError";
import { employeeSafeAuthMessage } from "../../src/features/auth/policy/authErrorCatalog";

const auth = vi.hoisted(() => ({ value: {} as Record<string, unknown> }));
vi.mock("../../src/features/auth/context/AuthContext", () => ({ useAuth: () => auth.value }));
vi.mock("../../src/features/auth/components/AuthReadinessCard", () => ({ AuthReadinessCard: () => null }));

import { Login } from "../../src/screens/Login";

describe("passkeyEnrollmentError", () => {
  it("the phone already holds this account's passkey (InvalidStateError) -> PASSKEY_ALREADY_ON_DEVICE", () => {
    expect(passkeyEnrollmentError(new DOMException("exists", "InvalidStateError")).code).toBe("PASSKEY_ALREADY_ON_DEVICE");
  });
  it("a dismissed or timed-out prompt (NotAllowedError / AbortError) -> PASSKEY_CANCELLED", () => {
    expect(passkeyEnrollmentError(new DOMException("no", "NotAllowedError")).code).toBe("PASSKEY_CANCELLED");
    expect(passkeyEnrollmentError(new DOMException("no", "AbortError")).code).toBe("PASSKEY_CANCELLED");
  });
  it("anything else stays PASSKEY_ENROLLMENT_FAILED; a server error passes through unchanged", () => {
    expect(passkeyEnrollmentError(new Error("PASSKEY_NOT_RETURNED")).code).toBe("PASSKEY_ENROLLMENT_FAILED");
    expect(passkeyEnrollmentError(undefined).code).toBe("PASSKEY_ENROLLMENT_FAILED");
    const server = new AuthApiError(403, { error: { code: "PERMISSION_DENIED" } });
    expect(passkeyEnrollmentError(server)).toBe(server);
  });
  it("the employee message for it explains what to do, and does not say contact an administrator", () => {
    const m = employeeSafeAuthMessage(new AuthApiError(409, { error: { code: "PASSKEY_ALREADY_ON_DEVICE" } }));
    expect(m).toMatch(/already set up/);
    expect(m).toMatch(/Continue with Face ID \/ Passkey/);
    expect(m).not.toMatch(/administrator/);
  });
});

describe("Turn on Face ID? screen", () => {
  let enroll: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    localStorage.clear();
    enroll = vi.fn();
    auth.value = {
      state: "anonymous", session: { authenticated: false }, error: null, isOnline: true,
      bootstrap: { deviceEnrolled: true, webAuthnSupported: true, platformAuthenticatorAvailable: true, deviceProfile: { deviceId: "D1" } },
      login: vi.fn(async () => { auth.value = { ...auth.value, state: "authenticated", session: { authenticated: true, context: { userId: "u1" } } }; }),
      loginWithPasskey: vi.fn(), enrollPasskey: enroll, cancel: vi.fn(), retryBootstrap: vi.fn(), clearError: vi.fn(),
    };
  });

  async function signInWithPassword() {
    // A fresh element each time: React skips re-rendering an identical element, and the mocked auth state changed.
    const ui = () => <MemoryRouter initialEntries={["/"]}><Routes><Route path="/" element={<Login />} /><Route path="/dashboard" element={<p>dashboard</p>} /></Routes></MemoryRouter>;
    const { rerender } = render(ui());
    fireEvent.change(screen.getByPlaceholderText("EMP-0001"), { target: { value: "tictac" } });
    fireEvent.change(document.querySelector('input[type="password"]')!, { target: { value: "pw" } });
    await act(async () => { fireEvent.submit(document.querySelector("form")!); });
    rerender(ui());
    expect(await screen.findByText("Turn on Face ID?")).toBeTruthy();
  }

  it("passkey already on this phone: explains it, no error, Continue goes on and the offer is not repeated", async () => {
    enroll.mockRejectedValue(new AuthApiError(409, { error: { code: "PASSKEY_ALREADY_ON_DEVICE" } }));
    await signInWithPassword();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Turn On Face ID" })); });
    expect(screen.getByText("Face ID is already set up for your account on this phone.")).toBeTruthy();
    expect(screen.queryByText(/could not be completed/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Turn On Face ID" })).toBeNull();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Continue" })); });
    expect(screen.getByText("dashboard")).toBeTruthy();
    expect(localStorage.getItem("tcds.faceid.u1")).toBe("on");
  });

  it("a real enrollment failure keeps the offer so the user can retry or choose Not now", async () => {
    enroll.mockRejectedValue(new AuthApiError(409, { error: { code: "PASSKEY_ENROLLMENT_FAILED" } }));
    await signInWithPassword();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Turn On Face ID" })); });
    expect(screen.queryByText("Face ID is already set up for your account on this phone.")).toBeNull();
    expect(screen.getByRole("button", { name: "Turn On Face ID" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Not now" })).toBeTruthy();
    expect(localStorage.getItem("tcds.faceid.u1")).toBeNull();
  });

  it("successful enrollment is unchanged: remembered as on, then to the app", async () => {
    enroll.mockResolvedValue(undefined);
    await signInWithPassword();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Turn On Face ID" })); });
    expect(screen.getByText("dashboard")).toBeTruthy();
    expect(localStorage.getItem("tcds.faceid.u1")).toBe("on");
  });
});

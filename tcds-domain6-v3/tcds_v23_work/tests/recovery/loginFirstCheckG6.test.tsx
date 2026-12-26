// G6-UI-03 (Sourabh, PR 17 phone check, 26 Dec 2026): on a cold start a signed-in user saw the sign-in form for 1-3.6 s
// before the Dashboard, because Login rendered the form while the first session check was still running. Until that
// first check finishes, Login shows "Checking sign-in…"; later re-checks (reconnect, after Device setup) keep the form.
import React from "react";
import { act, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({ value: {} as Record<string, unknown> }));
vi.mock("../../src/features/auth/context/AuthContext", () => ({ useAuth: () => auth.value }));
vi.mock("../../src/features/auth/components/AuthReadinessCard", () => ({ AuthReadinessCard: () => null }));

import { Login } from "../../src/screens/Login";

const anonymous = { authenticated: false, context: null };
const signedIn = { authenticated: true, context: { userId: "u1", restrictedSession: false } };
const set = (state: string, session: Record<string, unknown>) => {
  auth.value = { ...auth.value, state, session };
};
const ui = () => (
  <MemoryRouter initialEntries={["/"]}>
    <Routes>
      <Route path="/" element={<Login />} />
      <Route path="/dashboard" element={<p>dashboard</p>} />
    </Routes>
  </MemoryRouter>
);
const form = () => screen.queryByText("Username or Employee Number");
const checking = () => screen.queryByText("Checking sign-in…");

describe("G6-UI-03 Login does not show the sign-in form before the first session check", () => {
  beforeEach(() => {
    localStorage.clear();
    auth.value = {
      state: "bootstrapping", session: anonymous, error: null, isOnline: true,
      bootstrap: { deviceEnrolled: true, webAuthnSupported: true, platformAuthenticatorAvailable: true, deviceProfile: { deviceId: "D1" } },
      login: vi.fn(), loginWithPasskey: vi.fn(), enrollPasskey: vi.fn(), cancel: vi.fn(), retryBootstrap: vi.fn(), clearError: vi.fn(),
    };
  });

  it("cold start, first check running: 'Checking sign-in…', no form", () => {
    render(ui());
    expect(checking()).toBeTruthy();
    expect(screen.getByRole("status")).toBeTruthy();
    expect(form()).toBeNull();
  });

  it("first check ends signed in: straight to the Dashboard, the form never showed", () => {
    const r = render(ui());
    expect(form()).toBeNull();
    set("authenticated", signedIn);
    act(() => { r.rerender(ui()); });
    expect(screen.getByText("dashboard")).toBeTruthy();
    expect(form()).toBeNull();
  });

  it("first check ends signed out: the form shows", () => {
    const r = render(ui());
    set("anonymous", anonymous);
    act(() => { r.rerender(ui()); });
    expect(form()).toBeTruthy();
    expect(checking()).toBeNull();
  });

  it("a later re-check (reconnect, after Device setup) keeps the form on screen", () => {
    const r = render(ui());
    set("anonymous", anonymous);
    act(() => { r.rerender(ui()); });
    set("bootstrapping", anonymous);
    act(() => { r.rerender(ui()); });
    expect(form()).toBeTruthy();
    expect(checking()).toBeNull();
  });

  it("first check fails (unavailable): the form and its error path show, not an endless 'Checking'", () => {
    const r = render(ui());
    set("unavailable", anonymous);
    act(() => { r.rerender(ui()); });
    expect(checking()).toBeNull();
    expect(form()).toBeTruthy();
  });

  it("opened after the app already finished its check (e.g. after sign-out): form at once", () => {
    set("anonymous", anonymous);
    render(ui());
    expect(form()).toBeTruthy();
    expect(checking()).toBeNull();
  });
});

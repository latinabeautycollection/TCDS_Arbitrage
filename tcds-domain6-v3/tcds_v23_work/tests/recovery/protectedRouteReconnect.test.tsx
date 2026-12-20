// G6-D01 end to end through the real AuthProvider: a browser "online" event re-runs the auth bootstrap. The signed-in
// page must not be unmounted (and must keep its state) while that re-check runs; a re-check that ends the session
// still sends the user to sign-in.
import React, { useState } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  ready: vi.fn(), session: vi.fn(),
}));
vi.mock("../../src/features/auth/services/authApi", async (orig) => {
  const real: any = await orig();
  return { ...real, authApi: { ...real.authApi, ready: api.ready, session: api.session } };
});
vi.mock("../../src/features/auth/storage/deviceCredentialStore", () => ({
  deviceCredentialStore: { profile: vi.fn(async () => ({ deviceId: "D1" })), secrets: vi.fn(async () => null) },
}));
vi.mock("../../src/features/auth/security/webauthnBrowser", () => ({
  platformAuthenticatorAvailable: vi.fn(async () => true), authenticateWithPasskey: vi.fn(), registerPasskey: vi.fn(),
}));

import { AuthProvider } from "../../src/features/auth/context/AuthContext";
import { AuthApiError } from "../../src/features/auth/services/authApi";
import { ProtectedRoute } from "../../src/features/auth/routes/ProtectedRoute";

const user = { authenticated: true, user: { userId: "U1", username: "sourabh.khurana", permissions: ["warehouse:pack"] },
  authenticationMethod: "PASSKEY", restrictedSession: false };
let mounts = 0;
let unmounts = 0;
function Page() {
  const [held, setHeld] = useState("nothing");
  React.useEffect(() => { mounts += 1; return () => { unmounts += 1; }; }, []);
  return <div><p>held: {held}</p><button onClick={() => setHeld("refusal")}>hold</button></div>;
}
const app = () => render(
  <AuthProvider>
    <MemoryRouter initialEntries={["/pack-ship"]}>
      <Routes>
        <Route path="/" element={<p>sign-in screen</p>} />
        <Route path="/pack-ship" element={<ProtectedRoute><Page /></ProtectedRoute>} />
      </Routes>
    </MemoryRouter>
  </AuthProvider>,
);

beforeEach(() => {
  mounts = 0; unmounts = 0;
  api.ready.mockReset().mockResolvedValue({ ready: true, postgres: true, redis: true });
  api.session.mockReset().mockResolvedValue(user);
});

describe("G6-D01 reconnect through the real AuthProvider", () => {
  it("online event: the session is re-checked and the page keeps its state (no unmount)", async () => {
    app();
    await screen.findByText("held: nothing");
    fireEvent.click(screen.getByText("hold"));
    let finish!: (v: unknown) => void;
    api.session.mockImplementationOnce(() => new Promise((r) => { finish = r; }));   // re-check still in flight
    await act(async () => { window.dispatchEvent(new Event("online")); });
    await waitFor(() => expect(api.session).toHaveBeenCalledTimes(2));
    expect(screen.getByText("held: refusal")).toBeTruthy();                           // during the re-check
    expect(screen.queryByRole("status")).toBeNull();
    await act(async () => { finish(user); });
    expect(screen.getByText("held: refusal")).toBeTruthy();                           // after it
    expect(mounts).toBe(1);
    expect(unmounts).toBe(0);
  });

  it("online event and the server says the session ended: sent to sign-in", async () => {
    app();
    await screen.findByText("held: nothing");
    api.session.mockRejectedValueOnce(new AuthApiError(401, { error: { code: "SESSION_EXPIRED" } }));
    await act(async () => { window.dispatchEvent(new Event("online")); });
    await screen.findByText("sign-in screen");
    expect(screen.queryByText(/held:/)).toBeNull();
  });
});

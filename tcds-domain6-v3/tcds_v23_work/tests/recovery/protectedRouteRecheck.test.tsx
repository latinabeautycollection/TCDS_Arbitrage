// G6-D01 (Domain 6.2D G6 closure): reconnecting re-runs the auth bootstrap (state 'bootstrapping'). ProtectedRoute used
// to replace the page with its placeholder, unmounting it, so a Pack/Ship refusal, the camera and a scan waiting for
// Reconcile Same Scan were lost. A signed-in page must stay mounted through a re-check; every redirect still applies.
import React, { useState } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { AuthContext } from "../../src/features/auth/context/AuthContext";
import { ProtectedRoute } from "../../src/features/auth/routes/ProtectedRoute";
import type { AuthSession, AuthState } from "../../src/features/auth/types/authTypes";

const noop = async () => undefined;
const signedIn = (o: Record<string, unknown> = {}): AuthSession => ({
  authenticated: true, expiresAt: null, idleExpiresAt: null,
  context: { permissions: ["warehouse:pack"], restrictedSession: false, ...o } as any,
});
const anonymous: AuthSession = { authenticated: false, context: null, expiresAt: null, idleExpiresAt: null };

let mounts = 0;
let unmounts = 0;
function Page() {
  const [held, setHeld] = useState("nothing");
  React.useEffect(() => { mounts += 1; return () => { unmounts += 1; }; }, []);
  return <div><p>held: {held}</p><button onClick={() => setHeld("refusal + pending retry")}>hold</button></div>;
}

function Harness({ state, session, permission }: { state: AuthState; session: AuthSession; permission?: string }) {
  const value = { state, session, bootstrap: null, error: null, isOnline: true, login: noop, loginWithPasskey: noop,
    enrollPasskey: noop, logout: noop, refresh: noop, retryBootstrap: noop, clearError: () => undefined, cancel: () => undefined } as any;
  return (
    <AuthContext.Provider value={value}>
      <MemoryRouter initialEntries={["/pack-ship?taskId=T1"]}>
        <Routes>
          <Route path="/" element={<p>sign-in screen</p>} />
          <Route path="/dashboard" element={<p>dashboard</p>} />
          <Route path="/auth/restricted" element={<p>restricted page</p>} />
          <Route path="/pack-ship" element={<ProtectedRoute permission={permission}><Page /></ProtectedRoute>} />
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>
  );
}

const placeholder = () => screen.queryByRole("status");

describe("G6-D01 ProtectedRoute keeps a signed-in page mounted while the session is re-checked", () => {
  it("first open, nobody signed in yet: placeholder, page not mounted", () => {
    mounts = 0;
    render(<Harness state="bootstrapping" session={anonymous} />);
    expect(placeholder()).toBeTruthy();
    expect(screen.queryByText(/held:/)).toBeNull();
    expect(mounts).toBe(0);
  });

  it("reconnect re-check (bootstrapping while signed in): same page instance, its state kept", () => {
    mounts = 0; unmounts = 0;
    const r = render(<Harness state="authenticated" session={signedIn()} />);
    fireEvent.click(screen.getByText("hold"));
    expect(screen.getByText("held: refusal + pending retry")).toBeTruthy();
    act(() => { r.rerender(<Harness state="bootstrapping" session={signedIn()} />); });
    expect(placeholder()).toBeNull();
    expect(screen.getByText("held: refusal + pending retry")).toBeTruthy();
    act(() => { r.rerender(<Harness state="authenticated" session={signedIn()} />); });
    expect(screen.getByText("held: refusal + pending retry")).toBeTruthy();
    expect(mounts).toBe(1);
    expect(unmounts).toBe(0);
  });

  it("re-check ends the session: still sent to sign-in", () => {
    const r = render(<Harness state="authenticated" session={signedIn()} />);
    act(() => { r.rerender(<Harness state="bootstrapping" session={signedIn()} />); });
    act(() => { r.rerender(<Harness state="anonymous" session={anonymous} />); });
    expect(screen.getByText("sign-in screen")).toBeTruthy();
    expect(screen.queryByText(/held:/)).toBeNull();
  });

  it("re-check returns a restricted session: still sent to the restricted page", () => {
    const r = render(<Harness state="authenticated" session={signedIn()} />);
    act(() => { r.rerender(<Harness state="bootstrapping" session={signedIn()} />); });
    act(() => { r.rerender(<Harness state="restricted" session={signedIn({ restrictedSession: true })} />); });
    expect(screen.getByText("restricted page")).toBeTruthy();
  });

  it("permission is still enforced during and after a re-check", () => {
    const r = render(<Harness state="authenticated" session={signedIn({ permissions: [] })} permission="warehouse:pack" />);
    expect(screen.getByText("dashboard")).toBeTruthy();
    act(() => { r.rerender(<Harness state="bootstrapping" session={signedIn({ permissions: [] })} permission="warehouse:pack" />); });
    expect(screen.getByText("dashboard")).toBeTruthy();
    expect(screen.queryByText(/held:/)).toBeNull();
  });

  it("re-check of a restricted session: never shows the page", () => {
    render(<Harness state="bootstrapping" session={signedIn({ restrictedSession: true })} />);
    expect(screen.getByText("restricted page")).toBeTruthy();
    expect(screen.queryByText(/held:/)).toBeNull();
  });
});

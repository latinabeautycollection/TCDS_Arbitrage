// Pick-to-Pack handoff (Domain 6.2D V1.3 integration correction). Regression test 13.
import React from "react";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../src/features/packShip/PackShipScreen", () => ({
  PackShipScreen: () => { const l = useLocation(); return <p>task screen {l.search}</p>; },
}));
vi.mock("../../src/features/packShip/PackShipQueueScreen", () => ({ PackShipQueueScreen: () => <p>packing queue</p> }));

import { PackShipEntry, pickHandoffTaskId } from "../../src/features/packShip/PackShipEntry";

const TASK = "91093299-c815-4b39-8beb-e9103cb9f3ba";
const at = (entry: { pathname: string; search?: string; state?: unknown }) =>
  render(<MemoryRouter initialEntries={[entry]}><Routes><Route path="/pack-ship" element={<PackShipEntry />} /></Routes></MemoryRouter>);

beforeEach(() => { vi.stubGlobal("fetch", vi.fn(() => { throw new Error("the entry must not call the API"); })); });

describe("T13 Pick-to-Pack handoff", () => {
  it("a valid packingTaskId from Pick completion opens that task's detail route", async () => {
    at({ pathname: "/pack-ship", state: { packingTaskId: TASK } });
    expect(await screen.findByText(`task screen ?taskId=${TASK}`)).toBeTruthy();
  });
  it("no task reference shows the authorized packing queue", () => {
    at({ pathname: "/pack-ship" });
    expect(screen.getByText("packing queue")).toBeTruthy();
  });
  it("a malformed reference is not followed; the queue is shown", () => {
    at({ pathname: "/pack-ship", state: { packingTaskId: "../admin" } });
    expect(screen.getByText("packing queue")).toBeTruthy();
  });
  it("an explicit ?taskId wins over a handoff", () => {
    at({ pathname: "/pack-ship", search: "?taskId=11111111-1111-4111-8111-111111111111", state: { packingTaskId: TASK } });
    expect(screen.getByText("task screen ?taskId=11111111-1111-4111-8111-111111111111")).toBeTruthy();
  });
  it("only well-formed task ids are accepted", () => {
    expect(pickHandoffTaskId({ packingTaskId: TASK })).toBe(TASK);
    expect(pickHandoffTaskId({ packingTaskId: 42 })).toBeNull();
    expect(pickHandoffTaskId(null)).toBeNull();
    expect(pickHandoffTaskId("x")).toBeNull();
  });
  it("opening never claims: the entry makes no API call (the task screen re-checks access itself)", async () => {
    at({ pathname: "/pack-ship", state: { packingTaskId: TASK } });
    await screen.findByText(`task screen ?taskId=${TASK}`);
    expect(fetch).not.toHaveBeenCalled();
  });
});

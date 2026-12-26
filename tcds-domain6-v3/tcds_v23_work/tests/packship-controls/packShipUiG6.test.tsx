// G6-UI-01 / G6-UI-02 (Sourabh, PR 17 phone check, 26 Dec 2026).
// UI-01: after the seal the server sends stage SEALED (status PACKED); the step bar had no step for it and fell back to
//        step 1 "Contents". Stages without their own step now show on the step they belong to.
// UI-02: the task screen printed the raw carrier cutoff (2026-12-24T15:25:50.847641+00:00), running over the card.
import React from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ProgressRail, progressRailIndex } from "../../src/features/packShip/components/ProgressRail";
import { formatCarrierCutoff } from "../../src/features/packShip/PackShipScreen";
import type { PackingStage } from "../../src/features/packShip/types/packShipTypes";

const current = () => document.querySelector('[aria-current="step"]')?.textContent ?? null;

describe("G6-UI-01 ProgressRail", () => {
  it("SEALED (after the seal) shows on Evidence, step 4, not step 1", () => {
    render(<ProgressRail stage="SEALED" />);
    expect(current()).toBe("4Evidence");
  });
  it("stages with their own step are unchanged", () => {
    const own: Array<[PackingStage, number]> = [["CONTENTS", 0], ["PACKAGING", 1], ["MEASUREMENTS", 2], ["EVIDENCE", 3],
      ["ADDRESS", 4], ["RATES", 5], ["CARRIER_LABEL", 6], ["OUTBOUND", 7]];
    for (const [stage, i] of own) expect(progressRailIndex(stage)).toBe(i);
  });
  it("every other stage maps to the step it belongs to, never back to step 1", () => {
    expect(progressRailIndex("ITEM_LABEL")).toBe(1);
    expect(progressRailIndex("RISK")).toBe(4);
    expect(progressRailIndex("LABEL_VERIFY")).toBe(6);
  });
  it("earlier steps show as done, later ones as not started", () => {
    render(<ProgressRail stage="SEALED" />);
    const steps = Array.from(document.querySelectorAll("[aria-current], .min-w-\\[82px\\]"));
    expect(steps).toHaveLength(8);
    expect(steps.slice(0, 3).every((s) => s.className.includes("bg-green-50"))).toBe(true);
    expect(steps.slice(4).every((s) => s.className.includes("bg-white"))).toBe(true);
  });
  it("an unknown stage highlights no step instead of a wrong one", () => {
    render(<ProgressRail stage={"SOMETHING_NEW" as PackingStage} />);
    expect(current()).toBeNull();
    expect(screen.getByText("Contents")).toBeTruthy();
  });
});

describe("G6-UI-02 carrier cutoff", () => {
  it("formats the server timestamp like the packing queue does", () => {
    const raw = "2026-12-24T15:25:50.847641+00:00";
    expect(formatCarrierCutoff(raw)).toBe(new Date(raw).toLocaleString());
    expect(formatCarrierCutoff(raw)).not.toContain("+00:00");
  });
  it("no cutoff: 'Not assigned'", () => {
    expect(formatCarrierCutoff(undefined)).toBe("Not assigned");
    expect(formatCarrierCutoff(null)).toBe("Not assigned");
    expect(formatCarrierCutoff("")).toBe("Not assigned");
  });
  it("a value that isn't a date is shown as sent", () => {
    expect(formatCarrierCutoff("TBD")).toBe("TBD");
  });
});

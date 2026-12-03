// Charts of the head nurse report: how alerts are counted into hourly / daily bars,
// the round ticks of the response axis, and what the charts show when there is no data.

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import type { AlertReport, HistoryAlert, Priority } from "./api";
import { alertBuckets, AlertsOverTime, durationTicks, NurseLoad, ResponseTimes } from "./ReportCharts";

afterEach(cleanup);

/** Local time, so the tests do not depend on the machine's time zone. */
function at(day: number, hour: number, minute = 0): string {
  return new Date(2026, 10, day, hour, minute).toISOString();
}

function alert(id: string, priority: Priority, createdAt: string, responseSeconds: number | null = null): HistoryAlert {
  return {
    alert_id: id,
    ward_id: 101,
    ward_name: "ICU Unit A",
    source: "MONITOR",
    priority,
    description: null,
    status: responseSeconds === null ? "PENDING" : "ACKNOWLEDGED",
    assigned_nurse_id: "NURSE-01",
    assigned_nurse_name: "Aigerim Sadykova",
    escalated_to_id: null,
    escalated_to_name: null,
    acknowledged_by_id: null,
    acknowledged_by_name: null,
    created_at: createdAt,
    escalated_at: null,
    acknowledged_at: null,
    response_seconds: responseSeconds,
    was_escalated: false,
  };
}

function report(hours: number, since: string, generatedAt: string, alerts: HistoryAlert[]): AlertReport {
  return {
    hours,
    since,
    generated_at: generatedAt,
    target_seconds: 30,
    summary: {} as AlertReport["summary"],
    by_priority: [],
    by_nurse: [],
    alerts,
    alerts_truncated: false,
  };
}

describe("alertBuckets", () => {
  it("counts a shift hour by hour, split by priority", () => {
    const buckets = alertBuckets(
      report(12, at(29, 9, 25), at(29, 21, 25), [
        alert("ALT-1", "CRITICAL", at(29, 9, 40)),
        alert("ALT-2", "HIGH", at(29, 9, 59)),
        alert("ALT-3", "LOW", at(29, 21, 5)),
      ]),
    );

    // 09:00 … 21:00 — the first and the last hour are partial but still shown
    expect(buckets).toHaveLength(13);
    expect(buckets[0]).toMatchObject({ label: "09:00", CRITICAL: 1, HIGH: 1, LOW: 0, total: 2, top: "HIGH" });
    expect(buckets[12]).toMatchObject({ label: "21:00", LOW: 1, total: 1, top: "LOW" });
    expect(buckets.slice(1, 12).every((b) => b.total === 0 && b.top === null)).toBe(true);
  });

  it("counts a week day by day", () => {
    const buckets = alertBuckets(
      report(24 * 7, at(22, 21), at(29, 21), [alert("ALT-1", "HIGH", at(22, 23)), alert("ALT-2", "HIGH", at(29, 1))]),
    );

    expect(buckets).toHaveLength(8);
    expect(buckets[0]).toMatchObject({ label: "22.11", HIGH: 1 });
    expect(buckets[7]).toMatchObject({ label: "29.11", HIGH: 1 });
  });

  it("ignores an alert outside the period", () => {
    const buckets = alertBuckets(report(12, at(29, 9), at(29, 21), [alert("ALT-1", "LOW", at(29, 8))]));
    expect(buckets.reduce((sum, b) => sum + b.total, 0)).toBe(0);
  });
});

describe("durationTicks", () => {
  it("steps by 10 s up to the slowest response, with room above it", () => {
    expect(durationTicks(50)).toEqual([0, 10, 20, 30, 40, 50, 60]);
  });

  it("switches to minutes for long waits", () => {
    expect(durationTicks(400)).toEqual([0, 120, 240, 360, 480]);
  });
});

describe("empty charts", () => {
  const empty = report(12, at(29, 9), at(29, 21), []);

  it("say there were no alerts instead of drawing empty axes", () => {
    render(<AlertsOverTime report={empty} />);
    expect(screen.getByText("За период оповещений не было")).toBeTruthy();
  });

  it("say nothing was confirmed when no alert has a response time", () => {
    render(<ResponseTimes report={{ ...empty, alerts: [alert("ALT-1", "CRITICAL", at(29, 10))] }} />);
    expect(screen.getByText("Подтверждённых оповещений пока нет")).toBeTruthy();
  });

  it("draw no nurse chart without nurses", () => {
    const { container } = render(<NurseLoad report={empty} />);
    expect(container.innerHTML).toBe("");
  });
});

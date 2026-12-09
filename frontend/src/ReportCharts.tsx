// Charts of the head nurse report. Colours come from the --chart-* tokens in index.css
// (checked for colour-blind separation and contrast in both themes); the tables under
// the charts carry the same numbers for anyone who cannot read the colours.

import type { ReactNode } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Rectangle,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  type BarShapeProps,
} from "recharts";

import type { AlertReport, HistoryAlert, Priority } from "./api";
import { dateFormat, t, tData, type MsgKey } from "./i18n";
import { formatDuration } from "./ui";

const STACK: Priority[] = ["CRITICAL", "HIGH", "LOW"]; // bottom to top: the most urgent sits on the baseline
// Translation keys: shown with t()
const PRIORITY_NAMES: Record<Priority, MsgKey> = {
  CRITICAL: "Критические",
  HIGH: "Высокие",
  LOW: "Низкие",
};
const ONE_PRIORITY: Record<Priority, MsgKey> = { CRITICAL: "критическое", HIGH: "высокое", LOW: "низкое" };
const PRIORITY_FILL: Record<Priority, string> = {
  CRITICAL: "var(--chart-critical)",
  HIGH: "var(--chart-high)",
  LOW: "var(--chart-low)",
};

const TICK = { fill: "var(--muted)", fontSize: 12 };
// Date formats in the interface language (i18n.dateFormat)
const HOUR = (): Intl.DateTimeFormat => dateFormat({ hour: "2-digit", minute: "2-digit" });
const DAY = (): Intl.DateTimeFormat => dateFormat({ day: "2-digit", month: "2-digit" });
const DAY_HOUR = (): Intl.DateTimeFormat =>
  dateFormat({ day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

type Bucket = {
  start: number;
  label: string;
  total: number;
  top: Priority | null;
} & Record<Priority, number>;

/** Alerts counted per hour (a shift or a day) or per day (a week or a month). */
export function alertBuckets(report: AlertReport): Bucket[] {
  const hourly = report.hours <= 24;
  const floor = (t: number) => {
    const d = new Date(t);
    if (hourly) d.setMinutes(0, 0, 0);
    else d.setHours(0, 0, 0, 0);
    return d.getTime();
  };
  const first = floor(Date.parse(report.since));
  const last = floor(Date.parse(report.generated_at));
  const starts: number[] = [];
  for (let t = first; t <= last;) {
    starts.push(t);
    const d = new Date(t);
    if (hourly) d.setHours(d.getHours() + 1);
    else d.setDate(d.getDate() + 1);
    t = d.getTime();
  }
  const buckets: Bucket[] = starts.map((start) => ({
    start,
    label: (hourly ? HOUR() : DAY()).format(start),
    total: 0,
    top: null,
    CRITICAL: 0,
    HIGH: 0,
    LOW: 0,
  }));
  for (const alert of report.alerts) {
    const t = Date.parse(alert.created_at);
    let i = starts.length - 1;
    while (i >= 0 && starts[i]! > t) i--;
    const bucket = buckets[i];
    if (!bucket) continue;
    bucket[alert.priority]++;
    bucket.total++;
  }
  for (const b of buckets) b.top = [...STACK].reverse().find((p) => b[p] > 0) ?? null;
  return buckets;
}

function ChartFrame({ height, label, children }: { height: number; label: string; children: ReactNode }) {
  return (
    <figure className="m-0 min-w-0" aria-label={label}>
      <ResponsiveContainer width="100%" height={height} initialDimension={{ width: 600, height }}>
        {children as never}
      </ResponsiveContainer>
    </figure>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="m-0 py-10 text-center text-[var(--muted)]">{children}</p>;
}

function TooltipBox({ title, children }: { title: ReactNode; children: ReactNode }) {
  return (
    <div className="min-w-40 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm shadow-[var(--shadow-lg)]">
      <div className="mb-1 font-semibold text-[var(--text)]">{title}</div>
      <div className="flex flex-col gap-0.5 text-[var(--muted)]">{children}</div>
    </div>
  );
}

function TooltipRow({ colour, label, value }: { colour?: string; label: string; value: ReactNode }) {
  return (
    <span className="flex items-center justify-between gap-4">
      <span className="flex items-center gap-2">
        {colour && <span aria-hidden="true" className="size-2.5 rounded-sm" style={{ background: colour }} />}
        {label}
      </span>
      <strong className="tabular-nums text-[var(--text)]">{value}</strong>
    </span>
  );
}

function LegendText(value: string) {
  return <span className="text-sm text-[var(--muted)]">{value}</span>;
}

/** Stacked bars: how many alerts came in each hour or day, split by priority. */
export function AlertsOverTime({ report }: { report: AlertReport }) {
  if (report.alerts.length === 0) return <Empty>{t("За период оповещений не было")}</Empty>;
  const data = alertBuckets(report);
  const hourly = report.hours <= 24;

  return (
    <ChartFrame height={260} label={t("Оповещения по времени и приоритетам")}>
      <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -16 }} barCategoryGap="18%">
        <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 3" />
        <XAxis dataKey="label" tick={TICK} tickLine={false} axisLine={false} minTickGap={16} />
        <YAxis allowDecimals={false} tick={TICK} tickLine={false} axisLine={false} width={40} />
        <Tooltip
          cursor={{ fill: "var(--surface-2)" }}
          content={({ active, payload }) => {
            const b = active ? (payload?.[0]?.payload as Bucket | undefined) : undefined;
            if (!b) return null;
            const end = new Date(b.start);
            if (hourly) end.setHours(end.getHours() + 1);
            return (
              <TooltipBox title={hourly ? `${b.label}–${HOUR().format(end)}` : b.label}>
                {STACK.map((p) => (
                  <TooltipRow key={p} colour={PRIORITY_FILL[p]} label={t(PRIORITY_NAMES[p])} value={b[p]} />
                ))}
                <TooltipRow label={t("Всего")} value={b.total} />
              </TooltipBox>
            );
          }}
        />
        <Legend iconType="square" iconSize={10} formatter={LegendText} itemSorter={null} />
        {STACK.map((p) => (
          <Bar
            key={p}
            dataKey={p}
            name={t(PRIORITY_NAMES[p])}
            stackId="alerts"
            fill={PRIORITY_FILL[p]}
            stroke="var(--surface)"
            strokeWidth={1}
            isAnimationActive={false}
            shape={(props: BarShapeProps) => (
              <Rectangle {...props} radius={(props.payload as Bucket).top === p ? [4, 4, 0, 0] : 0} />
            )}
          />
        ))}
      </BarChart>
    </ChartFrame>
  );
}

type ResponsePoint = { t: number; seconds: number; alert: HistoryAlert };

/** Short axis label: "30 с", "2 мин", "1 ч". */
function shortDuration(seconds: number): string {
  if (seconds < 60) return t("{s} с", { s: Math.round(seconds) });
  if (seconds < 3600) return t("{m} мин", { m: Math.round(seconds / 60) });
  return t("{h} ч", { h: Math.round(seconds / 3600) });
}

const DURATION_STEPS = [5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 14400];

/** Round axis ticks (0, 15 с, 30 с, 45 с…) up to the slowest response, at most 6 of them. */
export function durationTicks(highest: number): number[] {
  const step = DURATION_STEPS.find((s) => highest / s <= 5) ?? Math.ceil(highest / 5 / 3600) * 3600;
  const ticks = [0];
  while (ticks[ticks.length - 1]! < highest * 1.08) ticks.push(ticks.length * step);
  return ticks;
}

/** One dot per confirmed alert: when it came in and how long it waited; the line is the 30 s target. */
export function ResponseTimes({ report }: { report: AlertReport }) {
  const points: ResponsePoint[] = report.alerts
    .filter((a) => a.response_seconds !== null)
    .map((a) => ({
      t: Date.parse(a.created_at),
      seconds: a.response_seconds!,
      alert: a,
    }));
  if (points.length === 0) return <Empty>{t("Подтверждённых оповещений пока нет")}</Empty>;

  const hourly = report.hours <= 24;
  const domain = [Date.parse(report.since), Date.parse(report.generated_at)];
  const ticks = durationTicks(Math.max(report.target_seconds * 1.5, ...points.map((p) => p.seconds)));

  return (
    <ChartFrame height={260} label={t("Время реакции на оповещения")}>
      <ScatterChart margin={{ top: 8, right: 12, bottom: 0, left: -4 }}>
        <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
        <XAxis
          type="number"
          dataKey="t"
          domain={domain}
          scale="time"
          tick={TICK}
          tickLine={false}
          axisLine={false}
          tickFormatter={(time: number) => (hourly ? HOUR() : DAY()).format(time)}
          minTickGap={24}
        />
        <YAxis
          type="number"
          dataKey="seconds"
          domain={[0, ticks[ticks.length - 1]!]}
          ticks={ticks}
          tick={TICK}
          tickLine={false}
          axisLine={false}
          tickFormatter={shortDuration}
          width={52}
        />
        <ReferenceLine
          y={report.target_seconds}
          stroke="var(--muted)"
          strokeDasharray="4 4"
          label={{
            value: t("норма {s} с", { s: report.target_seconds }),
            position: "insideTopRight",
            fill: "var(--muted)",
            fontSize: 12,
          }}
        />
        <Tooltip
          cursor={{ stroke: "var(--border-strong)" }}
          content={({ active, payload }) => {
            const p = active ? (payload?.[0]?.payload as ResponsePoint | undefined) : undefined;
            if (!p) return null;
            const late = p.seconds > report.target_seconds;
            return (
              <TooltipBox title={p.alert.alert_id}>
                <span>
                  {tData(p.alert.ward_name)} · {t(ONE_PRIORITY[p.alert.priority])}
                </span>
                <TooltipRow label={t("Пришло")} value={DAY_HOUR().format(p.t)} />
                <TooltipRow
                  label={late ? t("Реакция · дольше нормы") : t("Реакция · в норме")}
                  value={formatDuration(p.seconds)}
                />
              </TooltipBox>
            );
          }}
        />
        <Scatter
          data={points}
          fill="var(--chart-1)"
          stroke="var(--surface)"
          strokeWidth={2}
          isAnimationActive={false}
          shape={(props: { cx?: number; cy?: number }) => (
            <circle cx={props.cx} cy={props.cy} r={5} fill="var(--chart-1)" stroke="var(--surface)" strokeWidth={2} />
          )}
        />
      </ScatterChart>
    </ChartFrame>
  );
}

const LOAD_BARS: { key: "assigned" | "acknowledged" | "escalated_away"; name: MsgKey; fill: string }[] = [
  { key: "assigned", name: "Назначено", fill: "var(--chart-1)" },
  { key: "acknowledged", name: "Подтверждено", fill: "var(--chart-2)" },
  { key: "escalated_away", name: "Ушло другой", fill: "var(--chart-3)" },
];

/** Grouped bars per nurse: alerts given to her, confirmed by her, passed on after 30 s. */
export function NurseLoad({ report }: { report: AlertReport }) {
  const rows = report.by_nurse.map((n) => ({ ...n, name: n.full_name }));
  if (rows.length === 0) return null;

  return (
    <ChartFrame height={56 + rows.length * 52} label={t("Нагрузка медсестёр")}>
      <BarChart
        data={rows}
        layout="vertical"
        margin={{ top: 0, right: 12, bottom: 0, left: 0 }}
        barGap={2}
        barCategoryGap="22%"
      >
        <CartesianGrid horizontal={false} stroke="var(--border)" strokeDasharray="3 3" />
        <XAxis type="number" allowDecimals={false} tick={TICK} tickLine={false} axisLine={false} />
        <YAxis type="category" dataKey="name" tick={TICK} tickLine={false} axisLine={false} width={150} />
        <Tooltip
          cursor={{ fill: "var(--surface-2)" }}
          content={({ active, payload }) => {
            const n = active ? (payload?.[0]?.payload as (typeof rows)[number] | undefined) : undefined;
            if (!n) return null;
            return (
              <TooltipBox title={n.full_name}>
                {LOAD_BARS.map((b) => (
                  <TooltipRow key={b.key} colour={b.fill} label={t(b.name)} value={n[b.key]} />
                ))}
                <TooltipRow label={t("Средняя реакция")} value={formatDuration(n.avg_response_seconds)} />
              </TooltipBox>
            );
          }}
        />
        <Legend iconType="square" iconSize={10} formatter={LegendText} itemSorter={null} />
        {LOAD_BARS.map((b) => (
          <Bar
            key={b.key}
            dataKey={b.key}
            name={t(b.name)}
            fill={b.fill}
            radius={[0, 4, 4, 0]}
            maxBarSize={14}
            isAnimationActive={false}
          />
        ))}
      </BarChart>
    </ChartFrame>
  );
}

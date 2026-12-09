import { Button, Card, Chip, Label, ListBox, ProgressCircle, Select, ToggleButton, ToggleButtonGroup } from "@heroui/react";
import { Fragment, useCallback, useEffect, useState, type Key, type ReactNode } from "react";

import {
  ApiError,
  getAlertJournal,
  getAlertReport,
  type AlertJournalEvent,
  type AlertReport,
  type AlertStatus,
  type HistoryAlert,
  type Priority,
} from "./api";
import { dateFormat, t, tData, type MsgKey } from "./i18n";
import { ChevronIcon, RefreshIcon } from "./icons";
import { AlertsOverTime, NurseLoad, ResponseTimes } from "./ReportCharts";
import { formatDuration, Notice, ScreenSkeleton, StatCard } from "./ui";

export { formatDuration };

const REFRESH_MS = 30_000;

// Labels below are translation keys: shown with t()
const PERIODS: { hours: number; label: MsgKey }[] = [
  { hours: 12, label: "Смена · 12 ч" },
  { hours: 24, label: "Сутки" },
  { hours: 24 * 7, label: "7 дней" },
  { hours: 24 * 30, label: "30 дней" },
];

const PRIORITY_LABELS: Record<Priority, MsgKey> = { CRITICAL: "Критическое", HIGH: "Высокое", LOW: "Низкое" };
const PRIORITY_COLORS: Record<Priority, "danger" | "warning" | "default"> = {
  CRITICAL: "danger",
  HIGH: "warning",
  LOW: "default",
};

const STATUS_LABELS: Record<AlertStatus, MsgKey> = {
  PENDING: "ждёт",
  ESCALATED: "эскалировано",
  ACKNOWLEDGED: "подтверждено",
};
const STATUS_COLORS: Record<AlertStatus, "warning" | "danger" | "success"> = {
  PENDING: "warning",
  ESCALATED: "danger",
  ACKNOWLEDGED: "success",
};

const EVENT_LABELS: Record<AlertJournalEvent["event_type"], MsgKey> = {
  CREATED: "Создано устройством",
  ASSIGNED: "Назначено",
  ESCALATED: "Эскалировано",
  ACKNOWLEDGED: "Подтверждено",
};
// Dot colour of each event on the journal timeline
const EVENT_DOTS: Record<AlertJournalEvent["event_type"], string> = {
  CREATED: "bg-[var(--muted)]",
  ASSIGNED: "bg-[var(--accent)]",
  ESCALATED: "bg-[var(--down)]",
  ACKNOWLEDGED: "bg-[var(--ok)]",
};

type StatusFilter = "all" | "open" | "escalated" | "acknowledged";

const PRIORITY_FILTERS: { id: Priority | "all"; label: MsgKey }[] = [
  { id: "all", label: "все" },
  { id: "CRITICAL", label: "критические" },
  { id: "HIGH", label: "высокие" },
  { id: "LOW", label: "низкие" },
];
const STATUS_FILTERS: { id: StatusFilter; label: MsgKey }[] = [
  { id: "all", label: "все" },
  { id: "open", label: "не подтверждены" },
  { id: "escalated", label: "эскалированные" },
  { id: "acknowledged", label: "подтверждённые" },
];

const DATE_TIME: Intl.DateTimeFormatOptions = {
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
};
const TIME: Intl.DateTimeFormatOptions = { hour: "2-digit", minute: "2-digit", second: "2-digit" };

// Table styling shared by the report tables (plain tables: history rows open a journal)
const TH = "px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-[var(--muted)]";
const TH_NUM = `${TH} text-right`;
const TD = "px-4 py-3 align-middle";
const TD_NUM = `${TD} text-right tabular-nums`;

function percent(part: number, whole: number): string {
  return whole ? `${Math.round((part / whole) * 100)}%` : "—";
}

/** Head nurse report: response times, escalations, alert history (UC-8). */
export default function ReportPage() {
  const [hours, setHours] = useState(12);
  const [report, setReport] = useState<AlertReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async (period: number) => {
    setLoading(true);
    try {
      setReport(await getAlertReport(period));
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("Сервер недоступен, показаны последние загруженные данные"));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(hours);
    const timer = window.setInterval(() => void load(hours), REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [hours, load]);

  const shown = report?.hours === hours ? report : null;

  return (
    <div className="flex flex-col gap-5">
      <Card>
        <Card.Content className="flex flex-row flex-wrap items-center justify-between gap-3">
          <ToggleButtonGroup
            aria-label={t("Период отчёта")}
            selectionMode="single"
            disallowEmptySelection
            selectedKeys={[String(hours)]}
            onSelectionChange={(keys: Set<Key>) => {
              const [next] = keys;
              if (next) setHours(Number(next));
            }}
          >
            {PERIODS.map((p) => (
              <ToggleButton
                key={p.hours}
                id={String(p.hours)}
                className="bg-[var(--surface-2)] font-semibold text-[var(--text)] hover:bg-[var(--border)] data-[selected=true]:!bg-[var(--accent)] data-[selected=true]:!text-white"
              >
                {t(p.label)}
              </ToggleButton>
            ))}
          </ToggleButtonGroup>
          <div className="flex items-center gap-3">
            <span className="text-sm text-[var(--muted)]">
              {report
                ? t("обновлено в {time}", { time: dateFormat(TIME).format(new Date(report.generated_at)) })
                : t("загрузка…")}
            </span>
            <Button variant="secondary" onPress={() => void load(hours)} isDisabled={loading} aria-label={t("Обновить отчёт")}>
              <span className={loading ? "animate-spin" : undefined}>
                <RefreshIcon size={18} />
              </span>
              {t("Обновить")}
            </Button>
          </div>
        </Card.Content>
      </Card>

      {error && <Notice kind="error">{error}</Notice>}

      {!shown ? (
        error ? (
          <Card>
            <Card.Content className="py-8 text-center text-[var(--muted)]">{t("Не удалось загрузить отчёт")}</Card.Content>
          </Card>
        ) : (
          <ScreenSkeleton stats={4} cards={2} />
        )
      ) : (
        <>
          <Summary report={shown} />
          <div className="grid gap-5 xl:grid-cols-2">
            <ReportCard
              title={t("Оповещения по времени")}
              aside={<ChartNote>{shown.hours <= 24 ? t("по часам") : t("по дням")}</ChartNote>}
            >
              <AlertsOverTime report={shown} />
            </ReportCard>
            <ReportCard title={t("Время реакции")} aside={<ChartNote>{t("точка — подтверждённое оповещение")}</ChartNote>}>
              <ResponseTimes report={shown} />
            </ReportCard>
          </div>
          <div className="grid gap-5 2xl:grid-cols-[2fr_3fr]">
            <ByPriority report={shown} />
            <ByNurse report={shown} />
          </div>
          <History report={shown} />
        </>
      )}
    </div>
  );
}

function Summary({ report }: { report: AlertReport }) {
  const { summary: s, target_seconds: target } = report;
  const slow = s.avg_response_seconds !== null && s.avg_response_seconds > target;
  const within = s.acknowledged ? Math.round((s.within_target / s.acknowledged) * 100) : 0;
  return (
    <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
      <StatCard
        label={t("Оповещений")}
        value={s.total}
        sub={s.open ? t("{n} ещё не подтверждено", { n: s.open }) : t("все подтверждены")}
      />
      <StatCard
        label={t("Среднее время реакции")}
        value={formatDuration(s.avg_response_seconds)}
        tone={s.avg_response_seconds === null ? undefined : slow ? "warn" : "ok"}
        sub={t("медиана {median} · макс. {max}", {
          median: formatDuration(s.median_response_seconds),
          max: formatDuration(s.max_response_seconds),
        })}
      />
      <StatCard
        label={t("Подтверждено за {s} с", { s: target })}
        value={
          <span className="flex items-center gap-3">
            <ProgressCircle
              aria-label={t("Подтверждено за {s} с", { s: target })}
              value={within}
              size="lg"
              color={within >= 80 ? "success" : within >= 50 ? "warning" : "danger"}
            >
              <ProgressCircle.Track>
                <ProgressCircle.TrackCircle />
                <ProgressCircle.FillCircle />
              </ProgressCircle.Track>
            </ProgressCircle>
            {percent(s.within_target, s.acknowledged)}
          </span>
        }
        sub={t("{part} из {whole} подтверждённых", { part: s.within_target, whole: s.acknowledged })}
      />
      <StatCard
        label={t("Эскалировано")}
        value={s.escalated}
        tone={s.escalated ? "down" : "ok"}
        sub={s.total ? t("{share} от всех оповещений", { share: percent(s.escalated, s.total) }) : t("оповещений не было")}
      />
    </div>
  );
}

function ReportCard({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    // min-w-0: inside the grid the card may shrink, and its table scrolls instead of overflowing
    <Card className="min-w-0">
      <Card.Header className="flex flex-row flex-wrap items-center justify-between gap-3">
        <Card.Title render={(props) => <h2 {...props} />}>{title}</Card.Title>
        {aside}
      </Card.Header>
      <Card.Content className="flex flex-col gap-3">{children}</Card.Content>
    </Card>
  );
}

function ChartNote({ children }: { children: ReactNode }) {
  return <span className="text-sm text-[var(--muted)]">{children}</span>;
}

function TableFrame({ children }: { children: ReactNode }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-[var(--border)]">
      <table className="w-full border-collapse text-sm">{children}</table>
    </div>
  );
}

function ByPriority({ report }: { report: AlertReport }) {
  return (
    <ReportCard title={t("По приоритетам")}>
      <TableFrame>
        <thead className="bg-[var(--surface-2)]">
          <tr>
            <th className={TH}>{t("Приоритет")}</th>
            <th className={TH_NUM}>{t("Всего")}</th>
            <th className={TH_NUM}>{t("Подтв.")}</th>
            <th className={TH_NUM}>{t("Эскал.")}</th>
            <th className={TH_NUM}>{t("Реакция")}</th>
          </tr>
        </thead>
        <tbody>
          {report.by_priority.map((r) => (
            <tr key={r.priority} className="border-t border-[var(--border)]">
              <td className={TD}>
                <Chip size="sm" variant="soft" color={PRIORITY_COLORS[r.priority]}>
                  {t(PRIORITY_LABELS[r.priority])}
                </Chip>
              </td>
              <td className={TD_NUM}>{r.total}</td>
              <td className={TD_NUM}>{r.acknowledged}</td>
              <td className={`${TD_NUM} ${r.escalated ? "font-semibold text-[var(--down)]" : ""}`}>{r.escalated}</td>
              <td className={TD_NUM}>
                <Response seconds={r.avg_response_seconds} target={report.target_seconds} />
              </td>
            </tr>
          ))}
        </tbody>
      </TableFrame>
    </ReportCard>
  );
}

function ByNurse({ report }: { report: AlertReport }) {
  return (
    <ReportCard title={t("По медсёстрам")}>
      {report.by_nurse.length === 0 ? (
        <p className="m-0 py-4 text-center text-[var(--muted)]">{t("За период оповещений не было")}</p>
      ) : (
        <>
        <NurseLoad report={report} />
        <TableFrame>
          <thead className="bg-[var(--surface-2)]">
            <tr>
              <th className={TH}>{t("Медсестра")}</th>
              <th className={TH_NUM} title={t("Оповещения, назначенные медсестре первой")}>
                {t("Назнач.")}
              </th>
              <th className={TH_NUM}>{t("Подтв.")}</th>
              <th className={TH_NUM}>{t("Реакция")}</th>
              <th className={TH_NUM} title={t("Назначенные ей, но ушедшие другой медсестре после 30 с")}>
                {t("Ушло")}
              </th>
              <th className={TH_NUM} title={t("Пришли ей эскалацией от другой медсестры")}>
                {t("Пришло")}
              </th>
            </tr>
          </thead>
          <tbody>
            {report.by_nurse.map((n) => (
              <tr key={n.nurse_id} className="border-t border-[var(--border)]">
                <td className={TD}>
                  <div className="flex flex-col">
                    <span className="whitespace-nowrap font-medium text-[var(--text)]">{n.full_name}</span>
                    <span className="text-xs text-[var(--muted)]">{n.nurse_id}</span>
                  </div>
                </td>
                <td className={TD_NUM}>{n.assigned}</td>
                <td className={TD_NUM}>{n.acknowledged}</td>
                <td className={TD_NUM}>
                  <Response seconds={n.avg_response_seconds} target={report.target_seconds} />
                </td>
                <td className={`${TD_NUM} ${n.escalated_away ? "font-semibold text-[var(--down)]" : ""}`}>
                  {n.escalated_away}
                </td>
                <td className={TD_NUM}>{n.received_escalations}</td>
              </tr>
            ))}
          </tbody>
        </TableFrame>
        </>
      )}
      <p className="m-0 text-xs text-[var(--muted)]">
        {t("«Ушло» — не подтверждены за 30 с и переданы другой медсестре; «Пришло» — получены эскалацией.")}
      </p>
    </ReportCard>
  );
}

function Response({ seconds, target }: { seconds: number | null; target: number }) {
  if (seconds === null) return <span className="text-[var(--muted)]">—</span>;
  return (
    <span className={`font-medium ${seconds > target ? "text-[var(--warn)]" : "text-[var(--ok)]"}`}>
      {formatDuration(seconds)}
    </span>
  );
}

function FilterSelect<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { id: T; label: MsgKey }[];
  onChange: (value: T) => void;
}) {
  return (
    <Select className="w-52" selectedKey={value} onSelectionChange={(key) => key !== null && onChange(key as T)}>
      <Label>{label}</Label>
      <Select.Trigger>
        <Select.Value />
        <Select.Indicator />
      </Select.Trigger>
      <Select.Popover>
        <ListBox>
          {options.map((o) => (
            <ListBox.Item key={o.id} id={o.id} textValue={t(o.label)}>
              {t(o.label)}
            </ListBox.Item>
          ))}
        </ListBox>
      </Select.Popover>
    </Select>
  );
}

function History({ report }: { report: AlertReport }) {
  const [priority, setPriority] = useState<Priority | "all">("all");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [open, setOpen] = useState<string | null>(null);

  const alerts = report.alerts.filter(
    (a) =>
      (priority === "all" || a.priority === priority) &&
      (status === "all" ||
        (status === "open" && a.status !== "ACKNOWLEDGED") ||
        (status === "escalated" && a.was_escalated) ||
        (status === "acknowledged" && a.status === "ACKNOWLEDGED")),
  );

  return (
    <ReportCard
      title={t("История оповещений")}
      aside={<Chip variant="soft">{t("{part} из {whole}", { part: alerts.length, whole: report.summary.total })}</Chip>}
    >
      <div className="flex flex-wrap gap-3">
        <FilterSelect label={t("Приоритет")} value={priority} options={PRIORITY_FILTERS} onChange={setPriority} />
        <FilterSelect label={t("Статус")} value={status} options={STATUS_FILTERS} onChange={setStatus} />
      </div>
      {report.alerts_truncated && (
        <p className="m-0 text-sm text-[var(--muted)]">
          {t("Показаны последние {n} оповещений; сводка считает все.", { n: report.alerts.length })}
        </p>
      )}
      {alerts.length === 0 ? (
        <p className="m-0 py-4 text-center text-[var(--muted)]">{t("Нет оповещений по выбранным условиям")}</p>
      ) : (
        <TableFrame>
          <thead className="bg-[var(--surface-2)]">
            <tr>
              <th className={`${TH} w-10`} aria-label={t("Журнал")} />
              <th className={TH}>{t("Время")}</th>
              <th className={TH}>{t("Оповещение")}</th>
              <th className={TH}>{t("Приоритет")}</th>
              <th className={TH}>{t("Кто получил и подтвердил")}</th>
              <th className={TH}>{t("Статус")}</th>
              <th className={TH_NUM}>{t("Реакция")}</th>
            </tr>
          </thead>
          <tbody>
            {alerts.map((a) => (
              <HistoryRow
                key={a.alert_id}
                alert={a}
                target={report.target_seconds}
                expanded={open === a.alert_id}
                onToggle={() => setOpen(open === a.alert_id ? null : a.alert_id)}
              />
            ))}
          </tbody>
        </TableFrame>
      )}
    </ReportCard>
  );
}

function HistoryRow({
  alert,
  target,
  expanded,
  onToggle,
}: {
  alert: HistoryAlert;
  target: number;
  expanded: boolean;
  onToggle: () => void;
}) {
  return (
    <Fragment>
      <tr
        className={`cursor-pointer border-t border-[var(--border)] transition-colors hover:bg-[var(--surface-2)] ${
          expanded ? "bg-[var(--surface-2)]" : ""
        }`}
        onClick={onToggle}
      >
        <td className={TD}>
          <Button
            isIconOnly
            size="sm"
            variant="ghost"
            aria-expanded={expanded}
            aria-label={t("Журнал {id}", { id: alert.alert_id })}
            onPress={onToggle}
          >
            <span className={`transition-transform ${expanded ? "rotate-90" : ""}`}>
              <ChevronIcon size={16} />
            </span>
          </Button>
        </td>
        <td className={`${TD} tabular-nums`}>{dateFormat(DATE_TIME).format(new Date(alert.created_at))}</td>
        <td className={TD}>
          <div className="flex flex-col">
            <strong className="text-[var(--text)]">{alert.alert_id}</strong>
            <span className="text-xs text-[var(--muted)]">
              {tData(alert.ward_name)}
              {alert.description && ` · ${tData(alert.description)}`}
            </span>
          </div>
        </td>
        <td className={TD}>
          <Chip size="sm" variant="soft" color={PRIORITY_COLORS[alert.priority]}>
            {t(PRIORITY_LABELS[alert.priority])}
          </Chip>
        </td>
        <td className={TD}>
          <div className="flex flex-col">
            <span>
              {alert.assigned_nurse_name ?? t("никому")}
              {alert.escalated_to_name && (
                <span className="font-medium text-[var(--down)]"> → {alert.escalated_to_name}</span>
              )}
            </span>
            {alert.acknowledged_by_name && (
              <span className="text-xs text-[var(--muted)]">{t("подтвердил(а): {name}", { name: alert.acknowledged_by_name })}</span>
            )}
          </div>
        </td>
        <td className={TD}>
          <Chip size="sm" variant="soft" color={STATUS_COLORS[alert.status]}>
            {t(STATUS_LABELS[alert.status])}
          </Chip>
        </td>
        <td className={TD_NUM}>
          <Response seconds={alert.response_seconds} target={target} />
        </td>
      </tr>
      {expanded && (
        <tr className="bg-[var(--surface-2)]">
          <td />
          <td colSpan={6} className="px-4 pb-4">
            <Journal alertId={alert.alert_id} />
          </td>
        </tr>
      )}
    </Fragment>
  );
}

function Journal({ alertId }: { alertId: string }) {
  const [events, setEvents] = useState<AlertJournalEvent[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getAlertJournal(alertId)
      .then(setEvents)
      .catch((err) => setError(err instanceof ApiError ? err.message : t("Сервер недоступен")));
  }, [alertId]);

  if (error) return <p className="m-0 text-sm text-[var(--down)]">{error}</p>;
  if (!events) return <p className="m-0 text-sm text-[var(--muted)]">{t("Загрузка журнала…")}</p>;

  const start = Date.parse(events[0]?.occurred_at ?? "");
  return (
    <ol className="relative m-0 ml-2 flex list-none flex-col gap-3 border-l-2 border-[var(--border)] py-1 pl-6" aria-label={t("Журнал оповещения {id}", { id: alertId })}>
      {events.map((e) => (
        <li key={e.event_id} className="relative flex flex-wrap items-baseline gap-x-3 text-sm">
          <span
            aria-hidden="true"
            className={`absolute -left-[31px] top-1 size-3 rounded-full ring-4 ring-[var(--surface-2)] ${EVENT_DOTS[e.event_type]}`}
          />
          <span className="tabular-nums text-[var(--muted)]">{dateFormat(TIME).format(new Date(e.occurred_at))}</span>
          <span className="text-[var(--text)]">
            <strong>{t(EVENT_LABELS[e.event_type])}</strong>
            {e.nurse_name && ` · ${e.nurse_name}`}
            {e.event_type !== "CREATED" && (
              <span className="text-[var(--muted)]">
                {" "}
                · {t("через {time}", { time: formatDuration((Date.parse(e.occurred_at) - start) / 1000) })}
              </span>
            )}
          </span>
        </li>
      ))}
    </ol>
  );
}

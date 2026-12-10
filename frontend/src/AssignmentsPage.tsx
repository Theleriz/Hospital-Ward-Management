import {
  Button,
  Card,
  Chip,
  Input,
  Label,
  ListBox,
  Modal,
  Select,
  Table,
  TextField,
  toast,
  ToggleButton,
  ToggleButtonGroup,
} from "@heroui/react";
import { useCallback, useEffect, useState, type Key } from "react";

import {
  addWardNurse,
  ApiError,
  getAssignmentLog,
  getAssignments,
  handOverShift,
  removeWardNurse,
  setPrimaryNurse,
  type AssignmentAction,
  type AssignmentBoard,
  type AssignmentLogEntry,
  type HandoverResult,
  type NurseOption,
  type NurseStatus,
  type WardAssignment,
} from "./api";
import { dateFormat, t, tData, tn, type MsgKey } from "./i18n";
import { initials, Notice, ScreenSkeleton, StatCard } from "./ui";

// "Назначения" is the first screen built with HeroUI (src/heroui.css); the other
// screens still use index.css. Labels and roles are the same as before, so the
// unit and end-to-end tests read the screen the same way.

type NoticeState = { kind: "ok" | "error"; text: string } | null;

type Cell = "none" | "additional" | "primary";

// Labels are translation keys: shown with t()
const STATUS: Record<NurseStatus, { label: MsgKey; color: "success" | "warning" | "default" }> = {
  Available: { label: "Свободна", color: "success" },
  Busy: { label: "Занята", color: "warning" },
  OffShift: { label: "Не на смене", color: "default" },
};

const ACTION_LABELS: Record<AssignmentAction, MsgKey> = {
  ASSIGN_PRIMARY: "Новая основная",
  ASSIGN_ADDITIONAL: "Добавлена дополнительная",
  REMOVE_ADDITIONAL: "Снята дополнительная",
  AUTO_ASSIGN_PRIMARY: "Автоназначение основной",
};

const ACTION_COLORS: Record<AssignmentAction, "accent" | "success" | "danger" | "warning"> = {
  ASSIGN_PRIMARY: "accent",
  ASSIGN_ADDITIONAL: "success",
  REMOVE_ADDITIONAL: "danger",
  AUTO_ASSIGN_PRIMARY: "warning",
};

const TIME: Intl.DateTimeFormatOptions = {
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
};

const ALL_WARDS = "all";

function messageOf(error: unknown): string {
  return error instanceof ApiError ? error.message : t("Сервер недоступен");
}

function cellOf(ward: WardAssignment, nurseId: string): Cell {
  const nurse = ward.nurses.find((n) => n.nurse_id === nurseId);
  if (!nurse) return "none";
  return nurse.is_primary ? "primary" : "additional";
}


/** Head nurse: who works in which ward, primary and additional nurses (T-51). */
export default function AssignmentsPage() {
  const [board, setBoard] = useState<AssignmentBoard | null>(null);
  const [log, setLog] = useState<AssignmentLogEntry[]>([]);
  const [logWard, setLogWard] = useState<number | null>(null);
  const [reason, setReason] = useState("");
  const [notice, setNotice] = useState<NoticeState>(null);
  // Cell being saved, as "ward:nurse"; the whole table waits for one change at a time
  const [saving, setSaving] = useState<string | null>(null);
  const [handoverOpen, setHandoverOpen] = useState(false);

  const reload = useCallback(async () => {
    try {
      const [assignments, entries] = await Promise.all([getAssignments(), getAssignmentLog(logWard)]);
      setBoard(assignments);
      setLog(entries);
    } catch (error) {
      setNotice({ kind: "error", text: messageOf(error) });
    }
  }, [logWard]);

  useEffect(() => {
    void reload();
  }, [reload]);

  async function change(ward: WardAssignment, nurse: NurseOption, to: Cell) {
    const from = cellOf(ward, nurse.nurse_id);
    if (from === to) return;
    const why = reason.trim() || null;
    setSaving(`${ward.ward_id}:${nurse.nurse_id}`);
    try {
      if (to === "primary") {
        await setPrimaryNurse(ward.ward_id, nurse.nurse_id, why);
        const previous = ward.nurses.find((n) => n.is_primary);
        setNotice({
          kind: "ok",
          text: [
            t("{name} — основная медсестра палаты «{ward}».", { name: nurse.full_name, ward: tData(ward.ward_name) }),
            previous ? t("{name} осталась дополнительной.", { name: previous.full_name }) : "",
            t("Новые оповещения палаты пойдут ей, уже созданные остаются у прежних медсестёр."),
          ]
            .filter(Boolean)
            .join(" "),
        });
      } else if (to === "additional") {
        await addWardNurse(ward.ward_id, nurse.nurse_id, why);
        setNotice({ kind: "ok", text: t("{name} добавлена в палату «{ward}» дополнительной", { name: nurse.full_name, ward: tData(ward.ward_name) }) });
      } else {
        await removeWardNurse(ward.ward_id, nurse.nurse_id, why);
        setNotice({ kind: "ok", text: t("{name} снята с палаты «{ward}»", { name: nurse.full_name, ward: tData(ward.ward_name) }) });
      }
      setReason("");
    } catch (error) {
      setNotice({ kind: "error", text: messageOf(error) });
    } finally {
      setSaving(null);
      await reload();
    }
  }

  async function handedOver(result: HandoverResult) {
    setHandoverOpen(false);
    setBoard(result.board);
    const names = (list: NurseOption[]) => list.map((n) => n.full_name).join(", ") || t("никто");
    setNotice({
      kind: "ok",
      text: t(
        "Пересменка: заступили {came}; ушли со смены {went}. Основная медсестра сменилась в {wards} палат(ах), {alerts} ожидающих оповещений передано новой смене.",
        { came: names(result.came_on), went: names(result.went_off), wards: result.wards_changed, alerts: result.alerts_moved },
      ),
    });
    toast.success(t("Смена передана"), { description: t("Заступили: {names}", { names: names(result.came_on) }), timeout: 4000 });
    await reload();
  }

  if (!board) {
    return notice ? (
      <Notice kind={notice.kind}>{notice.text}</Notice>
    ) : (
      <ScreenSkeleton stats={3} cards={2} />
    );
  }

  const assigned = board.wards.reduce((n, w) => n + w.nurses.length, 0);

  return (
    <div className="flex flex-col gap-5">
      {notice && <Notice kind={notice.kind}>{notice.text}</Notice>}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatCard label={t("Палат")} value={board.wards.length} />
        <StatCard label={t("Медсестёр")} value={board.nurses.length} />
        <StatCard label={t("Назначений")} value={assigned} />
      </div>

      <Card>
        <Card.Header className="flex flex-row flex-wrap items-start justify-between gap-3">
          <div>
            <Card.Title render={(props) => <h2 {...props} />}>{t("Медсёстры и палаты")}</Card.Title>
            <Card.Description>
              {t("В каждой палате ровно одна основная медсестра: она получает оповещения палаты первой. Снять основную нельзя — назначьте вместо неё другую, и прежняя останется дополнительной.")}
            </Card.Description>
          </div>
          <div className="flex items-center gap-3">
            <Chip variant="soft">{tn("{n} палата|{n} палаты|{n} палат", board.wards.length)}</Chip>
            <Button onPress={() => setHandoverOpen(true)} isDisabled={saving !== null}>
              {t("Пересменка…")}
            </Button>
          </div>
        </Card.Header>

        <Card.Content className="flex flex-col gap-4">
          <TextField className="max-w-md" value={reason} onChange={setReason} maxLength={200}>
            <Label>{t("Причина изменения (необязательно, попадёт в журнал)")}</Label>
            <Input placeholder={t("например, пересменка")} />
          </TextField>

          <div className="overflow-x-auto rounded-xl border border-[var(--border)]">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="bg-[var(--surface-2)] text-left text-xs uppercase tracking-wide text-[var(--muted)]">
                  <th className="min-w-56 px-4 py-3 font-semibold">{t("Медсестра")}</th>
                  {board.wards.map((w) => (
                    <th key={w.ward_id} className="px-3 py-3 font-semibold">
                      {tData(w.ward_name)}
                      <span className="block font-normal normal-case">№ {w.ward_id}</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {board.nurses.map((nurse) => (
                  <tr key={nurse.nurse_id} className="border-t border-[var(--border)] hover:bg-[var(--surface-2)]">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <span
                          aria-hidden="true"
                          className="flex size-9 shrink-0 items-center justify-center rounded-full bg-[var(--accent-bg)] text-xs font-bold text-[var(--accent)]"
                        >
                          {initials(nurse.full_name)}
                        </span>
                        <div className="flex flex-col gap-1">
                          <strong className="whitespace-nowrap text-[var(--text)]">{nurse.full_name}</strong>
                          <span className="text-xs text-[var(--muted)]">
                            {nurse.nurse_id}
                            {nurse.role === "HeadNurse" ? ` · ${t("старшая")}` : ""}
                          </span>
                          <Chip size="sm" variant="soft" color={STATUS[nurse.status].color} className="w-fit">
                            {t(STATUS[nurse.status].label)}
                          </Chip>
                        </div>
                      </div>
                    </td>
                    {board.wards.map((ward) => (
                      <td key={ward.ward_id} className="px-3 py-3">
                        <AssignmentCell
                          ward={ward}
                          nurse={nurse}
                          busy={saving !== null}
                          saving={saving === `${ward.ward_id}:${nurse.nurse_id}`}
                          onChange={(to) => change(ward, nurse, to)}
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <Legend />
        </Card.Content>
      </Card>

      <AssignmentLog entries={log} wards={board.wards} ward={logWard} onWard={setLogWard} />

      <HandoverDialog
        isOpen={handoverOpen}
        onOpenChange={setHandoverOpen}
        nurses={board.nurses}
        onDone={handedOver}
      />
    </div>
  );
}

/** Shift handover in one action: tick the incoming nurses, the rest of the shift goes off. */
function HandoverDialog({
  isOpen,
  onOpenChange,
  nurses,
  onDone,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  nurses: NurseOption[];
  onDone: (result: HandoverResult) => void;
}) {
  const ward = nurses.filter((n) => n.role === "Nurse");
  const [incoming, setIncoming] = useState<Set<string>>(new Set());
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Each time it opens: the nurses who are off now are usually the next shift
  useEffect(() => {
    if (!isOpen) return;
    setIncoming(new Set(nurses.filter((n) => n.role === "Nurse" && n.status === "OffShift").map((n) => n.nurse_id)));
    setReason("");
    setError(null);
  }, [isOpen, nurses]);

  const leaving = ward.filter((n) => n.status !== "OffShift" && !incoming.has(n.nurse_id));

  function toggle(nurseId: string, on: boolean) {
    const next = new Set(incoming);
    if (on) next.add(nurseId);
    else next.delete(nurseId);
    setIncoming(next);
  }

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      // In the order of the list, so the server's choice of primaries is predictable
      onDone(await handOverShift(ward.filter((n) => incoming.has(n.nurse_id)).map((n) => n.nurse_id), reason.trim() || null));
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal.Backdrop isOpen={isOpen} onOpenChange={(open) => !busy && onOpenChange(open)} className="backdrop-blur-sm">
      <Modal.Container size="md">
        <Modal.Dialog aria-label={t("Пересменка")}>
          <Modal.Header>
            <Modal.Heading>{t("Пересменка")}</Modal.Heading>
            <p className="m-0 text-sm text-[var(--muted)]">
              {t("Отметьте, кто заступает. Каждая палата получит основную медсестру новой смены, ожидающие оповещения уйдут к ней, остальные медсёстры уйдут со смены. Всё попадёт в журнал.")}
            </p>
          </Modal.Header>
          <Modal.Body className="flex flex-col gap-4">
            {error && <Notice kind="error">{error}</Notice>}
            <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-label={t("Кто заступает")}>
              {ward.map((n) => {
                const on = incoming.has(n.nurse_id);
                return (
                  <li key={n.nurse_id}>
                    <label
                      className={`flex cursor-pointer flex-row items-center gap-3 rounded-xl border p-3 text-left font-normal transition-colors ${
                        on ? "border-[var(--accent)] bg-[var(--accent-bg)]" : "border-[var(--border)] hover:bg-[var(--surface-2)]"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={on}
                        disabled={busy}
                        onChange={(e) => toggle(n.nurse_id, e.target.checked)}
                        className="h-[18px] w-[18px] shrink-0 cursor-pointer accent-[var(--accent)]"
                      />
                      <span className="flex min-w-0 flex-1 flex-col">
                        <strong className="text-[var(--text)]">{n.full_name}</strong>
                        <span className="text-xs text-[var(--muted)]">
                          {n.nurse_id} · {t("сейчас: {status}", { status: t(STATUS[n.status].label).toLowerCase() })}
                        </span>
                      </span>
                      {on ? (
                        <Chip size="sm" variant="soft" color="success">
                          {t("заступает")}
                        </Chip>
                      ) : n.status !== "OffShift" ? (
                        <Chip size="sm" variant="soft" color="warning">
                          {t("уйдёт")}
                        </Chip>
                      ) : null}
                    </label>
                  </li>
                );
              })}
            </ul>
            <TextField value={reason} onChange={setReason} maxLength={200} isDisabled={busy}>
              <Label>{t("Причина (необязательно, попадёт в журнал)")}</Label>
              <Input placeholder={t("Пересменка")} />
            </TextField>
            <p className="m-0 text-sm text-[var(--muted)]" aria-live="polite">
              {t("Заступают: {in} · уйдут со смены: {out}", { in: incoming.size, out: leaving.length })}
              {leaving.length > 0 && ` (${leaving.map((n) => n.full_name).join(", ")})`}
            </p>
          </Modal.Body>
          <Modal.Footer>
            <Button variant="secondary" isDisabled={busy} onPress={() => onOpenChange(false)}>
              {t("Отмена")}
            </Button>
            <Button isDisabled={busy || incoming.size === 0} onPress={() => void submit()}>
              {busy ? t("Передаём смену…") : t("Передать смену")}
            </Button>
          </Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}



function Legend() {
  return (
    <div className="flex flex-wrap items-center gap-4 text-xs text-[var(--muted)]">
      <span className="flex items-center gap-2">
        <span className="rounded-md bg-[var(--accent)] px-2 py-0.5 font-semibold text-white">{t("Осн.")}</span>
        {t("основная: оповещения палаты идут ей первой")}
      </span>
      <span className="flex items-center gap-2">
        <span className="rounded-md bg-[var(--accent-bg)] px-2 py-0.5 font-semibold text-[var(--accent)]">{t("Доп.")}</span>
        {t("дополнительная: видит оповещения палаты")}
      </span>
      <span className="flex items-center gap-2">
        <span className="rounded-md border border-[var(--border)] px-2 py-0.5">—</span>
        {t("не работает в палате")}
      </span>
    </div>
  );
}

const OPTIONS: { value: Cell; label: MsgKey | "—"; selected: string }[] = [
  {
    value: "none",
    label: "—",
    selected: "data-[selected=true]:!bg-[var(--border-strong)] data-[selected=true]:!text-[var(--text)]",
  },
  {
    value: "additional",
    label: "Доп.",
    selected: "data-[selected=true]:!bg-[var(--accent-bg)] data-[selected=true]:!text-[var(--accent)]",
  },
  {
    value: "primary",
    label: "Осн.",
    selected: "data-[selected=true]:!bg-[var(--accent)] data-[selected=true]:!text-white",
  },
];

function AssignmentCell({
  ward,
  nurse,
  busy,
  saving,
  onChange,
}: {
  ward: WardAssignment;
  nurse: NurseOption;
  busy: boolean;
  saving: boolean;
  onChange: (to: Cell) => void;
}) {
  const current = cellOf(ward, nurse.nurse_id);
  const offShift = nurse.status === "OffShift";

  // Why an option cannot be chosen, or null when it can
  const blocked = (option: Cell): string | null => {
    if (option === current) return null;
    if (current === "primary") return t("Основную нельзя снять: назначьте другую основную");
    if (offShift && option !== "none") return t("Медсестра не на смене");
    return null;
  };

  return (
    // aria-busy on a wrapper: ToggleButtonGroup passes only its own props to the DOM
    <div aria-busy={saving}>
      <ToggleButtonGroup
        aria-label={`${nurse.full_name}, ${tData(ward.ward_name)}`}
        selectionMode="single"
        disallowEmptySelection
        size="sm"
        selectedKeys={[current]}
        onSelectionChange={(keys: Set<Key>) => {
          const [next] = keys;
          if (next) onChange(next as Cell);
        }}
        isDisabled={busy}
        className={saving ? "animate-pulse" : undefined}
      >
        {OPTIONS.map((o) => {
          const reason = blocked(o.value);
          return (
            <ToggleButton
              key={o.value}
              id={o.value}
              isDisabled={reason !== null}
              className={`min-w-11 font-semibold ${o.selected}`}
            >
              {/* The title lives on the label: a disabled button gets no pointer events */}
              <span title={reason ?? undefined}>{o.label === "—" ? "—" : t(o.label)}</span>
            </ToggleButton>
          );
        })}
      </ToggleButtonGroup>
    </div>
  );
}

function AssignmentLog({
  entries,
  wards,
  ward,
  onWard,
}: {
  entries: AssignmentLogEntry[];
  wards: WardAssignment[];
  ward: number | null;
  onWard: (ward: number | null) => void;
}) {
  return (
    <Card>
      <Card.Header className="flex flex-row flex-wrap items-center justify-between gap-3">
        <Card.Title render={(props) => <h2 {...props} />}>{t("Журнал назначений")}</Card.Title>
        <Select
          aria-label={t("Палата в журнале")}
          className="w-60"
          selectedKey={ward === null ? ALL_WARDS : String(ward)}
          onSelectionChange={(key) => onWard(key === ALL_WARDS || key === null ? null : Number(key))}
        >
          <Select.Trigger>
            <Select.Value />
            <Select.Indicator />
          </Select.Trigger>
          <Select.Popover>
            <ListBox>
              <ListBox.Item id={ALL_WARDS} textValue={t("все палаты")}>
                {t("все палаты")}
              </ListBox.Item>
              {wards.map((w) => (
                <ListBox.Item key={w.ward_id} id={String(w.ward_id)} textValue={tData(w.ward_name)}>
                  {tData(w.ward_name)}
                </ListBox.Item>
              ))}
            </ListBox>
          </Select.Popover>
        </Select>
      </Card.Header>
      <Card.Content>
        <Table>
          <Table.ScrollContainer>
            <Table.Content aria-label={t("Журнал назначений")}>
              <Table.Header>
                <Table.Column isRowHeader>{t("Когда")}</Table.Column>
                <Table.Column>{t("Палата")}</Table.Column>
                <Table.Column>{t("Что")}</Table.Column>
                <Table.Column>{t("Медсестра")}</Table.Column>
                <Table.Column>{t("Кто изменил")}</Table.Column>
                <Table.Column>{t("Причина")}</Table.Column>
              </Table.Header>
              <Table.Body
                renderEmptyState={() => (
                  <p className="py-6 text-center text-sm text-[var(--muted)]">{t("Изменений пока не было")}</p>
                )}
              >
                {entries.map((e) => (
                  <Table.Row key={e.log_id} id={e.log_id}>
                    <Table.Cell>
                      <span className="tabular-nums">{dateFormat(TIME).format(new Date(e.changed_at))}</span>
                    </Table.Cell>
                    <Table.Cell>{tData(e.ward_name)}</Table.Cell>
                    <Table.Cell>
                      <div className="flex flex-col gap-1">
                        <Chip size="sm" variant="soft" color={ACTION_COLORS[e.action]} className="w-fit">
                          {t(ACTION_LABELS[e.action])}
                        </Chip>
                        {e.previous_primary_nurse_id && e.action.endsWith("PRIMARY") && (
                          <span className="text-xs text-[var(--muted)]">{t("вместо {id}", { id: e.previous_primary_nurse_id })}</span>
                        )}
                      </div>
                    </Table.Cell>
                    <Table.Cell>{e.nurse_name}</Table.Cell>
                    <Table.Cell>{e.changed_by_name ?? t("автоматически")}</Table.Cell>
                    <Table.Cell>{tData(e.reason) ?? "—"}</Table.Cell>
                  </Table.Row>
                ))}
              </Table.Body>
            </Table.Content>
          </Table.ScrollContainer>
        </Table>
      </Card.Content>
    </Card>
  );
}

import { Button, Card, Chip, Tabs } from "@heroui/react";
import { useEffect, useState, type FormEvent } from "react";

import { ApiError, getSimulatorWards, raiseAlert, type AlertSource, type Priority, type SimulatorWard } from "./api";
import { ChoiceCards, ChoiceField, Field, FormCard, SideCard, SimLayout, Wide, type Choice } from "./fields";
import { t, tData } from "./i18n";
import MaternalMewsSimulator from "./MaternalMewsSimulator";
import News2Simulator from "./News2Simulator";
import PewsSimulator from "./PewsSimulator";
import { Notice } from "./ui";

type NoticeState = { kind: "ok" | "error"; text: string } | null;
type Mode = "MANUAL" | "NEWS2" | "PEWS" | "MATERNAL_MEWS";

// Functions, not constants: the texts follow the interface language
const MODES = (): Choice<Mode>[] => [
  { value: "MANUAL", label: t("Ручной сценарий"), hint: t("существующий симулятор с выбранным приоритетом") },
  { value: "NEWS2", label: t("NEWS2 по показателям"), hint: t("сервер рассчитывает баллы и приоритет") },
  { value: "PEWS", label: t("Детский PEWS"), hint: t("учебная оценка для общих детских палат") },
  { value: "MATERNAL_MEWS", label: t("Акушерский MEWS"), hint: t("учебная оценка матери при беременности и после родов") },
];

const SOURCES = (): Choice<AlertSource>[] => [
  { value: "MONITOR", label: t("Монитор пациента"), hint: t("показатели вышли за границы") },
  { value: "CALL_BUTTON", label: t("Кнопка вызова"), hint: t("пациент зовёт медсестру") },
];

const PRIORITY_COLORS: Record<Priority, "danger" | "warning" | "default"> = {
  CRITICAL: "danger",
  HIGH: "warning",
  LOW: "default",
};

const PRIORITIES = (): Choice<Priority>[] => [
  { value: "CRITICAL", hint: t("угроза жизни") },
  { value: "HIGH", hint: t("нужна помощь скоро") },
  { value: "LOW", hint: t("без эскалации") },
].map((p) => ({
  ...p,
  value: p.value as Priority,
  label: (
    <Chip size="sm" variant="soft" color={PRIORITY_COLORS[p.value as Priority]} className="font-bold">
      {p.value}
    </Chip>
  ),
}));

/** Demo stand-in for patient monitors and call buttons (T-26). */
export default function SimulatorPage() {
  const [mode, setMode] = useState<Mode>("MANUAL");
  const [news2Busy, setNews2Busy] = useState(false);
  const [wards, setWards] = useState<SimulatorWard[]>([]);
  const [wardId, setWardId] = useState("");
  const [patientId, setPatientId] = useState("");
  const [source, setSource] = useState<AlertSource>("MONITOR");
  const [priority, setPriority] = useState<Priority>("CRITICAL");
  const [description, setDescription] = useState("");
  const [notice, setNotice] = useState<NoticeState>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getSimulatorWards()
      .then((data) => {
        setWards(data);
        const first = data.find((w) => w.patients.length) ?? data[0];
        if (first) {
          setWardId(String(first.ward_id));
          setPatientId(first.patients[0] ? String(first.patients[0].patient_id) : "");
        }
      })
      .catch((err) => setNotice({ kind: "error", text: err instanceof ApiError ? err.message : t("Сервер недоступен") }));
  }, []);

  const ward = wards.find((w) => String(w.ward_id) === wardId);

  function chooseWard(value: string) {
    setWardId(value);
    const next = wards.find((w) => String(w.ward_id) === value);
    setPatientId(next?.patients[0] ? String(next.patients[0].patient_id) : "");
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const raised = await raiseAlert({
        ward_id: Number(wardId),
        patient_id: patientId ? Number(patientId) : null,
        source,
        priority,
        description: description.trim() || null,
      });
      setNotice({
        kind: "ok",
        text:
          raised.repeat_count > 1
            ? t("Тот же сигнал ещё раз: новое оповещение не создано, {id} повторилось ×{n}", {
                id: raised.alert_id,
                n: raised.repeat_count,
              })
            : t("{id} создано, назначено: {nurse}", {
                id: raised.alert_id,
                nurse: raised.assigned_nurse_id ?? t("никому — в палате нет медсестры на смене"),
              }),
      });
    } catch (err) {
      setNotice({ kind: "error", text: err instanceof ApiError ? err.message : t("Сервер недоступен") });
    } finally {
      setBusy(false);
    }
  }

  const modeControls = (
    <Card>
      <Card.Content className="flex flex-col gap-3">
        <Tabs
          selectedKey={mode}
          onSelectionChange={(key) => {
            setMode(key as Mode);
            setNotice(null);
          }}
          isDisabled={busy || news2Busy}
        >
          <Tabs.ListContainer>
            <Tabs.List aria-label={t("Режим симулятора")}>
              {MODES().map((m) => (
                <Tabs.Tab key={m.value} id={m.value}>
                  {m.label}
                  <Tabs.Indicator />
                </Tabs.Tab>
              ))}
            </Tabs.List>
          </Tabs.ListContainer>
        </Tabs>
        <p className="m-0 text-sm text-[var(--muted)]">{MODES().find((m) => m.value === mode)?.hint}</p>
      </Card.Content>
    </Card>
  );

  const loadError = notice?.kind === "error" && <Notice kind="error">{notice.text}</Notice>;

  if (mode === "NEWS2") {
    return (
      <div className="flex flex-col gap-5">
        {modeControls}
        {loadError}
        <News2Simulator wards={wards} onBusyChange={setNews2Busy} />
      </div>
    );
  }

  if (mode === "PEWS") {
    return (
      <div className="flex flex-col gap-5">
        {modeControls}
        {loadError}
        <PewsSimulator wards={wards} />
      </div>
    );
  }

  if (mode === "MATERNAL_MEWS") {
    return (
      <div className="flex flex-col gap-5">
        {modeControls}
        {loadError}
        <MaternalMewsSimulator wards={wards} />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      {modeControls}
      {notice && <Notice kind={notice.kind}>{notice.text}</Notice>}
      <SimLayout>
        <FormCard title={t("Новое оповещение")} onSubmit={onSubmit}>
          <ChoiceField
            label={t("Палата")}
            value={wardId}
            onChange={chooseWard}
            options={wards.map((w) => [String(w.ward_id), tData(w.ward_name)] as const)}
            isRequired
            hint={t("Получит: {nurse}", { nurse: ward ? (ward.nurse_on_duty ?? t("никто — нет медсестры на смене")) : "…" })}
          />
          <ChoiceField
            label={t("Пациент")}
            value={patientId}
            onChange={setPatientId}
            options={[
              ...(ward?.patients.map((p) => [String(p.patient_id), p.full_name] as const) ?? []),
              ["", t("без пациента (кнопка в коридоре)")] as const,
            ]}
          />
          <Wide>
            <ChoiceCards label={t("Источник")} value={source} onChange={setSource} choices={SOURCES()} />
          </Wide>
          <Wide>
            <ChoiceCards label={t("Приоритет")} value={priority} onChange={setPriority} choices={PRIORITIES()} />
          </Wide>
          <Field
            className="md:col-span-2"
            label={t("Описание (необязательно)")}
            value={description}
            onChange={setDescription}
            maxLength={200}
            placeholder={t("по умолчанию — типовое для источника и приоритета")}
          />
          <Wide>
            <Button type="submit" isDisabled={busy || !wardId}>
              {busy ? t("Отправка…") : t("Создать оповещение")}
            </Button>
          </Wide>
        </FormCard>

        <SideCard title={t("Как это работает")}>
          <p className="m-0">
            {t("Только для демонстрации: экран заменяет монитор пациента и кнопку вызова. Оповещение появляется на посту медсестры палаты при обновлении списка.")}
          </p>
          <ul className="m-0 flex list-none flex-col gap-3 p-0">
            <li className="flex items-start gap-3">
              <Chip size="sm" variant="soft" color="danger" className="shrink-0">
                Critical
              </Chip>
              <span>{t("звук на посту; через 30 с без подтверждения — эскалация по правилам отделения")}</span>
            </li>
            <li className="flex items-start gap-3">
              <Chip size="sm" variant="soft" color="warning" className="shrink-0">
                High
              </Chip>
              <span>{t("звук на посту; эскалация через 30 с, как у критического")}</span>
            </li>
            <li className="flex items-start gap-3">
              <Chip size="sm" variant="soft" className="shrink-0">
                Low
              </Chip>
              <span>{t("без звука и без эскалации, ждёт медсестру палаты")}</span>
            </li>
          </ul>
        </SideCard>
      </SimLayout>
    </div>
  );
}

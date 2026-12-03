import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import AdmissionsPage from "./AdmissionsPage";
import LoginScreen from "./LoginScreen";
import PewsSimulator from "./PewsSimulator";
import SimulatorPage from "./SimulatorPage";
import StaffReviewPage from "./StaffReviewPage";
import type { ActiveAdmission, PewsAssessment, SimulatorWard, StaffReviewRequest, User, Ward } from "./api";

afterEach(cleanup);
// HeroUI measures its scroll areas and animates the tab indicator; jsdom has neither API
beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  Element.prototype.getAnimations ??= () => [];
});

type Call = { url: string; method: string; body: unknown };
function mockApi(handle: (request: Call) => Response) {
  const calls: Call[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const call = { url, method: init?.method ?? "GET", body: JSON.parse(String(init?.body ?? "null")) };
    calls.push(call);
    return handle(call);
  }));
  return calls;
}
const unexpected = ({ method, url }: Call): never => { throw new Error(`Unexpected ${method} ${url}`); };
const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
const set = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });

// A HeroUI drop-down is a button named by its label (aria-labelledby: value, then label);
// React Aria keeps a hidden native <select> beside it, which the tests set directly.
function trigger(label: string): HTMLElement {
  const found = screen.getAllByRole("button").find((b) => {
    const ids = (b.getAttribute("aria-labelledby") ?? "").split(" ");
    return b.getAttribute("aria-haspopup") === "listbox" && document.getElementById(ids[ids.length - 1])?.textContent?.startsWith(label);
  });
  if (!found) throw new Error(`No drop-down "${label}"`);
  return found;
}
function dropdown(label: string): HTMLSelectElement {
  let root = trigger(label).parentElement!;
  while (!root.querySelector("select")) root = root.parentElement!;
  return root.querySelector("select")!;
}
const findOption = (label: string, name: string | RegExp) =>
  waitFor(() => within(dropdown(label)).getByRole("option", { name, hidden: true }));
const mode = (name: RegExp) => fireEvent.click(screen.getByRole("tab", { name }));

const adultWard = {
  ward_id: 101, ward_name: "Общая палата", nurse_on_duty: "NURSE-TEST",
  patients: [{ patient_id: 12, full_name: "Учебный пациент" }],
};
const childWard: Ward = {
  ward_id: 105, ward_name: "Детская палата", floor: 1, ward_type: "Paediatrics",
  capacity: 4, occupied: 0, available: 4,
};

describe("Основные сценарии MedBase", () => {
  it("передаёт данные входа и возвращает пользователя с ролью", async () => {
    const user: User = { account_id: "NURSE-TEST", full_name: "Учебная медсестра", role: "Nurse" };
    const onLogin = vi.fn();
    const calls = mockApi((call) => {
      if (call.url === "/api/auth/options") return Response.json({ badge_only: false });
      if (call.url === "/api/auth/login") return Response.json(user);
      return unexpected(call);
    });
    render(<LoginScreen onLogin={onLogin} />);
    set(screen.getByPlaceholderText("BADGE-1001"), "BADGE-9999");
    set(screen.getByPlaceholderText("••••"), "9876");
    fireEvent.click(button("Войти"));
    await vi.waitFor(() => expect(onLogin).toHaveBeenCalledExactlyOnceWith(user));
    expect(calls.filter(({ method }) => method === "POST")).toEqual([{ url: "/api/auth/login", method: "POST", body: { badge_id: "BADGE-9999", pin: "9876" } }]);
  });

  it("госпитализирует ребёнка в детскую палату и обновляет список", async () => {
    const payload = { full_name: "Учебная пациентка", dob: "2018-05-15", phone: "+77015550199", gender: "Female", ward_id: 105 } as const;
    const admission: ActiveAdmission = { ...payload, patient_id: 41, ward_name: childWard.ward_name, admission_id: 1, admit_date: "2026-11-30" };
    let active: ActiveAdmission[] = [];
    const calls = mockApi((call) => {
      if (call.url === "/api/wards") return Response.json([childWard]);
      if (call.url === "/api/admissions/active") return Response.json(active);
      if (call.url === "/api/admissions" && call.method === "POST") {
        active = [admission];
        return Response.json(admission, { status: 201 });
      }
      return unexpected(call);
    });
    render(<AdmissionsPage />);
    await findOption("Палата", /Детская палата/);
    set(screen.getByLabelText("ФИО"), payload.full_name);
    set(screen.getByLabelText("Дата рождения"), payload.dob);
    set(screen.getByLabelText("Телефон"), "+7 (701) 555-01-99");
    set(dropdown("Пол"), payload.gender);
    set(dropdown("Палата"), String(childWard.ward_id));
    fireEvent.click(button("Госпитализировать"));
    expect((await screen.findByRole("status")).textContent).toContain("госпитализирован(а)");
    expect(await screen.findByRole("cell", { name: /Учебная пациентка/ })).toBeTruthy();
    expect(calls.filter(({ method }) => method === "POST")).toEqual([{ url: "/api/admissions", method: "POST", body: payload }]);
  });

  it("отправляет ручное оповещение с выбранным источником и приоритетом", async () => {
    const calls = mockApi((call) => {
      if (call.url === "/api/simulator/wards") return Response.json([adultWard]);
      if (call.url === "/api/simulator/alerts") return Response.json({ alert_id: "AL-TEST", assigned_nurse_id: "NURSE-TEST" });
      return unexpected(call);
    });
    render(<SimulatorPage />);
    await findOption("Пациент", "Учебный пациент");
    fireEvent.click(screen.getByRole("radio", { name: /^Кнопка вызова/ }));
    fireEvent.click(screen.getByRole("radio", { name: /^HIGH/ }));
    fireEvent.click(button("Создать оповещение"));
    expect((await screen.findByRole("status")).textContent).toContain("AL-TEST создано");
    expect(calls.filter(({ method }) => method === "POST")).toEqual([{
      url: "/api/simulator/alerts", method: "POST",
      body: { ward_id: 101, patient_id: 12, source: "CALL_BUTTON", priority: "HIGH", description: null },
    }]);
  });

  it("в NEWS2 требует пациента, а при смене палаты сбрасывает выбор", async () => {
    const calls = mockApi((call) => call.url === "/api/simulator/wards"
      ? Response.json([adultWard, { ...adultWard, ward_id: 102, ward_name: "Другая палата", patients: [] }]) : unexpected(call));
    render(<SimulatorPage />);
    mode(/^NEWS2/);
    await findOption("Пациент", "Учебный пациент");
    expect(dropdown("Пациент").value).toBe("");
    expect(button("Рассчитать приоритет").disabled).toBe(true);
    set(dropdown("Пациент"), "12");
    expect(button("Рассчитать приоритет").disabled).toBe(false);
    set(dropdown("Палата"), "102");
    expect(dropdown("Пациент").value).toBe("");
    expect(button("Рассчитать приоритет").disabled).toBe(true);
    expect(calls.map(({ url }) => url)).toEqual(["/api/simulator/wards"]);
  });

  it("показывает результат NEWS2 и сбрасывает его после изменения показателей", async () => {
    const calls = mockApi((call) => {
      if (call.url === "/api/simulator/wards") return Response.json([adultWard]);
      if (call.url === "/api/simulator/assess-vitals") return Response.json({
        status: "CLASSIFIED", priority: "LOW", news2_score: 1, news2_risk: "LOW",
        classification_basis: "NEWS2", reason: "Учебная оценка", component_scores: { spo2: 1 },
      });
      return unexpected(call);
    });
    render(<SimulatorPage />);
    mode(/^NEWS2/);
    await findOption("Пациент", "Учебный пациент");
    set(dropdown("Пациент"), "12");
    fireEvent.click(button("Заполнить учебный пример"));
    fireEvent.click(screen.getByRole("checkbox", { name: "Достоверность учебных измерений подтверждена" }));
    fireEvent.click(button("Рассчитать приоритет"));
    await screen.findByRole("heading", { name: "Результат оценки" });
    expect(screen.getByText(/риск NEWS2: низкий/).textContent).toContain("NEWS2: 1");
    expect(button("Создать оповещение по NEWS2").disabled).toBe(false);
    set(screen.getByRole("spinbutton", { name: "SpO₂ (%)" }), "92");
    expect(screen.queryByRole("heading", { name: "Результат оценки" })).toBeNull();
    expect(button("Создать оповещение по NEWS2").disabled).toBe(true);
    expect(calls.filter(({ method }) => method === "POST")).toEqual([{
      url: "/api/simulator/assess-vitals", method: "POST",
      body: expect.objectContaining({ mode: "NEWS2", measurement_confirmed: true }),
    }]);
  });

  it("в MEWS требует дату только после родов и передаёт её серверу в ISO", async () => {
    const calls = mockApi((call) => {
      if (call.url === "/api/simulator/wards") return Response.json([adultWard]);
      if (call.url === "/api/simulator/assess-maternal-mews") return Response.json({
        status: "REVIEW_REQUIRED", reason: "Неполные учебные данные", additional_concerns: [], source_url: "https://example.test/mews",
      });
      return unexpected(call);
    });
    render(<SimulatorPage />);
    mode(/^Акушерский MEWS/);
    await findOption("Палата", "Общая палата");
    set(dropdown("Палата"), "101");
    const status = () => dropdown("Статус матери");
    set(status(), "PREGNANT");
    expect(screen.queryByLabelText("Дата и время родов")).toBeNull();
    set(status(), "POSTPARTUM");
    const date = screen.getByLabelText<HTMLInputElement>("Дата и время родов");
    expect(date.required).toBe(true);
    const value = "2026-11-29T10:00";
    set(date, value);
    fireEvent.click(button("Рассчитать MEWS"));
    await screen.findByRole("heading", { name: "Нужна проверка персоналом" });
    expect(calls.filter(({ method }) => method === "POST")).toEqual([{
      url: "/api/simulator/assess-maternal-mews", method: "POST",
      body: expect.objectContaining({ patient_id: 12, maternal_status: "POSTPARTUM", delivery_at: new Date(value).toISOString() }),
    }]);
  });

  it("в очереди врача закрывает выбранную заявку и показывает автора проверки", async () => {
    const pending: StaffReviewRequest = {
      request_id: 7, patient_id: 12, patient_name: "Учебный пациент", patient_dob: "1990-01-01",
      reason: "Учебная заявка", requested_by: "NURSE-TEST", created_at: "2026-11-30T10:00:00Z",
      status: "PENDING", reviewed_by: null, reviewed_at: null,
    };
    let current = pending;
    const calls = mockApi((call) => {
      if (call.url === "/api/staff-reviews") return Response.json([current]);
      if (call.url === "/api/staff-reviews/7/reviewed" && call.method === "POST") {
        current = { ...pending, status: "REVIEWED", reviewed_by: "DOC-TEST", reviewed_at: "2026-11-30T11:00:00Z" };
        return Response.json(current);
      }
      return unexpected(call);
    });
    render(<StaffReviewPage />);
    await screen.findByRole("heading", { name: pending.patient_name });
    fireEvent.click(button("Проверено"));
    expect(await screen.findByText(/^Проверил: DOC-TEST/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Проверено" })).toBeNull();
    expect(calls.filter(({ method }) => method === "POST")).toEqual([
      { url: "/api/staff-reviews/7/reviewed", method: "POST", body: null },
    ]);
  });
});

const wards: SimulatorWard[] = [
  {
    ward_id: 105,
    ward_name: "Детская палата",
    nurse_on_duty: null,
    patients: [
      { patient_id: 9, full_name: "Учебный ребёнок", age_days: 2922 },
      { patient_id: 10, full_name: "Учебный младенец А", age_days: 27 },
      { patient_id: 11, full_name: "Учебный младенец Б", age_days: 28 },
    ],
  },
  { ward_id: 106, ward_name: "Пустая палата", nurse_on_duty: null, patients: [] },
];

const classified: PewsAssessment = {
  status: "CLASSIFIED",
  score: 1,
  component_scores: { respiratory_rate: 1 },
  signals: [],
  reason: "Учебная оценка",
  chart_key: "5-12",
  chart_name: "NHS England PEWS: 5–12 лет",
  source_url: "https://example.test/pews",
  risk_band: "LOW",
  policy_version: "test",
};

const reason = "Достоверность измерений не подтверждена.";
const reviewRequired: PewsAssessment = {
  ...classified,
  status: "REVIEW_REQUIRED",
  reason,
  score: null,
  component_scores: {},
  risk_band: null,
};
const receipt: StaffReviewRequest = {
  request_id: 1,
  patient_id: 10,
  patient_name: "Учебный младенец А",
  patient_dob: "2026-01-01",
  reason,
  requested_by: "NURSE-TEST",
  created_at: "2026-01-28T12:00:00Z",
  status: "PENDING",
  reviewed_by: null,
  reviewed_at: null,
};

function show(assessment = classified) {
  const calls: { url: string; method?: string; body: unknown }[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, method: init?.method, body: JSON.parse(String(init?.body ?? "null")) });
    if (url === "/api/simulator/assess-pews") return Response.json(assessment);
    if (url === "/api/staff-reviews") return Response.json(receipt, { status: 201 });
    throw new Error(`Unexpected request: ${url}`);
  }));
  render(<PewsSimulator wards={wards} />);
  return calls;
}

const calculate = () => screen.getByRole("button", { name: "Рассчитать PEWS" }) as HTMLButtonElement;
const selectWard = (id = "105") => set(dropdown("Палата"), id);
const selectPatient = (id: string) => set(dropdown("Пациент"), id);

describe("Детский PEWS", () => {
  it("не даёт рассчитать PEWS без пациента, в том числе после выбора пустой палаты", () => {
    const calls = show();
    expect(calculate().disabled).toBe(true);
    selectWard();
    expect(calculate().disabled).toBe(false);
    selectWard("106");
    expect(calculate().disabled).toBe(true);
    expect(calls).toEqual([]);
  });

  it("показывает метку отдельно от имени в 27 дней, но не в 28 дней", () => {
    show();
    selectWard();
    expect(screen.queryByText(/Новорождённый/)).toBeNull();
    const infantOption = within(dropdown("Пациент")).getByRole("option", { name: "Учебный младенец А", hidden: true });
    selectPatient("10");
    const badge = screen.getByText("Новорождённый · 27 дней");
    expect(trigger("Пациент").contains(badge)).toBe(false);
    expect(infantOption.textContent).toBe("Учебный младенец А");
    selectPatient("11");
    expect(screen.queryByText(/Новорождённый/)).toBeNull();
  });

  it("отправляет подтверждённые данные выбранного пациента и показывает результат API", async () => {
    const calls = show();
    selectWard();
    fireEvent.click(screen.getByRole("button", { name: "Заполнить вымышленный пример" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Достоверность учебных измерений подтверждена" }));
    fireEvent.click(calculate());
    await screen.findByRole("heading", { name: "Результат PEWS" });
    expect(screen.getByText("NHS England PEWS: 5–12 лет")).toBeTruthy();
    expect(within(screen.getByRole("table")).getByRole("row", { name: "Частота дыхания 1" })).toBeTruthy();
    expect(calls).toEqual([{
      url: "/api/simulator/assess-pews",
      method: "POST",
      body: expect.objectContaining({ patient_id: 9, measurement_confirmed: true, respiratory_rate: 30 }),
    }]);
  });

  it("отправляет заявку только по кнопке и не обращается к API оповещений", async () => {
    const calls = show(reviewRequired);
    selectWard();
    selectPatient("10");
    fireEvent.click(calculate());
    await screen.findByRole("heading", { name: "Нужна проверка персоналом" });
    expect(screen.queryByText(/Сумма PEWS/)).toBeNull();

    const assessmentCall = {
      url: "/api/simulator/assess-pews",
      method: "POST",
      body: expect.objectContaining({ patient_id: 10, measurement_confirmed: false }),
    };
    expect(calls).toEqual([assessmentCall]);

    fireEvent.click(screen.getByRole("button", { name: "Отправить на проверку" }));
    const sent = await screen.findByRole<HTMLButtonElement>("button", { name: "Отправлено на проверку" });
    await waitFor(() => expect(sent.disabled).toBe(true));
    fireEvent.click(sent);
    expect(calls).toEqual([
      assessmentCall,
      { url: "/api/staff-reviews", method: "POST", body: { patient_id: 10, reason } },
    ]);
  });
});

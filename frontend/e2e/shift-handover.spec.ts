// Shift handover end to end (decisions.md, record 18), in a real browser against the
// running system: the head nurse presses "Пересменка…", ticks the incoming nurse and
// hands the shift over in one action. Every ward gets her as the primary nurse, the
// day shift goes off, the waiting alert moves to her post and she can acknowledge it.

import { expect, test } from "@playwright/test";

import { HEAD_NURSE, openSection, signIn } from "./helpers";

const NURSE_5 = { badge: "BADGE-1005", pin: "5555" }; // Saule Bekova, off shift in the seed
const SEED_PRIMARIES: Record<number, string> = { 101: "NURSE-01", 102: "NURSE-02", 103: "NURSE-03", 104: "NURSE-04" };

// Back to the seed shift for the next run: the day shift comes on again with its wards
test.afterEach(async ({ request }) => {
  await request.post("/api/auth/login", { data: { badge_id: HEAD_NURSE.badge, pin: HEAD_NURSE.pin } });
  await request.post("/api/assignments/handover", {
    data: { incoming: Object.values(SEED_PRIMARIES), reason: "E2E: back to the seed shift" },
  });
  for (const [ward, nurse] of Object.entries(SEED_PRIMARIES)) {
    await request.put(`/api/assignments/${ward}/primary`, { data: { nurse_id: nurse, reason: "E2E: seed state" } });
  }
  await request.post("/api/auth/logout");
});

test("one button hands the whole shift over, and the waiting alert follows", async ({ page }) => {
  const reason = `E2E ${Date.now()} ночная смена`;

  // A waiting alert of the day shift in ward 103 (Madina Tulegenova is its primary nurse)
  await signIn(page, HEAD_NURSE);
  const raised = await page.request.post("/api/simulator/alerts", {
    data: { ward_id: 103, source: "CALL_BUTTON", priority: "LOW", description: `${reason}: вода` },
  });
  expect(raised.status()).toBe(201);
  const { alert_id: alertId } = await raised.json();

  // 1. The head nurse opens the dialog: the nurse who is off shift is already ticked
  await openSection(page, "Назначения");
  await page.getByRole("button", { name: "Пересменка…" }).click();
  const dialog = page.getByRole("dialog", { name: "Пересменка" });
  await expect(dialog.getByRole("checkbox", { name: /Saule Bekova/ })).toBeChecked();
  await expect(dialog.getByRole("checkbox", { name: /Madina Tulegenova/ })).not.toBeChecked();
  await expect(dialog).toContainText("Заступают: 1");

  // 2. One action
  await dialog.getByLabel(/Причина/).fill(reason);
  await dialog.getByRole("button", { name: "Передать смену" }).click();

  await expect(dialog).toBeHidden();
  const notice = page.getByRole("status").filter({ hasText: "Пересменка" });
  await expect(notice).toContainText("заступили Saule Bekova");
  await expect(notice).toContainText("Madina Tulegenova");

  // 3. Saule Bekova is the primary nurse of every ward; the day shift is off
  for (const ward of ["ICU Unit A", "General Medical Ward 1", "Surgical Recovery Ward", "Emergency Overflow Ward"]) {
    await expect(
      page.getByRole("radiogroup", { name: `Saule Bekova, ${ward}` }).getByRole("radio", { name: "Осн." }),
    ).toHaveAttribute("aria-checked", "true");
  }
  // The nurses table comes before the journal
  await expect(page.getByRole("row").filter({ hasText: "Madina Tulegenova" }).first()).toContainText("Не на смене");

  // 4. The journal says who did it and why
  // A HeroUI table row is named by its row header (the time), so find the rows by their text
  const entries = page.getByRole("row").filter({ hasText: reason });
  await expect(entries.first()).toContainText("Новая основная");
  await expect(entries.first()).toContainText("Saule Bekova");
  await expect(entries.first()).toContainText("Gulnara Akhmetova");

  // 5. The waiting alert is on Saule's post now, and she acknowledges it
  await page.getByRole("button", { name: "Выйти" }).click();
  await signIn(page, NURSE_5);
  await openSection(page, "Пост медсестры");
  const card = page.getByRole("article").filter({ hasText: alertId });
  await expect(card).toContainText("Назначено: Saule Bekova");
  await card.getByRole("button", { name: /Подтвердить/ }).click();
  await expect(page.getByRole("article").filter({ hasText: alertId })).toHaveCount(0);
});

// The same signal again is one alert (decisions.md, record 17), in a real browser against
// the running system: a call button is pressed three times, the simulator says the alert
// repeated instead of creating new ones, and the nurse post shows one card with "×3".

import { expect, test } from "@playwright/test";

import { chooseOption, NURSE_3, openSection, signIn } from "./helpers";

const WARD = "Surgical Recovery Ward"; // ward 103: Madina Tulegenova (NURSE-03) is primary

test("a call button pressed three times is one card on the post", async ({ page }) => {
  const description = `E2E ${Date.now()}: просит воды`;

  // 1. The simulator sends the same call three times
  await signIn(page, NURSE_3);
  await openSection(page, "Симулятор устройств");
  await chooseOption(page, "Палата", WARD);
  await chooseOption(page, "Пациент", "без пациента (кнопка в коридоре)");
  await page.getByRole("radio", { name: /Кнопка вызова/ }).click();
  await page.getByRole("radio", { name: /LOW/ }).click();
  await page.getByLabel(/Описание/).fill(description);

  const send = page.getByRole("button", { name: "Создать оповещение" });
  await send.click();
  const notice = page.getByRole("status");
  await expect(notice).toContainText("создано");
  const alertId = (await notice.textContent())!.match(/ALT-\d+/)![0];

  await send.click();
  await expect(notice).toContainText(`${alertId} повторилось ×2`);
  await send.click();
  await expect(notice).toContainText(`${alertId} повторилось ×3`);
  await expect(notice).toContainText("новое оповещение не создано");

  // 2. The post: one card for the call, with the repeat count
  await openSection(page, "Пост медсестры");
  const cards = page.getByRole("article").filter({ hasText: description });
  await expect(cards).toHaveCount(1);
  await expect(cards).toContainText(alertId);
  await expect(cards.getByLabel("Сигнал повторился 3 раза")).toHaveText("×3");

  // 3. Acknowledged once, it is gone; the next call is a new alert again
  await cards.getByRole("button", { name: /Подтвердить/ }).click();
  await expect(page.getByRole("article").filter({ hasText: description })).toHaveCount(0);

  const again = await page.request.post("/api/simulator/alerts", {
    data: { ward_id: 103, source: "CALL_BUTTON", priority: "LOW", description },
  });
  expect(again.status()).toBe(201);
  const next = await again.json();
  expect(next.alert_id).not.toBe(alertId);
  expect(next.repeat_count).toBe(1);

  // Leave nothing open for the next run
  expect((await page.request.post(`/api/alerts/${next.alert_id}/acknowledge`)).status()).toBe(200);
});

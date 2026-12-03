import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";

// These are the defaults for the CI stack. A standalone run against a custom
// backend uses the same MEDBASE_LOGIN_* values in the runner and the server.
const maxFailures = Number(process.env.MEDBASE_LOGIN_MAX_FAILURES ?? 5);
const lockoutSeconds = Number(process.env.MEDBASE_LOGIN_LOCKOUT_SECONDS ?? 300);

test("the rejected login at the threshold shows the lockout warning immediately", async ({ page }) => {
  await page.goto("/");
  // A fresh unknown badge makes retries independent of previous test runs.
  await page.getByLabel("Бейдж", { exact: true }).fill(`TEST-${randomUUID().slice(0, 23)}`);
  const alert = page.getByRole("alert");
  const pin = page.getByLabel("PIN", { exact: true });

  for (let attempt = 1; attempt <= maxFailures; attempt++) {
    await pin.fill("0000");
    const responsePromise = page.waitForResponse((response) =>
      response.url().endsWith("/api/auth/login") && response.request().method() === "POST");
    await page.getByRole("button", { name: "Войти", exact: true }).click();
    const response = await responsePromise;
    if (attempt < maxFailures) {
      expect(response.status()).toBe(401);
      await expect(alert).toHaveText("Вы ввели логин или пароль неправильно. Повторите попытку.");
    } else {
      expect(response.status()).toBe(429);
      expect(response.headers()["retry-after"]).toBe(String(lockoutSeconds));
      await expect(alert).toContainText("Вход временно заблокирован");
      const { detail } = await response.json();
      expect(detail).toContain("Повторите попытку через");
      await expect(alert).toContainText(detail);
    }
    await expect(pin).toHaveValue("");
    await expect(pin).toBeFocused();
  }
});

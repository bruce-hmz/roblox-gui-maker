import { expect, test } from "@playwright/test";

// Collect console errors from the app under test, ignoring errors whose source
// is a third-party origin. Analytics beacons and the launch-directory badges in
// the footer load from outside services whose failures (offline CI runner,
// blocked domains, launchit.site answering CI runners with a same-origin CORP
// response) say nothing about this app.
function isThirdParty(url: string | undefined, appOrigin: string) {
  if (!url) return false;
  try {
    return new URL(url).origin !== appOrigin;
  } catch {
    return false;
  }
}

export function collectConsoleErrors(page: import("@playwright/test").Page) {
  const appOrigin = new URL(
    test.info().project.use.baseURL ?? "http://127.0.0.1:3199"
  ).origin;
  const consoleErrors: string[] = [];
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    if (isThirdParty(message.location().url, appOrigin)) return;
    consoleErrors.push(message.text());
  });
  return consoleErrors;
}

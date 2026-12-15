import { test } from "@playwright/test";
import { expectNoAxeViolations } from "./support/axe";

// The send button fades from half opacity to full when sending ends. Checked
// mid-fade it fails colour contrast, as it did once on WebKit in CI, so the
// check must measure the colours the attendee is left with.
test("the accessibility check waits for a fading control to settle", async ({
  page,
}) => {
  await page.setContent(`<!doctype html>
<html lang="en">
  <head><title>Fade</title></head>
  <body style="background:#fff">
    <main>
      <button id="fade" style="background:#1d4ed8;color:#fff;border:0;padding:12px;opacity:0.5;transition:opacity 1s linear">
        Try again
      </button>
    </main>
  </body>
</html>`);
  await page.evaluate(() => {
    const button = document.getElementById("fade");
    if (!button) throw new Error("Missing button");
    // Settle the starting opacity, then start the fade.
    void getComputedStyle(button).opacity;
    button.style.opacity = "1";
  });
  await expectNoAxeViolations(page);
});

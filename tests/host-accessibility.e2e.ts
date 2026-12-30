import { expect, test } from "@playwright/test";
import axe from "axe-core";

for (const width of [1440, 768, 390]) {
  test(`host text and scroll regions stay accessible at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    const created = await page.request.post("/api/projects", {
      data: { brief: { name: "Accessibility audit" }, useTaste: false },
    });
    expect(created.ok()).toBe(true);
    const project = await created.json();
    const initial = await (
      await page.request.get(`/api/projects/${project.id}/foundation`)
    ).json();
    let writes = 0;
    page.on("request", (request) => {
      if (
        new URL(request.url()).pathname.startsWith("/api/") &&
        request.method() !== "GET"
      )
        writes++;
    });
    for (const route of [
      "projects",
      "profile",
      ...[
        "overview",
        "inspiration",
        "foundation",
        "components",
        "patterns",
        "preview",
        "review",
        "export",
      ].map((step) => `projects/${project.id}/${step}`),
    ]) {
      await page.goto(`/${route}`);
      await expect(page.locator("main h1")).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      await page.addScriptTag({ content: axe.source });
      const violations = await page.evaluate(async () => {
        const result = await (window as unknown as { axe: typeof axe }).axe.run(
          // A/B artwork intentionally illustrates different contrast levels;
          // user-controlled preview documents have their own design audit.
          { include: [[".app-shell"]], exclude: [[".taste-example"]] },
          {
            iframes: false,
            runOnly: { type: "tag", values: ["wcag2a", "wcag2aa"] },
          },
        );
        return result.violations.map((v) => ({
          id: v.id,
          nodes: v.nodes.map((n) => n.target),
        }));
      });
      expect(violations, route).toEqual([]);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        route,
      ).toBe(true);
    }
    await page.goto(`/projects/${project.id}/foundation`);
    const region = page.getByRole("region", {
      name: "画面プレビュー（左右キーでスクロール）",
      exact: true,
    });
    // Enter the scroll region from its preceding toolbar through actual Tab input.
    await page
      .getByRole("button", { name: "Mobile 390px", exact: true })
      .focus();
    await page.keyboard.press("Tab");
    await expect(region).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await expect
      .poll(() => region.evaluate((el) => el.scrollLeft))
      .toBeGreaterThan(0);
    await page.goto(`/projects/${project.id}/export`);
    const markdown = page.getByRole("region", {
      name: "DESIGN.md プレビュー",
      exact: true,
    });
    await markdown.focus();
    await page.keyboard.press("ArrowDown");
    await expect
      .poll(() => markdown.evaluate((el) => el.scrollTop))
      .toBeGreaterThan(0);
    expect(writes).toBe(0);
    expect(
      await (
        await page.request.get(`/api/projects/${project.id}/foundation`)
      ).json(),
    ).toEqual(initial);
    await expect(
      page.getByRole("button", { name: "JSON", exact: true }),
    ).toBeEnabled();
  });
}

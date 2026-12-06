import { readFileSync } from "node:fs"
import path from "node:path"
import { expect, test } from "@playwright/test"

test("lange Sidebar verbirgt ihre Scrollleiste und bleibt bedienbar", async ({ page, isMobile }) => {
  await page.route("**/*", (route) => route.abort())
  await page.setContent(`
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <style>
      .scrollArea { height: 100px; overflow-y: auto; }
      .scrollArea a { display: block; height: 60px; }
    </style>
    <nav class="scrollArea" aria-label="Testnavigation">
      <a href="#first">Erster Eintrag</a><a href="#middle">Mittlerer Eintrag</a>
      <a href="#last">Letzter Eintrag</a>
    </nav>
  `)
  await page.addStyleTag({
    content: readFileSync(path.join(process.cwd(), "components", "layout", "sidebar-scroll.module.css"), "utf8"),
  })

  const nav = page.getByRole("navigation", { name: "Testnavigation" })
  expect(await nav.evaluate((element) => element.scrollHeight)).toBeGreaterThan(
    await nav.evaluate((element) => element.clientHeight),
  )
  expect(await nav.evaluate((element) => getComputedStyle(element).scrollbarWidth)).toBe("none")
  expect(await nav.evaluate((element) => getComputedStyle(element, "::-webkit-scrollbar").display)).toBe("none")
  await nav.hover()
  await page.mouse.wheel(0, 100)
  await expect.poll(() => nav.evaluate((element) => element.scrollTop)).toBeGreaterThan(0)
  await nav.evaluate((element) => { element.scrollTop = 0 })
  await nav.getByRole("link", { name: "Letzter Eintrag" }).focus()
  await expect(nav.getByRole("link", { name: "Letzter Eintrag" })).toBeInViewport()
  expect(await nav.evaluate((element) => element.scrollTop)).toBeGreaterThan(0)

  if (isMobile) {
    await nav.evaluate((element) => { element.scrollTop = 0 })
    const box = await nav.boundingBox()
    if (!box) throw new Error("Testnavigation ist nicht sichtbar")
    const cdp = await page.context().newCDPSession(page)
    const x = box.x + box.width / 2
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y: box.y + 85 }] })
    for (const y of [70, 55, 40, 25]) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: box.y + y }] })
      await page.waitForTimeout(20)
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
    await expect.poll(() => nav.evaluate((element) => element.scrollTop)).toBeGreaterThan(0)
    await cdp.detach()
  }
})

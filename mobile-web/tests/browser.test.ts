import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { existsSync } from "node:fs"
import { chromium, type Browser, type Page } from "playwright-core"
import { startMockServer } from "./mock-server"

let server: Awaited<ReturnType<typeof startMockServer>>
let browser: Browser

const CHROME = process.env.CHROME_PATH ?? "/usr/bin/google-chrome-stable"

beforeAll(async () => {
  if (!existsSync(CHROME)) throw new Error(`Chrome executable not found: ${CHROME}`)
  server = await startMockServer()
  browser = await chromium.launch({
    executablePath: CHROME,
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  })
})

afterAll(async () => {
  await browser?.close()
  server?.close()
})

async function login(page: Page) {
  await page.goto(server.url, { waitUntil: "domcontentloaded" })
  await page.locator("#login-password").fill("secret")
  await page.locator(".login-form button[type=submit]").click()
  await page.locator(".session-row").first().waitFor({ timeout: 10_000 })
}

async function openSession(page: Page) {
  await page.locator(".session-row").first().click()
  await page.locator(".message-list").waitFor({ timeout: 10_000 })
  await page.locator(".diff-block").waitFor({ timeout: 10_000 })
}

describe("mobile web UI", () => {
  test("logs in, shows sessions, and renders rich colors at phone width", async () => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
      colorScheme: "dark",
    })
    const page = await context.newPage()
    const errors: string[] = []
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text())
    })
    page.on("pageerror", (error) => errors.push(error.message))

    await login(page)
    expect(await page.locator(".list-hero").evaluate((el) => getComputedStyle(el).position)).toBe("static")
    expect(await page.locator(".scroll-page").evaluate((el) => getComputedStyle(el).maxWidth)).toBe("none")
    expect(await page.locator(".scroll-page").evaluate((el) => el.getBoundingClientRect().width)).toBe(390)

    await openSession(page)
    await page.locator(".shiki").first().waitFor()
    await page.locator(".reasoning-block").waitFor()
    await page.locator(".tool-card").first().waitFor()
    const reasoning = page.locator(".reasoning-block").first()
    const tool = page.locator(".tool-card:not(.tool-shell)").first()
    const shell = page.locator(".tool-shell").first()
    expect(await reasoning.evaluate((element) => (element as HTMLDetailsElement).open)).toBe(false)
    expect(await tool.evaluate((element) => (element as HTMLDetailsElement).open)).toBe(false)
    expect(await shell.evaluate((element) => (element as HTMLDetailsElement).open)).toBe(false)
    await page.screenshot({ path: "/tmp/opencode-mobile-phone-collapsed.png", fullPage: false })
    await reasoning.locator(":scope > summary").click()
    await tool.locator(":scope > summary").click()
    await shell.locator(":scope > summary").click()
    await page.locator(".ansi-output").first().waitFor()

    const colors = await page.evaluate(() => {
      const css = (selector: string) => {
        const element = document.querySelector(selector)
        return element ? getComputedStyle(element) : undefined
      }
      const distinct = (selector: string) => {
        const set = new Set<string>()
        document.querySelectorAll(selector).forEach((element) => {
          const color = getComputedStyle(element).color
          if (color && color !== "rgba(0, 0, 0, 0)") set.add(color)
        })
        return [...set]
      }
      return {
        bodyText: css(".message-user .md-content p")?.color,
        heading: css(".message-user .md-content h1")?.color,
        strong: css(".message-user .md-content strong")?.color,
        em: css(".message-user .md-content em")?.color,
        emStyle: css(".message-user .md-content em")?.fontStyle,
        link: css(".message-user .md-content a")?.color,
        inlineCode: css(".message-user .md-content code")?.color,
        shikiColors: distinct(".shiki span"),
        diffAddBg: css(".diff-add")?.backgroundColor,
        diffDelBg: css(".diff-del")?.backgroundColor,
        diffHunkBg: css(".diff-hunk")?.backgroundColor,
        diffWords: document.querySelectorAll(".diff-word").length,
        diffTokens: document.querySelectorAll(".diff-code .token").length,
        ansiColors: distinct(".ansi-output span"),
        xss: (window as unknown as { __xss?: number }).__xss,
        assistantBorderWidth: css(".message-assistant")?.borderTopWidth,
        userBorderWidth: css(".message-user")?.borderTopWidth,
        sendButtonBackgroundImage: css(".send-button")?.backgroundImage,
        svgGradients: document.querySelectorAll("linearGradient").length,
        fixedTop: [...document.querySelectorAll("*")].filter((element) => {
          const style = getComputedStyle(element)
          if (style.position !== "fixed" && style.position !== "sticky") return false
          const rect = element.getBoundingClientRect()
          return rect.height > 0 && rect.width > 0 && rect.top < 120
        }).length,
        maxWidths: [...document.querySelectorAll(".session-screen, .chat-scroll, .message, .md-content, .code-block, .diff-block")].map(
          (element) => getComputedStyle(element).maxWidth,
        ),
        pageWidth: document.querySelector(".session-screen")?.getBoundingClientRect().width,
        horizontalOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      }
    })

    expect(colors.bodyText).toBeDefined()
    expect(colors.xss).toBeUndefined()
    expect(colors.fixedTop).toBe(0)
    expect(colors.pageWidth).toBe(390)
    expect(colors.horizontalOverflow).toBeLessThanOrEqual(1)
    expect(colors.maxWidths.every((value) => value === "none")).toBe(true)
    expect(colors.heading).toBe(colors.link)
    expect(colors.strong).toBe(colors.em)
    expect(colors.heading).not.toBe(colors.bodyText)
    expect(colors.strong).not.toBe(colors.bodyText)
    expect(colors.emStyle).toBe("italic")
    expect(colors.inlineCode).not.toBe(colors.bodyText)
    expect(new Set([colors.bodyText, colors.heading, colors.strong, colors.inlineCode]).size).toBe(4)
    expect(Number.parseFloat(colors.assistantBorderWidth ?? "")).toBe(0)
    expect(Number.parseFloat(colors.userBorderWidth ?? "")).toBeGreaterThan(0)
    expect(colors.sendButtonBackgroundImage).toBe("none")
    expect(colors.svgGradients).toBe(0)
    expect(colors.shikiColors.length).toBeGreaterThanOrEqual(3)
    expect(colors.diffAddBg).not.toBe(colors.diffDelBg)
    expect(colors.diffHunkBg).not.toBe(colors.diffAddBg)
    expect(colors.diffWords).toBeGreaterThan(0)
    expect(colors.diffTokens).toBeGreaterThan(0)
    expect(colors.ansiColors.length).toBeGreaterThanOrEqual(2)
    expect(colors.ansiColors).not.toContain(colors.bodyText)
    const ansiHtml = await page.locator(".ansi-output").first().innerHTML()
    expect(ansiHtml).toContain("var(--ansi-green)")
    expect(ansiHtml).toContain("var(--ansi-red)")
    expect(errors).toEqual([])

    await page.screenshot({ path: "/tmp/opencode-mobile-phone.png", fullPage: false })
    await context.close()
  })

  test("uses a full-width single column on iPad and lets the top header scroll away", async () => {
    const context = await browser.newContext({
      viewport: { width: 1024, height: 1366 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
      colorScheme: "dark",
    })
    const page = await context.newPage()
    const errors: string[] = []
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text())
    })
    page.on("pageerror", (error) => errors.push(error.message))

    await login(page)
    await openSession(page)
    await page.locator(".shiki").first().waitFor()
    const layout = await page.evaluate(() => {
      window.scrollTo(0, document.documentElement.scrollHeight)
      return new Promise<Record<string, unknown>>((resolve) => {
        requestAnimationFrame(() => {
          const documentElement = document.scrollingElement ?? document.documentElement
          const chat = document.querySelector(".chat-scroll") as HTMLElement
          const header = document.querySelector(".session-header")!.getBoundingClientRect()
          const composerElement = document.querySelector(".composer-dock") as HTMLElement
          const composer = composerElement.getBoundingClientRect()
          const screen = document.querySelector(".session-screen")!.getBoundingClientRect()
          const message = document.querySelector(".message")!.getBoundingClientRect()
          const messages = document.querySelectorAll(".message")
          const lastMessage = messages[messages.length - 1]!.getBoundingClientRect()
          resolve({
            documentScrollTop: documentElement.scrollTop,
            documentIsScroller: documentElement === document.documentElement,
            headerTop: header.top,
            headerPosition: getComputedStyle(document.querySelector(".session-header")!).position,
            composerTop: composer.top,
            composerBottom: composer.bottom,
            composerPosition: getComputedStyle(composerElement).position,
            lastMessageBottom: lastMessage.bottom,
            viewportHeight: window.innerHeight,
            screenWidth: screen.width,
            messageWidth: message.width,
            messageMaxWidth: getComputedStyle(document.querySelector(".message")!).maxWidth,
            chatMaxWidth: getComputedStyle(chat).maxWidth,
            chatOverflowY: getComputedStyle(chat).overflowY,
            horizontalOverflow: documentElement.scrollWidth - documentElement.clientWidth,
            fixedTop: [...document.querySelectorAll("*")].filter((element) => {
              const style = getComputedStyle(element)
              if (style.position !== "fixed" && style.position !== "sticky") return false
              const rect = element.getBoundingClientRect()
              return rect.height > 0 && rect.width > 0 && rect.top < 120
            }).length,
          })
        })
      })
    })
    expect(layout.documentIsScroller).toBe(true)
    expect(Number(layout.documentScrollTop)).toBeGreaterThan(0)
    expect(layout.screenWidth).toBe(1024)
    expect(Number(layout.messageWidth)).toBeGreaterThan(900)
    expect(layout.messageMaxWidth).toBe("none")
    expect(layout.chatMaxWidth).toBe("none")
    expect(layout.fixedTop).toBe(0)
    expect(layout.headerPosition).toBe("static")
    expect(Number(layout.headerTop)).toBeLessThan(0)
    expect(layout.chatOverflowY).toBe("visible")
    expect(Number(layout.horizontalOverflow)).toBeLessThanOrEqual(1)
    expect(layout.composerPosition).toBe("sticky")
    expect(Math.abs(Number(layout.composerBottom) - Number(layout.viewportHeight))).toBeLessThan(2)
    expect(Number(layout.composerTop)).toBeGreaterThanOrEqual(Number(layout.lastMessageBottom) - 2)
    const afterTop = await page.evaluate(() => {
      window.scrollTo(0, 0)
      return {
        scrollTop: window.scrollY,
        headerTop: document.querySelector(".session-header")!.getBoundingClientRect().top,
      }
    })
    expect(afterTop.scrollTop).toBe(0)
    expect(afterTop.headerTop).toBeGreaterThanOrEqual(0)
    const beforeZoom = await page.evaluate(() => ({
      screenWidth: document.querySelector(".session-screen")!.getBoundingClientRect().width,
      messageWidth: document.querySelector(".message")!.getBoundingClientRect().width,
      composerWidth: document.querySelector(".composer-dock")!.getBoundingClientRect().width,
      documentHeight: document.documentElement.scrollHeight,
      scrollWidth: document.documentElement.scrollWidth,
    }))
    const cdp = await context.newCDPSession(page)
    await cdp.send("Emulation.setPageScaleFactor", { pageScaleFactor: 2 })
    await page.waitForTimeout(120)
    const afterZoom = await page.evaluate(() => ({
      scale: window.visualViewport?.scale ?? 1,
      screenWidth: document.querySelector(".session-screen")!.getBoundingClientRect().width,
      messageWidth: document.querySelector(".message")!.getBoundingClientRect().width,
      composerWidth: document.querySelector(".composer-dock")!.getBoundingClientRect().width,
      documentHeight: document.documentElement.scrollHeight,
      scrollWidth: document.documentElement.scrollWidth,
      appHeightVariable: document.documentElement.style.getPropertyValue("--app-height"),
    }))
    expect(afterZoom.scale).toBeGreaterThan(1.5)
    expect(afterZoom.screenWidth).toBe(beforeZoom.screenWidth)
    expect(afterZoom.messageWidth).toBe(beforeZoom.messageWidth)
    expect(afterZoom.composerWidth).toBe(beforeZoom.composerWidth)
    expect(Math.abs(afterZoom.documentHeight - beforeZoom.documentHeight)).toBeLessThan(2)
    expect(afterZoom.scrollWidth).toBe(beforeZoom.scrollWidth)
    expect(afterZoom.appHeightVariable).toBe("")
    await cdp.send("Emulation.setPageScaleFactor", { pageScaleFactor: 1 })
    await page.waitForTimeout(80)
    expect(errors).toEqual([])
    await page.screenshot({ path: "/tmp/opencode-mobile-ipad.png", fullPage: false })
    await context.close()
  })

  test("sends messages, updates model picker, and resolves permissions", async () => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
      colorScheme: "light",
    })
    const page = await context.newPage()
    const errors: string[] = []
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text())
    })
    page.on("pageerror", (error) => errors.push(error.message))

    await login(page)
    await openSession(page)
    await page.locator(".permission-card").waitFor()
    await page.locator(".form-card").waitFor()

    await page.locator(".permission-card .primary-button").click()
    await page.locator(".permission-card").waitFor({ state: "detached" })

    await page.locator(".toolbar-button", { hasText: "Model" }).click()
    await page.locator(".sheet").waitFor()
    await page.locator(".picker-item", { hasText: "GPT Fast" }).click()
    await page.locator(".sheet").waitFor({ state: "detached" })
    expect(await page.locator(".toolbar-button", { hasText: "Model" }).innerText()).toContain("gpt-fast")

    const input = page.locator(".composer-input")
    await input.fill("Hello from iPad")
    await page.locator(".send-button").click()
    await page.locator(".message-user", { hasText: "Hello from iPad" }).waitFor()
    await page.locator(".message-assistant", { hasText: "Streamed reply" }).waitFor({ timeout: 10_000 })
    expect(errors).toEqual([])
    await context.close()
  })
})

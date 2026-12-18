import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test"
import { existsSync } from "node:fs"
import { chromium, type Browser, type Page } from "playwright-core"
import { startMockServer } from "./mock-server"

let server: Awaited<ReturnType<typeof startMockServer>>
let browser: Browser

const CHROME = process.env.CHROME_PATH ?? "/usr/bin/google-chrome-stable"

beforeAll(async () => {
  if (!existsSync(CHROME)) throw new Error(`Chrome executable not found: ${CHROME}`)
  browser = await chromium.launch({
    executablePath: CHROME,
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  })
})

beforeEach(async () => {
  server = await startMockServer()
})

afterEach(() => {
  server?.close()
})

afterAll(async () => {
  await browser?.close()
})

async function login(page: Page) {
  await page.goto(server.url, { waitUntil: "domcontentloaded" })
  await page.locator("#login-password").fill("secret")
  await page.locator(".login-form button[type=submit]").click()
  await page.locator(".session-row").first().waitFor({ timeout: 10_000 })
}

async function openSession(page: Page) {
  await page.locator(".session-row", { hasText: "Mobile Review Session" }).click()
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
    const homeButton = page.locator('.toolbar-button[aria-label="Main"]')
    expect(await homeButton.count()).toBe(1)
    expect((await homeButton.innerText()).trim()).toBe("")
    await page.locator(".shiki").first().waitFor()
    const activityGroups = page.locator(".activity-group")
    await activityGroups.first().waitFor()
    expect(await activityGroups.count()).toBe(3)
    expect(await page.locator("details.reasoning-block, details.tool-card").count()).toBe(0)
    expect(
      await activityGroups.evaluateAll((elements) =>
        elements.map((element) => (element as HTMLDetailsElement).open),
      ),
    ).toEqual([false, false, false])
    const mergedGroup = activityGroups
      .filter({ has: page.locator(".activity-reasoning") })
      .filter({ has: page.locator(".activity-tool") })
      .filter({ has: page.locator(".activity-shell") })
    expect(await mergedGroup.count()).toBe(1)
    expect(await mergedGroup.locator(".activity-item").count()).toBe(3)
    const toolShellGroup = activityGroups
      .filter({ has: page.locator(".activity-tool") })
      .filter({ has: page.locator(".activity-shell") })
      .filter({ hasNot: page.locator(".activity-reasoning") })
    expect(await toolShellGroup.count()).toBe(1)
    expect(await toolShellGroup.locator(".activity-item").count()).toBe(2)
    await page.screenshot({ path: "/tmp/opencode-mobile-phone-collapsed.png", fullPage: false })
    await activityGroups.nth(0).locator(":scope > summary").click()
    await activityGroups.nth(1).locator(":scope > summary").click()
    await mergedGroup.locator(":scope > summary").click()
    await mergedGroup.locator(".activity-reasoning").waitFor()
    await mergedGroup.locator(".activity-tool").waitFor()
    await mergedGroup.locator(".activity-shell").waitFor()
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
      const markerColor = (selector: string) =>
        getComputedStyle(document.querySelector(selector)!, "::marker").color
      return {
        bodyText: css(".message-user .md-content p")?.color,
        heading: css(".message-user .md-content h1")?.color,
        strong: css(".message-user .md-content strong")?.color,
        em: css(".message-user .md-content em")?.color,
        emStyle: css(".message-user .md-content em")?.fontStyle,
        link: css(".message-user .md-content a")?.color,
        inlineCode: css(".message-user .md-content code")?.color,
        unorderedMarker: markerColor(".message-user .md-content ul > li"),
        orderedMarker: markerColor(".message-user .md-content ol > li"),
        shikiColors: distinct(".shiki span"),
        diffAddBg: css(".diff-add")?.backgroundColor,
        diffDelBg: css(".diff-del")?.backgroundColor,
        diffHunkBg: css(".diff-hunk")?.backgroundColor,
        diffWords: document.querySelectorAll(".diff-word").length,
        diffTokens: document.querySelectorAll(".diff-code .token").length,
        ansiColors: distinct(".ansi-output span"),
        xss: (window as unknown as { __xss?: number }).__xss,
        bodyBackground: getComputedStyle(document.body).backgroundColor,
        assistantBackground: css(".message-assistant")?.backgroundColor,
        userBackground: css(".message-user")?.backgroundColor,
        userBackgroundImage: css(".message-user")?.backgroundImage,
        userBorderColor: css(".message-user")?.borderTopColor,
        roleUser: css(".role-user")?.color,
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
    expect(colors.unorderedMarker).toBe("rgb(90, 169, 248)")
    expect(colors.orderedMarker).toBe("rgb(90, 169, 248)")
    expect(Number.parseFloat(colors.assistantBorderWidth ?? "")).toBe(0)
    expect(Number.parseFloat(colors.userBorderWidth ?? "")).toBeGreaterThan(0)
    expect(colors.userBackground).not.toBe(colors.bodyBackground)
    expect(colors.userBackground).not.toBe(colors.assistantBackground)
    expect(colors.userBackgroundImage).toBe("none")
    expect(colors.userBorderColor).not.toBe("rgba(0, 0, 0, 0)")
    expect(colors.roleUser).not.toBe(colors.bodyText)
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

  test("uses white light surfaces, focuses inputs without an extra ring, and sends messages", async () => {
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
    const lightTheme = await page.evaluate(() => {
      const style = (selector: string) => getComputedStyle(document.querySelector(selector)!)
      const marker = (selector: string) =>
        getComputedStyle(document.querySelector(selector)!, "::marker")
      const user = document.querySelectorAll(".message-user")[1]!
      const userRect = user.getBoundingClientRect()
      const unorderedList = document.querySelector(".message-user .md-content ul")!
      const orderedList = document.querySelector(".message-user .md-content ol")!
      const orderedItem = orderedList.querySelector("li")!
      const unorderedListStyle = getComputedStyle(unorderedList)
      const orderedListStyle = getComputedStyle(orderedList)
      const orderedItemStyle = getComputedStyle(orderedItem)
      return {
        bodyBackground: getComputedStyle(document.body).backgroundColor,
        screenBackground: style(".session-screen").backgroundColor,
        composerBackground: style(".composer-dock").backgroundColor,
        rootFontSize: style("html").fontSize,
        bodyFontSize: style("body").fontSize,
        paragraphFontSize: style(".md-content p").fontSize,
        composerFontSize: style(".composer-input").fontSize,
        unorderedMarker: marker(".message-user .md-content ul > li").color,
        orderedMarker: marker(".message-user .md-content ol > li").color,
        mutedColor: style(".session-subtitle").color,
        userBackground: style(".message-user").backgroundColor,
        userBorder: style(".message-user").borderTopColor,
        assistantBackground: style(".message-assistant").backgroundColor,
        userPreviousGap: userRect.top - user.previousElementSibling!.getBoundingClientRect().bottom,
        userNextGap: user.nextElementSibling!.getBoundingClientRect().top - userRect.bottom,
        unorderedListPadding: Number.parseFloat(unorderedListStyle.paddingLeft),
        orderedListPadding: Number.parseFloat(orderedListStyle.paddingLeft),
        orderedListFontSize: Number.parseFloat(orderedItemStyle.fontSize),
      }
    })
    expect(lightTheme.bodyBackground).toBe("rgb(255, 255, 255)")
    expect(lightTheme.screenBackground).toBe("rgb(255, 255, 255)")
    expect(lightTheme.composerBackground).toBe("rgb(255, 255, 255)")
    expect(lightTheme.rootFontSize).toBe("32px")
    expect(lightTheme.bodyFontSize).toBe("32px")
    expect(lightTheme.composerFontSize).toBe("32px")
    expect(lightTheme.paragraphFontSize).toBe("32px")
    expect(lightTheme.unorderedMarker).toBe("rgb(10, 102, 194)")
    expect(lightTheme.orderedMarker).toBe("rgb(10, 102, 194)")
    expect(lightTheme.unorderedMarker).not.toBe(lightTheme.mutedColor)
    expect(lightTheme.orderedMarker).not.toBe(lightTheme.mutedColor)
    expect(lightTheme.userBackground).not.toBe(lightTheme.bodyBackground)
    expect(lightTheme.userBackground).not.toBe(lightTheme.assistantBackground)
    expect(lightTheme.userBorder).not.toBe(lightTheme.bodyBackground)
    expect(lightTheme.userPreviousGap).toBeGreaterThanOrEqual(32)
    expect(lightTheme.userNextGap).toBeGreaterThanOrEqual(32)
    expect(lightTheme.orderedListPadding).toBe(lightTheme.unorderedListPadding)
    expect(lightTheme.orderedListPadding).toBeLessThan(lightTheme.orderedListFontSize * 2)

    const toolbarHeights = await page
      .locator(".toolbar-button")
      .evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().height))
    expect(toolbarHeights).toHaveLength(3)
    expect(Math.max(...toolbarHeights) - Math.min(...toolbarHeights)).toBeLessThanOrEqual(0.5)

    const input = page.locator(".composer-input")
    await input.focus()
    const focusStyle = await page.evaluate(() => {
      const textarea = document.querySelector(".composer-input")!
      const box = document.querySelector(".composer-box")!
      const textareaStyle = getComputedStyle(textarea)
      const boxStyle = getComputedStyle(box)
      return {
        textareaOutlineStyle: textareaStyle.outlineStyle,
        textareaOutlineWidth: textareaStyle.outlineWidth,
        boxShadow: boxStyle.boxShadow,
        boxBorderWidth: boxStyle.borderTopWidth,
        boxBorderColor: boxStyle.borderTopColor,
      }
    })
    expect(focusStyle.textareaOutlineStyle).toBe("none")
    expect(focusStyle.textareaOutlineWidth).toBe("0px")
    expect(focusStyle.boxShadow).toBe("none")
    expect(Number.parseFloat(focusStyle.boxBorderWidth)).toBe(1)
    expect(focusStyle.boxBorderColor).toBe("rgb(10, 102, 194)")

    await page.locator(".permission-card").waitFor()
    await page.locator(".form-card").waitFor()

    await page.locator(".permission-card .primary-button").click()
    await page.locator(".permission-card").waitFor({ state: "detached" })

    await page.locator(".toolbar-button", { hasText: "Model" }).click()
    await page.locator(".sheet").waitFor()
    await page.locator(".picker-item", { hasText: "GPT Fast" }).click()
    await page.locator(".sheet").waitFor({ state: "detached" })
    expect(await page.locator(".toolbar-button", { hasText: "Model" }).innerText()).toContain("gpt-fast")

    await input.fill("Hello from iPad")
    await page.locator(".send-button").click()
    await page.locator(".message-user", { hasText: "Hello from iPad" }).waitFor()
    await page.locator(".message-assistant", { hasText: "Streamed reply" }).waitFor({ timeout: 10_000 })
    expect(errors).toEqual([])
    await context.close()
  })

  test("selects a reasoning effort and switches directly to models without variants", async () => {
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
    await openSession(page)
    const modelButton = page.locator(".toolbar-button", { hasText: "Model" })
    await page.locator(".toolbar-button", { hasText: "gpt-test · Default" }).waitFor()

    await modelButton.click()
    const modelPicker = page.locator(".sheet", { hasText: "Choose model" })
    await modelPicker.waitFor()
    await modelPicker.locator(".picker-item", { hasText: "GPT Test" }).click()

    const effortPicker = page.locator(".sheet", { hasText: "Choose effort" })
    await effortPicker.waitFor()
    expect(await effortPicker.locator(".picker-title").allInnerTexts()).toEqual([
      "Default",
      "low",
      "high",
      "max",
    ])
    await effortPicker.locator(".picker-title", { hasText: /^high$/ }).click()
    await page.locator(".sheet").waitFor({ state: "detached" })
    expect(await modelButton.innerText()).toContain("gpt-test · high")

    await modelButton.click()
    await page.locator(".sheet", { hasText: "Choose model" }).waitFor()
    await page.locator(".sheet .picker-item", { hasText: "GPT Fast" }).click()
    await page.locator(".sheet").waitFor({ state: "detached" })
    expect(await modelButton.innerText()).toContain("gpt-fast")
    expect(await modelButton.innerText()).not.toContain("·")
    expect(errors).toEqual([])
    await context.close()
  })

  test("uses homepage settings for new session defaults after a reload", async () => {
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
    await page.locator('button[aria-label="Settings"]').click()
    let settings = page.locator(".settings-sheet")
    await settings.waitFor()

    await settings.locator(".settings-row", { hasText: "Model" }).click()
    const modelPicker = page.locator(".sheet", { hasText: "Choose model" })
    await modelPicker.waitFor()
    await modelPicker.locator(".picker-item", { hasText: "GPT Test" }).click()

    const effortPicker = page.locator(".sheet", { hasText: "Choose effort" })
    await effortPicker.waitFor()
    await effortPicker.locator(".picker-title", { hasText: /^max$/ }).click()
    settings = page.locator(".settings-sheet")
    await settings.waitFor()
    expect(await settings.locator(".settings-row", { hasText: "Reasoning effort" }).innerText()).toContain("max")

    await settings.locator(".settings-row", { hasText: "Agent" }).click()
    const agentPicker = page.locator(".sheet", { hasText: "Choose agent" })
    await agentPicker.waitFor()
    await agentPicker.locator(".picker-item", { hasText: "Plan" }).click()
    settings = page.locator(".settings-sheet")
    await settings.waitFor()
    expect(await settings.locator(".settings-row", { hasText: "Agent" }).innerText()).toContain("plan")

    await settings.locator(".primary-button", { hasText: "Done" }).click()
    await settings.waitFor({ state: "detached" })
    const stored = await page.evaluate(() => window.localStorage.getItem("opencode-mobile-defaults-v1"))
    expect(stored).toContain("gpt-test")
    expect(stored).toContain("max")
    expect(stored).toContain("plan")

    await page.reload({ waitUntil: "domcontentloaded" })
    await page.locator(".new-session-button").waitFor()
    await page.locator(".new-session-button").click()
    await page.locator(".toolbar-button", { hasText: "gpt-test · max" }).waitFor()
    expect(await page.locator(".toolbar-button", { hasText: "Agent" }).innerText()).toContain("plan")
    expect(errors).toEqual([])
    await context.close()
  })

  test("confirms before deleting a session and removes it from the list", async () => {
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
    let row = page.locator(".session-row-shell", { hasText: "Disposable Session" })
    await row.waitFor()
    await row.locator(".session-delete-button").click()
    let confirm = page.locator(".confirm-sheet")
    await confirm.waitFor()
    expect(await confirm.innerText()).toContain("Delete Disposable Session?")
    await confirm.getByRole("button", { name: "Cancel", exact: true }).click()
    await confirm.waitFor({ state: "detached" })
    row = page.locator(".session-row-shell", { hasText: "Disposable Session" })
    await row.waitFor()

    await row.locator(".session-delete-button").click()
    confirm = page.locator(".confirm-sheet")
    await confirm.waitFor()
    await confirm.getByRole("button", { name: "Delete", exact: true }).click()
    await page.locator(".session-row", { hasText: "Disposable Session" }).waitFor({ state: "detached" })
    await confirm.waitFor({ state: "detached" })
    expect(errors).toEqual([])
    await context.close()
  })

  test("hides the composer while scrolling down and keeps the Latest button reachable", async () => {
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
    await page.route("**/api/session/ses_test/permission", (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ data: [] }) }),
    )
    await page.route("**/api/session/ses_test/form", (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ data: [] }) }),
    )
    await openSession(page)

    await page.evaluate(() => window.scrollTo(0, 0))
    await page.locator(".jump-button").waitFor()
    await page.locator(".composer-input").focus()
    await page.evaluate(() => window.scrollTo(0, 900))
    await page.waitForTimeout(220)
    expect(
      await page.locator(".composer-dock").evaluate((element) => element.classList.contains("composer-hidden")),
    ).toBe(false)

    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    await page.evaluate(() => window.scrollTo(0, 1200))
    await page.waitForFunction(() =>
      document.querySelector(".composer-dock")?.classList.contains("composer-hidden"),
    )
    await page.waitForFunction(
      () => getComputedStyle(document.querySelector(".composer-inner")!).visibility === "hidden",
    )
    const hiddenState = await page.evaluate(() => {
      const dock = document.querySelector(".composer-dock")!
      const jump = document.querySelector(".jump-button")!
      const dockStyle = getComputedStyle(dock)
      const jumpStyle = getComputedStyle(jump)
      const rect = jump.getBoundingClientRect()
      return {
        background: dockStyle.backgroundColor,
        border: dockStyle.borderTopColor,
        jumpPosition: jumpStyle.position,
        jumpVisible: rect.width > 0 && rect.height > 0 && rect.top >= 0 && rect.bottom <= window.innerHeight,
      }
    })
    expect(hiddenState.background).toBe("rgba(0, 0, 0, 0)")
    expect(hiddenState.border).toBe("rgba(0, 0, 0, 0)")
    expect(hiddenState.jumpPosition).toBe("fixed")
    expect(hiddenState.jumpVisible).toBe(true)

    await page.evaluate(() => window.scrollTo(0, 700))
    await page.waitForFunction(
      () => !document.querySelector(".composer-dock")?.classList.contains("composer-hidden"),
    )
    await page.waitForFunction(
      () => getComputedStyle(document.querySelector(".composer-inner")!).visibility === "visible",
    )
    expect(await page.locator(".jump-button").evaluate((element) => getComputedStyle(element).position)).toBe(
      "absolute",
    )

    await page.locator(".jump-button").click()
    await page.waitForFunction(
      () => {
        const documentElement = document.scrollingElement ?? document.documentElement
        return documentElement.scrollHeight - window.scrollY - window.innerHeight < 5
      },
      null,
      { timeout: 5000 },
    )
    const bottomState = await page.evaluate(() => {
      const documentElement = document.scrollingElement ?? document.documentElement
      return {
        remaining: documentElement.scrollHeight - window.scrollY - window.innerHeight,
        hidden: document.querySelector(".composer-dock")!.classList.contains("composer-hidden"),
        jumpPresent: Boolean(document.querySelector(".jump-button")),
      }
    })
    expect(bottomState.remaining).toBeLessThan(5)
    expect(bottomState.hidden).toBe(false)
    expect(bottomState.jumpPresent).toBe(false)
    expect(errors).toEqual([])
    await context.close()
  })

  // iOS13-COMPAT-BEGIN
  test("runs when legacy Safari convenience APIs are missing", async () => {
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
    await page.addInitScript(() => {
      const remove = (target: object, key: string) => {
        Object.defineProperty(target, key, { value: undefined, configurable: true, writable: true })
      }
      remove(Array.prototype, "at")
      remove(String.prototype, "at")
      remove(String.prototype, "replaceAll")
      remove(Object, "hasOwn")
      remove(Crypto.prototype, "randomUUID")
    })

    await login(page)
    await openSession(page)
    await page.locator(".shiki").first().waitFor()
    await page.locator(".diff-block").waitFor()
    expect(
      await page.evaluate(() => ({
        arrayAt: typeof Array.prototype.at,
        stringAt: typeof String.prototype.at,
        replaceAll: typeof String.prototype.replaceAll,
        hasOwn: typeof Object.hasOwn,
      })),
    ).toEqual({
      arrayAt: "function",
      stringAt: "function",
      replaceAll: "function",
      hasOwn: "function",
    })
    const mergedGroup = page
      .locator(".activity-group")
      .filter({ has: page.locator(".activity-reasoning") })
      .filter({ has: page.locator(".activity-tool") })
      .filter({ has: page.locator(".activity-shell") })
    await mergedGroup.locator(":scope > summary").click()
    await mergedGroup.locator(".ansi-output").first().waitFor()
    expect(errors).toEqual([])
    await context.close()
  })
  // iOS13-COMPAT-END
})

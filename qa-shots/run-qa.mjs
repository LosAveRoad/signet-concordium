import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PASS = process.argv[2] || "pass1";
const PORT = Number(process.env.QA_CDP_PORT || 9233);
const BASE_URL = process.env.QA_BASE_URL || "https://bot.fableim.lol";

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

class CdpClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.id = 0;
    this.pending = new Map();
    this.consoleErrors = [];
    this.pageErrors = [];
  }

  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      this.ws.addEventListener("open", resolve, { once: true });
      this.ws.addEventListener("error", reject, { once: true });
    });
    this.ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else resolve(msg.result);
      } else if (msg.method === "Runtime.consoleAPICalled") {
        const type = msg.params?.type;
        if (type === "error") {
          const text = (msg.params.args || []).map((a) => a.value ?? a.description ?? "").join(" ");
          this.consoleErrors.push(text);
        }
      } else if (msg.method === "Runtime.exceptionThrown") {
        const desc =
          msg.params?.exceptionDetails?.exception?.description ||
          msg.params?.exceptionDetails?.text ||
          "Unhandled exception";
        this.pageErrors.push(desc);
      }
    });
  }

  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`CDP timeout on ${method}`));
        }
      }, 15_000);
      this.pending.set(id, {
        resolve: (val) => {
          clearTimeout(timer);
          resolve(val);
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        },
      });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evalJs(expression) {
    const res = await this.send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    return res?.result?.value;
  }

  async setViewport(width, height, mobile = false) {
    await this.send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 1,
      mobile,
    });
  }

  async goto(url, waitMs = 1800) {
    await this.send("Page.navigate", { url });
    await sleep(waitMs);
  }

  async screenshot(filename, { fullPage = false } = {}) {
    let clip;
    if (fullPage) {
      const metrics = await this.send("Page.getLayoutMetrics");
      const cw = metrics.cssContentSize?.width || 1440;
      const ch = Math.min(metrics.cssContentSize?.height || 2400, 4800);
      clip = { x: 0, y: 0, width: cw, height: ch, scale: 1 };
    }
    const { data } = await this.send("Page.captureScreenshot", {
      format: "png",
      ...(clip ? { clip, captureBeyondViewport: true } : {}),
    });
    const outPath = path.join(__dirname, `${PASS}_${filename}`);
    fs.writeFileSync(outPath, Buffer.from(data, "base64"));
    return outPath;
  }

  close() {
    try {
      this.ws?.close();
    } catch {
      // ignore
    }
  }
}

async function waitForCdp(port, timeoutMs = 12_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`);
      if (res.ok) {
        const list = await res.json();
        const page = list.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
        if (page) return page.webSocketDebuggerUrl;
      }
    } catch {
      // retry
    }
    await sleep(250);
  }
  throw new Error("Timed out waiting for Chrome CDP endpoint");
}

async function main() {
  const userDataDir = `/tmp/signet-qa-chrome-${PORT}-${Date.now()}`;
  const chrome = spawn(
    "/usr/bin/google-chrome",
    [
      "--headless=new",
      "--no-sandbox",
      "--disable-gpu",
      "--disable-dev-shm-usage",
      "--hide-scrollbars",
      `--remote-debugging-port=${PORT}`,
      `--user-data-dir=${userDataDir}`,
      "about:blank",
    ],
    { stdio: "ignore" }
  );

  let client = null;
  const summary = { pass: PASS, baseUrl: BASE_URL, shots: [], checks: {}, consoleErrors: [], pageErrors: [] };

  try {
    const wsUrl = await waitForCdp(PORT);
    client = new CdpClient(wsUrl);
    await client.connect();
    await client.send("Page.enable");
    await client.send("Runtime.enable");

    // 1. Landing Desktop Top (1440x900) + Full Page
    await client.setViewport(1440, 900, false);
    await client.goto(`${BASE_URL}/`, 2200);
    summary.shots.push(await client.screenshot("landing_desktop_top.png"));
    // Scroll to trigger Framer Motion whileInView animations cleanly
    await client.evalJs(`(async () => {
      const h = document.body.scrollHeight;
      for (let y = 0; y <= h; y += 500) {
        window.scrollTo(0, y);
        await new Promise(r => setTimeout(r, 120));
      }
      window.scrollTo(0, 0);
      await new Promise(r => setTimeout(r, 350));
    })()`);
    summary.shots.push(await client.screenshot("landing_desktop_full.png", { fullPage: true }));
    summary.checks.landingWordCount = await client.evalJs(
      `document.body.innerText.trim().split(/\\s+/).length`
    );
    summary.checks.landingDesktopOverflow = await client.evalJs(
      `document.documentElement.scrollWidth > window.innerWidth`
    );

    // 2. Landing Mobile (390x844)
    await client.setViewport(390, 844, true);
    await client.goto(`${BASE_URL}/`, 1600);
    summary.checks.landingMobileOverflow = await client.evalJs(
      `document.documentElement.scrollWidth > window.innerWidth`
    );
    summary.shots.push(await client.screenshot("landing_mobile.png"));

    // 3. Console Desktop (1440x900 + fullPage after ?autorun=1 finishes!)
    await client.setViewport(1440, 900, false);
    await client.goto(`${BASE_URL}/console?autorun=1`, 4500);
    summary.checks.consoleJudgeDoneSteps = await client.evalJs(
      `document.querySelectorAll('.jstep.done').length`
    );
    summary.checks.consoleDesktopOverflow = await client.evalJs(
      `document.documentElement.scrollWidth > window.innerWidth`
    );
    summary.shots.push(await client.screenshot("console_desktop_top.png"));
    summary.shots.push(await client.screenshot("console_desktop_full.png", { fullPage: true }));

    // 4. Console Mobile (390x844)
    await client.setViewport(390, 844, true);
    await client.goto(`${BASE_URL}/console`, 1800);
    summary.checks.consoleMobileOverflow = await client.evalJs(
      `document.documentElement.scrollWidth > window.innerWidth`
    );
    summary.shots.push(await client.screenshot("console_mobile.png"));

    // 5. Docs Light Desktop (1440x900)
    await client.setViewport(1440, 900, false);
    await client.goto(`${BASE_URL}/docs`, 1600);
    await client.evalJs(`localStorage.setItem('signet_docs_theme', 'light')`);
    await client.goto(`${BASE_URL}/docs`, 1400);
    summary.shots.push(await client.screenshot("docs_light_desktop.png"));

    // 6. Docs Dark Mode Desktop (1440x900)
    await client.evalJs(`document.querySelector('.mm-theme-icon')?.click()`);
    await sleep(450);
    summary.shots.push(await client.screenshot("docs_dark_desktop.png"));

    // 7. Docs Inner View (Light) -> Click MCP Playground + Run live MCP call!
    await client.evalJs(`document.querySelector('.mm-theme-icon')?.click()`);
    await sleep(300);
    await client.evalJs(`
      Array.from(document.querySelectorAll('.mm-nav-links button'))
        .find(b => b.textContent.includes('MCP Playground'))?.click()
    `);
    await sleep(600);
    await client.evalJs(`document.querySelector('.mcp-btn')?.click()`);
    await sleep(1600);
    summary.shots.push(await client.screenshot("docs_inner_mcp_desktop.png"));

    // 8. Docs Mobile (390x844)
    await client.setViewport(390, 844, true);
    await client.goto(`${BASE_URL}/docs`, 1400);
    summary.shots.push(await client.screenshot("docs_mobile.png"));

    // Check banned colors in loaded stylesheets
    summary.checks.bannedColorsFound = await client.evalJs(`
      Array.from(document.styleSheets).flatMap(s => {
        try { return Array.from(s.cssRules).map(r => r.cssText); } catch { return []; }
      }).join(' ').match(/#013330|#bbf249|#e5ffc3|rgb\\(1,\\s*51,\\s*48\\)|rgb\\(187,\\s*242,\\s*73\\)/gi) || []
    `);

    summary.consoleErrors = client.consoleErrors;
    summary.pageErrors = client.pageErrors;
    console.log(JSON.stringify(summary, null, 2));
  } finally {
    client?.close();
    try {
      chrome.kill("SIGKILL");
    } catch {
      // ignore
    }
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
}

main().catch((err) => {
  console.error("QA ERROR:", err);
  process.exit(1);
});

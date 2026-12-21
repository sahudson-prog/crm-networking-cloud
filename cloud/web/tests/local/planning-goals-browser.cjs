// node tests/local/planning-goals-browser.cjs [--serve 58619] [--out <outside repo>]
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const http = require("node:http");
const assert = require("node:assert/strict");
const web = path.resolve(__dirname, "../..");
const option = key => process.argv.includes(key) ? process.argv[process.argv.indexOf(key) + 1] : undefined;
const webpackAdapter = require("next/dist/compiled/webpack/webpack"); webpackAdapter.init?.(); const { webpack } = webpackAdapter;
const serve = process.argv.includes("--serve");
const futureCoach = process.argv.includes("--future-coach");
const accountOmissionsOnly = process.argv.includes("--account-omissions");
const followupOnly = process.argv.includes("--seguimiento");
const capacityOnly = process.argv.includes("--week-capacity");
const invitePagingOnly = process.argv.includes("--invite-paging");
const fullPlanning = process.argv.includes("--planificar") || !process.argv.some(arg=>["--future-coach","--boot","--runtime-bands","--invite-paging","--week-capacity","--seguimiento"].includes(arg));
const testStreakArtwork = process.argv.includes("--racha");
const planningBoot = process.argv.includes("--boot");
const testRuntimeBands = process.argv.includes("--runtime-bands");
const browserDevOrigin = "https://wwlbxrdnrojqkhdxkzdx.supabase.co";
const out = fs.mkdtempSync(path.join(option("--out") || os.tmpdir(), "metas-"));
const pageHTML = '<!doctype html><html lang="es"><meta charset="utf-8"><title>DEV · Planificar · Guardado simulado</title>' +
  '<meta name="viewport" content="width=device-width, initial-scale=1"><link rel="icon" href="data:,">' +
  '<link rel="stylesheet" href="/app/globals.css"><style>.shell-header-actions button{display:none!important}.shell-header-actions .meta{font-size:11px}</style>' +
  '<div id="root"></div><script src="/bundle.js"></script></html>';

async function bundle() {
  const loader = path.join(out, "loader.cjs");
  fs.writeFileSync(loader, "const ts=require(" + JSON.stringify(require.resolve("typescript")) + ");" +
    "module.exports=function(source){return ts.transpileModule(source,{fileName:this.resourcePath,compilerOptions:" +
    "{jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText};");
  const boundary = path.join(__dirname, "planning-goals-fixture.tsx");
  const mod = file => JSON.stringify(path.join(web, file).replaceAll("\\", "/"));
  const entry = path.join(out, "entry.tsx");
  fs.writeFileSync(entry, `
    import { createRoot } from "react-dom/client";
    import { usePathname } from "next/navigation";
    import { ApplicationFrame } from ${mod("components/ApplicationFrame")};
    import { ReadOnlyDashboard } from ${mod("components/ReadOnlyDashboard")};
    import Home from ${mod("app/page")};
    import Planning from ${mod("app/planificar/page")};
    import { PriorityCardsFixture } from ${mod("tests/local/planning-goals-fixture.tsx")};
    function App() {
      const path = usePathname();
      return <ApplicationFrame>{path === "/" ? <Home /> : path === "/dashboard" ? <ReadOnlyDashboard/> : path === "/priorities-fixture" ? <PriorityCardsFixture/> : <Planning />}</ApplicationFrame>;
    }
    createRoot(document.getElementById("root")).render(<App/>);
  `);
  const replace = re => new webpack.NormalModuleReplacementPlugin(re, boundary);
  const compiler = webpack({
    context: web, mode: "development", devtool: false, entry,
    output: { path: out, filename: "bundle.js" },
    resolve: { extensions: [".tsx", ".ts", ".js"], modules: [path.join(web, "node_modules")] },
    module: { rules: [{ test: /\.tsx?$/, exclude: /node_modules/, use: [loader] }] },
    plugins: [
      replace(/^next\/(link|navigation)$/),
      new webpack.DefinePlugin({
        "process.env.NEXT_PUBLIC_PLANIFICAR_ACCOUNT_OMISSIONS_DEV": JSON.stringify("0"),
        "process.env.NEXT_PUBLIC_PLANIFICAR_ACCOUNT_OMISSIONS_PROD": JSON.stringify("0"),
        "process.env.NEXT_PUBLIC_VERCEL_ENV": JSON.stringify(""),
      }),
      replace(/^\.\/PlanningRecommendationsPanel$/),
      new webpack.DefinePlugin({ "process.env.NEXT_PUBLIC_SUPABASE_URL": JSON.stringify(testRuntimeBands && process.argv.includes("--dev-backend") ? browserDevOrigin : "") }),
      ...(!testRuntimeBands ? [replace(/^\.\/PlanningPriorityCards$/)] : []),
      replace(/^\.\/(AuthGate|SystemAccess|OnboardingProvider|CalendarEntryRead|MeetingManager|ActivitySyncButton|CoachPreview|InvitationButton|PublicLanding|IndustryReviewEntry|ReadOnlyContacts|RecentContactsCarousel|OpportunityWorkspace|ReferralActions|HomeGamification|EditorialFeed)$/),
      // Only these app imports are replaced; boundary may re-export the real pure formatters.
      replace(/^(\.\/|\.\.\/lib\/)(cloudData|workspaceRead|networkingCycles|indicatorReads|cycleObjectiveActions|contactActions|activitySyncExecution|sharedCalendarEnvironment|supabaseClient|planningReferralRead|planningLinkedReferralRead|interactionActions|referralActions|calendarSourceLifecycle|sharedCalendarClient|headhunterCompanyActions)(\.ts)?$/)
    ]
  });
  const stats = await new Promise((resolve, reject) => compiler.run((error, result) =>
    compiler.close(() => error ? reject(error) : resolve(result))));
  if (stats.hasErrors() || stats.hasWarnings()) throw Error(stats.toString({ all: false, errors: true, warnings: true }));
  const sources = [...stats.compilation.modules].map(m => m.resource?.replaceAll("\\", "/")).filter(Boolean);
  for (const entry of ["/app/planificar/page.tsx", "/components/ReadOnlyDashboard.tsx", "/components/Shell.tsx",
    "/components/ShellToolbar.tsx", "/components/InteractionEditorDialog.tsx", "/components/ReferralEditorDialog.tsx", "/components/ContactEditorDialog.tsx", "/lib/cycleObjectiveActions.ts"]) {
    assert(sources.some(s => s.endsWith(entry)), "Missing live component " + entry);
  }
  assert.deepEqual(sources.filter(s => /\/(@supabase\/|CalendarEntryRead\.|sharedCalendarClient\.|supabaseClient\.|activitySyncExecution\.|CoachPreview\.)/.test(s)), []);
}

const pages = new Set(["/", "/planificar", "/dashboard", "/priorities-fixture"]);
const assets = new Map([
  ["/bundle.js", path.join(out, "bundle.js")],
  ["/brand/coach-moka-head.webp", path.join(web, "public/brand/coach-moka-head.webp")],
  ["/brand/coffeecito-isotipo.svg", path.join(web, "public/brand/coffeecito-isotipo.svg")],
  ["/app/globals.css", path.join(web, "app/globals.css")],
  ["/swiper-fixture.css", require.resolve("swiper/css/bundle")]
]);
for (const name of ["arranque","nivel-1","nivel-2","nivel-3","nuclear"]) {
  const file = "gamification/racha-"+name+".webp";
  assets.set("/"+file,path.join(web,"public",file));
}
for (const [, file] of fs.readFileSync(assets.get("/app/globals.css"), "utf8").matchAll(/@import "\.\.\/styles\/([\w-]+\.css)"/g)) {
  assets.set("/styles/" + file, path.join(web, "styles", file));
}
const server = http.createServer((request, response) => {
  const name = request.url.split("?")[0];
  if (request.headers.host !== "127.0.0.1:" + server.address().port || request.method !== "GET" ||
      (!pages.has(name) && !assets.has(name))) return response.writeHead(404).end();
  const mime = pages.has(name) ? "text/html" : name.endsWith(".css") ? "text/css" :
    name.endsWith(".svg") ? "image/svg+xml" : name.endsWith(".webp") ? "image/webp" : "text/javascript";
  response.writeHead(200, {
    "Content-Type": mime + "; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer",
    "Content-Security-Policy": "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; " +
      "script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'none'"
  });
  const html = name === "/" && new URL(request.url,"http://127.0.0.1").searchParams.has("streak") ? pageHTML.replace('</title>','</title><link rel="stylesheet" href="/swiper-fixture.css">') : pageHTML;
  response.end(pages.has(name) ? html : fs.readFileSync(assets.get(name)));
});

async function verify(browser, url, width) {
  const desktop = width > 760;
  const longName = [600, 390, 320].includes(width);
  const height = ({ 1600: 1000, 1280: 720, 390: 844, 375: 667, 320: 568 })[width] ?? 900;
  const context = await browser.newContext({ viewport: { width, height },
    timezoneId: "America/Santiago", serviceWorkers: "block" });
  const errors = [];
  await context.route("**/*", route => {
    const request = route.request(), u = new URL(request.url());
    if (u.origin === url && request.method() === "GET" && (assets.has(u.pathname) || pages.has(u.pathname))) {
      return route.continue();
    }
    errors.push("Unexpected request: " + u.pathname);
    return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(4500);
  page.on("pageerror", e => errors.push(e.message));
  page.on("console", m => { if (m.type() === "error") errors.push(m.text().slice(0, 150)); });
  page.on("response", r => { if (!r.ok()) errors.push("HTTP " + r.status()); });
  const cards = page.locator(".planning-goal");
  const region = page.locator(".planning-goal-grid");
  const panel = page.locator(".planning-goals-panel");
  const tabs = page.getByRole("tablist", { name: "Prioridades" });
  const footer = page.locator(".planning-goals > .meta");
  const names = () => cards.locator("h3").allTextContents();
  const card = name => page.getByRole("article", { name, exact: true });
  const tab = name => page.getByRole("tab", { name, exact: true });
  const gear = name => card(name).locator(".planning-goal-number");
  const form = page.locator(".planning-goal-edit");
  const edit = form.locator("input");
  const clickNav = name => page.getByRole("navigation").getByRole("link", { name }).click();
  const shot = (tag, fullPage = false) => page.screenshot({ fullPage, animations: "disabled",
    path: path.join(out, width + "-" + tag + ".png") });
  const fits = async () => {
    assert(await page.locator(".planning-goals-panel .panel-title").evaluate(el =>
      el.getBoundingClientRect().height < 32));
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth &&
      [...document.querySelectorAll(".planning-goal-grid, .planning-goal, .planning-goals .vcard-help-tabs, .planning-goal-number, .planning-freshness, .planning-goal-badge")].every(el =>
        el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().right <= window.innerWidth)));
  };
  const first = ["Alimentos", "Servicios financieros", "Construcción", "Energía", "Logística", "Salud", "Tecnología"];
  const coverage = name => card(name).locator(".planning-count").textContent();
  const focused = el => el === document.activeElement;
  async function checkTarget(name, value, label) {
    const button = gear(name);
    assert.equal(await button.locator("strong").textContent(), value);
    assert.equal(await button.textContent(), label.replace(" · "," "));
    assert.equal(await button.getAttribute("aria-label"), "Editar · " + name + " · " + label);
    const rect = await button.boundingBox();
    assert(rect.width >= 44 && rect.height >= 44);
  }
  async function checkBar(name, percent) {
    const track = card(name).getByRole("progressbar");
    assert.equal(await track.getAttribute("aria-valuenow"), String(percent));
    const metrics = await track.evaluate(el => {
      const fill = el.querySelector(".progress-fill");
      const css = getComputedStyle(fill);
      return { height: el.getBoundingClientRect().height, fill: fill.style.width, color: css.backgroundColor,
        success: css.getPropertyValue("--crm-positive").trim(), pending: css.getPropertyValue("--brand-terracotta").trim() };
    });
    assert.equal(metrics.height, desktop ? 4 : 10);
    assert.equal(metrics.fill, percent + "%");
    const token = percent === 100 ? metrics.success : metrics.pending;
    assert.equal(metrics.color, "rgb(" + token.slice(1).match(/../g).map(hex => parseInt(hex,16)).join(", ") + ")");
  }
  async function verifyType(name) {
    const header = card(name).locator("header");
    assert.equal(await header.locator(".planning-goal-badge").count(),0);
    assert.equal(await header.locator("h3").textContent(),name);
    assert(await header.locator("h3").evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  }
  async function verifySelector(selected, keyboard = false) {
    await tabs.evaluate(group => Promise.all(group.getAnimations({ subtree: true }).map(a => a.finished)));
    const snapshot = await tabs.evaluate(group => ({
      track: getComputedStyle(group, "::before").backgroundColor,
      visualHeight: parseFloat(getComputedStyle(group, "::before").height),
      visualWidth: parseFloat(getComputedStyle(group, "::before").width),
      items: [...group.children].map(el => {
        const s = getComputedStyle(el), r = el.getBoundingClientRect();
        const fill = getComputedStyle(el, "::before");
        return { name: el.textContent, selected: el.getAttribute("aria-selected") === "true",
          focused: el === document.activeElement && s.outlineStyle !== "none" && parseFloat(s.outlineWidth) >= 2,
          bg: fill.content === "none" ? s.backgroundColor : fill.backgroundColor,
          color: s.color, weight: s.fontWeight, x: r.x, y: r.y, w: r.width, h: r.height };
      })
    }));
    const box = await tabs.boundingBox(), firstCard = await cards.first().boundingBox();
    assert.equal(box.x, firstCard.x);
    assert(Math.abs(snapshot.visualWidth - firstCard.width) < 1);
    assert.equal(snapshot.visualHeight, 39);
    assert.equal(box.height, 44);
    assert.equal(snapshot.track, "rgb(250, 244, 236)");
    assert.deepEqual(snapshot.items.map(t => t.name), ["Industrias","Empresas","Cargos"]);
    for (const item of snapshot.items) {
      const active = item.name === selected;
      assert.equal(item.selected, active);
      assert(Math.abs(item.w - snapshot.items[0].w) < 1);
      assert.equal(item.bg, active ? "rgb(255, 255, 255)" : "rgba(0, 0, 0, 0)");
      assert.equal(item.weight, active ? "700" : "400");
      if (active) assert.equal(item.color, "rgb(139, 90, 60)");
      if (active && keyboard) assert(item.focused);
      assert(item.y === snapshot.items[0].y && item.w >= 44 && item.h >= 44 && item.x + item.w <= box.x + box.width);
    }
  }
  async function verifyShortList(count) {
    assert.equal(await cards.count(), count);
    const size = await region.evaluate(el => ({
      last: el.lastElementChild.getBoundingClientRect().bottom - el.getBoundingClientRect().top + el.scrollTop,
      visible: el.clientHeight, total: el.scrollHeight
    }));
    assert(Math.abs(size.total - size.last) <= 1);
    if (count === 1 || width !== 320) assert.equal(size.visible, size.total);
    assert.equal(await region.evaluate(el => el.scrollTop), 0);
  }
  async function verifyLayout() {
    const metrics = await panel.evaluate(p => {
      const card = p.querySelector("article");
      const list = card.parentElement;
      const rect = p.getBoundingClientRect();
      return { width: rect.width, top: rect.top, bottomGap: innerHeight - rect.bottom,
        left: rect.left - p.parentElement.getBoundingClientRect().left,
        fonts: [".panel-title","h3",".planning-goal-number",
          ".planning-goals > .meta",".planning-median",".planning-temperature .planning-goal-badge","[role=tab]"]
          .map(q=>parseFloat(getComputedStyle(p.querySelector(q)).fontSize)),
        pad: getComputedStyle(card).padding, gap: getComputedStyle(list).rowGap,
        overflow: getComputedStyle(list).overflowY, scroll: list.scrollHeight - list.clientHeight };
    });
    console.log("Layout", width, JSON.stringify(metrics));
    assert.equal(metrics.left, 0);
    assert.deepEqual(metrics.fonts, [16,14,14,11,12,11,13]);
    await verifySelector("Industrias");
    if (desktop) {
      assert.equal(metrics.width, 560);
      assert(metrics.bottomGap >= 15);
      assert.equal(metrics.pad, "4px 14px");
    } else {
      const nav = await page.getByRole("navigation").boundingBox(), note = await footer.boundingBox();
      assert(note.y + note.height < nav.y);
      assert.equal(await region.evaluate(el => getComputedStyle(el).overscrollBehaviorY), "auto");
    }
    assert.equal(metrics.gap, "8px");
    assert(metrics.scroll > 0 && metrics.overflow === "auto");
    const visible = await region.evaluate(el => [...el.children].filter(c =>
      c.getBoundingClientRect().bottom <= el.getBoundingClientRect().bottom + 1).length);
    console.log("Fully visible", width, visible, "of", await cards.count(), "selector", (await tabs.boundingBox()).width);
    assert(visible >= 1 && visible <= 4);
    if (width === 1600) assert.equal(visible, 4);
    if (width === 390) assert.equal(visible, 3);
    if (width === 375) assert.equal(visible, 2);
    const frames = async () => [await panel.locator(".panel-header").boundingBox(), await tabs.boundingBox(),
      await footer.boundingBox(), await page.evaluate(() => scrollY)];
    const initial = await frames();
    const firstY = (await cards.first().boundingBox()).y;
    await tab("Industrias").press("Tab");
    assert(await region.evaluate(focused));
    await page.keyboard.press("End");
    await page.waitForFunction(() => {
      const el = document.querySelector(".planning-goal-grid");
      return el.scrollHeight - el.scrollTop <= el.clientHeight + 1;
    });
    assert.deepEqual(await frames(),initial);
    const moved = firstY - (await cards.first().boundingBox()).y;
    assert(Math.abs(moved - metrics.scroll) <= 1);
    console.log("Cards moved / fixed footer Y", width, moved, initial[2].y);
    const last = await card("Tecnología").boundingBox();
    const list = await region.boundingBox();
    assert(last.y >= list.y && last.y + last.height <= list.y + list.height + 1);
    await shot("ultima");
    await gear("Tecnología").press("Enter");
    assert(await edit.evaluate(focused));
    await edit.press("Escape");
    assert(await gear("Tecnología").evaluate(focused));
    assert.deepEqual(await frames(),initial);
    if (!desktop) {
      await page.mouse.move(list.x + 24, list.y + 30);
      await page.mouse.wheel(0, 160);
      await page.waitForFunction(() => scrollY > 0);
      await page.evaluate(() => window.scrollTo(0, 0));
    }
    await tab("Industrias").press("ArrowRight");
    await verifySelector("Empresas", true);
    await verifyShortList(2);
    await tab("Empresas").press("ArrowRight");
    await verifySelector("Cargos", true);
    await tab("Cargos").press("Home");
    await verifySelector("Industrias", true);
    assert.equal(await region.evaluate(el=>el.scrollTop),0);
    if ([1600,390,375,320].includes(width)) {
      await page.goto(url + "/planificar?single");
      await tab("Cargos").click();
      await verifyShortList(1);
      await shot("una");
      await page.goto(url + "/planificar" + (longName ? "?longName" : ""));
      await tab("Industrias").waitFor();
    }
  }
  async function verifyTemperatures() {
    const states = await cards.locator(".planning-freshness").evaluateAll(rows => rows.map(row => {
      const [group, explanation] = row.children;
      const [icon, badge] = group.children;
      const a = icon.getBoundingClientRect(), b = badge.getBoundingClientRect();
      const label = getComputedStyle(badge);
      const text = explanation?.getBoundingClientRect();
      const token = { "Al día": "--crm-positive", "Frío": "--crm-status-agradecimiento" }[badge.textContent];
      return { name: badge.textContent, token: token ? label.getPropertyValue(token).trim() : null,
        stroke: getComputedStyle(icon).stroke, color: label.color, background: label.backgroundColor, neutral: getComputedStyle(row).color,
        height: b.height, weight: label.fontWeight, wrap: label.whiteSpace,
        left: a.left - row.getBoundingClientRect().left, gap: b.left - a.right,
        centered: Math.abs(a.top + a.height/2 - b.top - b.height/2) < 1,
        after: !text || text.left > b.right || text.top > b.bottom };
    }));
    assert.equal(new Set(states.map(s=>s.color)).size, 4);
    for (const state of states) {
      const expected = state.name === "Enfriando" ? "rgb(0, 101, 128)" :
        "rgb(" + state.token.slice(1).match(/../g).map(hex => parseInt(hex,16)).join(", ") + ")";
      if (state.name === "Enfriando") assert.equal(state.background, "rgb(215, 241, 248)");
      assert.equal(state.color, expected);
      assert.equal(state.stroke, expected);
      assert(state.centered && state.after && state.left === 0 && state.gap === 4);
      assert(state.height === 24 && state.weight === "600" && state.wrap === "nowrap");
    }
    if (width === 1280) console.log("Status colors", Object.fromEntries(states.map(s=>[s.name,s.color])));
  }
  async function verifyExplanation(name, duration) {
    const text = card(name).locator(".planning-median");
    assert.equal(await text.textContent(), duration ?
      "La mitad lleva " + duration + " sin interacción" : "No hay fechas para calcular la última interacción");
    assert.equal(await text.evaluate(el => getComputedStyle(el).fontWeight), "400");
    const bold = text.locator("strong");
    assert.deepEqual(await bold.allTextContents(), duration ? [duration] : []);
    if (duration) assert(await bold.evaluate(el => Number(getComputedStyle(el).fontWeight) >= 700));
  }
  async function verifyFit120() {
    await page.goto(url+"/planificar?fit120");
    const row = card("Energía").locator(".planning-freshness");
    await row.evaluate(el => el.scrollIntoView({block:"center"}));
    await verifyExplanation("Energía", "120 días o más");
    assert.equal(await row.locator("[data-temperature]").textContent(),"Enfriando");
    await verifyTemperatures();
    await shot("fit120");
    await fits();
  }
  try {
    await page.goto(url + (longName ? "/?longName" : "/"));
    await clickNav("Planificar");
    await gear("Alimentos").waitFor();
    assert.deepEqual(await names(), first);
    assert.equal(await page.locator(".objective-metrics-table").count(), 0);
    assert.equal(await page.locator(".planning-goals").getByText("Contactos", { exact: true }).count(), 0);
    assert.equal(await coverage("Alimentos"), "2 de 20 cafés");
    assert.equal(await coverage("Servicios financieros"), "3 de 20 cafés");
    assert.equal(await coverage("Tecnología"), "22 de 20 cafés");
    await checkTarget("Servicios financieros", "3 de 20", "3 de 20 cafés");
    await checkBar("Alimentos", 10);
    await checkBar("Tecnología", 100);
    await verifyExplanation("Servicios financieros", "12 días o más");
    await verifyExplanation("Energía", "88 días o más");
    assert.equal(await coverage("Construcción"), "3 de 20 cafés");
    await verifyExplanation("Construcción", null);
    await verifyTemperatures();
    assert.deepEqual(await cards.getByRole("progressbar").evaluateAll(els => els.map(el => el.getAttribute("aria-valuenow"))),
      ["10", "15", "15", "45", "45", "70", "100"]);
    assert.deepEqual(await cards.locator("[data-temperature]").allTextContents(),
      ["Frío", "Al día", "Enfriando", "Al día", "Al día", "Al día"]);
    assert.equal(await page.locator(".planning-goals > .meta").textContent(),
      "Barra: contactos con café sobre la meta del objetivo. Termómetro: esos mismos contactos, mediana de días desde su última interacción.");
    await fits();
    const boxes = await cards.evaluateAll(els => els.map(el => el.getBoundingClientRect().toJSON()));
    assert(boxes.every((box, i) => box.width === boxes[0].width && (!i || box.y > boxes[i-1].bottom)));
    await verifyType("Alimentos", "Industria");
    await shot("industrias");
    await verifyLayout();
    if (width === 375) {
      await verifyFit120();
      assert.deepEqual(errors, []);
      return;
    }
    if (width < 600) {
      await card("Construcción").evaluate(el => el.scrollIntoView({ block: "center" }));
      await shot("medianas");
      await page.evaluate(() => window.scrollTo(0,0));
    }
    if ([752, 759, 760, 761, 988, 1600].includes(width)) {
      assert.deepEqual(errors, []);
      console.log("PASS",width,"panel geometry and coverage");
      return;
    }
    await tab("Industrias").press("ArrowRight");
    assert.deepEqual(await names(), ["Bodega Cobalto","Andén Nativo"]);
    await verifyType("Bodega Cobalto", "Empresa");
    assert.equal(await coverage("Bodega Cobalto"), "1 de 5 cafés");
    await verifyExplanation("Bodega Cobalto", "7 días o más");
    await checkTarget("Bodega Cobalto", "1 de 5", "1 de 5 cafés");
    await checkBar("Bodega Cobalto", 20);
    await shot("empresas");
    await gear("Bodega Cobalto").click();
    assert.equal(await edit.inputValue(), "5");
    await edit.fill("1");
    await edit.press("Enter");
    await gear("Bodega Cobalto").waitFor();
    await checkTarget("Bodega Cobalto","1 de 1","1 de 1 café");
    await checkBar("Bodega Cobalto",100);
    assert(await gear("Bodega Cobalto").evaluate(focused));
    await tab("Cargos").click();
    const operations = longName ? "Gerencia de operaciones, distribución y desarrollo de alianzas comerciales regionales"
      : "Gerencia de operaciones";
    assert.deepEqual(await names(), ["Dirección comercial", operations]);
    await verifyType("Dirección comercial", "Cargo");
    await verifyType(operations, "Cargo", longName);
    if (longName) {
      await fits();
      await shot("cargos");
    }
    assert.equal(await coverage("Dirección comercial"),"0 de 10 cafés");
    await checkBar("Dirección comercial",0);

    // Pre-existing null/zero values are separate from the normal initialized view.
    await page.goto(url + "/planificar?withoutGoal");
    await tab("Empresas").click();
    await checkTarget("Bodega Cobalto","1 café","1 café · Sin meta");
    await verifyExplanation("Bodega Cobalto", "1 día o más");
    await checkBar("Bodega Cobalto",0);
    assert.equal(await coverage("Bodega Cobalto"),"1 café Sin meta");
    await fits();
    await shot("sin-meta");
    await gear("Bodega Cobalto").click();
    assert.equal(await edit.inputValue(),"5");
    await edit.press("Escape");
    assert(await gear("Bodega Cobalto").evaluate(focused));
    await tab("Cargos").click();
    await gear("Gerencia de operaciones").click();
    assert.equal(await edit.inputValue(),"10");
    await edit.press("Escape");
    await tab("Industrias").click();
    const button = gear("Alimentos");
    await checkTarget("Alimentos","2 cafés","2 cafés · Sin meta");
    await checkBar("Alimentos",0);
    await button.click();
    assert.equal(await edit.inputValue(),"20");
    assert(await edit.evaluate(focused));
    for (const invalid of ["0","-1","1000","1.2","1e2",""]) {
      await edit.fill(invalid);
      assert(await form.getByRole("button",{name:"Guardar"}).isDisabled());
      await edit.press("Enter");
    }
    await edit.fill("999");
    assert(await form.getByRole("button",{name:"Guardar"}).isEnabled());
    await fits();
    await shot("editor");
    await form.getByRole("button",{name:"Cancelar"}).click();
    assert(await button.evaluate(focused));
    assert.equal(await coverage("Alimentos"),"2 cafés Sin meta");
    await button.press("Enter");
    await edit.fill("5");
    await edit.press("Escape");
    assert.deepEqual(await names(),first);
    assert.equal(await page.evaluate(()=>window.goalTest.calls),0);

    await page.evaluate(()=>{window.goalTest.failure=true;});
    await button.click();
    await edit.fill("1");
    await edit.press("Enter");
    await form.getByRole("alert").waitFor();
    assert.equal(await edit.inputValue(),"1");
    assert.deepEqual(await names(),first);
    await page.evaluate(()=>{window.goalTest.failure=false;window.goalTest.stale=true;});
    await form.getByRole("button",{name:"Guardar"}).click();
    await form.getByRole("alert").waitFor();
    assert.equal(await page.evaluate(()=>window.goalTest.calls),1);
    const reads = await page.evaluate(()=>{window.goalTest.stale=false;return window.goalTest.reads;});
    const beforeSave = desktop && await page.evaluate(() => scrollY);
    await edit.press("Enter");
    await page.keyboard.press("Enter");
    await button.waitFor();
    await page.waitForFunction(n=>window.goalTest.reads>n,reads);
    assert.equal(await page.evaluate(()=>window.goalTest.calls),2);
    assert(await button.evaluate(focused));
    assert.deepEqual(await names(), [...first.slice(1),"Alimentos"]);
    assert.equal(await coverage("Alimentos"), "2 de 1 café");
    await checkBar("Alimentos",100);
    if (desktop) {
      const list = await region.boundingBox(), target = await button.boundingBox();
      assert(target.y >= list.y && target.y + target.height <= list.y + list.height + 1);
      console.log("Saved focus", width, {beforeSave, afterSave: await page.evaluate(()=>scrollY), list, target});
      assert.equal(await page.evaluate(()=>scrollY),beforeSave);
    }
    await fits();
    await clickNav("Inicio");
    await clickNav("Planificar");
    await button.waitFor();
    assert.equal(await button.textContent(),"2 de 1 café");
    await page.getByRole("button",{name:"Filtros",exact:true}).click();
    await page.keyboard.press("Escape");
    if (width===1280) {
      await page.goto(url+"/dashboard");
      await page.locator(".objective-metrics-table").waitFor();
      assert.equal(await cards.count(),0);
      await page.goto(url+"/planificar?legacy");
      await page.locator(".objective-metrics-table").waitFor();
      assert.equal(await cards.count(),0);
      await page.goto(url+"/planificar?readonly&unrated");
      await card("Alimentos").waitFor();
      assert.equal(await cards.locator("button").count(),0);
      assert.deepEqual(await cards.locator("[data-temperature]").allTextContents(),[]);
      await verifyExplanation("Construcción",null);
      assert.match(await card("Energía").innerText(),/88 días/);
    }
    if (width <= 390) await verifyFit120();
    assert.deepEqual(errors, []);
    console.log("PASS",width,"real Inicio > Planificar, tabs, geometry, order, keyboard, cancel, failure, stale cycle, mock RPC and reread");
  } finally {
    if (errors.length) console.error(errors.slice(0,3));
    await context.close();
  }
}


async function verifyFullPlanning(browser, url, width) {
  const context = await browser.newContext({ viewport: { width, height: width < 900 ? 844 : 900 },
    timezoneId: "America/Santiago", hasTouch: width <= 760, serviceWorkers: "block" });
  const errors = [];
  await context.route("**/*", route => {
    const request = route.request(), target = new URL(request.url());
    if (target.origin === url && request.method() === "GET" && (assets.has(target.pathname) || pages.has(target.pathname))) return route.continue();
    errors.push("Unexpected network request: " + target.origin + target.pathname);
    return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(6500);
  page.on("pageerror", e => errors.push(e.message));
  page.on("console", m => { if (m.type() === "error") errors.push(m.text().slice(0, 180)); });
  const recommendations = page.locator(".planning-recommendations-panel");
  const week = page.locator(".planning-week-panel");
  const priorities = page.locator(".planning-goals-panel");
  const route = url + "/planificar?planificarSmoke";
  try {
    await page.clock.setFixedTime(new Date("2026-10-30T16:00:00Z"));
    await page.goto(route);
    await week.getByRole("heading", { name:"Mi semana" }).waitFor();
    await priorities.getByRole("heading", { name:"Avance por prioridad", exact:true }).waitFor();
    await recommendations.getByRole("heading", { name:"Recomendaciones del Coach",exact:true }).waitFor();
    await recommendations.getByText(/Fernanda Soto Neira/).waitFor();
    await recommendations.getByText(/Mat.as Oyarz.n Lagos/).waitFor();
    assert.equal(await recommendations.getByText("Bruno Orellana Lira").count(), 0);
    assert.equal(await recommendations.locator(".planning-recommendation").count(), 2);
    assert.equal(await page.getByText(/ltimo contacto con Headhunters/).count(), 0);
    assert.equal(await page.getByRole("button", { name:"Asignar industrias" }).count(), 0);
    const selectors = week.getByRole("button", { name:/^Elegir/ });
    const dates = () => week.locator(".planning-week-date time").evaluateAll(nodes => nodes.map(n=>n.dateTime));
    const schedule = week.getByRole("button",{name:/^Citar caf./});
    const draftDate = async () => new URL(await schedule.getAttribute("href")).searchParams.get("dates");
    const mobile = width <= 760;
    const weekend = week.getByRole("switch", { name:"Fin de semana" });
    const back = week.getByRole("button", { name:"Semana anterior" });
    const next = week.getByRole("button", { name:"Semana siguiente" });
    const todayButton = week.getByRole("button", { name:"Hoy",exact:true });
    const rail = week.getByRole("region",{name:"Días de la agenda"});
    const viewport = week.locator(".planning-week-viewport");
    const expectFades = async (left, right) => {
      const flags = await viewport.evaluate(el => [Boolean(el.dataset.moreLeft), Boolean(el.dataset.moreRight)]);
      assert.deepEqual(flags,[left,right]);
      assert(await viewport.evaluate(el => [getComputedStyle(el,"::before"), getComputedStyle(el,"::after")].every(style => style.pointerEvents === "none")));
    };
    const weekdays = ["2026-10-26","2026-10-27","2026-10-28","2026-10-29","2026-10-30"];
    assert.equal(await weekend.isChecked(),false);
    assert(await back.isEnabled());
    assert.deepEqual(await dates(),weekdays);
    assert.equal(await week.locator("[aria-current=date]").getAttribute("datetime"),"2026-10-30");
    assert.equal(await week.locator(".planning-week-day").first().getByRole("button",{name:/^Elegir/}).count(),0);
    assert.equal(await selectors.count(),1);
    const eachDayFits = () => week.locator(".planning-week-day").evaluateAll(cells => cells.every(day => day.getBoundingClientRect().width >= 135-0.01));
    assert(await eachDayFits());
    await expectFades(false,mobile);
    assert.equal(await schedule.count(),1);
    const assertHeader = async () => {
      const header = week.locator(":scope > .panel-header");
      const title = header.getByRole("heading",{name:"Mi semana"});
      const dateRange = header.locator(".planning-week-range");
      const weekendLabel = header.locator(".planning-weekend");
      const [h,t,r,w,a,prev,nx,todayArea] = await Promise.all([header,title,dateRange,weekendLabel,schedule,back,next,todayButton].map(el=>el.boundingBox()));
      const centerY = box => box.y + box.height/2;
      assert(Math.abs(centerY(t) - centerY(r))<=1);
      assert(t.x + t.width <= r.x + 1);
      assert(await title.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      assert(Math.abs(centerY(w) - centerY(a))<=1);
      assert(Math.abs(centerY(todayArea)-centerY(r))<=1);
      assert(Math.abs(todayArea.x-r.x)<=1 && todayArea.x+todayArea.width <= prev.x + 1);
      assert(w.x+w.width <= a.x + 1);
      assert(await dateRange.locator(".planning-week-range-text").evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      assert([a,prev,nx,w,todayArea].every(b=>b.height>=44&&b.x>=h.x-1&&b.x+b.width<=h.x+h.width+1));
      assert([prev,nx,todayArea].every(b=>b.width>=44));
      if(width<=700) assert(r.y+r.height<=w.y+1 && Math.abs(w.x-h.x)<=1 && Math.abs(a.x+a.width-h.x-h.width)<=1);
      else assert(Math.abs(centerY(r)-centerY(a))<=1 && r.x+r.width<=w.x+1);
    };
    assert.equal((await schedule.textContent()).trim(),"Citar café");
    const draftUrl = new URL(await schedule.getAttribute("href"));
    assert.equal(draftUrl.origin,"https://calendar.google.com");
    assert.equal(draftUrl.searchParams.get("action"),"TEMPLATE");
    await assertHeader();
    if (width===1100) {
      const body=(await week.locator(".planning-week-scroll").boundingBox()).y-(await week.boundingBox()).y;
      console.log("Calendario: espacio anterior a la tira a 1100 px:",body);
      assert(body < 134);
    }
    assert.equal(await selectors.first().getAttribute("aria-pressed"),"true");
    assert.equal(await draftDate(),"20261030/20261031");
    assert.equal(await week.getByText(/cita.*oculta/).count(),0);
    assert.equal(await week.getByText("Julia Mardones Gil").count(),0);
    await weekend.press("Space");
    assert.equal(await weekend.isChecked(),true);
    assert.deepEqual(await dates(),[...weekdays,"2026-10-31","2026-11-01"]);
    assert.match(await week.locator(".planning-week-range-text").textContent(), /26 oct–1 nov/);
    await assertHeader();
    assert(await eachDayFits());
    await selectors.nth(1).press("Enter");
    assert.equal(await selectors.first().getAttribute("aria-pressed"),"false");
    assert.equal(await selectors.nth(1).getAttribute("aria-pressed"),"true");
    assert.equal(await draftDate(),"20261031/20261101");
    assert.match(await schedule.getAttribute("aria-label"),/31 de octubre de 2026/);
    const event = week.getByRole("button", { name:/Ver cita: .*Julia Mardones Gil/ });
    assert(await event.evaluate(el => {
      const name=el.querySelector("strong"), clock=el.querySelector(".planning-week-event-hour");
      const nameCss=getComputedStyle(name), clockCss=getComputedStyle(clock);
      return nameCss.whiteSpace==="nowrap" && nameCss.textOverflow==="ellipsis" && clockCss.whiteSpace==="nowrap" &&
        Math.abs(name.getBoundingClientRect().y-clock.getBoundingClientRect().y)<=1;
    }));
    await event.press("Enter");
    const eventDetail = page.getByRole("dialog", { name:"Detalle de la cita" });
    await eventDetail.waitFor();
    await eventDetail.getByText("Julia Mardones Gil").waitFor();
    assert.equal(await eventDetail.getByText("Julia Mardones Gil", { exact:true }).getAttribute("data-fixture-destination"),"/contactos?contactId=qa-julia");
    assert.doesNotMatch(await eventDetail.innerText(),/13:00|octubre/);
    assert(await eventDetail.evaluate(el => el.getBoundingClientRect().right <= innerWidth + 1 && el.getBoundingClientRect().left >= -1));
    await page.screenshot({ fullPage:true, animations:"disabled", path:path.join(out, width+"-cita-popover.png") });
    await page.keyboard.press("Escape");
    await eventDetail.waitFor({state:"hidden"});
    assert(await event.evaluate(el => el === document.activeElement));
    assert.equal(await draftDate(),"20261031/20261101");
    await event.press("Enter");
    await eventDetail.getByRole("button",{name:"Editar cita en Coffeecito"}).click();
    const editAppointment=page.getByRole("dialog",{name:/Editar interacci.n/});
    await editAppointment.getByText("Julia Mardones Gil",{exact:false}).waitFor();
    assert(await editAppointment.getByRole("button",{name:"Cerrar editor de interaccion"}).evaluate(el=>el===document.activeElement));
    await editAppointment.getByRole("button",{name:"Cancelar",exact:true}).click();
    await page.waitForFunction(()=>document.activeElement?.matches(".planning-week-event-trigger"));
    assert.equal(await page.evaluate(()=>window.goalTest.interactionWrites),0);
    await weekend.click();
    assert.equal(await draftDate(),"20261030/20261031");
    await next.press("Enter");
    const future = ["2026-11-02","2026-11-03","2026-11-04","2026-11-05","2026-11-06"];
    assert.deepEqual(await dates(),future);
    assert.equal(await draftDate(),"20261102/20261103");
    if (mobile) {
      assert.equal(await rail.evaluate(el=>getComputedStyle(el).scrollbarWidth),"none");
      await expectFades(false,true);
      const tuesday = selectors.nth(1);
      await rail.scrollIntoViewIfNeeded();
      const point = await tuesday.boundingBox();
      const x = point.x + point.width / 2, y = point.y + point.height / 2;
      const scrollBeforeDrag = await page.evaluate(()=>scrollY);
      await page.mouse.move(x,y);
      await page.mouse.down();
      await page.mouse.move(x-65,y,{steps:7});
      await page.mouse.up();
      await page.waitForFunction(()=>document.querySelector(".planning-week-viewport").hasAttribute("data-more-left"));
      await expectFades(true,true);
      assert.deepEqual(await dates(),future);
      assert.equal(await draftDate(),"20261102/20261103");
      assert.equal(await page.evaluate(()=>scrollY),scrollBeforeDrag);
      await tuesday.click();
      assert.equal(await draftDate(),"20261103/20261104");
      await rail.press("ArrowRight");
      assert(await rail.evaluate(el=>el.scrollLeft>65));
      await rail.evaluate(el=>{el.scrollLeft=el.scrollWidth});
      await page.waitForFunction(()=>!document.querySelector(".planning-week-viewport").hasAttribute("data-more-right"));
      await expectFades(true,false);
      await rail.evaluate(el=>{el.scrollLeft=0});
      await page.waitForFunction(()=>!document.querySelector(".planning-week-viewport").hasAttribute("data-more-left"));
      await expectFades(false,true);
      const cdp = await context.newCDPSession(page);
      const railBounds = await rail.boundingBox();
      const ty = Math.round(railBounds.y + 72);
      const sx = Math.round(railBounds.x + railBounds.width - 35);
      await cdp.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[{x:sx,y:ty}]});
      for(let i=1;i<=8;i++) await cdp.send("Input.dispatchTouchEvent",{type:"touchMove",touchPoints:[{x:sx-i*13,y:ty}]});
      await cdp.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
      await page.waitForFunction(()=>document.querySelector(".planning-week-scroll").scrollLeft>0);
      assert.deepEqual(await dates(),future);
      assert.equal(await draftDate(),"20261103/20261104");
    } else {
      await expectFades(false,false);
    }
    await todayButton.press("Enter");
    assert.deepEqual(await dates(),weekdays);
    assert.equal(await draftDate(),"20261030/20261031");
    if (mobile) {
      await todayButton.scrollIntoViewIfNeeded();
      await rail.evaluate(el=>{el.scrollLeft=0});
      const documentY = await page.evaluate(()=>scrollY);
      await todayButton.click();
      assert.equal(await page.evaluate(()=>scrollY),documentY);
      assert(await rail.evaluate(el=>{
        const current=el.querySelector("[data-today]").getBoundingClientRect(), viewport=el.getBoundingClientRect();
        return current.left >= viewport.left - 1 && current.right <= viewport.right + 1 && el.scrollLeft > 0
          && Math.abs(el.scrollWidth-el.clientWidth-el.scrollLeft)<=1;
      }));
      await expectFades(true,false);
    }
    await back.click();
    assert.deepEqual(await dates(),["2026-10-19","2026-10-20","2026-10-21","2026-10-22","2026-10-23"]);
    assert.equal(await selectors.count(),0);
    assert.equal(await draftDate(),null);
    await todayButton.click();
    assert.deepEqual(await dates(),weekdays);
    assert.equal(await draftDate(),"20261030/20261031");
    assert.equal(await week.locator(".planning-week-draft-label").count(),0);
    assert.equal(await priorities.locator(".planning-goal-density, .planning-goal header .planning-goal-badge").count(),0);
    assert.equal(await priorities.getByText("Cobertura",{exact:true}).count(),0);
    assert(await priorities.getByRole("progressbar").first().isVisible());
    const undated=priorities.getByRole("article",{name:"Construcción",exact:true});
    assert.equal(await undated.locator(".planning-count").innerText(),"3 de 20 cafés");
    assert.equal(await undated.locator(".planning-freshness :is(svg,.planning-goal-badge)").count(),0);
    assert.equal(await undated.locator(".planning-median").innerText(),"No hay fechas para calcular la última interacción");
    const dated=priorities.getByRole("article",{name:"Servicios financieros",exact:true});
    assert.equal(await dated.locator(".planning-freshness svg").count(),1);
    assert.equal(await dated.locator(".planning-median strong").innerText(),"12 días o más");
    await priorities.getByRole("tab",{name:"Cargos",exact:true}).click();
    const zero=priorities.getByRole("article",{name:"Dirección comercial",exact:true});
    assert.equal(await zero.locator(".planning-count").innerText(),"0 de 10 cafés");
    assert.equal(await zero.locator(".planning-median").innerText(),"Coordina tu primer café");
    assert.equal(await zero.locator(".planning-freshness :is(svg,.planning-goal-badge)").count(),0);
    await priorities.getByRole("tab",{name:"Industrias",exact:true}).click();

    const [top,left,right] = await Promise.all([week.boundingBox(),recommendations.boundingBox(),priorities.boundingBox()]);
    assert(top.y + top.height <= left.y + 1);
    assert(top.y + top.height <= right.y + 1);
    if (width >= 900) {
      assert(left.x + left.width <= right.x + 1 && Math.abs(left.y - right.y) <= 1);
      assert(top.width + 2 >= right.x + right.width - left.x);
    } else {
      assert(Math.abs(left.x - right.x) <= 1);
      assert(Math.abs(top.width - left.width) <= 1 && Math.abs(left.width - right.width) <= 1, "stacked Planificar panels share a full-width column");
      assert(left.y + left.height <= right.y + 1);
      // Stacked panels can still have room for all five weekdays.
      if (width <= 650) assert(await rail.evaluate(el => el.scrollWidth > el.clientWidth+1));
    }
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    const todayCard = recommendations.getByRole("region", { name:"Hoy", exact:true }).locator(".planning-recommendation");
    const weekCard = recommendations.getByRole("region", { name:"Esta semana", exact:true }).locator(".planning-recommendation");
    const write = todayCard.getByRole("button", {name:"Escribir",exact:true});
    const register = todayCard.getByRole("button", {name:"Registrar",exact:true});
    assert.equal(await todayCard.getByRole("heading",{name:"Fernanda Soto Neira",exact:true}).count(),1);
    assert.match(await todayCard.innerText(), /Ayer tuviste un café; agradécele pronto/);
    assert.doesNotMatch(await todayCard.innerText(), /En Hoy hasta|Aviso hasta/);
    assert.equal(await todayCard.locator(".planning-recommendation-action").getByRole("button").count(),3);
    assert.equal(await todayCard.getByRole("link").count(),0);
    await write.click();
    const email = todayCard.getByRole("link", { name:"Correo", exact:true });
    const media = todayCard.getByRole("link", {name:"WhatsApp",exact:true});
    assert.match(decodeURIComponent(await email.getAttribute("href")),/^mailto:qa-fernanda@planificar-qa.example\?/);
    assert.equal(new URL(await media.getAttribute("href")).hostname,"wa.me");
    assert.match(new URL(await media.getAttribute("href")).searchParams.get("text"),/gracias por el café/);
    await write.click();
    assert.equal(await todayCard.getByRole("link").count(),0);
    assert.equal(await weekCard.locator(".planning-recommendation-primary:visible").count(),2);
    const ctas=await recommendations.locator(".planning-recommendation-primary:visible").evaluateAll(els=>els.map(el=>el.getBoundingClientRect().toJSON()));
    assert(ctas.every(cta=>cta.height>=44&&cta.right<=width+1));
    for (const card of [todayCard,weekCard]) {
      const layout=await card.evaluate(el=>{
        const rect=node=>node.getBoundingClientRect();
        const card=rect(el), body=rect(el.querySelector(".planning-recommendation-body"));
        const actions=rect(el.querySelector(".planning-recommendation-action"));
        const targets=[...el.querySelectorAll(".planning-recommendation-action > :is(a,button)")].map(rect);
        return {card:card.toJSON(),body:body.toJSON(),actions:actions.toJSON(),targets:targets.map(target=>target.toJSON())};
      });
      assert(layout.targets.every(target=>target.height>=44&&target.width>=44&&target.left>=layout.card.left&&target.right<=layout.card.right));
      if ([320,390,1440].includes(width)) {
        assert(layout.targets.every(target=>Math.abs(target.top-layout.targets[0].top)<=1),"visible actions including Omitir share one row");
        if (width===1440) assert(layout.actions.left>=layout.body.right&&layout.actions.top<layout.body.bottom,"desktop actions sit beside the text");
        else assert(layout.actions.top>=layout.body.bottom,"mobile actions sit below the text");
      }
    }
    assert.equal(await recommendations.locator(".planning-recommendations-moka .coach-moka-head").count(),1);
    await register.click();
    const interaction=page.getByRole("dialog",{name:/Registrar interacci.n/});
    await interaction.getByPlaceholder("Café con Alex en Falabella").waitFor();
    assert.equal(await interaction.getByPlaceholder("Café con Alex en Falabella").inputValue(),"Agradecimiento por el café");
    assert.equal(await interaction.getByRole("button",{name:"Correo",exact:true}).getAttribute("aria-pressed"),"true");
    await interaction.getByRole("button",{name:"Mensaje",exact:true}).click();
    assert.equal(await interaction.getByRole("button",{name:"Mensaje",exact:true}).getAttribute("aria-pressed"),"true");
    await interaction.getByRole("button",{name:"Cancelar",exact:true}).click();
    assert.equal(await todayCard.count(),1);
    assert.equal(await page.evaluate(()=>window.goalTest.interactionWrites),0);
    await page.screenshot({ fullPage:true, animations:"disabled", path:path.join(out, width+"-planificar-acciones.png") });
    assert.match(await weekCard.innerText(), /Te falta el dato de contacto de un referido de Matías/);
    assert.doesNotMatch(await weekCard.innerText(), /Crist.*bal|planificar-qa\.example|Hace \d/);
    const writeReferrer = weekCard.getByRole("button",{name:"Escribir",exact:true});
    await writeReferrer.press("Enter");
    const referrerMail = await weekCard.getByRole("link",{name:"Correo",exact:true}).getAttribute("href");
    const referrerWhatsApp = new URL(await weekCard.getByRole("link",{name:"WhatsApp",exact:true}).getAttribute("href"));
    assert.match(decodeURIComponent(referrerMail), /^mailto:qa-matias@planificar-qa.example\?/);
    assert.match(decodeURIComponent(referrerMail), /compartir los datos de contacto de Crist.*bal Torres Rojas/);
    assert.equal(referrerWhatsApp.pathname,"/56912345678");
    assert.match(referrerWhatsApp.searchParams.get("text"), /compartir los datos de contacto de Crist.*bal Torres Rojas/);
    await writeReferrer.click();
    await weekCard.getByRole("button",{name:"Actualizar referido",exact:true}).click();
    const referral=page.getByRole("dialog",{name:"Actualizar referido"});
    const referredEmail=referral.getByRole("textbox",{name:"Correo",exact:true});
    await referredEmail.waitFor();
    assert.equal(await referredEmail.inputValue(),"");
    assert.match(await referral.getByRole("textbox",{name:"Nombre",exact:true}).inputValue(),/Crist.*bal Torres Rojas/);
    assert.equal(await referral.getByRole("button",{name:"Crear contacto",exact:true}).count(),0);
    assert.equal(await referral.getByRole("textbox",{name:"Buscar contacto existente"}).count(),0);
    assert.equal(await page.evaluate(()=>window.goalTest.contactWrites),0);
    assert.equal(await page.evaluate(()=>window.goalTest.referralWrites),0);
    await referral.getByRole("button",{name:"Cancelar",exact:true}).click();
    await page.goto(route+"&referralMatch");
    await recommendations.getByRole("heading",{name:"Fernanda Soto Neira",exact:true}).waitFor();
    assert.equal(await weekCard.count(),0);
    assert.doesNotMatch(await recommendations.innerText(),/misma persona|Posible coincidencia|Crist.*bal|planificar-qa\.example/);
    await page.goto(route+"&singleChannel");
    await todayCard.getByRole("link",{name:"Escribir",exact:true}).waitFor();
    assert.equal(await todayCard.locator(".planning-recommendation-primary").count(),2);
    const directReferrer = weekCard.getByRole("link",{name:"Escribir",exact:true});
    assert.match(decodeURIComponent(await directReferrer.getAttribute("href")), /^mailto:qa-matias@planificar-qa.example\?/);
    await page.goto(route+"&noReferrerChannel");
    await weekCard.getByRole("button",{name:"Actualizar referido",exact:true}).waitFor();
    assert.equal(await weekCard.getByRole("button",{name:"Escribir",exact:true}).count(),0);
    assert.equal(await weekCard.getByRole("link",{name:"Escribir",exact:true}).count(),0);
    assert.equal(await weekCard.getByRole("button",{name:/Omitir sugerencia/}).count(),1);
    await page.goto(route+"&newerOutbound");
    await weekCard.getByRole("button",{name:"Actualizar referido",exact:true}).waitFor();
    await todayCard.waitFor();

    await page.goto(route);
    await recommendations.getByRole("button",{name:/Omitir sugerencia para Fernanda/}).click();
    await recommendations.getByText("Se omitió esta sugerencia en este navegador.").waitFor();
    await page.waitForFunction(()=>document.activeElement?.matches(".planning-recommendation-primary"));
    assert.equal(await todayCard.count(),0);
    await page.reload();
    await weekCard.getByRole("button",{name:"Actualizar referido",exact:true}).waitFor();
    assert.equal(await todayCard.count(),0);
    await page.goto(route+"&fixtureOwner=other");
    await todayCard.getByRole("heading",{name:/Fernanda/}).waitFor();

    await page.goto(route+"&empty");
    await recommendations.getByText("Por ahora no hay un próximo paso que podamos sugerirte.").waitFor();
    assert.equal(await recommendations.locator(".planning-recommendation").count(), 0);
    assert.equal(await recommendations.getByText("No pudimos cargar las sugerencias.").count(), 0);
    await page.goto(route+"&planningFailure");
    await recommendations.getByText("No pudimos cargar las sugerencias.").waitFor();
    assert.equal(await recommendations.locator(".planning-recommendation").count(), 0);
    assert.equal(await recommendations.getByText("Por ahora no hay un próximo paso que podamos sugerirte.").count(), 0);
    assert.deepEqual(errors, []);
    await page.clock.setFixedTime(new Date("2026-10-31T16:00:00Z"));
    await page.goto(route+"&todayWeekend");
    await weekend.waitFor();
    assert.equal(await weekend.isChecked(),false);
    assert.deepEqual(await dates(),weekdays);
    assert.equal(await week.locator("[aria-current=date]").count(),0);
    assert.equal(await draftDate(),null);
    assert.equal(await event.count(),0);
    await next.click();
    await todayButton.click();
    assert.deepEqual(await dates(),[...weekdays,"2026-10-31","2026-11-01"]);
    assert.equal(await weekend.isChecked(),true);
    assert.equal(await week.locator("[aria-current=date]").getAttribute("datetime"),"2026-10-31");
    assert.equal(await draftDate(),"20261031/20261101");
    await event.waitFor();
    await selectors.last().click();
    assert.equal(await draftDate(),"20261101/20261102");
    await todayButton.click();
    assert.equal(await weekend.isChecked(),true);
    assert.equal(await draftDate(),"20261031/20261101");
    if (width===320) {
      for (let i=0;i<8;i++) await back.click();
      assert.match(await week.locator(".planning-week-range-text").textContent(), /31 ago–6 sept?/);
      await assertHeader();
    }
    const coachTitle=recommendations.getByRole("heading",{name:"Recomendaciones del Coach",exact:true});
    assert(await coachTitle.isVisible());
    assert(await coachTitle.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    console.log("PASS", width, "Mi semana > Recomendaciones del Coach + Prioridades; reales en frontera sintética, fechas CL, tarjetas, acción, vacío/error, sin red externa");
  } finally {
    if (errors.length) console.error(errors.slice(0, 3));
    await context.close();
  }
}



async function verifyHeadhunterRadar(browser,url) {
  const context=await browser.newContext({viewport:{width:390,height:844},timezoneId:"America/Santiago",serviceWorkers:"block"});
  const errors=[];
  await context.route("**/*", route=>{
    const target=new URL(route.request().url());
    if(target.origin===url && route.request().method()==="GET" && (assets.has(target.pathname) || pages.has(target.pathname))) return route.continue();
    errors.push(target.href); return route.abort();
  });
  const page=await context.newPage();
  page.on("pageerror",error=>errors.push(error.message));
  await page.clock.setFixedTime(new Date("2026-10-30T16:00:00Z"));
  try {
    const route=url+"/planificar?planificarSmoke&headhunterRadar";
    const panel=page.locator(".planning-recommendations-panel");
    const week=panel.getByRole("region",{name:"Esta semana",exact:true});
    const radar=week.locator(".planning-recommendation").filter({hasText:"Paula Valdés Soto"});
    await page.goto(route+"&radarYoung");
    await week.getByText(/Te falta el dato de contacto/).waitFor();
    assert.equal(await radar.count(),0);
    await page.goto(route);
    await radar.waitFor();
    assert.equal(await week.locator(".planning-recommendation").last().locator("h4").innerText(),"Paula Valdés Soto");
    assert.equal(await radar.locator(".planning-recommendation-body p").innerText(),"Hace 35 días fue tu último contacto registrado. Si tienes una novedad profesional, cuéntasela para seguir en su radar.");
    assert.equal(await radar.locator(".planning-recommendation-age-trigger").count(),0);
    const draft=radar.getByRole("link",{name:"Escribir",exact:true});
    const href=new URL(await draft.getAttribute("href"));
    assert.equal(href.protocol,"mailto:");
    assert.equal(decodeURIComponent(href.pathname),"qa-radar@planificar-qa.example");
    assert.match(href.searchParams.get("body"),/Completa tu novedad/);
    assert.equal(await radar.getByRole("button").count(),1);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    await radar.getByRole("button",{name:"Omitir sugerencia para Paula Valdés Soto"}).click();
    await radar.waitFor({state:"detached"});
    await page.reload();
    await week.getByText(/Te falta el dato de contacto/).waitFor();
    assert.equal(await radar.count(),0);
    assert.equal(await page.evaluate(()=>window.goalTest.interactionWrites),0);
    assert.deepEqual(errors,[]);
    console.log("PASS Radar 34/35 días, solo Semana, debajo de referido, borrador no enviado y omisión persistente");
  } finally { await context.close(); }
}

async function verifyCalendarStripNavigation(browser,url,width) {
  const context=await browser.newContext({viewport:{width,height:900},timezoneId:"America/Santiago",serviceWorkers:"block"});
  await context.route("**/*",route=>{
    const t=new URL(route.request().url());
    return t.origin===url&&route.request().method()==="GET"&&(assets.has(t.pathname)||pages.has(t.pathname))?route.continue():route.abort();
  });
  const page=await context.newPage();
  try {
    await page.clock.setFixedTime(new Date("2026-10-30T16:00:00Z"));
    await page.goto(url+"/planificar?planificarSmoke");
    const week=page.locator(".planning-week-panel");
    const rail=week.getByRole("region",{name:/D.as de la agenda/});
    const columns = () => rail.locator(".planning-week-day").evaluateAll(els=>els.map(el=>el.getBoundingClientRect().width));
    const weekdayWidths = await columns();
    assert.equal(weekdayWidths.length,5);
    assert(weekdayWidths.every(size=>size>=135 && size<=160.1),JSON.stringify(weekdayWidths));
    const layout=await week.evaluate(el=>{
      const coach=document.querySelector(".planning-recommendations-panel");
      const a=el.getBoundingClientRect(),b=coach.getBoundingClientRect();
      const workingWidth=el.querySelector(".planning-week-scroll").clientWidth;
      return {split:b.x>a.x,left:workingWidth,right:b.width,aTop:a.top,bTop:b.top};
    });
    if(width===880||width===320) assert.equal(layout.split,false);
    if([910,946,1000,1440].includes(width)) {
      assert(layout.split && layout.left>=407 && layout.right>=360,JSON.stringify(layout));
      assert(Math.abs(layout.aTop-layout.bTop)<=1);
    }
    if(width===880) {
      assert(weekdayWidths.every(size=>Math.abs(size-160)<.1));
      assert.equal(await rail.evaluate(el=>el.scrollWidth-el.clientWidth),0);
      assert.equal(await week.locator(".planning-week-viewport").getAttribute("data-more-right"),null);
    }
    await week.getByRole("switch",{name:"Fin de semana"}).click();
    const weekendWidths = await columns();
    assert.equal(weekendWidths.length,7);
    assert(weekendWidths.every(size=>size>=135 && size<=160.1),JSON.stringify(weekendWidths));
    const viewport=week.locator(".planning-week-viewport");
    const arrows=week.getByRole("button",{name:/Ver d.a (anterior|siguiente) de esta semana/});
    const previous=week.getByRole("button",{name:"Semana anterior"});
    const next=week.getByRole("button",{name:"Semana siguiente"});
    const dates=()=>rail.locator("time").evaluateAll(els=>els.map(el=>el.dateTime));
    const unchanged=await dates();
    const scroll=()=>rail.evaluate(el=>el.scrollLeft);
    const max=await rail.evaluate(el=>el.scrollWidth-el.clientWidth);
    assert.equal(await arrows.count(),0);
    assert.equal(await viewport.locator(":scope > :first-child").getAttribute("role"),"region");
    if (max>1) {
      await viewport.locator(":scope[data-more-right]:not([data-more-left])").waitFor();
      const step=await rail.locator(".planning-week-day").first().evaluate(el=>el.getBoundingClientRect().width);
      await rail.press("ArrowRight");
      await viewport.locator(":scope[data-more-left]").waitFor();
      assert(Math.abs((await scroll())-Math.min(max,step))<=1);
      assert.deepEqual(await dates(),unchanged);
      assert(await rail.evaluate(el=>document.activeElement===el));
      await rail.press("ArrowLeft");
      await viewport.locator(":scope[data-more-right]:not([data-more-left])").waitFor();
      assert.equal(await scroll(),0);
    } else {
      assert.equal(await viewport.getAttribute("data-more-right"),null);
      assert.equal(await viewport.getAttribute("data-more-left"),null);
    }
    await next.press("Enter");
    assert.notDeepEqual(await dates(),unchanged);
    await previous.press("Enter");
    assert.deepEqual(await dates(),unchanged);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    console.log("PASS semana sin flechas internas y días 135–160 px",width,weekdayWidths[0],weekendWidths[0]);
  } finally { await context.close(); }
}

async function verifyCalendarEditOrigin(browser,url) {
  const context=await browser.newContext({viewport:{width:390,height:844},timezoneId:"America/Santiago",serviceWorkers:"block"});
  const requests=[];
  await context.route("**/*", route=>{
    const target=new URL(route.request().url());
    if(target.origin===url && route.request().method()==="GET" && (assets.has(target.pathname) || pages.has(target.pathname))) return route.continue();
    requests.push(target.href); return route.abort();
  });
  const page=await context.newPage();
  await page.clock.setFixedTime(new Date("2026-10-30T16:00:00Z"));
  try {
    const week=page.locator(".planning-week-panel");
    for (const [param,feedback] of [
      ["appointmentOrigin=shared","Edita esta cita en tu calendario de origen"],
      ["appointmentOrigin=unknown","No pudimos confirmar el origen de esta cita."],
      ["appointmentOrigin=conflict","No pudimos confirmar el origen de esta cita."],
      ["appointmentReadFailure","No pudimos confirmar el origen de esta cita."]
    ]) {
      await page.goto(url+"/planificar?planificarSmoke&"+param);
      const saturday=week.locator(".planning-week-day").filter({has:page.locator('time[datetime="2026-10-31"]')});
      await week.getByRole("switch",{name:"Fin de semana"}).click();
      const event=saturday.getByRole("button",{name:/^Ver cita:/});
      if(param==="appointmentReadFailure") await week.getByText("No pudimos actualizar tus citas.").waitFor();
      else await event.getByText("Julia Mardones Gil").waitFor();
      await event.press("Enter");
      const detail=page.getByRole("dialog",{name:"Detalle de la cita"});
      await detail.getByText(feedback,{exact:true}).waitFor();
      assert.equal(await detail.getByRole("button",{name:/Editar/}).count(),0);
      assert.equal(await detail.locator('a[href*="calendar.google"]').count(),0);
      assert.equal(await detail.locator('[data-fixture-destination="/contactos?contactId=qa-julia"]').count(),Number(param!=="appointmentReadFailure"));
      assert.equal(await page.evaluate(()=>window.goalTest.interactionWrites),0);
      await detail.getByRole("button",{name:"Cerrar",exact:true}).click();
      await detail.waitFor({state:"hidden"});
    }
    assert.deepEqual(requests,[]);
    console.log("PASS Editar cita: externa/sin enlace, desconocida, contradictoria y error de lectura no abren editor local");
  } finally { await context.close(); }
}

async function verifyCoachUrgency(browser,url) {
  const context=await browser.newContext({viewport:{width:390,height:844},timezoneId:"America/Santiago",serviceWorkers:"block",hasTouch:true});
  const errors=[];
  await context.route("**/*", route=>{
    const request=route.request(), target=new URL(request.url());
    if(target.origin===url && request.method()==="GET" && (assets.has(target.pathname) || pages.has(target.pathname))) return route.continue();
    errors.push(target.origin+target.pathname); return route.abort();
  });
  const page=await context.newPage();
  page.on("pageerror",error=>errors.push(error.message));
  await page.clock.setFixedTime(new Date("2026-10-30T16:00:00Z"));
  const panel=page.locator(".planning-commitments-panel");
  const contrast = node => node.evaluate(el=>{
    const li=el.closest(".planning-recommendation");
    const a=document.createElement("canvas"); a.width=a.height=1;
    const ctx=a.getContext("2d");
    function rgb(color){ctx.clearRect(0,0,1,1);ctx.fillStyle=color;ctx.fillRect(0,0,1,1);return [...ctx.getImageData(0,0,1,1).data].slice(0,3);}
    function luma(ch){return ch.map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((s,v,i)=>s+v*[.2126,.7152,.0722][i],0);}
    const ink=luma(rgb(getComputedStyle(el).color)), paper=luma(rgb(el.dataset.attention!=="neutral"
      ? getComputedStyle(el.querySelector("button")).backgroundColor : getComputedStyle(li).backgroundColor));
    return (Math.max(ink,paper)+.05)/(Math.min(ink,paper)+.05);
  });
  try {
    for (const [tone,surface,expected,copy] of [
      ["neutral","Hoy","neutral","Hoy tuviste un café; agradécele y menciona algo que te sirvió."],
      ["approaching","Hoy","approaching","Ayer tuviste un café; agradécele pronto y menciona algo que te sirvió."],
      ["critical","Hoy","critical","Hace 2 días tuviste un café; agradécele hoy y menciona algo que te sirvió."]
    ]) {
      await page.goto(url+"/planificar?planificarSmoke&coffeeTone="+tone);
      const group=panel.getByRole("region",{name:surface,exact:true});
      const coffee=group.locator(".planning-recommendation").filter({hasText:"Fernanda Soto Neira"});
      const referred=panel.getByRole("region",{name:"Esta semana",exact:true}).locator(".planning-recommendation").filter({hasText:/Mat.as Oyarz.n Lagos/});
      const prefix=coffee.locator("strong.planning-recommendation-age"), ref=referred.locator("strong.planning-recommendation-age");
      await prefix.waitFor();
      assert.equal(await coffee.locator(".planning-recommendation-body p").innerText(),copy);
      assert.equal(await prefix.getAttribute("data-attention"),expected);
      assert(Number(await prefix.evaluate(el=>getComputedStyle(el).fontWeight))>=700);
      assert.equal(await ref.count(),0);
      assert.equal(await referred.locator(".planning-referral-age").innerText(),"Registrado hace 2 días");
      assert.match(await referred.locator(".planning-recommendation-body p").innerText(),/Te falta el dato de contacto del referido\.$/);
      assert.equal(await ref.getByRole("button").count(),0);
      const trigger=prefix.getByRole("button");
      const popup=page.getByRole("dialog",{name:"Urgencia del agradecimiento"});
      {
        const height=(await coffee.boundingBox()).height;
        const hint=expected==="critical" ? "Ya es urgente: conviene agradecer hoy."
          : "Pasa a urgente en "+(tone==="neutral"?"24":"12")+" h.";
        assert.equal(await trigger.evaluate(el=>getComputedStyle(el).textDecorationLine),"none");
        assert.equal(await trigger.evaluate(el=>getComputedStyle(el).color),"rgb(24, 34, 48)");
        if(expected==="neutral") assert.equal(await trigger.evaluate(el=>getComputedStyle(el).backgroundColor),"rgba(0, 0, 0, 0)");
        await trigger.hover();
        await popup.waitFor();
        assert.equal(await popup.innerText(),hint);
        assert.equal((await coffee.boundingBox()).height,height);
        await page.keyboard.press("Escape");
        await popup.waitFor({state:"hidden"});
        await page.mouse.move(0,0);
        await trigger.tap();
        await popup.waitFor();
        await coffee.getByRole("heading").tap();
        await popup.waitFor({state:"hidden"});
        await page.keyboard.press("Tab");
        await trigger.focus();
        await popup.waitFor();
        await page.keyboard.press("Escape");
        await popup.waitFor({state:"hidden"});
        assert(await trigger.evaluate(el=>el===document.activeElement));
      }
      if(expected!=="neutral") {
        assert.equal(await trigger.evaluate(el=>getComputedStyle(el).backgroundColor),
          expected==="critical"?"rgb(255, 219, 228)":"rgb(255, 232, 166)");
        const ratio=await contrast(prefix);
        assert(ratio>=4.5);
        console.log("Prefijo Coach",expected,"contraste",ratio.toFixed(2)+":1");
      }
    }
    await page.goto(url+"/planificar?planificarSmoke&coffeeTone=week");
    const retoma=panel.getByRole("region",{name:"Esta semana",exact:true}).locator(".planning-followup-row").filter({hasText:"Retoma con Fernanda Soto Neira"});
    await retoma.getByRole("button",{name:"Registrar contacto",exact:true}).waitFor();
    assert.equal(await retoma.locator(".planning-recommendation-age").count(),0);
    const recency=retoma.locator(".planning-reconnect-age");
    assert.equal((await recency.innerText()).replace(/\s+/g," "),"Café confirmado hace 6 días");
    const recencyStyle=await recency.evaluate(el=>({ink:getComputedStyle(el).color,background:getComputedStyle(el).backgroundColor}));
    assert.deepEqual(recencyStyle,{ink:"rgb(48, 69, 95)",background:"rgb(230, 238, 248)"});
    assert.equal(await retoma.getByRole("button",{name:/café.*día/i}).count(),0);
    await page.setViewportSize({width:320,height:844});
    await page.goto(url+"/planificar?planificarSmoke&coffeeTone=old&oldReferral");
    const pending=panel.locator("details");
    await pending.locator("summary").waitFor();
    assert.equal(await pending.getAttribute("open"),null);
    assert.match(await pending.locator("summary").textContent(),/Siguen abiertos \(2\)/);
    await pending.locator("summary").focus();
    await page.keyboard.press("Enter");
    assert.equal(await pending.getByText("No están destacados esta semana.",{exact:true}).count(),0);
    await pending.getByRole("heading",{name:"Retoma con Fernanda Soto Neira"}).waitFor();
    assert.equal((await pending.locator(".planning-reconnect-age").innerText()).replace(/\s+/g," "),"Café confirmado hace 8 días");
    assert.equal(await pending.locator(".planning-recommendation-age").count(),0);
    assert(await pending.locator(".planning-reconnect-age").evaluate(el=>{
      const chip=el.getBoundingClientRect(), row=el.closest(".planning-followup-row").getBoundingClientRect();
      return chip.right<=row.right && document.documentElement.scrollWidth<=innerWidth+1;
    }));
    await pending.getByRole("button",{name:"Actualizar referido"}).waitFor();
    assert.equal(await pending.locator(".planning-referral-age").innerText(),"Registrado hace 20 días");
    await page.setViewportSize({width:390,height:844});
    await page.goto(url+"/planificar?planificarSmoke&coffeeTone=critical&recordThanks");
    const late=panel.getByRole("region",{name:"Hoy",exact:true}).locator(".planning-followup-row").filter({hasText:"Fernanda Soto Neira"});
    await late.getByRole("button",{name:"Registrar",exact:true}).click();
    const editor=page.getByRole("dialog",{name:/Registrar interacci.n/});
    const save=editor.getByRole("button",{name:"Registrar agradecimiento",exact:true});
    await save.click();
    await editor.getByText("Error de guardado simulado").waitFor();
    assert.equal(await late.count(),1);
    const captured=await page.evaluate(()=>window.goalTest.thankAttempt);
    assert.equal(captured.contactId,"qa-fernanda");
    assert.equal(captured.direction,"outbound");
    assert.match(captured.episodeId,/^thank:qa-fernanda:qa-date-fernanda:/);
    await save.click();
    await editor.waitFor({state:"hidden"});
    await late.waitFor({state:"hidden"});
    assert.deepEqual(errors,[]);
    console.log("PASS Coach: registrar agradecimiento del episodio, error mantiene la tarjeta, guardar confirma.");
    console.log("PASS Coach: fondos amarillo/rosado, contraste, foco, toque y señales no basadas solo en color");
  } finally { await context.close(); }
}

async function verifyCompactCoverage(browser,url,width) {
  const context=await browser.newContext({viewport:{width,height:900},timezoneId:"America/Santiago",serviceWorkers:"block"});
  const errors=[];
  await context.route("**/*", route=>{
    const target=new URL(route.request().url());
    if(target.origin===url && route.request().method()==="GET" && (assets.has(target.pathname) || pages.has(target.pathname))) return route.continue();
    errors.push(target.origin+target.pathname); return route.abort();
  });
  const page=await context.newPage();
  page.on("pageerror",error=>errors.push(error.message));
  const panel=page.locator(".planning-goals-panel");
  const card=name=>panel.getByRole("article",{name,exact:true});
  const measurements=()=>panel.locator(".planning-goal").evaluateAll(rows=>rows.map(el=>{
    const bars=el.querySelector(".progress-track").getBoundingClientRect();
    const count=el.querySelector(".planning-count").getBoundingClientRect();
    return {height:el.getBoundingClientRect().height,track:bars.width,countWidth:count.width,
      aligned:Math.abs(bars.y+bars.height/2-count.y-count.height/2)<=1,
      separated:bars.right<=count.left, countHeight:count.height, contentFits:el.scrollWidth<=el.clientWidth+1};
  }));
  const equalRows = rows=>{
    assert(rows.length>=7);
    assert(rows.every(r=>r.aligned&&r.separated&&r.contentFits&&r.countHeight>=44));
    assert(rows.every(r=>Math.abs(r.track-rows[0].track)<1 && Math.abs(r.countWidth-rows[0].countWidth)<1));
    assert(rows[0].track>70);
  };
  try {
    await page.clock.setFixedTime(new Date("2026-10-30T16:00:00Z"));
    const base=url+"/planificar?planificarSmoke";
    await page.goto(base);
    await panel.locator(".planning-goal").first().waitFor();
    const switcher=panel.getByRole("tablist");
    for(const name of ["Industrias","Empresas","Cargos","Industrias"]) {
      const tab=switcher.getByRole("tab",{name,exact:true});
      await tab.click();
      assert.equal(await tab.getAttribute("aria-selected"),"true");
      await page.waitForFunction(()=>{ const tabs=document.querySelector(".planning-goals-panel .vcard-help-tabs"); return tabs&&getComputedStyle(tabs,"::before").backgroundColor==="rgb(255, 255, 255)"; });
      assert.equal(await tab.evaluate(el=>getComputedStyle(el,"::before").backgroundColor),"rgb(250, 244, 236)");
      assert.equal(await tab.evaluate(el=>getComputedStyle(el).fontWeight),"700");
    }
    const dense=await measurements();
    equalRows(dense);
    const prior={1440:93.5,390:93.5,320:105.09375}[width];
    assert(dense[0].height<=prior-5);
    console.log("PASS compact goals",width,"card",prior,"→",dense[0].height,"track",dense[0].track);
    await page.goto(base+"&compactGoals");
    const tech=card("Tecnología"), salud=card("Salud"), alimentos=card("Alimentos"), construction=card("Construcción");
    const readout=name=>card(name).locator(".planning-count").textContent();
    await tech.getByRole("progressbar").waitFor();
    assert.equal(await panel.getByText("Cobertura",{exact:true}).count(),0);
    assert.equal(await readout("Tecnología"),"22 de 999 cafés");
    assert.equal(await readout("Salud"),"14 de 1 café");
    assert.equal(await readout("Construcción"),"0 cafés Sin meta");
    assert.equal(await readout("Alimentos"),"2 cafés Sin meta");
    assert.equal(await tech.getByRole("progressbar").getAttribute("aria-valuenow"),"2");
    assert.equal(await salud.getByRole("progressbar").getAttribute("aria-valuenow"),"100");
    assert.equal(await construction.getByRole("progressbar").getAttribute("aria-valuenow"),"0");
    assert.equal(await alimentos.getByRole("progressbar").getAttribute("aria-valuenow"),"0");
    assert(await salud.locator(".progress-stack.tone-success").count());
    assert(await tech.locator(".progress-stack.tone-primary").count());
    assert(await alimentos.locator(".planning-freshness").count());
    const before=await measurements();
    equalRows(before);
    const editor=tech.getByRole("button",{name:/Editar.*999 cafés/});
    await editor.press("Enter");
    const input=tech.getByRole("textbox",{name:/Meta/});
    await input.waitFor();
    assert.equal(await input.inputValue(),"999");
    assert(await input.evaluate(el=>document.activeElement===el));
    const editing=await measurements();
    equalRows(editing);
    assert(Math.abs(editing[0].track-before[0].track)<1);
    const buttons=await Promise.all([tech.getByRole("button",{name:"Guardar"}),tech.getByRole("button",{name:"Cancelar"})].map(el=>el.boundingBox()));
    assert(buttons.every(b=>b.width>=44&&b.height>=44));
    await input.press("Escape");
    await editor.waitFor();
    assert(await editor.evaluate(el=>document.activeElement===el));
    await editor.click();
    await input.fill("1");
    await tech.getByRole("button",{name:"Guardar"}).click();
    await page.waitForFunction(()=>[...document.querySelectorAll(".planning-goal")].find(el=>el.querySelector("h3").textContent==="Tecnología")?.querySelector(".planning-count").textContent==="22 de 1 café");
    assert.equal(await page.evaluate(()=>window.goalTest.calls),1);
    assert.equal(await tech.getByRole("progressbar").getAttribute("aria-valuenow"),"100");
    equalRows(await measurements());
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    assert.deepEqual(errors,[]);
  } finally { await context.close(); }
}

async function checkPlanningPair(browser, url, width, height) {
  const context=await browser.newContext({viewport:{width,height},timezoneId:"America/Santiago",serviceWorkers:"block"});
  const errors=[];
  await context.route("**/*", route => {
    const request=route.request(), target=new URL(request.url());
    if(target.origin===url && request.method()==="GET" && (assets.has(target.pathname) || pages.has(target.pathname))) return route.continue();
    errors.push(target.origin+target.pathname);
    return route.abort();
  });
  const page=await context.newPage();
  page.on("pageerror",error=>errors.push(error.message));
  page.on("console",message=>{if (message.type()==="error") errors.push(message.text())});
  await page.clock.setFixedTime(new Date("2026-10-30T16:00:00Z"));
  const priority=page.locator(".planning-goals-panel");
  const coach=page.locator(".planning-recommendations-panel");
  const scroller=coach.getByRole("region",{name:"Lista de sugerencias"});
  const ready = async (paired=true) => {
    await priority.locator(".planning-goal-grid").waitFor();
    if(paired) await page.waitForFunction(()=>{
      const rect = sel=>document.querySelector(sel).getBoundingClientRect();
      const a=rect(".planning-goals-panel"), b=rect(".planning-recommendations-panel");
      return Math.abs(a.height-b.height)<1;
    });
    const actual=(await priority.boundingBox()).height;
    assert(await priority.locator(".planning-goals > .meta").evaluate(el=>{
      const footer=el.getBoundingClientRect(), panel=el.closest(".planning-goals-panel").getBoundingClientRect();
      return footer.height>0 && footer.bottom<=panel.bottom+1;
    }));
    return actual;
  };
  try {
    const route=url+"/planificar?planificarSmoke";
    if(width===600){
      await page.goto(route+"&empty");
      await coach.getByText("Por ahora no hay un próximo paso que podamos sugerirte.").waitFor();
      // Removing the scroll-button row restores the prior 466.47px viewport budget at this size.
      await page.waitForFunction(()=>Math.abs(document.querySelector(".planning-goals-panel").getBoundingClientRect().height-466.47)<1);
      const original=await ready(false);
      console.log("Prioridades, sin sugerencias 600×1050:",original);
      assert(await coach.evaluate(el=>{
          const tabs=el.querySelector(".planning-coach-tabs");
          const reserved=tabs.getBoundingClientRect().height+parseFloat(getComputedStyle(tabs).marginBottom);
          return el.getBoundingClientRect().height-reserved<160;
        }));
      assert(Math.abs(original-466.47)<1,"tall sparse Avance uses the recovered viewport budget");
      const samples=await priority.evaluate(el=>new Promise(resolve=>{
        const heights=[];
        function frame(){ heights.push(el.getBoundingClientRect().height); if(heights.length<10) requestAnimationFrame(frame); else resolve(heights); }
        frame();
      }));
      assert(samples.every(value=>Math.abs(value-original)<1),"paired height cannot oscillate");
      await page.setViewportSize({width:600,height:844});
      await page.waitForFunction(()=>Math.abs(document.querySelector(".planning-goals-panel").getBoundingClientRect().height-450)<1);
      assert(Math.abs(await ready(false)-450)<1);
    } else {
      const typicalHeight=width===320 ? 600 : 500;
      const firstTwoFit = (region,selector) => region.evaluate((el,sel)=>{
        const rails=el.getBoundingClientRect(), rows=el.querySelectorAll(sel);
        return rows.length>=2 && rows[1].getBoundingClientRect().bottom<=rails.bottom+1;
      },selector);
      if(width<900) {
        await page.goto(route+"&single");
        await coach.locator(".planning-recommendation").nth(1).waitFor();
        assert(Math.abs(await ready()-typicalHeight)<1);
        const goalList=priority.locator(".planning-goal-grid");
        assert(await firstTwoFit(goalList,".planning-goal"));
        assert(await firstTwoFit(scroller,".planning-recommendation"));
        await priority.getByRole("tab",{name:"Cargos"}).click();
        assert.equal(await goalList.locator(".planning-goal").count(),1);
        assert((await priority.boundingBox()).height < typicalHeight);
        assert(await firstTwoFit(scroller,".planning-recommendation"));
        assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
      }
      await page.goto(route+"&pairOverflow");
      await coach.locator(".planning-recommendation").nth(4).waitFor();
      const height=await ready();
      const fonts=await page.locator(".planning-layout").evaluate(el=>{
        const size=node=>{const style=getComputedStyle(node);return [style.fontSize,style.fontWeight];};
        return [size(el.querySelector(".planning-goals-panel .panel-title")),
          size(el.querySelector(".planning-recommendations-panel .panel-title")),
          size(el.previousElementSibling.querySelector(".panel-title"))];
      });
      assert.deepEqual(fonts[0],fonts[1]);
      assert.equal(fonts[0][0],"16px");
      assert.deepEqual(fonts[2],width<=360?["15px",fonts[0][1]]:fonts[0]);
      const priorityTitle=priority.getByRole("heading",{name:/Avance por prioridad/});
      const editPriority=priority.locator(".planning-goal-manage");
      const [titleRect,linkRect]=await Promise.all([priorityTitle.boundingBox(),editPriority.boundingBox()]);
      assert(Math.abs(titleRect.y+titleRect.height/2-linkRect.y-linkRect.height/2)<=1);
      assert(titleRect.x+titleRect.width<=linkRect.x+1 && linkRect.width>=44 && linkRect.height>=44);
      assert.equal(await editPriority.getAttribute("data-fixture-destination"),"/objetivos#priorities-title");
      assert(await priorityTitle.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      console.log("Emparejado, recomendaciones con scroll:",width,height,"tipografía",fonts.map(value=>value.join("/")).join(", "));
      if(width===1440) assert(Math.abs(height-475.14)<2);
      else assert(Math.abs(height-typicalHeight)<1);
      assert(await scroller.evaluate(el=>el.scrollHeight>el.clientHeight && el.scrollWidth<=el.clientWidth+1));
      await scroller.scrollIntoViewIfNeeded();
      const heading=coach.getByRole("heading",{name:"Recomendaciones del Coach",exact:true});
      const y=(await heading.boundingBox()).y;
      const pageTop=await page.evaluate(()=>scrollY);
      await scroller.press("End");
      await page.waitForFunction(()=>{
        const rail=document.querySelector(".planning-recommendations-scroll");
        return rail.scrollHeight-rail.clientHeight-rail.scrollTop<2;
      });
      assert(Math.abs((await heading.boundingBox()).y-y)<1);
      assert.equal(await page.evaluate(()=>scrollY),pageTop);
      await coach.getByRole("button",{name:"Actualizar referido",exact:true}).last().click();
      const editor=page.getByRole("dialog",{name:"Actualizar referido"});
      await editor.waitFor();
      await editor.getByRole("button",{name:"Cancelar",exact:true}).click();
      assert.equal(await page.evaluate(()=>window.goalTest.referralWrites),0);
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
      if(width<900){
        await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
        assert(await page.evaluate(()=>scrollY>0));
        assert(await priority.locator(".planning-goals > .meta").evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight));
      }
      await page.goto(route+"&empty&single");
      await coach.getByText("Por ahora no hay un próximo paso que podamos sugerirte.").waitFor();
      if(width<900){
        assert(await firstTwoFit(priority.locator(".planning-goal-grid"),".planning-goal"));
        assert(await coach.evaluate(el=>{
          const tabs=el.querySelector(".planning-coach-tabs");
          const reserved=tabs.getBoundingClientRect().height+parseFloat(getComputedStyle(tabs).marginBottom);
          return el.getBoundingClientRect().height-reserved<160;
        }));
      }
      await priority.getByRole("tab",{name:"Cargos"}).click();
      assert.equal(await priority.locator(".planning-goal").count(),1);
      assert(await ready()<=height+1);
      assert(await scroller.evaluate(el=>el.scrollHeight<=el.clientHeight+1));
    }
    assert.deepEqual(errors,[]);
    console.log("PASS paired panels",width,height,"two visible when available, footer visible and scroll independent");
  } finally { await context.close(); }
}


async function verifyTodayAlignment(browser,url) {
  const context=await browser.newContext({viewport:{width:390,height:844},timezoneId:"America/Santiago",serviceWorkers:"block"});
  const errors=[];
  await context.route("**/*", route=>{
    const target=new URL(route.request().url());
    if(target.origin===url && route.request().method()==="GET" && (assets.has(target.pathname) || pages.has(target.pathname))) return route.continue();
    errors.push(target.origin+target.pathname); return route.abort();
  });
  const page=await context.newPage();
  page.on("pageerror",error=>errors.push(error.message));
  const week=page.locator(".planning-week-panel");
  const today=week.getByRole("button",{name:"Hoy",exact:true});
  const rail=week.getByRole("region",{name:"Días de la agenda"});
  const weekend=week.getByRole("switch",{name:"Fin de semana"});
  const draft=week.getByRole("button",{name:/^Citar caf./});
  const draftDate=async()=>draft.getAttribute("data-planning-date");
  const chosen=()=>week.locator(".planning-week-date[aria-pressed=true] time").getAttribute("datetime");
  try {
    for (const date of ["2026-10-26","2026-10-27","2026-11-01"]) {
      await page.clock.setFixedTime(new Date(date+"T16:00:00Z"));
      await page.goto(url+"/planificar?planificarSmoke&agendaToday="+date);
      await today.waitFor();
      assert.equal(await weekend.isChecked(),false);
      if (date==="2026-11-01") assert.equal(await week.locator("button.planning-week-date").count(),0);
      const tomorrow=week.getByRole("button",{name:"Semana siguiente"});
      await tomorrow.click();
      await rail.evaluate(el=>{el.scrollLeft=el.scrollWidth});
      await today.scrollIntoViewIfNeeded();
      const pageY=await page.evaluate(()=>scrollY);
      await today.click();
      assert.equal(await page.evaluate(()=>scrollY),pageY);
      assert.equal(await chosen(),date);
      const day=date.replaceAll("-","");
      assert.equal(await draftDate(),date);
      assert.equal(await weekend.isChecked(),date==="2026-11-01");
      const metrics=await rail.evaluate(el=>{
        const left=el.getBoundingClientRect().left, current=el.querySelector("[data-today]").getBoundingClientRect();
        return { actual:el.scrollLeft, dayLeft:current.left-left, max:el.scrollWidth-el.clientWidth };
      });
      if (date==="2026-11-01") assert(Math.abs(metrics.actual-metrics.max)<=1,"last day clamps to rail end");
      else assert(Math.abs(metrics.dayLeft)<=1,"today is flush with the rail start");
      if (date==="2026-10-26") assert(metrics.actual<=1,"Monday starts at the first column");
      if (date==="2026-10-27") {
        assert(metrics.actual > 100 && metrics.actual < metrics.max);
        assert.equal(await week.locator('[data-today] button[aria-pressed="true"]').count(),1);
        const wednesday=week.getByRole("button",{name:/^Elegir miércoles/});
        const neutral=await wednesday.evaluate(el=>getComputedStyle(el).borderBottomColor);
        await wednesday.click();
        assert.equal(await chosen(),"2026-10-28");
        assert.equal(await draftDate(),"2026-10-28");
        assert.notEqual(await wednesday.evaluate(el=>getComputedStyle(el).borderBottomColor),neutral);
        await weekend.click();
        await today.click();
        assert.equal(await weekend.isChecked(),true,"weekdays do not reset the preference");
        assert.equal(await chosen(),date);
      }
    }
    assert.deepEqual(errors,[]);
    console.log("PASS Hoy al borde izquierdo: lunes/martes, domingo, draft, selección y scrollY inmóvil");
  } finally { await context.close(); }
}

async function verifyPlanningBoot(browser, url) {
  const ctx=await browser.newContext({viewport:{width:390,height:844},timezoneId:"America/Santiago",serviceWorkers:"block"});
  const page=await ctx.newPage(), errors=[];
  await ctx.route("**/*",r=>{
    const q=r.request(), t=new URL(q.url());
    if(t.origin===url&&q.method()==="GET"&&(pages.has(t.pathname)||assets.has(t.pathname))) return r.continue();
    errors.push("Unexpected network request: "+t.origin+t.pathname); return r.abort();
  });
  await ctx.addInitScript(()=>{
    const retired=".industry-review-panel-button,.objective-metrics-table,.planning-goals-panel";
    const observed=[];
    window.planificarRetiredFrames=observed;
    new MutationObserver(records=>{
      if(location.pathname!=="/planificar") return;
      const root=document.querySelector(".planning-agenda-container");
      if(!root) return;
      if(root.querySelector(retired)) observed.push("retired UI was mounted");
      for(const record of records) for(const node of record.addedNodes)
        if(node instanceof Element&&(node.matches(retired)||node.querySelector(retired))) observed.push("retired UI node was introduced");
    }).observe(document,{subtree:true,childList:true});
  });
  page.on("pageerror",error=>errors.push(error.message));
  page.setDefaultTimeout(7000);
  await page.clock.setFixedTime(new Date("2026-10-30T16:00:00Z"));
  const agenda=page.locator(".planning-week-panel"), follow=page.locator(".planning-commitments-panel"),
    candidates=page.locator(".planning-recommendations-panel");
  const route=url+"/planificar?planificarSmoke&futureCoach";
  const checkShell=async()=>{
    await agenda.getByRole("heading",{name:"Mi semana",exact:true}).waitFor();
    await follow.getByRole("heading",{name:"Seguimientos",exact:true}).waitFor();
    await candidates.getByRole("heading",{name:"Candidatos para cafés",exact:true}).waitFor();
    assert.deepEqual(await page.evaluate(()=>window.planificarRetiredFrames),[]);
  };
  const pending=()=>page.waitForFunction(()=>window.goalTest?.bootRead.waits.length>0);
  const release=(reject=false)=>page.evaluate(reject=>{
    const read=window.goalTest.bootRead;
    read.hold=false;read.reject=reject;read.waits.splice(0).forEach(resolve=>resolve());
  },reject);
  const noInventedCount=async()=>{
    await candidates.getByText(/no podemos confirmar cu.ntos caf.s/).waitFor();
    assert.equal(await page.locator(".planning-followup-row,[data-invite-id]").count(),0);
    assert.equal(await candidates.getByText("Tu semana está completa",{exact:true}).count(),0);
  };
  try {
    await page.goto(route+"&slowBoot");
    for(let attempt=0;attempt<2;attempt++){
      if(attempt) await page.reload();
      await pending(); await checkShell();
      await follow.getByRole("status",{name:"Sugerencias"}).waitFor();
      await noInventedCount();
      await release(); await follow.locator(".planning-followup-row").first().waitFor();
      await checkShell();
    }
    await page.goto(route+"&slowBoot");
    await pending(); await release(true); await noInventedCount();
    await follow.getByText("No pudimos cargar las sugerencias.",{exact:true}).waitFor();
    await page.evaluate(()=>window.goalTest.bootRead.reject=false);
    await follow.getByRole("button",{name:"Reintentar",exact:true}).click();
    await follow.locator(".planning-followup-row").first().waitFor();
    await candidates.getByText(/Te falta/).waitFor(); await checkShell();

    await page.goto(route+"&appointmentReadFailure");
    await agenda.getByText("No pudimos actualizar tus citas.",{exact:true}).waitFor();
    await page.getByRole("button",{name:"Reintentar detalle",exact:true}).waitFor();
    await follow.getByText("No pudimos cargar las sugerencias.",{exact:true}).waitFor();
    await noInventedCount(); await checkShell();

    await page.goto(route+"&planningFailure");
    await follow.getByText("No pudimos cargar las sugerencias.",{exact:true}).waitFor();
    await agenda.locator(".planning-week-event-trigger").first().waitFor();
    assert.equal(await page.getByRole("button",{name:"Reintentar detalle",exact:true}).count(),0);
    assert.equal(await agenda.getByText("No pudimos actualizar tus citas.",{exact:true}).count(),0);
    await checkShell();

    await page.goto(route+"&legacy");
    await follow.locator(".planning-followup-row").first().waitFor(); await checkShell();
    assert.equal(await candidates.getByText(/Contacto previo ·/).count(),0);
    assert.deepEqual(errors,[]);
    console.log("PASS Planificar: carga fría, recarga, retry, fallos independientes y snapshot anterior sin cifras inventadas.");
  } finally { await ctx.close(); }
}

async function verifyRuntimeBands(browser,url) {
  const active=process.argv.includes("--dev-backend");
  for (const width of [390,1440]) {
    const context=await browser.newContext({viewport:{width,height:900},timezoneId:"America/Santiago",serviceWorkers:"block"});
    const external=[];
    await context.route("**/*", r=>{const request=r.request(), t=new URL(request.url());
      if(t.origin===url&&request.method()==="GET"&&(pages.has(t.pathname)||assets.has(t.pathname)))return r.continue();
      external.push(t.href);return r.abort();});
    const page=await context.newPage();
    try {
      await page.clock.setFixedTime(new Date("2026-10-30T16:00:00Z"));
      await page.goto(url+"/priorities-fixture?planificarSmoke&readonly");
      const panel=page.locator(".planning-goals-panel");
      for (const [name,label,ink] of [["Servicios financieros","Al día","rgb(21, 128, 61)"],["Energía","Enfriando","rgb(0, 101, 128)"],["Alimentos","Frío","rgb(29, 78, 216)"]]) {
        const card=panel.getByRole("article",{name,exact:true});await card.waitFor();
        const icon=card.locator(".planning-temperature svg");
        const badge=card.locator(".planning-goal-badge");
        assert.equal(await icon.count(),1);
        assert.equal(await badge.count(),Number(active));
        if(active){assert.equal(await badge.innerText(),label);assert.equal(await badge.evaluate(el=>getComputedStyle(el).color),ink);
          assert.equal(await icon.evaluate(el=>getComputedStyle(el).stroke),ink);}
        else assert.equal(await icon.evaluate(el=>getComputedStyle(el).stroke),await card.locator(".planning-freshness").evaluate(el=>getComputedStyle(el).color));
      }
      const withoutDates=panel.getByRole("article",{name:"Construcción",exact:true});
      assert.equal(await withoutDates.locator(".planning-median").innerText(),"No hay fechas para calcular la última interacción");
      assert.equal(await withoutDates.locator(".planning-temperature, .planning-goal-badge").count(),0);
      assert.equal(await panel.locator(".planning-goal-number").count(),0);
      assert.deepEqual(external,[]);
      console.log("PASS Avance aislado: bandas",active?"DEV 60/120 activas":"sin entorno DEV, no se activan",width);
    } finally { await context.close(); }
  }
}

async function verifyFutureCoach(browser,url,width) {
  const context=await browser.newContext({viewport:{width,height:900},timezoneId:"America/Santiago",serviceWorkers:"block"});
  await context.route("**/*",route=>{
    const request=route.request(), t=new URL(request.url());
    return t.origin===url&&request.method()==="GET"&&(assets.has(t.pathname)||pages.has(t.pathname))?route.continue():route.abort();
  });
  const page=await context.newPage();
  const route=url+"/planificar?planificarSmoke&futureCoach&weeklyCount=0";
  try {
    await page.clock.setFixedTime(new Date("2026-10-30T16:00:00Z"));
    await page.goto(route);
    const panel=page.locator(".planning-recommendations-panel");
    await panel.locator(".planning-recommendation").first().waitFor();
    const week=page.locator(".planning-week-panel");
    await week.getByRole("region",{name:/D.as de la agenda/}).waitFor();
    assert.equal(await page.locator(".planning-goals-panel").count(),0);
    assert.equal(await panel.getByRole("tablist").count(),0);
    assert.equal(await panel.getByRole("region",{name:"Hoy",exact:true}).count(),0);
    assert.equal(await panel.getByRole("heading",{name:/^Candidatos para caf.s$/}).count(),1);
    const layout=await page.locator(".planning-layout--agenda").evaluate(el=>{
      const cal=el.querySelector(".planning-week-panel"), coach=el.querySelector(".planning-recommendations-panel"),
        left=cal.getBoundingClientRect(), right=coach.getBoundingClientRect(),
        grid=cal.querySelector(".planning-week-days").getBoundingClientRect();
      return {left:{x:left.x,y:left.y,width:left.width,height:left.height,bottom:left.bottom},
        right:{x:right.x,y:right.y,width:right.width,height:right.height},dayHeight:grid.height};
    });
    if(width>=1000){
      assert(Math.abs(layout.left.y-layout.right.y)<=1);
      assert(layout.left.height<layout.right.height && layout.left.height<330);
      assert(layout.left.x+layout.left.width<=layout.right.x && layout.right.width>=360);
      assert(layout.dayHeight>=220 && layout.dayHeight<=270);
    } else {
      assert(Math.abs(layout.left.x-layout.right.x)<=1 && layout.left.bottom<=layout.right.y);
      assert(layout.left.height<400);
    }
    assert(await week.getByRole("button",{name:"Semana siguiente"}).isVisible());
    assert(await week.getByRole("button",{name:/^Citar caf./}).isVisible());
    assert.equal(await week.getByText(/caf.s proyectados/i).count(),0);
    const zeroGap=panel.getByText("Te faltan 4 para tu meta de 4 cafés esta semana.",{exact:true});
    await zeroGap.waitFor();
    const weekend=week.getByRole("switch",{name:"Fin de semana"});
    await weekend.click();
    await zeroGap.waitFor();
    await weekend.click();
    const previous=week.getByRole("button",{name:"Semana anterior"}), next=week.getByRole("button",{name:"Semana siguiente"});
    await previous.click();
    await panel.getByText("Esta semana ya terminó.").waitFor();
    assert.equal(await panel.locator("[data-invite-id]").count(),0);
    await next.click();
    await zeroGap.waitFor();
    const event=week.locator(".planning-week-event-trigger").first();
    const eventStyle=await event.evaluate(el=>{
      const time=el.querySelector(".planning-week-event-hour").getBoundingClientRect();
      const name=el.querySelector("strong").getBoundingClientRect();
      const style=getComputedStyle(el);
      return {twoLines:time.bottom<=name.top,font:style.fontSize,height:el.getBoundingClientRect().height,fill:style.backgroundColor};
    });
    assert(eventStyle.twoLines && eventStyle.height>=44 && eventStyle.fill!=="rgba(0, 0, 0, 0)");
    assert.equal(eventStyle.font,"11.5px");
    assert.match(await event.getAttribute("aria-label"),/Orellana|Soto|Mardones/);
    assert.equal(await panel.locator(".planning-recommendation-name").first().evaluate(el=>getComputedStyle(el).fontSize),"13px");
    console.log("Planificar agenda + Próximos",width,layout);
    const surfaces=await page.evaluate(()=>{
      const computed=selector=>getComputedStyle(document.querySelector(selector));
      const values=selector=>{
        const el=document.querySelector(selector), css=getComputedStyle(el), before=getComputedStyle(el,"::before");
        return { radius:css.borderRadius, color:css.backgroundColor, image:css.backgroundImage, overlay:before.content };
      };
      return { canvas:computed("body").backgroundColor, header:computed(".shell-top-region").backgroundColor,
        panels:[".planning-week-panel",".planning-recommendations-panel"].map(values),
        card:computed(".planning-recommendation").borderRadius };
    });
    assert.equal(surfaces.canvas,"rgb(255, 253, 251)");
    assert.equal(surfaces.header,"rgb(250, 244, 236)");
    assert.deepEqual(surfaces.panels,Array(2).fill({radius:"8px",color:"rgb(255, 255, 255)",image:"none",overlay:"none"}));
    assert.equal(surfaces.card,"12px");
    console.log("Superficies Planificar: radios/bandas compartidas",width,surfaces);
    assert.equal(await panel.getByRole("progressbar").count(),0);
    assert.equal(await panel.getByRole("group",{name:/Filtrar por/}).count(),0);
    assert.equal(await panel.getByText(/sin una fecha futura identificable/).count(),0);
    assert.equal(await panel.getByRole("list",{name:"Citas futuras"}).count(),0);
    const invites=panel.getByRole("region",{name:"Para agendar"}).locator("li");
    await invites.nth(2).waitFor();
    assert.equal(await invites.count(),3);
    await panel.getByRole("button",{name:"Ver más",exact:true}).click();
    await invites.nth(3).waitFor();
    const nomes=()=>invites.locator("h4").allTextContents();
    assert.deepEqual(await nomes(),["Inés Palma Salazar","Rebeca Loyola Silva","Esteban Saavedra Muñoz","Marcelo Concha Reyes"]);
    assert.equal(await invites.count(),4);
    assert.equal(await invites.nth(1).locator("p").innerText(),"Último contacto registrado hace 91 días");
    assert.equal(await invites.nth(2).locator("p").innerText(),"Contacto previo · Salud");
    assert.equal(await invites.nth(3).locator("p").innerText(),"Primer contacto · Operaciones de terreno");
    assert.match(await invites.first().locator("p").innerText(),/^Te lo recomend. Mat.as Oyarz.n Lagos$/);
    const candidate=invites.first().getByRole("heading",{name:/^In.s Palma Salazar$/}).getByRole("link");
    const referrer=invites.first().getByRole("link",{name:/Referido por Mat.as Oyarz.n Lagos: ver ficha/});
    assert.equal(await candidate.getAttribute("href"),"/contactos?contactId=qa-invite-linked");
    assert.equal(await referrer.getAttribute("href"),"/contactos?contactId=qa-matias");
    assert.equal(await invites.nth(2).getByRole("link",{name:/Referido por Julia/}).getAttribute("href"),"/contactos?contactId=qa-julia");
    assert.equal(await invites.nth(1).locator(".planning-candidate-referrer").count(),0);
    if(width===1440) {
      await referrer.press("Enter");
      await page.waitForURL(url+"/contactos?contactId=qa-matias");
      await page.goBack();
      await candidate.click();
      await page.waitForURL(url+"/contactos?contactId=qa-invite-linked");
      await page.goBack();
      await invites.nth(2).waitFor();
    }
    assert.match(await invites.first().getByRole("link",{name:"Escribir",exact:true}).getAttribute("href"),/^mailto:qa-invite-linked%40planificar-qa.example/);
    const cite=invites.first().getByRole("button",{name:/Citar caf. con In.s Palma Salazar/});
    const citeMenu=page.getByRole("dialog",{name:/Dónde citar el café/});
    await cite.click();
    await citeMenu.waitFor();
    assert.equal(await page.getByRole("dialog",{name:"Registrar cita"}).count(),0);
    await citeMenu.getByRole("button",{name:"Registrar",exact:true}).click();
    const register=page.getByRole("dialog",{name:"Registrar cita"});
    await register.waitFor();
    assert.match(await register.getByLabel(/T.tulo/).inputValue(),/Caf. con In.s Palma Salazar/);
    assert.equal(await register.getByLabel("Fecha",{exact:true}).inputValue(),"");
    assert.equal(await register.getByLabel("Hora",{exact:true}).inputValue(),"");
    assert(await register.getByRole("button",{name:/Registrar interacci.n/}).isDisabled());
    await register.getByRole("button",{name:"Cancelar",exact:true}).click();
    assert.equal(await page.evaluate(()=>window.goalTest.interactionWrites),0);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    const cardMetrics=await invites.first().evaluate(el=>{
      const name=el.querySelector(".planning-recommendation-name").getBoundingClientRect(),
        action=el.querySelector(".planning-recommendation-action").getBoundingClientRect(),
        button=el.querySelector(".planning-recommendation-primary").getBoundingClientRect();
      return {card:el.getBoundingClientRect().height,listWidth:el.closest("ul").clientWidth,right:action.x>=name.right,touch:button.height,
        fits:action.right<=el.getBoundingClientRect().right+1};
    });
    assert.equal(cardMetrics.right,cardMetrics.listWidth>=(width>=1000?330:380));
    assert(cardMetrics.touch>=44&&cardMetrics.fits);
    console.log("Tarjeta compacta",width,cardMetrics);
    await page.locator(".planning-layout--agenda").screenshot({path:path.join(out,"planificar-agenda-"+width+".png")});
    await invites.first().getByRole("button",{name:/Omitir sugerencia/}).click();
    assert.equal(await invites.count(),3);
    await page.reload();

    await invites.nth(2).waitFor();
    assert.equal(await invites.count(),3);
    await page.goto(route+"&linkedFailure");

    await panel.getByText("No pudimos confirmar a quién invitar.",{exact:true}).waitFor();
    assert.equal(await invites.count(),0);
    if (width===1440) {
      await page.goto(route);

      await invites.nth(2).waitFor();
      await page.evaluate(()=>{window.goalTest.bootRead.reject=true;window.goalTest.refresh();});
      await panel.getByText("No pudimos confirmar los candidatos para cafés.",{exact:true}).waitFor();
        assert.equal(await invites.count(),0);
      await page.evaluate(()=>{window.goalTest.bootRead.reject=false;});
      await panel.getByRole("button",{name:"Reintentar",exact:true}).click();
      await invites.nth(2).waitFor();
      assert.equal(await panel.getByRole("alert").count(),0);
    }
    console.log("PASS Próximos Cafés, cuatro peldaños y error aislado",width);
  } finally { await context.close(); }
}
async function verifyInviteExposure(browser,url) {
  const context=await browser.newContext({viewport:{width:1440,height:900},timezoneId:"America/Santiago",serviceWorkers:"block"});
  await context.route("**/*",route=>{
    const request=route.request(), t=new URL(request.url());
    return t.origin===url&&request.method()==="GET"&&(assets.has(t.pathname)||pages.has(t.pathname))?route.continue():route.abort();
  });
  const page=await context.newPage();
  const route=url+"/planificar?planificarSmoke&futureCoach";
  const heading=page.getByRole("heading",{name:/^Candidatos para caf.s$/});
  const named=page.locator(".planning-recommendation").filter({has:page.getByRole("heading",{name:/In.s Palma Salazar/})});
  const read=(id)=>page.evaluate(id=>JSON.parse(localStorage[Object.keys(localStorage).find(key=>key.startsWith("coffeecito.planificar.invite-exposure.v1:"))]||"{}")[id]||[],id);
  async function open(day, hidden=false) {
    await page.setViewportSize(hidden ? {width:390,height:500} : {width:1440,height:900});
    await page.clock.setFixedTime(new Date(day+"T16:00:00Z"));
    await page.goto(route);
    await heading.waitFor();
    if (hidden) return;

    await named.waitFor();
    await named.scrollIntoViewIfNeeded();
  }
  const waitForCount=(id,count)=>page.waitForFunction(({id,count})=>{
    const key=Object.keys(localStorage).find(key=>key.startsWith("coffeecito.planificar.invite-exposure.v1:"));
    const days=JSON.parse(localStorage[key]||"{}")[id]||[];
    return days.length===count;
  },{id,count});
  try {
    await open("2026-10-30", true);
    await page.waitForTimeout(1100);
    assert(await page.evaluate(()=>Object.keys(localStorage).filter(k=>k.includes("invite-exposure")).every(k=>localStorage[k]==="{}")));
    await open("2026-10-30");
    const id=await named.getAttribute("data-invite-id");
    await waitForCount(id,1);
    for (let round=0;round<3;round++) {
      await open("2026-10-30");
      await page.waitForTimeout(1100);
      assert.deepEqual(await read(id),["2026-10-30"]);
    }
    await open("2026-10-31");
    await waitForCount(id,2);
    await open("2026-11-01");
    await waitForCount(id,3);
    assert(await named.isVisible());
    await page.clock.setFixedTime(new Date("2026-11-02T16:00:00Z"));
    await page.goto(route);

    await page.getByRole("region",{name:"Para agendar"}).getByRole("heading",{name:/Esteban Saavedra/}).waitFor();
    assert.equal(await named.count(),0);
    assert.deepEqual(await read(id),["2026-10-30","2026-10-31","2026-11-01"]);
    console.log("PASS Próximos: tres recargas un solo día; tres días reales y retiro el cuarto");
  } finally { await context.close(); }
}
async function verifyAgendaStartTimes(browser,url,width) {
  const context=await browser.newContext({viewport:{width,height:900},timezoneId:"America/Santiago",serviceWorkers:"block"});
  await context.route("**/*",route=>{
    const request=route.request(),t=new URL(request.url());
    return t.origin===url&&request.method()==="GET"&&(assets.has(t.pathname)||pages.has(t.pathname))?route.continue():route.abort();
  });
  try {
    const page=await context.newPage();
    await page.clock.setFixedTime(new Date("2026-10-30T16:00:00Z"));
    await page.goto(url+"/planificar?planificarSmoke&agendaTimes");
    const calendar=page.locator(".planning-week-panel");
    const event=label=>calendar.getByRole("button",{name:label});
    const ten=event(/Ver cita: 10:00/), noon=event(/Ver cita: 12:00.*Bruno/),
      other=event(/Ver cita: 12:00.*Julia/), same=event(/Ver cita: 12:00.*Fernanda/),
      close=event(/Ver cita: 12:04.*Mat.as/), afternoon=event(/Ver cita: 16:00/);
    await afternoon.waitFor();
    const y=async el=>(await el.boundingBox()).y;
    const metrics={ten:await y(ten),noon:await y(noon),other:await y(other),same:await y(same),close:await y(close),afternoon:await y(afternoon)};
    const firstNoon=Math.min(metrics.noon,metrics.same), secondNoon=Math.max(metrics.noon,metrics.same);
    assert(Math.abs(firstNoon-metrics.other)<=1);
    assert(Math.abs((firstNoon-metrics.ten)*2-(metrics.afternoon-firstNoon))<=2);
    assert(secondNoon-firstNoon>=44 && metrics.close-secondNoon>=44);
    assert(metrics.ten<firstNoon && firstNoon<metrics.afternoon);
    if(width<1000) assert((await calendar.boundingBox()).height<420);
    await noon.press("Enter");
    const popover=page.getByRole("dialog",{name:"Detalle de la cita"});
    await popover.waitFor();
    const compact=await popover.evaluate(el=>{
      const title=el.querySelector(":scope > a, :scope > strong"), details=el.querySelector(":scope > p");
      const box=el.getBoundingClientRect();
      const button=[...el.querySelectorAll(".planning-week-event-actions button")].map(node=>{
        const height=node.getBoundingClientRect().height, fill=getComputedStyle(node,"::before");
        return [height,height-parseFloat(fill.top)-parseFloat(fill.bottom)];
      });
      return {title:getComputedStyle(title).fontSize,body:details?getComputedStyle(details).fontSize:null,button,
        contained:box.left>=0 && box.right<=innerWidth+1};
    });
    assert(compact.contained && compact.title==="14px" && (compact.body===null || compact.body==="12px"));
    assert(compact.button.length && compact.button.every(([target,paint])=>target===44 && paint===32));
    await popover.press("Escape");
    await page.waitForFunction(label=>document.activeElement?.getAttribute("aria-label")===label, await noon.getAttribute("aria-label"));
    console.log("PASS agenda, eje de hora común y sin solapes",width,metrics);
    await page.locator(".planning-layout--agenda").screenshot({path:path.join(out,"agenda-horas-"+width+".png")});
  } finally {await context.close();}
}
async function verifyCiteAndWrite(browser,url) {
  for (const width of [390,1440]) {
    const ctx=await browser.newContext({viewport:{width,height:850},timezoneId:"America/Santiago",serviceWorkers:"block"});
    try {
      const page=await ctx.newPage();
      await page.clock.setFixedTime(new Date("2026-10-30T16:00:00Z"));
      const route=url+"/planificar?planificarSmoke&futureCoach&futureDual";
      const panel=page.locator(".planning-recommendations-panel");
      const menu=page.getByRole("dialog",{name:"Dónde citar el café"});
      const title=page.locator(".planning-week-panel");
      await page.goto(route);
      const write=panel.getByRole("button",{name:/Escribir.*In.s Palma Salazar/});
      await write.waitFor();
      const before=(await write.boundingBox()).height;
      await write.press("Enter");
      const channels=page.getByRole("dialog",{name:/Cómo escribir a In.s/});
      await channels.waitFor();
      assert.match(await channels.getByRole("link",{name:"Correo"}).getAttribute("href"),/^mailto:/);
      assert.match(await channels.getByRole("link",{name:"WhatsApp"}).getAttribute("href"),/^https:\/\/wa\.me\//);
      assert.deepEqual(await channels.locator("svg").evaluateAll(icons=>icons.map(icon=>{
        const box=icon.getBoundingClientRect(),style=getComputedStyle(icon);
        return [box.width,box.height,style.color,style.stroke];
      }).map(([w,h,color,stroke],i)=>[w,h, i===1 ? color : "correo",i===1 ? stroke : "correo"])),[
        [18,18,"correo","correo"],[18,18,"rgb(37, 211, 102)","none"]
      ]);
      assert.equal((await write.boundingBox()).height,before);
      const box=await channels.boundingBox();
      assert(box.x>=0&&box.width+box.x<=width);
      await page.screenshot({path:path.join(out,"escribir-popover-"+width+".png")});
      await page.keyboard.press("Escape");
      await channels.waitFor({state:"hidden"});
      await page.waitForFunction(()=>document.activeElement?.getAttribute("aria-label")?.startsWith("Escribir a "));
      await write.click();
      await title.getByRole("heading",{name:"Mi semana"}).click();
      await channels.waitFor({state:"hidden"});
      const header=title.getByRole("button",{name:/^Citar caf./});
      await header.click();
      await menu.getByRole("button",{name:"Registrar",exact:true}).click();
      const picker=page.getByRole("dialog",{name:"Citar café",exact:true});
      await picker.getByRole("textbox",{name:"Buscar contacto para la cita"}).fill("Inés");
      await picker.getByRole("button",{name:/In.s Palma Salazar/}).click();
      const register=page.getByRole("dialog",{name:"Registrar cita",exact:true});
      assert.match(await register.getByLabel(/T.tulo/).inputValue(),/In.s Palma Salazar/);
      assert.equal(await register.getByLabel("Fecha",{exact:true}).inputValue(),await header.getAttribute("data-planning-date"));
      assert.equal(await register.getByLabel("Hora",{exact:true}).inputValue(),"");
      await register.getByRole("button",{name:"Cancelar",exact:true}).click();
      for (const [feed,text] of [["googleShared","Elige tu calendario compartido"],["icalShared","Crea la cita en tu calendario compartido"],["sourceFailure","No pudimos verificar tu calendario"]]) {
        await page.goto(route+"&"+feed);
        for (const [scope,pattern] of [[panel,/Citar caf. con In.s Palma Salazar/],[title,/^Citar caf./]]) {
          const cite=scope.getByRole("button",{name:pattern});
          await cite.click();
          await menu.getByText(new RegExp(text)).waitFor();
          assert.equal(await menu.getByRole("button",{name:"Registrar"}).count(),0);
          const link=menu.getByRole("link",{name:"Citar",exact:true});
          assert.equal(await link.count(),feed==="googleShared"?1:0);
          if (feed==="googleShared") {
            const external=new URL(await link.getAttribute("href"));
            assert.equal(external.origin,"https://calendar.google.com");
            assert.equal(external.searchParams.get("action"),"TEMPLATE");
            assert.equal(external.searchParams.has("add"),false);
            if (scope===panel) assert.match(external.searchParams.get("text"),/In.s Palma Salazar/);
          }
          await page.keyboard.press("Escape");
          await menu.waitFor({state:"hidden"});
        }
      }
      assert.equal(await page.evaluate(()=>window.goalTest.interactionWrites),0);
    } finally { await ctx.close(); }
  }
  console.log("PASS Citar (Google, ICS, fallo) y Escribir popover (canales/keyboard/afuera) 390/1440");
}
async function verifyWeeklyCapacity(browser,url) {
  for(const width of [390,1440]) {
    const context=await browser.newContext({viewport:{width,height:900},timezoneId:"America/Santiago",serviceWorkers:"block"});
    try {
      const page=await context.newPage();
      await page.clock.setFixedTime(new Date("2026-10-30T16:00:00Z"));
      const route=url+"/planificar?planificarSmoke&futureCoach&weeklyCount=";
      const panel=page.locator(".planning-recommendations-panel"), week=page.locator(".planning-week-panel");
      const candidates=panel.locator("[data-invite-id]"), message=panel.locator(".planning-week-capacity");
      const expectedGap=(n)=>message.getByText("Te faltan "+n+" para tu meta de 4 cafés esta semana.",{exact:true});
      const waitCount=(count)=>page.waitForFunction(n=>document.querySelectorAll(".planning-recommendations-panel [data-invite-id]").length===n,count);
      for (const [count,copy] of [[0,"Te faltan 4 para tu meta de 4 cafés esta semana."],[1,"Te faltan 3 para tu meta de 4 cafés esta semana."],[2,"Te faltan 2 para tu meta de 4 cafés esta semana."],[3,"Te falta 1 para tu meta de 4 cafés esta semana."],[4,"Tu semana está completa"],[5,"Tu semana está completa"]]) {
        await page.goto(route+count);
        await message.getByText(copy,{exact:true}).waitFor();
        await waitCount(Math.min(3,Math.max(0,4-count)));
        assert.equal(await week.getByText(/caf.s proyectados/i).count(),0);
        if (count>=4) {
          if (width===1440 && count===4) await page.locator(".planning-layout--agenda").screenshot({path:path.join(out,"semana-completa.png")});
          const link=panel.getByRole("button",{name:"Ver siguiente semana",exact:true});
          assert.equal(await panel.getByRole("button",{name:/Ver más|Ver menos/}).count(),0);
          await panel.getByRole("button",{name:/^Omitidos/}).waitFor();
          const period=week.locator(".planning-week-range-text");
          const start=await period.innerText();
          if (count===4) await link.press("Enter"); else await link.click();
          await message.getByText("Te faltan 3 para tu meta de 4 cafés esta semana.",{exact:true}).waitFor();
          await waitCount(3);
          if (width===1440 && count===4) await page.locator(".planning-layout--agenda").screenshot({path:path.join(out,"semana-siguiente.png")});
          assert.notEqual(await period.innerText(),start);
          await page.waitForFunction(()=>document.activeElement?.classList.contains("planning-week-range-text"));
          await week.getByRole("button",{name:"Semana anterior",exact:true}).click();
          await week.getByRole("button",{name:"Semana siguiente",exact:true}).click();
          await expectedGap(3).waitFor(); // calendar arrow and link go to the same week
          await waitCount(3);
        }
        if (count===3) {
          await week.getByRole("switch",{name:"Fin de semana"}).click();
          assert.equal(await candidates.count(),1);
          await week.getByRole("button",{name:"Semana siguiente"}).click();
          await message.getByText("Te faltan 3 para tu meta de 4 cafés esta semana.",{exact:true}).waitFor();
          await waitCount(3);
          await week.getByRole("button",{name:"Hoy",exact:true}).click();
          await waitCount(1);
          await message.getByText("Te falta 1 para tu meta de 4 cafés esta semana.",{exact:true}).waitFor();
          await week.getByRole("button",{name:"Semana anterior"}).click();
          await message.getByText("Esta semana ya terminó.",{exact:true}).waitFor();
          await waitCount(0);
        }
        assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
      }
      await page.goto(route+"0&capacityUnavailable");
      await message.getByText(/no podemos confirmar/).waitFor();
      assert.equal(await candidates.count(),0);
      assert.equal(await expectedGap(4).count(),0);
    } finally {await context.close();}
  }
  console.log("PASS capacidad semanal 0/1/2/3/4/5, cambio de semana, semana pasada y error; 390/1440");
}
async function verifyOmittedAndPaging(browser,url) {
  for(const width of [320,390,1067,1440]) {
    const ctx=await browser.newContext({viewport:{width,height:900},reducedMotion:width===320?"reduce":"no-preference",
      timezoneId:"America/Santiago",serviceWorkers:"block"});
    try {
      const page=await ctx.newPage();
      const route=url+"/planificar?planificarSmoke&futureCoach&weeklyCount=0&pagedCandidates";
      const panel=page.locator(".planning-recommendations-panel");
      const cards=panel.locator("[data-invite-id]");
      const idList=()=>cards.evaluateAll(items=>items.map(el=>el.dataset.inviteId));
      const omitted=(n)=>panel.getByRole("button",{name:"Omitidos ("+n+")",exact:true});
      const dialog=page.getByRole("dialog",{name:"Candidatos omitidos"});
      const next=panel.getByRole("button",{name:"Ver más",exact:true});
      const start=panel.getByRole("button",{name:"Ver menos",exact:true});
      await page.clock.setFixedTime(new Date("2026-10-30T16:00:00Z"));
      await page.goto(route);
      await cards.nth(2).waitFor();
      const first=await idList();
      const footer=panel.locator(".planning-invite-more-actions");
      const measure=()=>footer.evaluate(el=>{
        const panel=el.closest(".planning-recommendations-panel"), rail=panel.querySelector(".planning-recommendations-scroll");
        const a=el.getBoundingClientRect(), b=rail.getBoundingClientRect(),p=panel.getBoundingClientRect();
        return {outside:!rail.contains(el), footerTop:a.top,footerBottom:a.bottom,scrollerBottom:b.bottom,panelBottom:p.bottom,
          actualScroll:rail.scrollHeight-rail.clientHeight,scrollTop:rail.scrollTop};
      });
      const initial=await measure();
      assert(initial.outside && initial.footerTop>=initial.scrollerBottom-1 && initial.footerBottom<=initial.panelBottom+1);
      assert.equal(initial.scrollTop,0);
      await omitted(0).click(); await dialog.getByText("No tienes candidatos omitidos.").waitFor();
      await page.keyboard.press("Escape"); await dialog.waitFor({state:"hidden"});
      assert.equal(await start.count(),0);
      const focused=(index)=>page.waitForFunction(i=>document.activeElement===document.querySelectorAll("[data-invite-id]")[i],index);
      const visible=(index)=>page.waitForFunction(i=>{
        const el=document.querySelectorAll("[data-invite-id]")[i],b=el?.getBoundingClientRect();
        const rail=el?.closest(".planning-recommendations-scroll"), scroll=rail?.getBoundingClientRect();
        return b && b.top<innerHeight-25 && b.bottom>100 && scroll && b.top<scroll.bottom;
      },index);
      await next.click(); await cards.nth(5).waitFor(); await focused(3); await visible(3);
      const second=await idList();
      const expanded=await measure();
      if(width>=1000) {
        assert(expanded.actualScroll>10);
        assert(Math.abs(expanded.footerTop-initial.footerTop)<=1,"footer does not scroll with cards");
      }
      assert.equal(second.length,6); assert.deepEqual(second.slice(0,3),first);
      await start.waitFor();
      await next.click(); await cards.nth(8).waitFor(); await focused(6); await visible(6);
      assert.equal(await cards.count(),9);
      await next.click(); await cards.nth(9).waitFor(); await focused(9); await visible(9);
      const third=await idList();
      assert.equal(third.length,10); assert.deepEqual(third.slice(0,6),second);
      assert.equal(new Set(third).size,10);
      assert.equal(await next.count(),0);
      await start.click();
      await cards.nth(3).waitFor({state:"hidden"}); await focused(0); await visible(0);
      assert.deepEqual(await idList(),first);
      assert.equal(await start.count(),0);
      assert.equal(await omitted(0).count(),1,"collapse is not dismissal");
      await next.click(); await cards.nth(5).waitFor(); await focused(3);
      assert.deepEqual(await idList(),second,"the same candidates can be expanded again");
      await page.getByRole("button",{name:"Semana siguiente"}).click();
      await cards.nth(2).waitFor();
      assert.deepEqual(await idList(),first.slice(0,3),"new week resets page and uses its smaller capacity");
      await page.getByRole("button",{name:"Hoy",exact:true}).click(); await cards.nth(2).waitFor();
      if(width===1440) {
        await page.goto(route.replace("weeklyCount=0","weeklyCount=1"));
        await cards.nth(2).waitFor();
        const gap=panel.getByText("Te faltan 3 para tu meta de 4 cafés esta semana.",{exact:true});
        await gap.waitFor();
        await next.click(); await cards.nth(5).waitFor(); await focused(3);
        await page.getByRole("button",{name:"Semana siguiente"}).click();
        await gap.waitFor();
        await cards.nth(3).waitFor({state:"hidden"});
        assert.equal(await cards.count(),3,"switch resets even with equal capacity");
        await next.click(); await cards.nth(5).waitFor(); await focused(3);
        await page.getByRole("button",{name:"Hoy",exact:true}).click();
        await cards.nth(3).waitFor({state:"hidden"});
        assert.equal(await cards.count(),3,"Hoy also resets equal capacity");
        await page.goto(route); await cards.nth(2).waitFor();
      }
      const firstCard=cards.first();
      const contact=await firstCard.locator("h4").innerText();
      await firstCard.getByRole("button",{name:/Omitir sugerencia/}).click();
      await omitted(1).waitFor();
      assert.equal(await cards.count(),3);
      assert(!(await idList()).includes(first[0]));
      await page.evaluate(id=>{
        const [,cycle,contactId]=id.split(":");
        const owner="planning-qa-owner",prefix="coffeecito.planificar.omit.v1:";
        const k=prefix+owner,past="cycle-anterior";
        const o=JSON.parse(localStorage.getItem(k)||"{}");
        o["invite:"+past+":"+contactId]=Number.MAX_SAFE_INTEGER;
        o["invite:"+past+":qa-unresolved"]=Number.MAX_SAFE_INTEGER;
        o["referral:keep"]=Number.MAX_SAFE_INTEGER;
        localStorage.setItem(k,JSON.stringify(o));
        localStorage.setItem(prefix+"other",JSON.stringify({[id]:Number.MAX_SAFE_INTEGER}));
        localStorage.setItem("coffeecito.planificar.invite-exposure.v1:"+owner+":"+cycle,
          JSON.stringify({[id]:["2026-10-24","2026-10-25","2026-10-26"]}));
        localStorage.setItem("coffeecito.planificar.invite-exposure.v1:"+owner+":"+past,
          JSON.stringify({["invite:"+past+":"+contactId]:["2026-10-24","2026-10-25","2026-10-26"]}));
      },first[0]);
      await page.reload();
      await omitted(2).click();
      await dialog.getByText("1 contacto no disponible.",{exact:false}).waitFor();
      assert(!await dialog.getByText("qa-unresolved",{exact:true}).count());
      await dialog.getByRole("button",{name:"Restituir a "+contact,exact:true}).click();
      await dialog.getByRole("status").getByText(/Candidato restituido/).waitFor();
      await dialog.getByRole("button",{name:"Cerrar",exact:true}).click();
      await omitted(1).waitFor();
      assert.deepEqual(await idList(),first);
      await page.reload(); await cards.nth(2).waitFor(); assert.deepEqual(await idList(),first);
      const isolated=await page.evaluate(id=>{
        const [,cycle,contactId]=id.split(":"); const owner="planning-qa-owner";
        const prefix="coffeecito.planificar.omit.v1:";
        const own=JSON.parse(localStorage.getItem(prefix+owner)||"{}");
        const exposure=(key,anchor)=>JSON.parse(localStorage.getItem("coffeecito.planificar.invite-exposure.v1:"+owner+":"+key)||"{}")[anchor]??[];
        const current=exposure(cycle,id);
        return !own[id]&&!own["invite:cycle-anterior:"+contactId]&&own["referral:keep"]>0
          &&own["invite:cycle-anterior:qa-unresolved"]>0&&JSON.parse(localStorage.getItem(prefix+"other"))[id]>0
          &&current.every(day=>day==="2026-10-30")&&exposure("cycle-anterior","invite:cycle-anterior:"+contactId).length===0;
      },first[0]);
      assert(isolated);
      await page.goto(route+"&fixtureOwner=other");
      await omitted(1).waitFor();
      await page.goto(route.replace("weeklyCount=0","weeklyCount=4"));
      await omitted(1).click();
      await dialog.getByText("1 contacto no disponible.",{exact:false}).waitFor();
      assert.equal(await cards.count(),0);
      assert.equal(await footer.count(),0,"no empty footer outside card list");
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    } finally {await ctx.close();}
  }
  console.log("PASS omitidos/restitución por cuenta y ciclo, recarga, capacidad y 3→6→9→10→3 candidatos únicos, foco y footer fuera del scroll; 320/390/1067/1440");
}
async function verifyFollowUpOmissions(browser,url) {
  for (const width of [320,1067]) {
    const context=await browser.newContext({viewport:{width,height:900},timezoneId:"America/Santiago",serviceWorkers:"block"});
    try {
      const page=await context.newPage();
      await page.clock.setFixedTime(new Date("2026-10-30T16:00:00Z"));
      const route=url+"/planificar?planificarSmoke&futureCoach&pairOverflow";
      await page.goto(route);
      const follow=page.locator(".planning-commitments-panel"), candidates=page.locator(".planning-recommendations-panel");
      const title=count=>follow.getByRole("button",{name:`Omitidos (${count})`,exact:true});
      const candidateOmitted=candidates.getByRole("button",{name:"Omitidos (0)",exact:true});
      const dialog=page.getByRole("dialog",{name:"Seguimientos omitidos",exact:true});
      await title(0).click();
      await dialog.getByText("No tienes seguimientos omitidos.",{exact:true}).waitFor();
      await page.keyboard.press("Escape");
      await page.waitForFunction(()=>document.activeElement?.closest(".planning-commitments-panel")?.querySelector(".planning-omitted-trigger")===document.activeElement);
      const coffee=follow.getByRole("region",{name:"Hoy",exact:true}).locator(".planning-followup-row").first();
      const name=await coffee.getByRole("heading").innerText();
      await coffee.getByRole("button",{name:/Omitir sugerencia/}).click();
      await title(1).waitFor(); await candidateOmitted.waitFor();
      assert.equal(await follow.getByText("Se omitió esta sugerencia en este navegador.",{exact:true}).count(),0);
      await page.reload(); await title(1).waitFor();
      if (width===1067) {
        const rail=follow.getByRole("region",{name:"Lista de seguimientos"});
        await rail.evaluate(el=>el.scrollTop=el.scrollHeight);
        assert(await title(1).evaluate(el=>!el.closest(".planning-followup-scroll")));
      }
      await title(1).click();
      await dialog.getByText("Los seguimientos omitidos se guardan en este navegador.",{exact:true}).waitFor();
      assert.match(await dialog.locator("li").first().innerText(),new RegExp(name));
      await dialog.getByRole("button",{name:new RegExp("Restituir seguimiento de "+name)}).click();
      await dialog.getByText("No tienes seguimientos omitidos.",{exact:true}).waitFor();
      await title(0).waitFor(); await candidateOmitted.waitFor();
      await page.keyboard.press("Escape");
      await follow.getByRole("heading",{name,exact:true}).waitFor();
      await coffee.getByRole("button",{name:/Omitir sugerencia/}).click();
      await title(1).waitFor();
      await page.goto(route+"&fixtureOwner=another");
      await title(0).click();
      await dialog.getByText("No tienes seguimientos omitidos.",{exact:true}).waitFor();
      assert.equal(await dialog.getByText(name,{exact:true}).count(),0);
      await page.goto(route); await title(1).waitFor();
    } finally { await context.close(); }
  }
  console.log("PASS Omitidos de Seguimientos: cuenta aislada, sin mezclar Candidatos, restituir y recargar");
}

async function verifyCommitmentsStack(browser,url) {
  for(const width of [320,390,607,910,1022,1067,1120,1440]) {
    const context=await browser.newContext({viewport:{width,height:900},timezoneId:"America/Santiago",serviceWorkers:"block"});
    try {
      const page=await context.newPage();
      await page.clock.setFixedTime(new Date("2026-10-30T16:00:00Z"));
      const route=url+"/planificar?planificarSmoke&futureCoach&pagedCandidates";
      const calendar=page.locator(".planning-week-panel"), commitments=page.locator(".planning-commitments-panel"), candidates=page.locator(".planning-recommendations-panel");
      const calendarRail=calendar.locator(".planning-week-scroll"), candidateFooter=candidates.locator(".planning-invite-more-actions");
      await page.goto(route);
      await commitments.getByRole("heading",{name:"Seguimientos",exact:true}).waitFor();
      const headerMetrics=await calendar.locator(".panel-header").evaluate(el=>{
        const title=el.querySelector(".panel-title").getBoundingClientRect(), nav=el.querySelector(".planning-week-range").getBoundingClientRect(),
          controls=el.querySelector(".planning-week-controls").getBoundingClientRect(), head=el.getBoundingClientRect();
        const center=r=>(r.top+r.bottom)/2;
        return {rows:Math.abs(center(nav)-center(controls))<1?1:2, height:head.height,
          fits:title.right<=nav.left+1 && controls.right<=head.right+1};
      });
      assert(headerMetrics.fits);
      if (width >= 1022 || width <= 607) assert.equal(headerMetrics.rows,width>=1022?1:2);
      console.log("Agenda cabecera",width,headerMetrics);
      await commitments.getByRole("button",{name:"Registrar",exact:true}).first().waitFor();
      await candidateFooter.waitFor();
      const sizes=await page.locator(".planning-layout--agenda").evaluate(el=>{
        const selector=[".planning-week-panel",".planning-recommendations-panel",".planning-commitments-panel"];
        const panels=selector.map(s=>el.querySelector(s));
        const rect=panel=>{const r=panel.getBoundingClientRect(),s=getComputedStyle(panel);return {
          x:r.x,y:r.y,h:r.height,w:r.width,bottom:r.bottom,radius:s.borderRadius,
          title:getComputedStyle(panel.querySelector(".panel-title")).fontSize
        };};
        return {panels:panels.map(rect),ordered:panels.slice(0,-1).every((p,i)=>p.compareDocumentPosition(panels[i+1])&Node.DOCUMENT_POSITION_FOLLOWING),
          overflow:document.documentElement.scrollWidth-innerWidth};
      });
      const [a,c,b]=sizes.panels;
      assert(sizes.ordered && sizes.overflow<=1);
      assert(a.h<370 && a.h>200,JSON.stringify(sizes));
      assert(Math.abs(a.w-b.w)<=1 && Math.abs(a.x-b.x)<=1 && b.y>a.bottom);
      assert(sizes.panels.every(p=>p.radius===a.radius));
      assert.equal(a.title,width<=360?"15px":"16px");
      assert.equal(b.title,"16px"); assert.equal(c.title,"16px");
      if(width<900) assert(c.y>=a.bottom && b.y>=c.bottom && Math.abs(a.w-c.w)<=1);
      else assert(Math.abs(a.y-c.y)<=1 && c.x>=a.x+a.w && a.h<c.h && Math.abs(b.bottom-c.bottom)<=1);
      const tail=calendar.locator('button:visible, a:visible, [tabindex="0"]:visible, input:visible').last();
      await tail.focus();
      await page.keyboard.press("Tab");
      assert(await candidates.evaluate(el=>el.contains(document.activeElement)));
      await candidateFooter.getByRole("button",{name:"Ver más",exact:true}).focus();
      await page.keyboard.press("Tab");
      assert(await commitments.evaluate(el=>el.contains(document.activeElement)));
      const commitmentCards=commitments.locator(".planning-recommendation");
      const first=commitmentCards.first();
      assert.deepEqual(await first.evaluate(el=>{
        const size=(selector)=>getComputedStyle(el.querySelector(selector)).fontSize;
        return [size(".planning-recommendation-name"),size(".planning-recommendation-body p"),
          getComputedStyle(el).borderRadius,getComputedStyle(el).padding,getComputedStyle(el).backgroundColor,
          el.querySelectorAll(".planning-recommendation-meta, .planning-recommendation-avatar").length];
      }),["13px","12px","0px","4px 0px","rgba(0, 0, 0, 0)",0]);
      const actions=await first.locator(".planning-recommendation-primary").evaluateAll(els=>els.map(el=>[getComputedStyle(el).fontSize,el.getBoundingClientRect().height]));
      assert(actions.length && actions.every(([font,height])=>font==="12px"&&height>=44));
      for (const region of [commitments, candidates]) {
        const primary=region.locator(".planning-recommendation-primary").first();
        assert.deepEqual(await primary.evaluate(el=>{
          const rect=el.getBoundingClientRect(), paint=getComputedStyle(el,"::before");
          return [rect.height,rect.height-parseFloat(paint.top)-parseFloat(paint.bottom),paint.pointerEvents];
        }),[44,27,"none"]);
      }
      assert(await commitmentCards.evaluateAll(rows=>rows.every(row=>{
        const rect=row.getBoundingClientRect();
        return [...row.querySelectorAll("h4,p,.planning-recommendation-action button,.planning-recommendation-action a")].every(el=>{
          const box=el.getBoundingClientRect();
          return box.right<=rect.right+1 && box.left>=rect.left-1 && el.scrollWidth<=el.clientWidth+1;
        });
      })));
      console.log("Seguimiento filas",width,await commitmentCards.evaluateAll(rows=>rows.map(r=>r.getBoundingClientRect().height)));
      if(width===320) {
        await page.goto(route+"&longFollowup");
        const long=commitments.locator(".planning-followup-row").filter({hasText:/Fernanda Ignacia.*Montenegro/});
        await long.waitFor();
        assert(await long.evaluate(el=>{
          const h=el.querySelector("h4"),p=el.querySelector(".planning-recommendation-body p");
          return [h,p].every(node=>node.scrollWidth<=node.clientWidth+1&&node.scrollHeight<=node.clientHeight+1&&
            getComputedStyle(node).textOverflow!=="ellipsis");
        }));
        assert.equal(await long.getByRole("button",{name:"Registrar",exact:true}).count(),1);
        await page.goto(route); await commitmentCards.first().waitFor();
      }
      const allCommitments=await commitmentCards.locator("h4").allTextContents();
      const allCandidates=await candidates.locator("[data-invite-id] h4").allTextContents();
      assert(!allCandidates.some(name=>allCommitments.includes(name)));
      await calendar.getByRole("button",{name:"Semana siguiente"}).click();
      assert.deepEqual(await commitmentCards.locator("h4").allTextContents(),allCommitments,"compromisos follows today, not browsing week");
      await calendar.getByRole("button",{name:"Hoy",exact:true}).click();
      const registrar=commitments.getByRole("button",{name:"Registrar",exact:true}).first();
      await registrar.press("Enter");
      const editor=page.getByRole("dialog",{name:/Registrar interacci.n/});
      await editor.waitFor(); await editor.getByRole("button",{name:"Cancelar",exact:true}).click();
      assert.equal(await page.evaluate(()=>window.goalTest.interactionWrites),0);
      assert.equal(await page.locator(".planning-recommendation[id]").evaluateAll(nodes=>new Set(nodes.map(n=>n.id)).size),await page.locator(".planning-recommendation[id]").count());
      assert(await candidateFooter.evaluate(el=>el.closest(".planning-recommendations-panel").contains(el)&&!el.closest(".planning-recommendations-scroll")));
      if([320,390,910,1067,1440].includes(width)) {
        await page.goto(route+"&agendaPairs");
        const paired=calendar.locator(".planning-week-event-trigger").filter({hasText:/05:30|23:50|23:15|23:32|23:33/});
        await paired.nth(5).waitFor();
        const measure=()=>calendarRail.evaluate(el=>{
          const a=el.getBoundingClientRect();
          const pairs=[...el.querySelectorAll(".planning-week-event-trigger")].filter(e=>/05:30|23:50|23:15|23:32|23:33/.test(e.textContent));
          return {delta:el.scrollHeight-el.clientHeight, height:a.height, top:el.scrollTop, days:[...el.querySelectorAll(".planning-week-day")].map(day=>({n:day.querySelectorAll(".planning-week-event-trigger").length, h:day.querySelector(".planning-week-date").getBoundingClientRect().height})), pairs:pairs.map(e=>[e.textContent,e.getBoundingClientRect().top-a.top,e.getBoundingClientRect().bottom-a.top]), fullyVisible:pairs.every(e=>{
            const b=e.getBoundingClientRect();return b.top>=a.top-1 && b.bottom<=a.bottom+1;
          })};
        });
        assert.deepEqual(await paired.count(),6);
        const sparse=await measure();
        assert(sparse.delta<=1 && sparse.fullyVisible,JSON.stringify(sparse));
        await page.goto(route+"&agendaPairs&busyAgenda&pairOverflow");
        await paired.nth(5).waitFor();
        const dense=await measure();
        assert(dense.delta>=150 && dense.fullyVisible);
        console.log("Agenda pares/busy",width,{sparse,dense});
        const followScroll=commitments.getByRole("region",{name:"Lista de seguimientos"});
        await followScroll.getByRole("button",{name:"Actualizar referido",exact:true}).first().waitFor();
        const follow=await followScroll.evaluate(el=>({view:el.clientHeight,full:el.scrollHeight}));
        if(width>=900) {
          assert.equal(follow.view,174);
          assert(follow.full>follow.view);
          await followScroll.focus();
          await page.keyboard.press("End");
          await page.waitForFunction(()=>document.querySelector(".planning-followup-scroll").scrollTop>0);
          assert(await commitments.getByRole("heading",{name:"Seguimientos"}).isVisible());
        } else assert.equal(follow.view,follow.full);

        const last=calendar.getByRole("button",{name:/13:08.*Fernanda/});
        await last.waitFor();
        assert((await calendarRail.evaluate(el=>el.scrollHeight-el.clientHeight))>=150);
        await last.click(); const detail=page.getByRole("dialog",{name:"Detalle de la cita"});
        await detail.waitFor(); await detail.press("Escape");
        assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
      }
      console.log("PASS Planificar agenda/Candidatos/Seguimiento",width,"agenda",a.h,"ancho común",a.w);
    } finally {await context.close();}
  }
}

async function verifyAccountOmissions(browser, url) {
  const rows = new Map();
  const calls = [];
  let tick = 0, failRead = false, failWrite = false;
  let holdNextRead = null;
  const contexts = await Promise.all([1440,390].map(width=>browser.newContext({
    viewport:{width,height:900},timezoneId:"America/Santiago",serviceWorkers:"block"
  })));
  try {
    const pages = await Promise.all(contexts.map(async context => {
      // No fetch/network path: this bridge exists only in the isolated fixture.
      await context.exposeBinding("omissionFixtureRequest", async (_source, request) => {
        const scope = request.scope.owner + "/" + request.scope.cycle;
        calls.push(request);
        if (request.operation === "read") {
          if (failRead) throw Error("mock denied");
          const snapshot = [...(rows.get(scope)?.values() ?? [])];
          if (holdNextRead) {
            const hold = holdNextRead;
            holdNextRead = null;
            hold.started();
            await hold.release;
          }
          return snapshot;
        }
        if (failWrite) throw Error("mock denied");
        const records = rows.get(scope) ?? new Map();
        const current = records.get(request.episode);
        if ((current?.updatedAt ?? null) !== (request.previous?.updatedAt ?? null)) throw Error("mock CAS");
        const row = { key:scope+"/"+request.episode, episode:request.episode, state:request.state,
          updatedAt:new Date(Date.UTC(2026,9,30,16,0,tick++)).toISOString() };
        records.set(row.episode,row);
        rows.set(scope,records);
        return row;
      });
      await context.route("**/*", route => new URL(route.request().url()).origin === url ? route.continue() : route.abort());
      const page = await context.newPage();
      await page.clock.setFixedTime(new Date("2026-10-30T16:00:00Z"));
      return page;
    }));
    const [a,b] = pages;
    const route=url+"/planificar?planificarSmoke&futureCoach&pagedCandidates&pairOverflow&fakeAccountOmissions";
    const follow = (page) => page.locator(".planning-commitments-panel");
    const candidates = (page) => page.locator(".planning-recommendations-panel");
    const title = (panel,count) => panel.getByRole("button",{name:"Omitidos ("+count+")",exact:true});
    const firstInvite = (page)=>candidates(page).locator("[data-invite-id]").first();
    const firstFollow = (page)=>follow(page).getByRole("region",{name:"Hoy",exact:true}).locator(".planning-followup-row").first();
    const writes = ()=>calls.filter(item=>item.operation==="write");
    const omit = (card)=>card.getByRole("button",{name:/Omitir sugerencia/}).click();
    const focus = (page)=>page.evaluate(()=>window.dispatchEvent(new Event("focus")));
    await Promise.all([a.goto(route),b.goto(route)]);
    await Promise.all(pages.flatMap(p=>[title(candidates(p),0).waitFor(),title(follow(p),0).waitFor()]));
    assert.equal(writes().length,0,"Load wrote a legacy decision");
    const candidateId = await firstInvite(a).getAttribute("data-invite-id");
    const coffeeName = await firstFollow(a).getByRole("heading").innerText();
    await omit(firstInvite(a));
    await title(candidates(a),1).waitFor();
    await omit(firstFollow(a));
    await title(follow(a),1).waitFor();
    assert.equal(await candidates(a).getByText(/Se omiti[oó]/).count(),0);
    assert.equal(await follow(a).getByText(/Se omiti[oó]/).count(),0);

    // The second context still has the stale snapshot. It cannot override A's decision.
    await omit(candidates(b).locator("[data-invite-id='"+candidateId+"']"));
    await candidates(b).getByText("No pudimos guardar el cambio.",{exact:true}).waitFor();
    await title(candidates(b),1).waitFor();
    await title(follow(b),1).waitFor();
    const restore = async (panel, page, dialogTitle) => {
      await title(panel,1).click();
      const dialog = page.getByRole("dialog",{name:dialogTitle,exact:true});
      await dialog.getByRole("button",{name:/Restituir/}).click();
      await title(panel,0).waitFor();
      await page.keyboard.press("Escape");
    };
    await restore(candidates(b),b,"Candidatos omitidos");
    await restore(follow(b),b,"Seguimientos omitidos");
    const writesBeforeFocus=writes().length;
    await focus(a);
    await title(candidates(a),0).waitFor();
    await title(follow(a),0).waitFor();
    await follow(a).getByRole("heading",{name:coffeeName,exact:true}).waitFor();
    assert.equal(writes().length,writesBeforeFocus,"Focusing wrote an omission");
    assert([...rows.values()].flatMap(map=>[...map.values()]).every(row=>row.state==="restored"));

    // Start a stale read, accept a newer write, then return the old response.
    let started, release;
    const readStarted = new Promise(resolve=>{started=resolve;});
    holdNextRead = {started,release:new Promise(resolve=>{release=resolve;})};
    await focus(a); await readStarted;
    await omit(firstFollow(a));
    await title(follow(a),1).waitFor();
    release();
    await title(follow(a),1).waitFor();
    await a.reload();
    await title(follow(a),1).waitFor();
    await b.goto(route+"&fixtureOwner=separate-fictitious-owner");
    await title(follow(b),0).waitFor();
    await title(candidates(b),0).waitFor();

    failWrite=true;
    await omit(firstInvite(b));
    await candidates(b).getByText("No pudimos guardar el cambio.",{exact:true}).waitFor();
    await title(candidates(b),0).waitFor();
    failWrite=false;
    failRead=true;
    await b.reload();
    await candidates(b).getByRole("alert").filter({hasText:"No pudimos actualizar los omitidos."}).waitFor();
    assert.equal(await title(candidates(b),0).count(),0);
    assert.equal(await title(follow(b),0).count(),0);
    assert(await b.getByRole("heading",{name:"Mi semana"}).isVisible());
    failRead=false;
    await candidates(b).getByRole("button",{name:"Reintentar",exact:true}).click();
    await title(candidates(b),0).waitFor();
    await title(follow(b),0).waitFor();
    console.log("PASS omisiones de cuenta ficticia: seguimiento y candidato, dos contextos Edge, foco/reload, CAS, alcance, rollback y error sin cero");
  } finally { await Promise.all(contexts.map(ctx=>ctx.close())); }
}

async function verifyStreakArtwork(browser,url) {
  const cases = [
    ["0","En arranque","arranque","0,0"],["0.9","En arranque","arranque","0,9"],
    ["1","Nivel 1","nivel-1","1,0"],["1.99","Nivel 1","nivel-1","1,99"],
    ["2","Nivel 2","nivel-2","2,0"],["2.99","Nivel 2","nivel-2","2,99"],
    ["3","Nivel 3","nivel-3","3,0"],["4.99","Nivel 3","nivel-3","4,99"],
    ["5","Nivel nuclear","nuclear","5,0"],["initial","Sin cafés","arranque",null],
    ["unknown","Error de lectura",null,null],["NaN","Error de lectura",null,null]
  ];
  for (const width of [320,390,1440]) {
    const page=await browser.newPage({viewport:{width,height:900},hasTouch:width<768});
    try {
      for (const [scenario,label,asset,average] of cases) {
        await page.goto(url+"/?streak="+scenario);
        const trigger=page.getByRole("button",{name:"Consultar promedio semanal de cafés"});
        await trigger.getByText(label,{exact:true}).waitFor();
        const img=trigger.locator("img");
        if(asset) {
          assert.equal(await img.getAttribute("src"),"/gamification/racha-"+asset+".webp");
          assert.equal(await img.getAttribute("alt"),"");
          const size=await img.evaluate(async el=>{await el.decode();return [el.naturalWidth,el.naturalHeight,el.clientWidth,el.clientHeight];});
          const cssSize=width<=360?72:width<=1000?76:80;
          assert.deepEqual(size,[160,160,cssSize,cssSize]);
          const fits=await img.evaluate(el=>{
            const trigger=el.closest("button"), section=el.closest("section");
            const art=el.getBoundingClientRect(), label=trigger.querySelector(".gam-level-label").getBoundingClientRect();
            const box=trigger.getBoundingClientRect(), text=trigger.nextElementSibling.getBoundingClientRect(), card=section.getBoundingClientRect();
            return art.left>=box.left && art.right<=box.right && art.bottom<=label.top && box.right<=text.left && box.top>=card.top && box.bottom<=card.bottom && document.documentElement.scrollWidth<=innerWidth;
          });
          assert(fits,"Artwork, label and title must fit without overlap at "+width);
        } else {
          assert.equal(await img.count(),0);
          assert.equal(await trigger.locator("svg.gam-level").evaluate(el=>el.getBoundingClientRect().width),width<=360?54:64);
        }
        assert.equal(await page.locator(".gam-streak-value").innerText(), scenario==="initial"?"0":average===null?"—":"7");
        if ((width===390 && ["0.9","1","2","3","5"].includes(scenario)) || (width===1440 && scenario==="3")) {
          for (const heading of ["Tu networking en cifras","Metas de la semana","Información y novedades","Indicadores de avance"]) {
            await page.getByRole("heading",{name:heading,exact:true}).waitFor();
          }
          const file=path.join(out,"inicio-racha-"+asset+(width===390?"-mobile.png":"-desktop.png"));
          await page.screenshot({path:file,animations:"disabled",fullPage:width===390});
          console.log("FULL HOME",file);
        }
        if(width<768)await trigger.tap();else if(scenario==="5")await trigger.press("Tab").then(()=>page.keyboard.press("Shift+Tab"));else await trigger.hover();
        const help=page.getByRole("dialog",{name:"Promedio de cafés"});
        if(average!==null)await help.getByText(average+" cafés por semana · últimos 28 días",{exact:false}).waitFor();
        else await help.getByText("No pudimos actualizar tus cafés. Reintenta la lectura.",{exact:false}).waitFor();
        if(scenario==="initial")await page.getByText("Concreta tu primer café para empezar tu racha").waitFor();
        await page.keyboard.press("Escape");
        await help.waitFor({state:"hidden"});
      }
      console.log("PASS Racha:",width,"12 cases; WebP 160, 72/76/80 visual, hover/touch, Escape, average and unchanged streak.");
    } finally {await page.close();}
  }
}

async function main() {
  await bundle();
  for (const file of assets.values()) fs.accessSync(file);
  await new Promise((resolve, reject) => server.once("error", reject).listen(Number(option("--serve") || 0), "127.0.0.1", resolve));
  const url = "http://127.0.0.1:" + server.address().port;
  if (serve) return console.log(url + "/planificar");
  console.log(out);
  const { chromium } = require(path.join(os.homedir(), ".cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright"));
  const browser = await chromium.launch({ channel: fullPlanning || planningBoot || testRuntimeBands || futureCoach || invitePagingOnly || capacityOnly || followupOnly ? "msedge" : "chrome", headless: true });
  try {
    if (testStreakArtwork) { await verifyStreakArtwork(browser,url); return; }
    if (accountOmissionsOnly) { await verifyAccountOmissions(browser,url); return; }
    if (followupOnly) { await verifyCommitmentsStack(browser,url); await verifyCoachUrgency(browser,url); await verifyFollowUpOmissions(browser,url); return; }
    if (capacityOnly) { await verifyWeeklyCapacity(browser,url); return; }
    if (invitePagingOnly) { await verifyOmittedAndPaging(browser,url); return; }
    if (futureCoach) { for(const width of [320,390,1100,1440]) await verifyFutureCoach(browser,url,width); await verifyInviteExposure(browser,url); return; }
    if (testRuntimeBands) { await verifyRuntimeBands(browser,url); return; }
    if (planningBoot || fullPlanning) {
      await verifyPlanningBoot(browser,url);
      for(const width of (planningBoot ? [390] : [320,390,1100,1440])) await verifyFutureCoach(browser,url,width);
      if (fullPlanning) {
        await verifyCommitmentsStack(browser,url);
        await verifyCoachUrgency(browser,url);
        await verifyFollowUpOmissions(browser,url);
        await verifyCiteAndWrite(browser,url);
        await verifyWeeklyCapacity(browser,url);
        await verifyOmittedAndPaging(browser,url);
        await verifyCalendarEditOrigin(browser,url);
        for(const width of [320,390,880,910,946,1000,1440]) await verifyCalendarStripNavigation(browser,url,width);
        await verifyTodayAlignment(browser,url);
        for(const width of [390,1440]) await verifyAgendaStartTimes(browser,url,width);
        await verifyInviteExposure(browser,url);
      }
    } else { for (const width of [1600, 1280, 988, 761, 760, 759, 752, 600, 390, 375, 320]) await verify(browser, url, width); }
  } finally {
    await browser.close();
    server.close();
  }
}
main().catch(error => { server.close(); console.error(error); process.exitCode = 1; });

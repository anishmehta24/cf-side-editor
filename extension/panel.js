(async () => {
  const problem = parseProblem(location.pathname);
  const statement = document.querySelector(".problem-statement");
  if (!problem || !statement || document.querySelector("#cfse-host")) return;

  // ---------- saved settings and code ----------
  const store = chrome.storage.local;
  const id = `${problem.contest}${problem.index}`;
  const testsKey = `tests:${id}`;
  const saved = await store.get(["settings", "templates", "dark", testsKey]);
  const settings = { lang: "cpp", open: true, width: 48, tests: 38, font: 14, ...saved.settings };
  let dark = saved.dark ?? true;
  const templates = saved.templates || {};
  const customTests = saved[testsKey] || [];
  const saveSettings = () => store.set({ settings });
  const codeKey = (lang) => `code:${id}:${lang}`;
  const templateFor = (lang) => templates[lang] ?? LANGS[lang].template;

  // ---------- reading the problem ----------
  function preText(pre) {
    const lines = pre.querySelectorAll(".test-example-line");
    if (lines.length) return [...lines].map((l) => l.textContent).join("\n");
    const copy = pre.cloneNode(true);
    copy.querySelectorAll("br").forEach((br) => br.replaceWith("\n"));
    return copy.textContent;
  }
  const clean = (text) => text.replace(/\r/g, "").replace(/\u00a0/g, " ").trim() + "\n";
  const pres = (kind) => [...statement.querySelectorAll(`.sample-test .${kind} pre`)].map((p) => clean(preText(p)));
  const outputs = pres("output");
  const samples = pres("input").map((input, i) => ({ input, expected: outputs[i] || "" }));
  const words = statement.textContent;
  const number = (selector) => parseFloat(statement.querySelector(selector)?.textContent.match(/[\d.]+(?=\s*\S+$)/)?.[0]);
  const limitMs = (number(".time-limit") || 2) * 1000;
  const memoryMb = number(".memory-limit") || 256;
  const anyCase = /in any case|(upper|lower)\s*case or (upper|lower)\s*case/i.test(words);
  const notes = [];
  if (/\bInteraction\b/.test(words) && /flush/i.test(words))
    notes.push("This is an interactive problem, so running the samples here won't tell you much.");
  else if (/any of them|any (valid|correct|suitable)|multiple (answers|solutions|possible)|several (answers|solutions)/i.test(words))
    notes.push("This problem can have more than one right answer, so \"Different\" may still be correct.");

  // ---------- panel ----------
  const host = document.createElement("div");
  host.id = "cfse-host";
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = `
    ${["vendor/codemirror.css", "vendor/material-darker.css", "panel.css"]
      .map((f) => `<link rel="stylesheet" href="${chrome.runtime.getURL(f)}">`).join("")}
    <button class="open" title="Open the editor">Code</button>
    <div class="panel">
      <div class="grip" title="Drag to resize"></div>
      <div class="bar">
        <span class="name"></span>
        <select class="lang" aria-label="Language"></select>
        <span class="saved" role="status"></span>
        <span class="clock"></span>
        <button class="run main push" title="Ctrl+Enter">Run samples</button>
        <button class="submit" title="Submits your code to Codeforces">Submit</button>
        <button class="hide plain" title="Hide the editor" aria-label="Hide the editor">✕</button>
      </div>
      <div class="editor"></div>
      <div class="split" title="Drag to resize"></div>
      <div class="tests">
        <div class="status" role="status"></div>
        <pre class="compiler" hidden></pre>
        <div class="notes"></div>
        <div class="list"></div>
        <div class="bar" style="background:none;border:0;padding:8px 0;flex-wrap:wrap">
          <button class="add">Add test</button>
          <button class="keep plain" title="New problems will start with the code you have now">Save as template</button>
          <button class="reset plain" title="Ctrl+Z brings your code back">Reset code</button>
          <button class="smaller plain push" aria-label="Smaller text">A−</button>
          <button class="bigger plain" aria-label="Bigger text">A+</button>
          <button class="theme plain">Dark</button>
        </div>
      </div>
    </div>`;
  const $ = (selector) => root.querySelector(selector);
  const panel = $(".panel");
  // hidden until the stylesheets are in, so the page never flashes unstyled buttons
  host.style.visibility = "hidden";
  const sheets = [...root.querySelectorAll("link")].map((l) => new Promise((r) => { l.onload = l.onerror = r; }));
  document.documentElement.append(host);
  await Promise.all(sheets);
  host.style.visibility = "";
  // keep typing away from Codeforces' own shortcuts
  for (const type of ["keydown", "keypress", "keyup"]) host.addEventListener(type, (e) => e.stopPropagation());
  host.addEventListener("keydown", (e) => {
    if (e.ctrlKey && e.key === "Enter") { e.preventDefault(); run(); }
  });

  $(".name").textContent = id;
  for (const [key, lang] of Object.entries(LANGS)) $(".lang").add(new Option(lang.label, key));
  $(".lang").value = settings.lang;
  for (const note of notes) {
    const div = document.createElement("div");
    div.className = "note";
    div.textContent = note;
    $(".notes").append(div);
  }

  const editor = CodeMirror($(".editor"), {
    lineNumbers: true, indentUnit: 4, tabSize: 4, matchBrackets: true, autoCloseBrackets: true,
    styleActiveLine: true,
    extraKeys: {
      "Ctrl-/": "toggleComment",
      "Tab": (cm) => cm.somethingSelected() ? cm.indentSelection("add") : cm.execCommand("insertSoftTab"),
      "Shift-Tab": "indentLess",
    },
  });

  function layout() {
    const html = document.documentElement;
    html.classList.toggle("cfse-open", settings.open);
    html.style.setProperty("--cfse-width", `${settings.width}vw`);
    panel.hidden = !settings.open;
    $(".open").hidden = settings.open;
    panel.style.setProperty("--cfse-tests", `${settings.tests}%`);
    panel.style.setProperty("--cfse-font", `${settings.font}px`);
    panel.classList.toggle("dark", dark);
    $(".theme").textContent = dark ? "Light" : "Dark";
    editor.setOption("theme", dark ? "material-darker" : "default");
    editor.refresh();
  }

  // ---------- autosave ----------
  let dirty = false;
  let timer;
  let lang = settings.lang;
  async function save() {
    clearTimeout(timer);
    if (!dirty) return;
    dirty = false;
    try {
      await store.set({ [codeKey(lang)]: editor.getValue() });
      if (!dirty) $(".saved").textContent = "Saved";
    } catch {
      dirty = true;
      $(".saved").textContent = "Not saved: reload the page";
    }
  }
  async function load(next) {
    const key = codeKey(next);
    const code = (await store.get(key))[key] ?? templateFor(next);
    lang = next;
    editor.setOption("mode", LANGS[next].mode);
    editor.setValue(code);
    editor.clearHistory();
    dirty = false;
    clearTimeout(timer);
    $(".saved").textContent = "";
  }
  editor.on("change", () => {
    dirty = true;
    $(".saved").textContent = "";
    clearTimeout(timer);
    timer = setTimeout(save, 400);
  });
  addEventListener("pagehide", save);
  document.addEventListener("visibilitychange", () => document.hidden && save());

  // ---------- tests ----------
  const allTests = () => [...samples, ...customTests];
  const saveTests = () => store.set({ [testsKey]: customTests });
  let results = [];
  let passedCode = null; // the exact code that last passed every test

  function matches(expected, actual) {
    const split = (s) => (anyCase ? s.toLowerCase() : s).split(/\s+/).filter(Boolean);
    const a = split(expected), b = split(actual);
    return a.length === b.length && a.every((token, i) => {
      if (token === b[i]) return true;
      if (!/^-?\d+\.\d+(e[-+]?\d+)?$/i.test(token) || !/^-?\d+(\.\d+)?(e[-+]?\d+)?$/i.test(b[i])) return false;
      const x = +token, y = +b[i];
      return Math.abs(x - y) <= 1e-6 * Math.max(1, Math.abs(x));
    });
  }
  function verdict(test, r) {
    if (r.status === "timeout" || r.status === "slow") return ["Too slow", "bad"];
    if (r.status === "crash") return [`Crashed: ${r.reason}`, "bad"];
    if (r.status === "output") return ["Printed too much output", "bad"];
    if (!test.expected.trim()) return ["Ran", ""];
    return matches(test.expected, r.output) ? ["Passed", "good"] : ["Different", "bad"];
  }
  function block(label, text, wrongLines) {
    const box = document.createElement("div");
    const title = document.createElement("div");
    title.className = "label";
    title.textContent = label;
    const pre = document.createElement("pre");
    text.replace(/\n$/, "").split("\n").forEach((line, i) => {
      const row = document.createElement("div");
      row.textContent = line || " ";
      if (wrongLines?.(line, i)) row.className = "wrong";
      pre.append(row);
    });
    box.append(title, pre);
    return box;
  }
  function field(label, test, key) {
    const box = document.createElement("label");
    const title = document.createElement("div");
    title.className = "label";
    title.textContent = label;
    const area = document.createElement("textarea");
    area.value = test[key];
    area.addEventListener("input", () => { test[key] = area.value; saveTests(); });
    box.append(title, area);
    return box;
  }
  function draw() {
    const list = $(".list");
    list.replaceChildren(...allTests().map((test, i) => {
      const custom = i >= samples.length;
      const r = results[i];
      const [text, tone] = r ? verdict(test, r) : ["", ""];
      const box = document.createElement("details");
      box.open = custom || (r ? tone !== "good" : false);
      const head = document.createElement("summary");
      const name = document.createElement("b");
      name.textContent = custom ? `Your test ${i - samples.length + 1} ` : `Sample ${i + 1} `;
      const state = document.createElement("span");
      state.className = tone;
      state.textContent = text;
      const ms = document.createElement("span");
      ms.className = "ms";
      ms.textContent = r ? ` ${r.ms} ms` : "";
      head.append(name, state, ms);
      const cols = document.createElement("div");
      cols.className = "cols";
      if (custom) cols.append(field("Input", test, "input"), field("Expected output (optional)", test, "expected"));
      else cols.append(block("Input", test.input), block("Expected", test.expected));
      if (r) {
        const want = test.expected.trim().split("\n");
        const compare = text === "Different" ? (line, n) => !matches(want[n] ?? "", line) : null;
        cols.append(block(r.cut ? "Your output (start only)" : "Your output", r.output, compare));
      }
      box.append(head, cols);
      if (r?.stderr) box.append(block("Error output", r.stderr));
      if (custom) {
        const remove = document.createElement("button");
        remove.className = "plain";
        remove.textContent = "Remove test";
        remove.onclick = () => { customTests.splice(i - samples.length, 1); results = []; saveTests(); draw(); };
        box.append(remove);
      }
      return box;
    }));
  }

  // ---------- running ----------
  let port = null;
  function status(text, tone = "") {
    $(".status").textContent = text;
    $(".status").className = `status ${tone}`;
  }
  function finish() {
    port?.disconnect();
    port = null;
    $(".run").textContent = "Run samples";
  }
  function run() {
    if (port) return;
    save();
    const tests = allTests().map((t) => ({ ...t }));
    const ran = lang + editor.getValue();
    passedCode = null;
    results = [];
    draw();
    $(".compiler").hidden = true;
    if (!tests.length) return status("No samples found on this page. Add your own test below.");
    try {
      port = chrome.runtime.connect({ name: "run" });
    } catch {
      return status("The extension was updated. Reload this page.", "bad");
    }
    $(".run").textContent = "Stop";
    status(lang === "python" ? "Starting…" : "Compiling…");
    port.onMessage.addListener((m) => {
      if (m.type === "compiled") {
        $(".compiler").textContent = m.text;
        $(".compiler").hidden = !m.text.trim();
        status(m.ok ? "Running…" : "Doesn't compile", m.ok ? "" : "bad");
        if (!m.ok) $(".tests").scrollTop = 0;
      } else if (m.type === "result") {
        results[m.index] = m;
        draw();
      } else if (m.type === "error") {
        status(m.text, "bad");
        finish();
      } else if (m.type === "done") {
        if (results.length) {
          const checked = tests.map((t, i) => verdict(t, results[i])).filter(([, tone]) => tone);
          const passed = checked.filter(([, tone]) => tone === "good").length;
          if (!checked.length) status("Finished");
          else status(passed === checked.length ? `All ${passed} passed` : `${passed} of ${checked.length} passed`,
            passed === checked.length ? "good" : "bad");
          if (checked.length && passed === checked.length) passedCode = ran;
        }
        finish();
      }
    });
    port.onDisconnect.addListener(() => {
      if (!port) return;
      port = null;
      finish();
      status("The runner stopped. Try again.", "bad");
    });
    port.postMessage({ lang, code: editor.getValue(), tests: tests.map((t) => t.input), limitMs, memoryMb });
  }

  // ---------- buttons ----------
  $(".run").onclick = () => {
    if (!port) return run();
    finish();
    status("Stopped");
  };
  let askedFor = null;
  $(".submit").onclick = async () => {
    // a wrong submission costs penalty time, so code that hasn't passed needs a second click
    const current = lang + editor.getValue();
    if (current !== passedCode && current !== askedFor) {
      askedFor = current;
      return status("This code hasn't passed the tests. Press Submit again to send it anyway.", "bad");
    }
    askedFor = null;
    // opened first, while the click still counts, so Chrome doesn't block the new tab
    const tab = window.open("about:blank", "_blank");
    save();
    await store.set({ pendingSubmit: {
      path: problem.submit, contest: problem.contest, index: problem.index,
      lang, code: editor.getValue(), time: Date.now(),
    } });
    const url = location.origin + problem.submit;
    if (tab) tab.location = url; else location.href = url;
  };
  $(".lang").onchange = async (e) => {
    const next = e.target.value;
    await save();
    await load(next);
    settings.lang = next;
    saveSettings();
    editor.focus();
  };
  $(".hide").onclick = () => { settings.open = false; layout(); saveSettings(); };
  $(".open").onclick = () => { settings.open = true; layout(); saveSettings(); editor.focus(); };
  $(".theme").onclick = () => store.set({ dark: !dark });
  chrome.storage.onChanged.addListener((c) => { if (c.dark) { dark = c.dark.newValue; layout(); } });
  const resizeText = (by) => { settings.font = Math.min(24, Math.max(10, settings.font + by)); layout(); saveSettings(); };
  $(".smaller").onclick = () => resizeText(-1);
  $(".bigger").onclick = () => resizeText(1);
  $(".add").onclick = () => { customTests.push({ input: "", expected: "" }); results = []; saveTests(); draw(); $(".list").lastChild.querySelector("textarea").focus(); };
  $(".reset").onclick = () => { editor.setValue(templateFor(lang)); editor.focus(); };
  $(".keep").onclick = async () => {
    templates[lang] = editor.getValue();
    await store.set({ templates });
    status(`Saved. New ${LANGS[lang].label} problems will start with this code.`);
  };

  function draggable(handle, move) {
    handle.onpointerdown = (e) => {
      e.preventDefault();
      handle.setPointerCapture(e.pointerId);
      handle.classList.add("on");
      handle.onpointermove = (m) => { move(m); layout(); };
      handle.onpointerup = handle.onpointercancel = () => {
        handle.onpointermove = null;
        handle.classList.remove("on");
        saveSettings();
      };
    };
  }
  const clamp = (n, low, high) => Math.min(high, Math.max(low, n));
  draggable($(".grip"), (e) => { settings.width = clamp((1 - e.clientX / innerWidth) * 100, 25, 75); });
  draggable($(".split"), (e) => { settings.tests = clamp((1 - e.clientY / innerHeight) * 100, 10, 80); });

  // the contest countdown lives in the sidebar we hide, so repeat it in the panel
  const countdown = document.querySelector("#sidebar .countdown");
  if (countdown) setInterval(() => { $(".clock").textContent = countdown.textContent.trim(); }, 1000);

  await load(settings.lang);
  layout();
  draw();
})();

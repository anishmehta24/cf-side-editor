// Passes messages between the editor panel and the runner on this computer.
chrome.runtime.onConnect.addListener((panel) => {
  if (panel.name !== "run") return;
  const runner = chrome.runtime.connectNative("com.cf_side_editor.runner");
  let finished = false;
  const send = (message) => { try { panel.postMessage(message); } catch { /* tab was closed */ } };

  panel.onMessage.addListener((message) => runner.postMessage(message));
  panel.onDisconnect.addListener(() => { finished = true; runner.disconnect(); });
  runner.onMessage.addListener((message) => {
    if (message.type === "done" || message.type === "error") finished = true;
    send(message);
  });
  runner.onDisconnect.addListener(() => {
    const reason = chrome.runtime.lastError?.message || "";
    if (finished) return;
    const missing = /not found|forbidden/i.test(reason);
    send({ type: "error", text: missing
      ? "The runner is not set up yet. Double-click install.bat in the cf-side-editor folder, then try again."
      : `The runner stopped unexpectedly. ${reason}` });
  });
});

// Clicking the toolbar icon switches dark mode on any Codeforces page.
chrome.action.onClicked.addListener(async () => {
  const { dark } = await chrome.storage.local.get({ dark: true });
  await chrome.storage.local.set({ dark: !dark });
});

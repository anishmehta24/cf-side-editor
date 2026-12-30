// Fills in the Codeforces submit form and sends it. This only runs right after Submit is pressed in the
// editor, and once per press. If anything looks off, the form is left for the user to check and send.
(async () => {
  const { pendingSubmit: job } = await chrome.storage.local.get("pendingSubmit");
  if (!job || job.path !== location.pathname) return;
  await chrome.storage.local.remove("pendingSubmit");
  if (Date.now() - job.time > 120_000) return;

  const form = document.querySelector("form.submit-form");
  if (!form) return; // logged out, or the contest does not accept submissions
  const set = (name, value) => {
    const field = form.elements[name];
    if (!field) return false;
    field.value = value;
    field.dispatchEvent(new Event("change", { bubbles: true }));
    return field.value === value;
  };
  const picked = set("submittedProblemCode", job.contest + job.index) || set("submittedProblemIndex", job.index);
  const language = LANGS[job.lang].submit.find((id) =>
    [...form.elements.programTypeId.options].some((o) => o.value === id));
  if (language) set("programTypeId", language);
  document.dispatchEvent(new CustomEvent("cfse-fill", { detail: job.code }));

  const filled = picked && language && form.elements.programTypeId.value === language
    && form.elements.source?.value.replace(/\r/g, "") === job.code;
  const note = document.createElement("div");
  note.textContent = filled
    ? "Side Editor is submitting your code…"
    : "Side Editor could not fill in everything. Check the problem, language and code, then press Submit.";
  note.style.cssText = "margin:0 0 1em;padding:8px 12px;background:#e8f1fb;border-left:3px solid #3b5998;color:#222";
  form.prepend(note);
  const button = form.querySelector("#singlePageSubmitButton");
  button?.scrollIntoView({ block: "center" });
  if (!filled || !button) return;

  // If Codeforces shows a human check, it is the user's to complete; wait for it, then send.
  const check = () => form.elements["cf-turnstile-response"];
  await new Promise((r) => setTimeout(r, 500));
  if (check() && !check().value) {
    note.textContent = "Complete the Codeforces check below. Your code is sent after that.";
    for (let i = 0; i < 120 && !check()?.value; i++) await new Promise((r) => setTimeout(r, 500));
    if (!check()?.value) { note.textContent = "Not sent yet. Complete the check, then press Submit."; return; }
  }
  button.click();
})();

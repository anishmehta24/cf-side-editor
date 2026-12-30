// Runs inside the page itself, because only the page can reach its own code editor.
document.addEventListener("cfse-fill", (event) => {
  const code = event.detail;
  const area = document.querySelector("#sourceCodeTextarea");
  const editor = document.querySelector("#editor");
  if (window.ace && editor) window.ace.edit(editor).setValue(code, -1);
  if (area) {
    area.value = code;
    area.dispatchEvent(new Event("change", { bubbles: true }));
  }
});

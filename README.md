# Codeforces Side Editor

A code editor beside every Codeforces problem.

## Setup (once)

1. Double-click `install.bat`. It lets Chrome start the runner that compiles your code. It needs Python, plus g++ for C++ or a JDK for Java.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and choose the `extension` folder.

If you move this folder, do these steps again. `uninstall.bat` removes the runner.

## Use

- **Run samples** or `Ctrl+Enter`: runs your code on every sample and on tests you added.
- **Submit**: opens the submit page in a new tab, fills it in and sends it. If the code has not passed the tests, it asks for a second click first. If Codeforces shows a human check, you complete it.
- **Dark / Light**, or the toolbar icon: switches dark mode for the editor and all of Codeforces.
- **Save as template**: new problems start with your current code.
- `Ctrl+/` comments lines. Drag the panel's edges to resize it.

Code is saved per problem and per language, inside Chrome on this computer.
Your code runs on this computer with your normal permissions, so only run code you trust.

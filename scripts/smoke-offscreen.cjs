// Loaded into the app's main process by `npm run smoke -- --offscreen` (through NODE_OPTIONS),
// so the test can run while you keep working: every window opens past the right edge of the
// screens, without taking the keyboard focus and without a taskbar button. The windows are
// still "shown", so pages keep drawing and animating as usual.
const { app, BrowserWindow, screen } = require('electron')

function awayX() {
  return Math.max(...screen.getAllDisplays().map((d) => d.bounds.x + d.bounds.width)) + 200
}

function park(win) {
  if (win.isDestroyed()) return
  const [w, h] = win.getSize()
  win.setBounds({ x: awayX(), y: 0, width: w, height: h })
}

BrowserWindow.prototype.show = function () {
  park(this)
  this.showInactive()
}
BrowserWindow.prototype.focus = function () {}
BrowserWindow.prototype.center = function () {
  park(this)
}
BrowserWindow.prototype.setPosition = function () {
  park(this)
}

app.on('browser-window-created', (_e, win) => {
  win.setSkipTaskbar(true)
  park(win)
  win.on('move', () => {
    const [x] = win.getPosition()
    if (x < awayX() - 50) park(win)
  })
})

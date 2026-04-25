// Keyboard + mouse state. Main loop reads this once per tick.
// Mouse clicks are routed as events so we can distinguish
// attack (left) from context menu (right).

export const keys = { left: false, right: false, jump: false, e_pressed: false };
export const mouse = { x: 0, y: 0, leftDown: false };

let _onLeftClick = () => {};
let _onRightClick = () => {};
let _onKeyE = () => {};

let _onKeyM = () => {};
let _onKeyT = () => {};
let _onDevSkip = () => {};

export function bindInput(canvas, handlers) {
  _onLeftClick = handlers.onLeftClick || (() => {});
  _onRightClick = handlers.onRightClick || (() => {});
  _onKeyE = handlers.onKeyE || (() => {});
  _onKeyM = handlers.onKeyM || (() => {});
  _onKeyT = handlers.onKeyT || (() => {});
  _onDevSkip = handlers.onDevSkip || (() => {});

  // Keyboard
  window.addEventListener('keydown', (ev) => {
    if (ev.repeat) return;
    switch (ev.code) {
      case 'KeyA': case 'ArrowLeft':  keys.left = true; break;
      case 'KeyD': case 'ArrowRight': keys.right = true; break;
      case 'Space': case 'ArrowUp':   keys.jump = true; ev.preventDefault(); break;
      case 'KeyE':
        _onKeyE();
        break;
      case 'KeyM':
        _onKeyM();
        break;
      case 'KeyT':
        _onKeyT();
        break;
      case 'KeyN':
        if (ev.ctrlKey && ev.shiftKey) { ev.preventDefault(); _onDevSkip(); }
        break;
    }
  });
  window.addEventListener('keyup', (ev) => {
    switch (ev.code) {
      case 'KeyA': case 'ArrowLeft':  keys.left = false; break;
      case 'KeyD': case 'ArrowRight': keys.right = false; break;
      case 'Space': case 'ArrowUp':   keys.jump = false; break;
    }
  });

  // Mouse on canvas
  canvas.addEventListener('mousemove', (ev) => {
    const r = canvas.getBoundingClientRect();
    mouse.x = (ev.clientX - r.left) * (canvas.width  / r.width);
    mouse.y = (ev.clientY - r.top)  * (canvas.height / r.height);
  });
  canvas.addEventListener('mousedown', (ev) => {
    if (ev.button === 0) {
      mouse.leftDown = true;
      _onLeftClick(ev.clientX, ev.clientY);
    }
  });
  canvas.addEventListener('mouseup', (ev) => {
    if (ev.button === 0) mouse.leftDown = false;
  });
  canvas.addEventListener('contextmenu', (ev) => {
    ev.preventDefault();
    _onRightClick(ev.clientX, ev.clientY);
  });
}

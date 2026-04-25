// Shared right-click context menu. Used for both world items and
// inventory slots. The menu's first entry is a non-interactive label
// (item name), followed by interactive actions.

const menuEl = document.getElementById('ctx-menu');
let currentActions = null;

export function showContextMenu(x, y, label, actions) {
  menuEl.innerHTML = '';

  const labelEl = document.createElement('div');
  labelEl.className = 'ctx-label';
  labelEl.textContent = label;
  menuEl.appendChild(labelEl);

  for (const act of actions) {
    const item = document.createElement('div');
    item.className = 'ctx-item';
    item.textContent = act.label;
    item.addEventListener('click', (ev) => {
      ev.stopPropagation();
      hideContextMenu();
      try { act.onSelect(); } catch (e) { console.error(e); }
    });
    menuEl.appendChild(item);
  }

  menuEl.classList.remove('hidden');
  // Clamp to viewport
  const vw = window.innerWidth, vh = window.innerHeight;
  menuEl.style.left = x + 'px';
  menuEl.style.top = y + 'px';
  const rect = menuEl.getBoundingClientRect();
  if (rect.right > vw) menuEl.style.left = (vw - rect.width - 4) + 'px';
  if (rect.bottom > vh) menuEl.style.top = (vh - rect.height - 4) + 'px';

  currentActions = actions;
}

export function hideContextMenu() {
  menuEl.classList.add('hidden');
  currentActions = null;
}

export function isContextMenuOpen() {
  return !menuEl.classList.contains('hidden');
}

// Global dismiss: any outside left-click OR Escape closes the menu.
window.addEventListener('click', (ev) => {
  if (!isContextMenuOpen()) return;
  if (menuEl.contains(ev.target)) return;
  hideContextMenu();
});
window.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape' && isContextMenuOpen()) hideContextMenu();
});

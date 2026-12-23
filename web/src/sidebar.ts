import type { Wire } from './types.ts';
import { readSetting, writeSetting } from './settings.ts';
import { createSidebarList } from './sidebar-list.ts';
import { sidebarEdge } from './sidebar-resize.ts';

const CLOSED = 'rail-collapsed';

/**
 * The sidebar's visibility and contents (sidebar-resize.ts has its width). It stays as the user last left it; until they choose, `startsClosed`
 * decides. On narrow screens it covers the page, so there it always starts closed and toggling isn't remembered.
 */
export function createSidebar({
  shell,
  main,
  startsClosed,
  currentId,
  href,
}: {
  shell: HTMLElement;
  main: HTMLElement;
  startsClosed: boolean;
  currentId: string | undefined;
  href: Wire['href'];
}) {
  const list = createSidebarList({ currentId, href });
  shell.prepend(list.node, sidebarEdge(shell));
  const narrow = matchMedia('(max-width:1079px)');
  const remembered = readSetting('sidebar');
  const closed = remembered ? remembered === 'closed' : startsClosed;
  shell.classList.toggle(CLOSED, narrow.matches || closed);

  function toggle() {
    const hadFocus = list.node.contains(document.activeElement);
    const nowClosed = shell.classList.toggle(CLOSED);
    if (hadFocus) document.querySelector<HTMLElement>('#railToggleBtn')?.focus();
    if (!narrow.matches) writeSetting('sidebar', nowClosed ? 'closed' : 'open');
  }

  const coversPage = () => narrow.matches && !shell.classList.contains(CLOSED);

  // On narrow screens the open sidebar covers its own toggle, so a tap beside it (or Escape) closes it. Capturing
  // keeps that tap from also pressing whatever is under it.
  main.addEventListener(
    'click',
    (event) => {
      if (!coversPage()) return;
      event.preventDefault();
      event.stopPropagation();
      toggle();
    },
    true,
  );

  return { toggle, coversPage, showCanvases: list.show };
}

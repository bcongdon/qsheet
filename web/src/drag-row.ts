// Dragging a row of an ordered list up and down. The row follows the pointer while its neighbours swap around it.

// Focus from a click shows no ring. TypeScript doesn't know the option yet.
const QUIETLY: FocusOptions & { focusVisible: boolean } = { focusVisible: false };

/** `onMove` runs whenever the order changes on screen, and `onDrop` once at the end if it is different. */
export function makeDraggable(list: HTMLElement, { onMove, onDrop }: { onMove(): void; onDrop(): void }) {
  list.addEventListener('pointerdown', (event) => {
    const target = event.target as Element;
    const row = target.closest<HTMLElement>('.order-row');
    const onGrip = !!target.closest('.order-grip');
    // The row's own buttons and text fields work as usual.
    if (!row || event.button !== 0 || (!onGrip && target.closest('button, input, textarea'))) return;
    // A finger on the rest of the row scrolls the page.
    if (event.pointerType === 'touch' && !onGrip) return;
    // Safari doesn't focus a button that is clicked, and the arrow keys need it.
    event.preventDefault();
    row.querySelector<HTMLElement>('.order-grip')?.focus(QUIETLY);
    drag(row, event);
  });

  function drag(row: HTMLElement, start: PointerEvent) {
    const before = [...list.children];
    const grabbedAt = start.clientY - row.getBoundingClientRect().top;
    const stop = new AbortController();
    const { signal } = stop;
    let offset = 0;
    row.classList.add('is-dragging');
    // The list holds the capture, because it stays in place while the rows move.
    list.setPointerCapture(start.pointerId);
    list.addEventListener('pointermove', follow, { signal });
    list.addEventListener('pointerup', drop, { signal });
    list.addEventListener('lostpointercapture', () => finish(false), { signal });
    list.addEventListener('keydown', cancelOnEscape, { signal });

    function follow(event: PointerEvent) {
      swapPast(event.clientY - grabbedAt);
      const bounds = list.getBoundingClientRect();
      const top = Math.max(bounds.top, Math.min(event.clientY - grabbedAt, bounds.bottom - row.offsetHeight));
      // What the last transform left to go, now that swapping has moved the row's own place too.
      offset += top - row.getBoundingClientRect().top;
      row.style.transform = `translateY(${offset}px)`;
    }

    function drop(event: PointerEvent) {
      follow(event);
      finish(true);
    }

    /** Swaps with each neighbour whose middle the row's leading edge has passed. */
    function swapPast(top: number) {
      const middle = (node: Element) => {
        const box = node.getBoundingClientRect();
        return box.top + box.height / 2;
      };
      let neighbour: Element | null;
      while ((neighbour = row.previousElementSibling) && top < middle(neighbour)) {
        row.after(neighbour);
        onMove();
      }
      while ((neighbour = row.nextElementSibling) && top + row.offsetHeight > middle(neighbour)) {
        row.before(neighbour);
        onMove();
      }
    }

    function cancelOnEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      finish(false);
    }

    function finish(keep: boolean) {
      stop.abort();
      row.classList.remove('is-dragging');
      row.style.transform = '';
      const changed = before.some((node, index) => node !== list.children[index]);
      if (!changed) return;
      if (keep) onDrop();
      else {
        const focused = document.activeElement as HTMLElement | null;
        list.append(...before);
        focused?.focus();
        onMove();
      }
    }
  }
}

// The All / Needs input / Modified buttons above the rows.
import { el, button } from '../../web/src/dom.js';
import { isModified } from '../../core/answers.mjs';

/** Changed by the user: a different action, or any note. Also decides which rows show the "changed" dot. */
export const isRowModified = (rowAnswer) => isModified(rowAnswer.action) || !!rowAnswer.note.value;

// One definition per filter, shared by the filter counts and the visible rows.
const FILTERS = {
  All: () => true,
  'Needs input': (rowAnswer) => rowAnswer.action.untouched || !!rowAnswer.action.needs_review,
  Modified: isRowModified,
};

/** Returns the buttons, a test for whether a row is showing, and `sync`, which redraws the counts. */
export function createFilters(onChange) {
  let active = 'All';
  const buttons = Object.keys(FILTERS).map(drawFilter);

  function drawFilter(name) {
    const filterButton = button(
      '',
      () => {
        active = name;
        onChange();
      },
      'btn btn-quiet triage-filter',
    );
    filterButton.dataset.filter = name;
    filterButton.append(el('span', '', name), el('span', 'filter-count'));
    return filterButton;
  }

  // Filters say how many rows they hold; an empty one is disabled, and if it empties while active it says so.
  function sync(rowAnswers) {
    const count = (name) => rowAnswers.filter(FILTERS[name]).length;
    for (const filterButton of buttons) {
      const name = filterButton.dataset.filter;
      const isActive = name === active;
      filterButton.classList.toggle('active', isActive);
      filterButton.setAttribute('aria-pressed', String(isActive));
      filterButton.querySelector('.filter-count').textContent = name === 'All' ? '' : String(count(name));
      filterButton.disabled = !isActive && count(name) === 0;
    }
    return {
      isEmpty: active !== 'All' && count(active) === 0,
      emptyMessage: active === 'Modified' ? 'No rows changed yet.' : 'Every row has an answer.',
    };
  }

  return { buttons, shows: (rowAnswer) => FILTERS[active](rowAnswer), sync };
}

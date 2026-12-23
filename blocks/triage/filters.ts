// The All / Needs input / Modified buttons above the rows.
import { el, button } from '../../web/src/dom.ts';
import { isModified } from '../../core/answers.ts';
import type { TriageRowAnswer } from './schema.ts';

/** Changed by the user: a different action, or any note. Also decides which rows show the "changed" dot. */
export const isRowModified = (rowAnswer: TriageRowAnswer) =>
  isModified(rowAnswer.action) || !!rowAnswer.note.value;

// One definition per filter, shared by the filter counts and the visible rows.
const FILTERS = {
  All: () => true,
  'Needs input': (rowAnswer: TriageRowAnswer) =>
    rowAnswer.action.untouched || !!rowAnswer.action.needs_review,
  Modified: isRowModified,
};
type FilterName = keyof typeof FILTERS;
const FILTER_NAMES = ['All', 'Needs input', 'Modified'] as const satisfies FilterName[];

/** Returns the buttons, a test for whether a row is showing, and `sync`, which redraws the counts. */
export function createFilters(onChange: () => void) {
  let active: FilterName = 'All';
  const filters = FILTER_NAMES.map(drawFilter);
  const buttons = filters.map(({ node }) => node);

  function drawFilter(name: FilterName) {
    const filterButton = button(
      '',
      () => {
        active = name;
        onChange();
      },
      'btn btn-quiet triage-filter',
    );
    filterButton.dataset.filter = name;
    const countLabel = el('span', 'filter-count');
    filterButton.append(el('span', '', name), countLabel);
    return { name, node: filterButton, countLabel };
  }

  // Filters say how many rows they hold; an empty one is disabled, and if it empties while active it says so.
  function sync(rowAnswers: TriageRowAnswer[]) {
    const count = (name: FilterName) => rowAnswers.filter(FILTERS[name]).length;
    for (const { name, node: filterButton, countLabel } of filters) {
      const isActive = name === active;
      filterButton.classList.toggle('active', isActive);
      filterButton.setAttribute('aria-pressed', String(isActive));
      countLabel.textContent = name === 'All' ? '' : String(count(name));
      filterButton.disabled = !isActive && count(name) === 0;
    }
    return {
      isEmpty: active !== 'All' && count(active) === 0,
      emptyMessage: active === 'Modified' ? 'No rows changed yet.' : 'Every row has an answer.',
    };
  }

  return { buttons, shows: (rowAnswer: TriageRowAnswer) => FILTERS[active](rowAnswer), sync };
}

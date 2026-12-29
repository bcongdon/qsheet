// A short list to put in order of priority. web/src/ordered-list.ts does the moving.
import { el } from '../../web/src/dom.ts';
import { isModified, setAnswer } from '../../core/answers.ts';
import { answerFoot, blockSection, resetAnswer, reviewHint } from '../../web/src/answer-ui.ts';
import { orderedList, reorderHint, type OrderedRow } from '../../web/src/ordered-list.ts';
import type { ViewContext } from '../../web/src/types.ts';
import schema, { type RankAnswer, type RankBlock, type RankItem } from './schema.ts';

export function mount(block: RankBlock, answer: RankAnswer, ctx: ViewContext): HTMLElement {
  const listedOrder = block.default ?? block.items.map((item) => item.id);
  const suggestions = new Map(block.items.map((item) => [item.id, el('span', 'rank-suggestion')]));
  const list = orderedList({
    label: block.prompt,
    readonly: ctx.readonly,
    onReorder: record,
    onPosition: showSuggestion,
  });
  for (const item of block.items)
    list.add({ id: item.id, name: () => item.label, content: drawContent(item) });

  const status = el('span', 'rank-status');
  const foot =
    answerFoot(ctx, { keepLabel: 'Keep this order', keep: record, reset }) ?? el('div', 'answer-foot');
  foot.prepend(status);
  if (!ctx.readonly) foot.append(reorderHint('an item'));

  const section = blockSection(block, 'rank-block');
  section.append(el('h2', 'section-title', block.prompt));
  if (block.rationale) section.append(el('p', 'section-note', block.rationale));
  section.append(...list.nodes, foot);
  const syncReview = reviewHint(section, answer);
  list.show(answer.value ?? listedOrder);
  update();
  return section;

  function drawContent(item: RankItem) {
    const label = el('span', 'rank-label', item.label);
    if (item.description) label.append(el('small', 'rank-description', item.description));
    const suggestion = suggestions.get(item.id);
    return suggestion ? [label, suggestion] : [label];
  }

  function showSuggestion({ item }: OrderedRow, index: number) {
    const suggestion = suggestions.get(item.id);
    if (!suggestion || !block.default) return;
    const suggested = block.default.indexOf(item.id);
    suggestion.textContent = suggested === index ? '' : `Suggested ${suggested + 1}`;
  }

  /** Makes the order on screen the user's answer. */
  function record() {
    setAnswer(answer, list.order(), block.default);
    answer.needs_review = false;
    update();
    ctx.changed();
  }

  function reset() {
    resetAnswer(answer, schema.initialAnswer(block), !!ctx.review[block.id]);
    list.show(listedOrder);
    update();
    ctx.changed();
    list.announce(status.textContent);
  }

  function update() {
    section.classList.toggle('is-overridden', isModified(answer));
    section.classList.toggle('is-answered', !answer.untouched);
    status.textContent = describeAnswer(answer);
    syncReview();
    list.sync();
  }
}

function describeAnswer(answer: RankAnswer) {
  if (answer.source === 'ai_default') return answer.untouched ? 'Suggested order' : 'Suggested order, kept';
  return answer.untouched ? 'Not ranked yet' : 'Your order';
}

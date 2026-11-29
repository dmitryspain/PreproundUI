import { Component, computed, input, linkedSignal, output } from '@angular/core';
import { RichPipe, TPipe, TpPipe } from '../../core/i18n/pipes';
import { Field, Stack, Topic } from '../../core/models';

/**
 * Width of a table row on a wide table, a medium one and a phone (the SCSS picks the same); the gaps of the last row
 * are filled with empty places.
 */
const WIDE_COLUMNS = 8;
const MEDIUM_COLUMNS = 6;
const NARROW_COLUMNS = 3;

/** One stack as a cell of the table and as the panel's subject. */
interface Cell {
  stack: Stack;
  directionId: string;
  directionTitle: string;
  symbol: string;
  /** Questions of the stack's topics in the language on screen, on every level. */
  questions: number;
  topics: TopicLine[];
  /** Level titles, in scale order, that have questions in this stack. */
  levels: string[];
}

interface Place {
  narrow: boolean;
  medium: boolean;
  wide: boolean;
}

interface TopicLine {
  topic: Topic;
  questions: number;
}

interface Group {
  id: string;
  title: string;
  cells: Cell[];
  /** Empty places after the cells, each with the row widths whose last row it completes. */
  places: Place[];
}

/** The stack and its direction that "Take a test" hands over to the setup page. */
export interface StackPick {
  directionId: string;
  stackId: string;
}

/**
 * The start page's "periodic table": a cell per stack, grouped by direction, and a panel with the topics of the
 * selected one. Only a click (or Enter / Space) selects a cell, so passing over the table never changes the stack;
 * the panel's button hands the stack over to the setup page.
 */
@Component({
  imports: [TPipe, TpPipe, RichPipe],
  selector: 'app-stack-table',
  styleUrl: './stack-table.scss',
  templateUrl: './stack-table.html',
})
export class StackTable {
  readonly field = input.required<Field>();
  /** The stack selected at first; the first stack without one. */
  readonly stackId = input<string | null>(null);

  readonly takeTest = output<StackPick>();

  protected readonly groups = computed((): Group[] => {
    const field = this.field();
    const topics = new Map(field.topics.map((topic) => [topic.id, topic]));
    return field.directions
      .filter((direction) => direction.stacks.length > 0)
      .map((direction) => {
        const cells = direction.stacks.map((stack) =>
          toCell(stack, direction.id, direction.title, topics, field),
        );
        return {
          id: direction.id,
          title: direction.title,
          cells,
          places: emptyPlaces(cells.length),
        };
      });
  });

  private readonly cells = computed(() => this.groups().flatMap((group) => group.cells));

  /** Follows `stackId` whenever that changes; a click moves it in between. */
  protected readonly selectedId = linkedSignal(() => this.stackId());

  protected readonly selected = computed((): Cell | null => {
    const cells = this.cells();
    const id = this.selectedId();
    return cells.find((cell) => cell.stack.id === id) ?? cells[0] ?? null;
  });

  protected select(cell: Cell): void {
    this.selectedId.set(cell.stack.id);
  }

  protected pick(cell: Cell): void {
    this.takeTest.emit({ directionId: cell.directionId, stackId: cell.stack.id });
  }

  /** Inline, so the URL resolves against the document: `tech/` is served from `public/`. */
  protected iconMask(slug: string): string {
    return `url(tech/${slug}.svg)`;
  }
}

function toCell(
  stack: Stack,
  directionId: string,
  directionTitle: string,
  topics: ReadonlyMap<string, Topic>,
  field: Field,
): Cell {
  const lines = stack.topicIds
    .map((id) => topics.get(id))
    .filter((topic): topic is Topic => !!topic)
    .map((topic) => ({ topic, questions: questionsOf(topic) }));
  const levels = [...field.levels]
    .sort((a, b) => a.rank - b.rank)
    .filter((level) => lines.some((line) => (line.topic.questionCounts[level.id] ?? 0) > 0))
    .map((level) => level.title);
  return {
    stack,
    directionId,
    directionTitle,
    symbol: stack.symbol ?? fallbackSymbol(stack.title),
    questions: lines.reduce((sum, line) => sum + line.questions, 0),
    topics: lines,
    levels,
  };
}

function questionsOf(topic: Topic): number {
  return Object.values(topic.questionCounts).reduce((a, b) => a + b, 0);
}

/** The first two letters or digits of the title, in the case of a chemical symbol: ".NET (C#)" gives "Ne". */
function fallbackSymbol(title: string): string {
  const [first = '', second = ''] = title.match(/[\p{L}\p{N}]/gu) ?? [];
  return first.toLocaleUpperCase() + second.toLocaleLowerCase();
}

/** Places that complete the last row at every row width: as many as the widest gap, each marked where it shows. */
function emptyPlaces(count: number): Place[] {
  const lack = (columns: number) => (columns - (count % columns)) % columns;
  const [narrow, medium, wide] = [lack(NARROW_COLUMNS), lack(MEDIUM_COLUMNS), lack(WIDE_COLUMNS)];
  return Array.from({ length: Math.max(medium, wide) }, (_, index) => ({
    narrow: index < narrow,
    medium: index < medium,
    wide: index < wide,
  }));
}

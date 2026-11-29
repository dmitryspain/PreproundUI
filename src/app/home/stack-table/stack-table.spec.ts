import { ErrorHandler } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BROWSER_LANGUAGES } from '../../core/i18n/languages';
import { Field, Topic } from '../../core/models';
import { StackPick, StackTable } from './stack-table';

class RecordingErrorHandler implements ErrorHandler {
  readonly errors: unknown[] = [];
  handleError(error: unknown): void {
    this.errors.push(error);
  }
}

function topic(id: string, questionCounts: Record<string, number>, icon: string | null): Topic {
  return { id, title: `T ${id}`, description: '', questionCounts, icon };
}

/**
 * Ids and level names unlike the real catalog on purpose: everything the table shows comes from the field.
 * Levels are listed out of rank order, so the panel has to sort them itself.
 */
function field(): Field {
  return {
    id: 'f',
    title: 'F',
    levels: [
      { id: 'lead', title: 'Lead', rank: 3 },
      { id: 'trainee', title: 'Trainee', rank: 1 },
      { id: 'regular', title: 'Regular', rank: 2 },
    ],
    directions: [
      {
        id: 'dir-a',
        title: 'Alpha',
        stacks: [
          {
            id: 'st-1',
            title: 'Stack One',
            topicIds: ['t-a', 't-b', 'missing'],
            icon: 'logoone',
            symbol: 'S1',
          },
          { id: 'st-2', title: '.Rust lang', topicIds: ['t-b', 't-c'], icon: null, symbol: null },
        ],
      },
      { id: 'dir-empty', title: 'Empty', stacks: [] },
      {
        id: 'dir-b',
        title: 'Beta',
        stacks: [{ id: 'st-3', title: 'Third', topicIds: ['t-c'], icon: 'three', symbol: 'Thr' }],
      },
    ],
    topics: [
      topic('t-a', { trainee: 2, lead: 3 }, 'alogo'),
      topic('t-b', {}, null),
      topic('t-c', { regular: 4 }, null),
    ],
  };
}

describe('StackTable', () => {
  let errors: RecordingErrorHandler;
  let picks: StackPick[];

  beforeEach(() => {
    errors = new RecordingErrorHandler();
    picks = [];
    TestBed.configureTestingModule({
      imports: [StackTable],
      providers: [
        { provide: ErrorHandler, useValue: errors },
        { provide: BROWSER_LANGUAGES, useValue: ['uk'] },
      ],
    });
  });

  afterEach(() => expect(errors.errors).toEqual([]));

  async function render(stackId: string | null = null): Promise<ComponentFixture<StackTable>> {
    const fixture = TestBed.createComponent(StackTable);
    fixture.componentRef.setInput('field', field());
    fixture.componentRef.setInput('stackId', stackId);
    fixture.componentInstance.takeTest.subscribe((pick) => picks.push(pick));
    await fixture.whenStable();
    return fixture;
  }

  const root = (fixture: ComponentFixture<StackTable>) => fixture.nativeElement as HTMLElement;
  const cells = (fixture: ComponentFixture<StackTable>) => [
    ...root(fixture).querySelectorAll<HTMLButtonElement>('button.cell'),
  ];
  const cell = (fixture: ComponentFixture<StackTable>, title: string) =>
    cells(fixture).find((button) => button.getAttribute('aria-label') === title)!;
  const panel = (fixture: ComponentFixture<StackTable>) =>
    root(fixture).querySelector<HTMLElement>('aside.panel')!;
  const panelTitle = (fixture: ComponentFixture<StackTable>) =>
    panel(fixture).querySelector('.panel-title')?.textContent?.trim();
  const pressed = (fixture: ComponentFixture<StackTable>) =>
    cells(fixture).map((button) => button.getAttribute('aria-pressed'));
  const squash = (value: string | null | undefined) => (value ?? '').replace(/\s+/g, ' ').trim();
  /** jsdom quotes the url when it normalizes the style; the slug inside is what matters. */
  const mask = (element: HTMLElement | null) =>
    element ? element.style.maskImage.replace(/"/g, '') : null;

  it('groups the cells by direction, skips a direction without stacks and numbers them across groups', async () => {
    const fixture = await render();

    const groups = [...root(fixture).querySelectorAll('.group')];
    expect(groups.map((group) => squash(group.querySelector('.group-title')?.textContent))).toEqual(
      ['Alpha · 2', 'Beta · 1'],
    );
    expect(
      cells(fixture).map((button) => [
        [...button.querySelector('.cell-row')!.children].map((span) => span.textContent).join(' '),
        squash(button.querySelector('.cell-symbol')?.textContent),
        button.getAttribute('aria-label'),
      ]),
    ).toEqual([
      // Questions of the stack's topics, with the word of the stack's topics on every level; an unknown topic id is skipped.
      ['5 питань', 'S1', 'Stack One'],
      // No symbol from the API: the first two letters or digits of the title.
      ['4 питання', 'Ru', '.Rust lang'],
      ['4 питання', 'Thr', 'Third'],
    ]);
  });

  it('completes the last row of every group size at each row width: 3 on a phone, 6 and 8 (PRP-040)', async () => {
    const sizes = [...Array.from({ length: 17 }, (_, index) => index + 1), 24];
    const fixture = TestBed.createComponent(StackTable);
    fixture.componentRef.setInput('field', {
      ...field(),
      directions: sizes.map((size) => ({
        id: `d-${size}`,
        title: `D ${size}`,
        stacks: Array.from({ length: size }, (_, index) => ({
          id: `s-${size}-${index}`,
          title: `S ${index}`,
          topicIds: ['t-a'],
          icon: null,
          symbol: null,
        })),
      })),
    });
    fixture.componentRef.setInput('stackId', null);
    await fixture.whenStable();

    const groups = [...root(fixture).querySelectorAll('.group')];
    expect(groups).toHaveLength(sizes.length);
    groups.forEach((group, index) => {
      const size = sizes[index];
      const places = [...group.querySelectorAll('.place')];
      expect(group.querySelectorAll('button.cell')).toHaveLength(size);
      // Every place shows at one row width at least, and the widest gap decides how many there are.
      expect(places.every((place) => place.classList.length > 1)).toBe(true);
      for (const [width, columns] of [
        ['narrow', 3],
        ['medium', 6],
        ['wide', 8],
      ] as const) {
        const shown = places.filter((place) => place.classList.contains(width)).length;
        expect(shown, `${size} stacks, ${width}`).toBeLessThan(columns);
        expect((size + shown) % columns, `${size} stacks, ${width}`).toBe(0);
      }
    });

    // The real catalog of 2026-11-29: Backend 11, Frontend 8, DevOps & cloud 3.
    const classes = (size: number) =>
      [...groups[sizes.indexOf(size)].querySelectorAll('.place')].map((place) =>
        ['narrow', 'medium', 'wide'].filter((width) => place.classList.contains(width)).join(' '),
      );
    expect(classes(11)).toEqual(['narrow medium wide', 'wide', 'wide', 'wide', 'wide']);
    expect(classes(8)).toEqual(['narrow medium', 'medium', 'medium', 'medium']);
    expect(classes(3)).toEqual(['medium wide', 'medium wide', 'medium wide', 'wide', 'wide']);
    expect(classes(24)).toEqual([]);
  });

  it('pads the last row with empty places for a row of 8, of 6 and of 3 cells, each marked where it shows', async () => {
    const fixture = await render();

    const places = [...root(fixture).querySelectorAll('.group')].map((group) =>
      [...group.querySelectorAll('.place')].map((place) =>
        ['narrow', 'medium', 'wide'].filter((width) => place.classList.contains(width)).join(' '),
      ),
    );
    // Two stacks lack 6 places of a row of 8, 4 of a row of 6, 1 of a row of 3; one stack lacks 7, 5 and 2.
    expect(places).toEqual([
      ['narrow medium wide', 'medium wide', 'medium wide', 'medium wide', 'wide', 'wide'],
      [
        'narrow medium wide',
        'narrow medium wide',
        'medium wide',
        'medium wide',
        'medium wide',
        'wide',
        'wide',
      ],
    ]);
  });

  it('shows a logo only for a stack or topic with an icon, as a mask of tech/<slug>.svg', async () => {
    const fixture = await render();

    const logos = cells(fixture).map((button) => mask(button.querySelector<HTMLElement>('.logo')));
    expect(logos).toEqual(['url(tech/logoone.svg)', null, 'url(tech/three.svg)']);

    const marks = [...panel(fixture).querySelectorAll('.panel-topic')].map((line) => [
      mask(line.querySelector<HTMLElement>('.logo')),
      !!line.querySelector('.marker'),
    ]);
    expect(marks).toEqual([
      ['url(tech/alogo.svg)', false],
      [null, true],
    ]);
  });

  it('selects the form stack at first, the first stack without one, and follows the form', async () => {
    const fixture = await render('st-3');
    expect(pressed(fixture)).toEqual(['false', 'false', 'true']);
    expect(panelTitle(fixture)).toBe('Third');

    fixture.componentRef.setInput('stackId', 'st-2');
    await fixture.whenStable();
    expect(pressed(fixture)).toEqual(['false', 'true', 'false']);

    fixture.componentRef.setInput('stackId', null);
    await fixture.whenStable();
    expect(pressed(fixture)).toEqual(['true', 'false', 'false']);
    expect(panelTitle(fixture)).toBe('Stack One');
  });

  it.each(['mouseenter', 'focus'])('%s on a cell changes nothing (PRP-034)', async (event) => {
    const fixture = await render();

    cell(fixture, 'Third').dispatchEvent(new Event(event));
    await fixture.whenStable();

    expect(pressed(fixture)).toEqual(['true', 'false', 'false']);
    expect(panelTitle(fixture)).toBe('Stack One');
  });

  it('after a click, passing the pointer or Tab over other cells keeps the clicked stack (PRP-034)', async () => {
    const fixture = await render();
    cell(fixture, 'Third').click();
    await fixture.whenStable();

    cell(fixture, 'Stack One').dispatchEvent(new Event('mouseenter'));
    cell(fixture, '.Rust lang').focus();
    cell(fixture, '.Rust lang').dispatchEvent(new Event('focus'));
    await fixture.whenStable();

    expect(pressed(fixture)).toEqual(['false', 'false', 'true']);
    expect(panelTitle(fixture)).toBe('Third');
    expect(squash(panel(fixture).querySelector('button.cta')?.textContent)).toBe(
      'Скласти тест: Third→',
    );
  });

  it('a click on a cell selects it and the panel shows it', async () => {
    const fixture = await render();
    expect(panelTitle(fixture)).toBe('Stack One');

    cell(fixture, 'Third').click();
    await fixture.whenStable();

    expect(pressed(fixture)).toEqual(['false', 'false', 'true']);
    expect(cell(fixture, 'Third').classList.contains('on')).toBe(true);
    expect(cell(fixture, 'Stack One').classList.contains('on')).toBe(false);
    expect(panelTitle(fixture)).toBe('Third');
    expect(squash(panel(fixture).querySelector('.panel-meta')?.textContent)).toBe('Beta');
    expect(squash(panel(fixture).querySelector('.panel-symbol')?.textContent)).toBe('Thr');
  });

  it('announces the panel politely', async () => {
    const fixture = await render();

    expect(panel(fixture).getAttribute('aria-live')).toBe('polite');
  });

  it('lists the stack topics with their questions, a topic with none dimmed as "скоро", and the levels in rank order', async () => {
    const fixture = await render();

    const lines = [...panel(fixture).querySelectorAll('.panel-topic')].map((line) => [
      squash(line.querySelector('.topic-title')?.textContent),
      squash(line.querySelector('.topic-count')?.textContent),
      line.classList.contains('soon'),
    ]);
    expect(lines).toEqual([
      ['T t-a', '5', false],
      ['T t-b', 'скоро', true],
    ]);
    expect(squash(panel(fixture).querySelector('.panel-stats')?.textContent)).toBe(
      'тем: 2 питань: 5 рівні: Trainee · Lead',
    );
  });

  it('"Скласти тест" hands over the selected stack and its direction', async () => {
    const fixture = await render();
    cell(fixture, '.Rust lang').click();
    await fixture.whenStable();

    const button = panel(fixture).querySelector<HTMLButtonElement>('button.cta')!;
    expect(squash(button.textContent)).toBe('Скласти тест: .Rust lang→');
    button.click();

    expect(picks).toEqual([{ directionId: 'dir-a', stackId: 'st-2' }]);
  });
});

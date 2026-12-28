import type { DailyPuzzleSpec, PuzzleSpec } from './puzzles';

export type Direction = 'Across' | 'Down';
export type Entry = { id: string; number: number; direction: Direction; cells: number[]; clue: string };
export type Selection = { entry: Entry; cell: number };

type Tile = { answer: string; number?: number; Across?: Entry; Down?: Entry };

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

export function buildPuzzle<T extends PuzzleSpec>(spec: T) {
  const height = spec.rows.length;
  const width = spec.rows[0]!.length;
  const tiles: (Tile | null)[] = Array.from(spec.rows.join(''), (answer) => answer === '#' ? null : { answer });
  const groups: Record<Direction, Entry[]> = { Across: [], Down: [] };
  let number = 0;

  tiles.forEach((tile, index) => {
    if (!tile) return;
    const column = index % width;
    const startsAcross = column === 0 || !tiles[index - 1];
    const startsDown = !tiles[index - width];
    if (!startsAcross && !startsDown) return;
    tile.number = ++number;
    for (const direction of ['Across', 'Down'] as const) {
      if (direction === 'Across' ? !startsAcross : !startsDown) continue;
      const cells: number[] = [];
      for (let cell = index; tiles[cell]; cell += direction === 'Across' ? 1 : width) {
        cells.push(cell);
        if (direction === 'Across' && cell % width === width - 1) break;
      }
      const clues = direction === 'Across' ? spec.across : spec.down;
      const entry: Entry = { id: `${number}${direction[0]}`, number, direction, cells, clue: clues[number]! };
      groups[direction].push(entry);
      for (const cell of cells) tiles[cell]![direction] = entry;
    }
  });

  return { ...spec, width, height, tiles, groups, entries: [...groups.Across, ...groups.Down], total: tiles.filter(Boolean).length };
}

export type Puzzle = ReturnType<typeof buildPuzzle<PuzzleSpec>>;
export type DailyPuzzle = ReturnType<typeof buildPuzzle<DailyPuzzleSpec>>;
export type Letters = Record<number, string>;

export type ScheduledDay = {
  dateKey: string;
  dayNumber: number;
  dateLabel: string;
  isToday: boolean;
  puzzle: DailyPuzzle;
};

export function formatLocalDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function buildWeeklySchedule(
  specs: readonly DailyPuzzleSpec[],
  referenceDate: Date = new Date(),
): ScheduledDay[] {
  const byDayOfWeek = new Map<number, DailyPuzzleSpec>(specs.map((spec) => [spec.dayOfWeek, spec]));
  const year = referenceDate.getFullYear();
  const month = referenceDate.getMonth();
  const startDay = referenceDate.getDate();

  return Array.from({ length: 7 }, (_, offset) => {
    const date = new Date(year, month, startDay + offset, 12, 0, 0, 0);
    const spec = byDayOfWeek.get(date.getDay());
    if (!spec) throw new Error(`Missing daily puzzle for dayOfWeek ${date.getDay()}`);
    const dayNumber = date.getDate();
    return {
      dateKey: formatLocalDateKey(date),
      dayNumber,
      dateLabel: `${MONTHS[date.getMonth()]!} ${dayNumber}`,
      isToday: offset === 0,
      puzzle: buildPuzzle(spec),
    };
  });
}

export function isSolved(puzzle: Puzzle, letters: Letters) {
  return puzzle.tiles.every((tile, cell) => !tile || tile.answer === letters[cell]);
}

export function wrongCells(puzzle: Puzzle, letters: Letters) {
  return puzzle.tiles.flatMap((tile, cell) => tile && letters[cell] && letters[cell] !== tile.answer ? [cell] : []);
}

export function openEntry(entry: Entry, letters: Letters): Selection {
  return { entry, cell: entry.cells.find((cell) => !letters[cell]) ?? entry.cells[0]! };
}

export function toggleDirection(puzzle: Puzzle, selection: Selection): Selection {
  const tile = puzzle.tiles[selection.cell];
  const other: Direction = selection.entry.direction === 'Across' ? 'Down' : 'Across';
  const entry = tile?.[other];
  return entry ? { entry, cell: selection.cell } : selection;
}

export function selectTile(puzzle: Puzzle, selection: Selection, cell: number): Selection {
  if (cell === selection.cell) return toggleDirection(puzzle, selection);
  const tile = puzzle.tiles[cell];
  if (!tile) return selection;
  const direction = selection.entry.direction;
  const other = direction === 'Across' ? 'Down' : 'Across';
  const entry = tile[direction] ?? tile[other];
  return entry ? { entry, cell } : selection;
}

export function advance(puzzle: Puzzle, { entry, cell }: Selection, letters: Letters): Selection {
  const after = entry.cells.indexOf(cell) + 1;
  const blank = [...entry.cells.slice(after), ...entry.cells.slice(0, after)].find((index) => !letters[index]);
  if (blank !== undefined) return { entry, cell: blank };

  const at = puzzle.entries.indexOf(entry);
  const next = [...puzzle.entries.slice(at + 1), ...puzzle.entries.slice(0, at)]
    .find((candidate) => candidate.cells.some((index) => !letters[index]));
  return next ? openEntry(next, letters) : { entry, cell };
}

/**
 * Next/previous clue: skips every word that has a letter in each square, and lands on the first empty square.
 * Once the grid is full, it goes to the squares flagged by Check, or steps through every word when there are none.
 */
export function step(puzzle: Puzzle, { entry }: Selection, letters: Letters, offset: 1 | -1, marks: readonly number[] = []): Selection {
  const { entries } = puzzle;
  const at = entries.indexOf(entry);
  const ahead = entries.map((_, index) => entries[(at + offset * (index + 1) + entries.length) % entries.length]!);
  for (const needsLetter of [(cell: number) => !letters[cell], (cell: number) => marks.includes(cell)]) {
    for (const candidate of ahead) {
      const cell = candidate.cells.find(needsLetter);
      if (cell !== undefined) return { entry: candidate, cell };
    }
  }
  return openEntry(ahead[0]!, letters);
}

export function erase(selection: Selection, letters: Letters) {
  const { entry, cell } = selection;
  const target = letters[cell] ? cell : entry.cells[entry.cells.indexOf(cell) - 1] ?? cell;
  const next = { ...letters };
  delete next[target];
  return { letters: next, selection: { entry, cell: target } };
}

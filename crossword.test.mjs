import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  advance,
  buildPuzzle,
  buildWeeklySchedule,
  erase,
  formatLocalDateKey,
  isSolved,
  openEntry,
  selectTile,
  step,
  toggleDirection,
  wrongCells,
} from './src/crossword.ts';
import { dailyPuzzleSpecs } from './src/puzzles.ts';

const puzzles = dailyPuzzleSpecs.map(buildPuzzle);

test('the weekly collection has 7 unique Expert 7x7 puzzles covering all 7 days of the week', () => {
  assert.equal(puzzles.length, 7);
  const days = new Set(puzzles.map((puzzle) => puzzle.dayOfWeek));
  assert.deepEqual([...days].sort((a, b) => a - b), [0, 1, 2, 3, 4, 5, 6]);

  const ids = new Set(puzzles.map((puzzle) => puzzle.id));
  assert.equal(ids.size, 7);

  const layouts = new Set(puzzles.map((puzzle) => puzzle.rows.map((row) => row.replace(/[A-Z]/g, '.')).join('/')));
  assert.equal(layouts.size, 7, 'each day should have a distinct grid layout');

  for (const puzzle of puzzles) {
    assert.equal(puzzle.width, 7);
    assert.equal(puzzle.height, 7);
    assert.equal(puzzle.difficulty, 'Expert');
  }
});

const seenAnswers = new Set();
for (const puzzle of puzzles) {
  test(`${puzzle.dayFull} (${puzzle.title}): connected, fully checked 7x7 grid with exact numbering and unique entries`, () => {
    assert.equal(puzzle.rows.length, 7);
    assert.ok(puzzle.rows.every((row) => row.length === 7 && /^[A-Z#]+$/.test(row)));
    const first = puzzle.tiles.findIndex(Boolean);
    const visited = new Set([first]);
    const queue = [first];
    while (queue.length) {
      const cell = queue.pop();
      for (const entry of [puzzle.tiles[cell].Across, puzzle.tiles[cell].Down]) {
        assert.ok(entry, `unclued direction at cell ${cell}`);
        assert.ok(entry.cells.includes(cell));
        for (const neighbor of entry.cells) if (!visited.has(neighbor)) {
          visited.add(neighbor);
          queue.push(neighbor);
        }
      }
    }
    assert.equal(visited.size, puzzle.total);

    let longEntries = 0;
    for (const [direction, clues] of [['Across', puzzle.across], ['Down', puzzle.down]]) {
      assert.deepEqual(puzzle.groups[direction].map((entry) => String(entry.number)), Object.keys(clues));
      for (const entry of puzzle.groups[direction]) {
        assert.ok(entry.cells.length >= 3, `${entry.id} shorter than 3`);
        if (entry.cells.length >= 6) longEntries++;
        assert.ok(entry.clue.trim());
        const answer = entry.cells.map((i) => puzzle.tiles[i].answer).join('');
        assert.ok(!seenAnswers.has(answer), `repeated answer ${answer}`);
        seenAnswers.add(answer);
      }
    }
    assert.ok(longEntries >= 4, `${puzzle.title} should include rich 6/7-letter marquee entries`);
  });

  test(`${puzzle.dayFull} (${puzzle.title}): entry navigation fills the puzzle and validates letters`, () => {
    const letters = {};
    let selection = openEntry(puzzle.entries[0], letters);
    assert.equal(selectTile(puzzle, selection, selection.cell).entry.direction, 'Down');
    for (let i = 0; i < puzzle.total; i++) {
      assert.equal(letters[selection.cell], undefined, 'advance to an empty crossing');
      letters[selection.cell] = puzzle.tiles[selection.cell].answer;
      selection = advance(puzzle, selection, letters);
    }
    assert.ok(isSolved(puzzle, letters));
    const wrong = { ...letters, [selection.cell]: letters[selection.cell] === 'X' ? 'Z' : 'X' };
    assert.equal(isSolved(puzzle, wrong), false);
    assert.deepEqual(wrongCells(puzzle, wrong), [selection.cell]);
    const deleted = erase(selection, wrong);
    assert.equal(deleted.letters[selection.cell], undefined);
    assert.deepEqual(wrongCells(puzzle, deleted.letters), []);
  });
}

test('backspace steps to the preceding letter from an empty square', () => {
  const entry = puzzles[0].entries[0];
  const [first, second] = entry.cells;
  const result = erase({ entry, cell: second }, { [first]: 'A' });
  assert.deepEqual(result.letters, {});
  assert.equal(result.selection.cell, first);
});

const fill = (puzzle, cells) => Object.fromEntries(cells.map((cell) => [cell, puzzle.tiles[cell].answer]));
const allCells = (puzzle) => puzzle.tiles.flatMap((tile, cell) => tile ? [cell] : []);

test('next and back skip finished words and land on the first empty square', () => {
  const puzzle = puzzles[0];
  const [first, second, third] = puzzle.entries;
  const letters = fill(puzzle, [...second.cells, third.cells[0]]);

  assert.deepEqual(step(puzzle, openEntry(first, letters), letters, 1), { entry: third, cell: third.cells[1] });
  assert.deepEqual(step(puzzle, openEntry(third, letters), letters, -1), { entry: first, cell: first.cells[0] });
});

test('next and back only ever visit unfinished words, wrapping around the clue list', () => {
  for (const puzzle of puzzles) {
    const blank = puzzle.entries[0].cells[1];
    const letters = fill(puzzle, allCells(puzzle).filter((cell) => cell !== blank));
    const { Across, Down } = puzzle.tiles[blank];
    for (const offset of [1, -1]) {
      for (const entry of puzzle.entries) {
        const next = step(puzzle, openEntry(entry, letters), letters, offset);
        assert.equal(next.cell, blank);
        assert.ok(next.entry === Across || next.entry === Down);
      }
      assert.equal(step(puzzle, { entry: Across, cell: blank }, letters, offset).entry, Down);
      assert.equal(step(puzzle, { entry: Down, cell: blank }, letters, offset).entry, Across);
    }
  }
});

test('next and back go to letters flagged by Check, and step through every word of a full unchecked grid', () => {
  const puzzle = puzzles[0];
  const letters = fill(puzzle, allCells(puzzle));
  const start = openEntry(puzzle.entries[0], letters);
  const flagged = puzzle.entries[2].cells[1];

  assert.deepEqual(step(puzzle, start, letters, 1, [flagged]), { entry: puzzle.entries[2], cell: flagged });
  assert.equal(step(puzzle, start, letters, 1).entry, puzzle.entries[1]);
  assert.equal(step(puzzle, start, letters, -1).entry, puzzle.entries.at(-1));
});

test('next and back skip a full word with a flagged letter while other squares are empty', () => {
  const puzzle = puzzles[0];
  const [first, second, third] = puzzle.entries;
  const letters = fill(puzzle, second.cells);
  const flagged = [second.cells[1]];

  assert.deepEqual(step(puzzle, openEntry(first, letters), letters, 1, flagged), { entry: third, cell: third.cells[0] });
  assert.deepEqual(step(puzzle, openEntry(third, letters), letters, -1, flagged), { entry: first, cell: first.cells[0] });
});

test('toggleDirection switches between Across and Down on the same square', () => {
  const puzzle = puzzles[0];
  const entry = puzzle.groups.Across[0];
  const start = { entry, cell: entry.cells[1] };
  assert.equal(start.entry.direction, 'Across');

  const down = toggleDirection(puzzle, start);
  assert.equal(down.entry.direction, 'Down');
  assert.equal(down.cell, start.cell);
  assert.ok(down.entry.cells.includes(start.cell));

  const across = toggleDirection(puzzle, down);
  assert.equal(across.entry, start.entry);
  assert.equal(across.cell, start.cell);

  const withoutCrossing = {
    ...puzzle,
    tiles: puzzle.tiles.map((tile, index) => (index === start.cell && tile ? { ...tile, Down: undefined } : tile)),
  };
  const unchanged = toggleDirection(withoutCrossing, start);
  assert.equal(unchanged.entry, start.entry);
  assert.equal(unchanged.cell, start.cell);
});

test('buildWeeklySchedule produces 7 rolling days across a year rollover', () => {
  const start = new Date(2026, 11, 28, 9, 30, 0); // Monday, Dec 28, 2026
  assert.equal(formatLocalDateKey(start), '2026-12-28');

  const week = buildWeeklySchedule(dailyPuzzleSpecs, start);
  assert.equal(week.length, 7);
  assert.deepEqual(week.map((day) => day.dateKey), [
    '2026-12-28',
    '2026-12-29',
    '2026-12-30',
    '2026-12-31',
    '2027-01-01',
    '2027-01-02',
    '2027-01-03',
  ]);
  assert.deepEqual(week.map((day) => day.dayNumber), [28, 29, 30, 31, 1, 2, 3]);
  assert.deepEqual(week.map((day) => day.dateLabel), [
    'Dec 28',
    'Dec 29',
    'Dec 30',
    'Dec 31',
    'Jan 1',
    'Jan 2',
    'Jan 3',
  ]);
  assert.deepEqual(week.map((day) => day.isToday), [true, false, false, false, false, false, false]);
  assert.deepEqual(week.map((day) => day.puzzle.dayOfWeek), [1, 2, 3, 4, 5, 6, 0]);
  assert.deepEqual(week.map((day) => day.puzzle.id), ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']);
});

test('buildWeeklySchedule starts on any mid-week local day and wraps cleanly', () => {
  const thursday = new Date(2026, 5, 11, 15, 45, 0); // Thursday, Jun 11, 2026
  const week = buildWeeklySchedule(dailyPuzzleSpecs, thursday);
  assert.equal(week.length, 7);
  assert.equal(week[0].isToday, true);
  assert.equal(week[0].dateKey, '2026-06-11');
  assert.equal(week[0].dateLabel, 'Jun 11');
  assert.deepEqual(week.map((day) => day.puzzle.dayOfWeek), [4, 5, 6, 0, 1, 2, 3]);
  assert.deepEqual(week.map((day) => day.puzzle.id), ['thu', 'fri', 'sat', 'sun', 'mon', 'tue', 'wed']);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { advance, buildPuzzle, erase, isSolved, openEntry, selectTile, toggleDirection, wrongCells } from './src/crossword.ts';
import { puzzleSpecs } from './src/puzzles.ts';

const puzzles = puzzleSpecs.map(buildPuzzle);

test('the collection has three boards of increasing size', () => {
  assert.equal(puzzles.length, 3);
  const sizes = puzzles.map(({ total }) => total);
  assert.deepEqual(sizes, [...new Set(sizes)].sort((a, b) => a - b));
});

const seenAnswers = new Set();
for (const puzzle of puzzles) {
  test(`${puzzle.title}: one connected, fully checked grid with a clue for every entry`, () => {
    assert.ok(puzzle.rows.every((row) => row.length === puzzle.width && /^[A-Z#]+$/.test(row)));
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
    for (const [direction, clues] of [['Across', puzzle.across], ['Down', puzzle.down]]) {
      assert.deepEqual(puzzle.groups[direction].map((entry) => String(entry.number)), Object.keys(clues));
      for (const entry of puzzle.groups[direction]) {
        assert.ok(entry.cells.length >= 3);
        assert.ok(entry.clue.trim());
        const answer = entry.cells.map((i) => puzzle.tiles[i].answer).join('');
        assert.ok(!seenAnswers.has(answer), `repeated answer ${answer}`);
        seenAnswers.add(answer);
      }
    }
  });

  test(`${puzzle.title}: entry navigation can fill the whole puzzle and accepts only correct letters`, () => {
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

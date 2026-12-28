import type { Puzzle } from './crossword';

/**
 * The 3D board, as math. React Native draws flat views only, so every block is a stack of slices: rectangles that lie
 * at one height above the board each. All views share one tilted plane, and a slice at some height is moved and enlarged
 * within that plane to where the camera sees it. For a slice parallel to the plane, that is exact perspective.
 *
 * Lengths are in squares of the board, from its middle: x goes right, y goes down and heights go up to the player.
 * Angles are in degrees.
 */
export type Pose = { pitch: number; yaw: number };
export type Point = { x: number; y: number };

/** How the board lies when nobody moves it, and where it comes from when a puzzle opens. */
export const REST: Pose = { pitch: 27, yaw: 0 };
export const ARRIVAL: Pose = { pitch: 56, yaw: -26 };
/** How far a drag can turn the board away from its rest. */
export const REACH: Pose = { pitch: 24, yaw: 34 };

/** A raised word stays low enough that the letters in the row behind it are not covered. */
export const HEIGHTS = { slab: 0.72, block: 0.56, word: 0.27, current: 0.18 } as const;
/** The edge of the slab around the squares. */
export const RIM = 0.2;

const rad = (degrees: number) => (degrees * Math.PI) / 180;

/** The distance of the camera, in squares: close enough that the far side of the board looks smaller. */
export function cameraDistance({ width, height }: { width: number; height: number }) {
  return Math.max(width, height) * 2.4;
}

/** Where a point at a height shows up on the screen. */
export function project({ x, y }: Point, height: number, { pitch, yaw }: Pose, distance: number): Point {
  const [sinX, cosX, sinY, cosY] = [Math.sin(rad(pitch)), Math.cos(rad(pitch)), Math.sin(rad(yaw)), Math.cos(rad(yaw))];
  const turned = height * cosY - x * sinY;
  const depth = y * sinX + turned * cosX;
  const zoom = distance / (distance - depth);
  return { x: (x * cosY + height * sinY) * zoom, y: (y * cosX - turned * sinX) * zoom };
}

/** The reverse of project: the point at a height that shows up at this place on the screen. */
export function unproject(screen: Point, height: number, { pitch, yaw }: Pose, distance: number): Point {
  const [sinX, cosX, sinY, cosY] = [Math.sin(rad(pitch)), Math.cos(rad(pitch)), Math.sin(rad(yaw)), Math.cos(rad(yaw))];
  // The camera and the touched place on the screen, as seen from the board.
  const camera = { x: -distance * cosX * sinY, y: distance * sinX, z: distance * cosX * cosY };
  const touched = {
    x: screen.x * cosY + screen.y * sinX * sinY,
    y: screen.y * cosX,
    z: screen.x * sinY - screen.y * sinX * cosY,
  };
  const along = (camera.z - height) / (camera.z - touched.z);
  return { x: camera.x + (touched.x - camera.x) * along, y: camera.y + (touched.y - camera.y) * along };
}

/** How much larger a slice looks than the plane, for being closer to the camera. It hardly changes with the pose. */
export function growth(height: number, distance: number) {
  const above = distance * Math.cos(rad(REST.pitch));
  return above / (above - height);
}

/** How far a slice moves within the plane, per square of height. */
export function lean({ pitch, yaw }: Pose): Point {
  return { x: Math.tan(rad(yaw)), y: -Math.tan(rad(pitch)) / Math.cos(rad(yaw)) };
}

/** The part of the screen that the resting board takes, with a raised word in its top row. */
export function bounds({ width, height }: { width: number; height: number }) {
  const distance = cameraDistance({ width, height });
  const corners = [-1, 1].flatMap((sideX) => [-1, 1].flatMap((sideY) => {
    const corner = { x: sideX * (width / 2 + RIM), y: sideY * (height / 2 + RIM) };
    return [-HEIGHTS.slab, HEIGHTS.block + HEIGHTS.word].map((z) => project(corner, z, REST, distance));
  }));
  const xs = corners.map(({ x }) => x);
  const ys = corners.map(({ y }) => y);
  const top = Math.min(...ys);
  return { width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - top, top };
}

/** The sides of the blocks, with one rectangle for each row of neighbors. */
export function blockRuns({ tiles, width }: Pick<Puzzle, 'tiles' | 'width'>) {
  const runs: { row: number; column: number; length: number }[] = [];
  tiles.forEach((tile, cell) => {
    if (!tile) return;
    const row = Math.floor(cell / width);
    const column = cell % width;
    const last = runs[runs.length - 1];
    if (last && last.row === row && last.column + last.length === column) last.length++;
    else runs.push({ row, column, length: 1 });
  });
  return runs;
}

/** The square that the player sees at a place on the screen: its top, or the side below it. */
export function cellAt(
  puzzle: Pick<Puzzle, 'tiles' | 'width' | 'height'>, screen: Point, pose: Pose,
  raised: { word: readonly number[]; current: number | undefined },
): number | undefined {
  const distance = cameraDistance(puzzle);
  const at = (height: number) => {
    const { x, y } = unproject(screen, height, pose, distance);
    const column = Math.floor(x + puzzle.width / 2);
    const row = Math.floor(y + puzzle.height / 2);
    if (column < 0 || row < 0 || column >= puzzle.width || row >= puzzle.height) return undefined;
    const cell = row * puzzle.width + column;
    return puzzle.tiles[cell] ? cell : undefined;
  };
  // From the highest to the lowest, because a raised block hides what is behind it.
  const wordTop = HEIGHTS.block + HEIGHTS.word;
  const top = at(wordTop + HEIGHTS.current);
  if (top !== undefined && top === raised.current) return top;
  for (const height of [wordTop, HEIGHTS.block + HEIGHTS.word / 2]) {
    const cell = at(height);
    if (cell !== undefined && raised.word.includes(cell)) return cell;
  }
  return at(HEIGHTS.block) ?? at(HEIGHTS.block / 2) ?? at(0);
}

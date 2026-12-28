import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { AccessibilityInfo, Animated, Easing, PanResponder, Platform, StyleSheet, Text, View } from 'react-native';
import type { Entry, Letters, Puzzle, Selection } from './crossword';
import { ARRIVAL, HEIGHTS, REACH, REST, RIM, blockRuns, bounds, cameraDistance, cellAt, growth, lean } from './scene';
import type { Point, Pose } from './scene';
import { mix } from './theme';
import type { ThemeColors } from './theme';

const sans = Platform.select({ ios: 'System', android: 'sans-serif', default: 'sans-serif' });

/** The gap between two blocks, in pixels. */
const GAP = 1.5;
const SLICES = 5;
/** A touch that moves less than this is a tap, in pixels. */
const TAP_SLOP = 8;
const DEGREES_PER_PIXEL = 0.24;

const WORD_TOP = HEIGHTS.block + HEIGHTS.word;
const CURRENT_TOP = WORD_TOP + HEIGHTS.current;

type AnimatedNumber = Animated.Value | Animated.AnimatedInterpolation<number>;
type Camera = {
  pitch: Animated.Value; yaw: Animated.Value;
  rotateX: Animated.AnimatedInterpolation<string>; rotateY: Animated.AnimatedInterpolation<string>;
  leanX: AnimatedNumber; leanY: AnimatedNumber;
};
/** The lengths that turn squares into pixels. */
type Scale = { size: number; distance: number };
type Slab = { left: number; top: number; width: number; height: number };

/** An angle as a table, because native animations have no trigonometry. */
function curve(of: (degrees: number) => number) {
  const inputRange = Array.from({ length: 33 }, (_, index) => (index - 16) * 5);
  return { inputRange, outputRange: inputRange.map(of) };
}

function createCamera(pose: Pose): Camera {
  const pitch = new Animated.Value(pose.pitch);
  const yaw = new Animated.Value(pose.yaw);
  const turn = { inputRange: [-90, 90], outputRange: ['-90deg', '90deg'] };
  return {
    pitch,
    yaw,
    rotateX: pitch.interpolate(turn),
    rotateY: yaw.interpolate(turn),
    leanX: yaw.interpolate(curve((degrees) => lean({ pitch: 0, yaw: degrees }).x)),
    leanY: Animated.multiply(
      pitch.interpolate(curve((degrees) => lean({ pitch: degrees, yaw: 0 }).y)),
      yaw.interpolate(curve((degrees) => 1 / Math.cos((degrees * Math.PI) / 180))),
    ),
  };
}

function moveCamera(camera: Camera, pose: Pose, spring: { friction: number; tension: number }) {
  return Animated.parallel([
    Animated.spring(camera.pitch, { toValue: pose.pitch, ...spring, useNativeDriver: true }),
    Animated.spring(camera.yaw, { toValue: pose.yaw, ...spring, useNativeDriver: true }),
  ]);
}

/** Turns a drag into an angle that gets harder to turn near the end of its reach. */
function bend(degrees: number, reach: number) {
  return reach * Math.tanh(degrees / reach);
}

let lessMotion = false;
AccessibilityInfo.isReduceMotionEnabled().then((enabled) => { lessMotion = enabled; }, () => {});

/** Drags turn the board, or scroll the page when `scrolls` says that the board does not fit on it. */
export function Board({ puzzle, selection, letters, marks, revealed, size, solved, scrolls, colors, onPick }: {
  puzzle: Puzzle; selection: Selection; letters: Letters; marks: number[]; revealed: number[]; size: number; solved: boolean; scrolls: boolean; colors: ThemeColors; onPick: (cell: number) => void;
}) {
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [camera] = useState(() => createCamera(lessMotion ? REST : ARRIVAL));
  const scale = useMemo(() => ({ size, distance: cameraDistance(puzzle) }), [size, puzzle]);
  const box = useMemo(() => bounds(puzzle), [puzzle]);
  const width = puzzle.width * size;
  const height = puzzle.height * size;
  const middle = -box.top * size;

  const entry = solved ? null : selection.entry;
  const current = solved ? undefined : selection.cell;
  const [shown, setShown] = useState(entry);
  const [sinking, setSinking] = useState<Entry[]>([]);
  if (shown?.id !== entry?.id) {
    setShown(entry);
    setSinking([...sinking, ...(shown ? [shown] : [])].filter(({ id }) => id !== entry?.id));
  }

  // The square of the cursor rises from its word when the word is up already.
  const upWord = useRef<string | undefined>(undefined);
  const cursorStart = upWord.current === entry?.id ? HEIGHTS.word / (HEIGHTS.word + HEIGHTS.current) : 0;
  useEffect(() => { upWord.current = entry?.id; }, [entry]);

  useEffect(() => {
    const arrival = moveCamera(camera, REST, { friction: 9, tension: 26 });
    arrival.start();
    return () => arrival.stop();
  }, [camera]);

  // A solved board swings from side to side while its blocks turn over.
  const wasSolved = useRef(solved);
  useEffect(() => {
    if (solved && !wasSolved.current && !lessMotion) {
      Animated.sequence([
        moveCamera(camera, { pitch: 42, yaw: -24 }, { friction: 9, tension: 40 }),
        moveCamera(camera, { pitch: 38, yaw: 24 }, { friction: 9, tension: 30 }),
        moveCamera(camera, REST, { friction: 8, tension: 30 }),
      ]).start();
    }
    wasSolved.current = solved;
  }, [camera, solved]);

  const latest = { puzzle, size, middle, word: entry?.cells ?? [], current, scrolls, onPick };
  const live = useRef(latest);
  live.current = latest;

  const touch = useMemo(() => {
    let held: Pose = REST;
    let start: Point = { x: 0, y: 0 };
    let moved = false;
    const letGo = () => moveCamera(camera, REST, { friction: 6, tension: 45 }).start();

    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => live.current.scrolls,
      onShouldBlockNativeResponder: () => !live.current.scrolls,
      onPanResponderGrant: ({ nativeEvent }) => {
        held = { ...REST };
        moved = false;
        start = { x: nativeEvent.locationX, y: nativeEvent.locationY };
        camera.pitch.stopAnimation((pitch) => { held.pitch = pitch; });
        camera.yaw.stopAnimation((yaw) => { held.yaw = yaw; });
      },
      onPanResponderMove: (_, { dx, dy }) => {
        if (!moved && Math.hypot(dx, dy) < TAP_SLOP) return;
        moved = true;
        if (live.current.scrolls) return;
        camera.pitch.setValue(REST.pitch + bend(held.pitch - REST.pitch - dy * DEGREES_PER_PIXEL, REACH.pitch));
        camera.yaw.setValue(REST.yaw + bend(held.yaw - REST.yaw + dx * DEGREES_PER_PIXEL, REACH.yaw));
      },
      onPanResponderRelease: () => {
        letGo();
        if (moved) return;
        const { puzzle, size, middle, word, current, onPick } = live.current;
        const point = { x: (start.x - box.width * size / 2) / size, y: (start.y - middle) / size };
        const cell = cellAt(puzzle, point, held, { word, current });
        if (cell !== undefined) onPick(cell);
      },
      onPanResponderTerminate: letGo,
    });
  }, [camera, box]);

  const runs = useMemo(() => blockRuns(puzzle), [puzzle]);
  const faceOf = (cell: number) => {
    const tile = puzzle.tiles[cell]!;
    return {
      cell, size, styles, solved, number: tile.number, letter: letters[cell], marked: marks.includes(cell),
      hinted: revealed.includes(cell) && letters[cell] === tile.answer,
      row: Math.floor(cell / puzzle.width), column: cell % puzzle.width,
    };
  };

  return (
    <View testID="board" style={{ width: box.width * size, height: box.height * size }} {...touch.panHandlers}>
      <Animated.View pointerEvents="none" style={[styles.plane, {
        width, height, left: (box.width * size - width) / 2, top: middle - height / 2,
        transform: [{ perspective: scale.distance * size }, { rotateX: camera.rotateX }, { rotateY: camera.rotateY }],
      }]}>
        <Slices camera={camera} scale={scale} from={-HEIGHTS.slab} to={0} low={colors.slabLow} high={colors.slabHigh}
          slabs={[{ left: -RIM * size, top: -RIM * size, width: width + RIM * size * 2, height: height + RIM * size * 2 }]}
          radius={size * 0.22} shadow={`0px ${size * 0.4}px ${size * 0.6}px ${colors.boardShadow}`} />
        <Layer camera={camera} scale={scale} from={0}>
          <View style={[styles.rim, { left: -RIM * size, top: -RIM * size, right: -RIM * size, bottom: -RIM * size, borderRadius: size * 0.22 }]} />
          <View style={[StyleSheet.absoluteFill, styles.floor]} />
        </Layer>
        <Slices camera={camera} scale={scale} from={0} to={HEIGHTS.block} low={colors.blockLow} high={colors.blockHigh}
          slabs={runs.map(({ row, column, length }) => slabOf(row, column, length, 1, size))} />
        <Layer camera={camera} scale={scale} from={HEIGHTS.block}>
          {puzzle.tiles.map((tile, cell) => tile && <Face key={cell} {...faceOf(cell)} selected={cell === current} onPick={onPick} />)}
        </Layer>

        {[...sinking, ...(entry ? [entry] : [])].map((word) => {
          const up = word.id === entry?.id;
          const first = word.cells[0]!;
          const across = word.direction === 'Across';
          return (
            <Riser key={word.id} camera={camera} scale={scale} rise={HEIGHTS.word} up={up} low={colors.wordLow} high={colors.wordHigh} shadow={colors.boardShadow}
              slab={slabOf(Math.floor(first / puzzle.width), first % puzzle.width, across ? word.cells.length : 1, across ? 1 : word.cells.length, size)}
              onDown={() => setSinking((words) => words.filter(({ id }) => id !== word.id))}>
              {word.cells.map((cell) => <Face key={cell} {...faceOf(cell)} tone={up ? 'word' : undefined} />)}
            </Riser>
          );
        })}

        {current !== undefined && (
          <Riser key={`cursor-${current}`} camera={camera} scale={scale} rise={HEIGHTS.word + HEIGHTS.current} start={cursorStart} up shadow={colors.boardShadow}
            low={marks.includes(current) ? colors.wrongLow : colors.currentLow} high={marks.includes(current) ? colors.wrongHigh : colors.currentHigh}
            slab={slabOf(Math.floor(current / puzzle.width), current % puzzle.width, 1, 1, size)}>
            <Face {...faceOf(current)} tone="current" />
          </Riser>
        )}
      </Animated.View>
    </View>
  );
}

function slabOf(row: number, column: number, columns: number, rows: number, size: number): Slab {
  return { left: column * size + GAP / 2, top: row * size + GAP / 2, width: columns * size - GAP, height: rows * size - GAP };
}

/** Everything that lies at one height, or that moves from one height to another. */
function Layer({ camera, scale: { size, distance }, from, to = from, progress, children }: {
  camera: Camera; scale: Scale; from: number; to?: number; progress?: Animated.Value; children: ReactNode;
}) {
  const transform = useMemo(() => {
    const [low, high] = [growth(from, distance), growth(to, distance)];
    const between = (start: number, end: number) => progress ? progress.interpolate({ inputRange: [0, 1], outputRange: [start, end] }) : start;
    const reach = between(from * low * size, to * high * size);
    return [
      { translateX: Animated.multiply(camera.leanX, reach) },
      { translateY: Animated.multiply(camera.leanY, reach) },
      { scale: between(low, high) },
    ];
  }, [camera, size, distance, from, to, progress]);
  return <Animated.View style={[StyleSheet.absoluteFill, { transform }]}>{children}</Animated.View>;
}

/** The sides of blocks, which get lighter towards the top. Memoized, because only a new size or theme changes them. */
const Slices = memo(function Slices({ camera, scale, from, to, low, high, slabs, radius = 3, shadow }: {
  camera: Camera; scale: Scale; from: number; to: number; low: string; high: string; slabs: Slab[]; radius?: number; shadow?: string;
}) {
  return Array.from({ length: SLICES }, (_, index) => (
    <Layer key={index} camera={camera} scale={scale} from={from + ((to - from) * index) / SLICES}>
      {slabs.map((slab) => (
        <View key={`${slab.left},${slab.top}`} style={[{ position: 'absolute', ...slab, borderRadius: radius, backgroundColor: mix(low, high, index / (SLICES - 1)) },
          index === 0 && shadow ? { boxShadow: shadow } : null]} />
      ))}
    </Layer>
  ));
}, (before, after) => before.scale === after.scale && before.low === after.low && before.high === after.high);

/** Blocks that come up out of the board, and go down again when `up` ends. */
function Riser({ camera, scale, rise, start = 0, up, low, high, shadow, slab, onDown, children }: {
  camera: Camera; scale: Scale; rise: number; start?: number; up: boolean; low: string; high: string; shadow: string; slab: Slab; onDown?: () => void; children: ReactNode;
}) {
  const [progress] = useState(() => new Animated.Value(lessMotion ? 1 : start));
  // Half a pixel wider than the squares on the board, so their edges do not show around it.
  const cover = { left: slab.left - 0.5, top: slab.top - 0.5, width: slab.width + 1, height: slab.height + 1 };
  const down = useRef(onDown);
  down.current = onDown;

  useEffect(() => {
    const motion = up
      ? Animated.spring(progress, { toValue: 1, friction: 7, tension: 120, useNativeDriver: true })
      : Animated.timing(progress, { toValue: 0, duration: lessMotion ? 0 : 150, easing: Easing.in(Easing.quad), useNativeDriver: true });
    motion.start(({ finished }) => { if (finished && !up) down.current?.(); });
    return () => motion.stop();
  }, [progress, up]);

  return (
    <View style={StyleSheet.absoluteFill} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {Array.from({ length: SLICES }, (_, index) => (
        <Layer key={index} camera={camera} scale={scale} from={HEIGHTS.block} to={HEIGHTS.block + (rise * index) / SLICES} progress={progress}>
          <View style={[{ position: 'absolute', ...cover, borderRadius: 3, backgroundColor: mix(low, high, index / (SLICES - 1)) },
            index === 0 && { boxShadow: `0px 2px 7px ${shadow}` }]} />
        </Layer>
      ))}
      <Layer camera={camera} scale={scale} from={HEIGHTS.block} to={HEIGHTS.block + rise} progress={progress}>{children}</Layer>
    </View>
  );
}

/** The top of a block. Memoized, so a key press only redraws the squares it changes. */
const Face = memo(function Face({ cell, row, column, number, letter, size, tone, selected, marked, hinted, solved, styles, onPick }: {
  cell: number; row: number; column: number; number: number | undefined; letter: string | undefined; size: number;
  tone?: 'word' | 'current' | undefined; selected?: boolean; marked: boolean; hinted: boolean; solved: boolean; styles: Styles; onPick?: (cell: number) => void;
}) {
  const [flip] = useState(() => new Animated.Value(0));
  const before = useRef({ letter, solved });

  // A new letter turns up from below, and a solved board turns over from corner to corner.
  useLayoutEffect(() => {
    const { letter: oldLetter, solved: wasSolved } = before.current;
    before.current = { letter, solved };
    if (lessMotion) return;
    if (solved && !wasSolved) {
      flip.setValue(-360);
      Animated.timing(flip, { toValue: 0, duration: 620, delay: 120 + (row + column) * 45, easing: Easing.inOut(Easing.cubic), useNativeDriver: true }).start();
    } else if (letter && letter !== oldLetter) {
      flip.setValue(-100);
      Animated.spring(flip, { toValue: 0, friction: 6, tension: 110, useNativeDriver: true }).start();
    }
  }, [flip, letter, solved, row, column]);

  const current = tone === 'current';
  return (
    <Animated.View
      {...(onPick && {
        testID: `cell-${cell}`,
        accessible: true,
        ...squareAccessibility({ row, column, number, letter, marked, hinted, solved, selected: selected ?? false }),
        onAccessibilityTap: () => onPick(cell),
      })}
      style={[
        styles.face, slabOf(row, column, 1, 1, size),
        { transform: [{ perspective: size * 9 }, { rotateX: flip.interpolate({ inputRange: [-360, 360], outputRange: ['-360deg', '360deg'] }) }] },
        tone === 'word' && styles.faceWord, solved && styles.faceSolved, current && styles.faceCurrent,
        marked && styles.faceWrong, marked && current && styles.faceWrongCurrent,
      ]}>
      {number !== undefined && (
        <Text allowFontScaling={false} style={[styles.number, { fontSize: Math.max(7, Math.min(11, Math.round(size * 0.27))) }, current && !marked && styles.currentText]}>
          {number}
        </Text>
      )}
      {letter ? (
        <Text allowFontScaling={false} style={[styles.letter, { fontSize: Math.round(size * 0.54), paddingTop: Math.round(size * 0.19) }, current && !marked && styles.currentText, marked && styles.wrongText, marked && current && styles.wrongCurrentText]}>
          {letter}
        </Text>
      ) : null}
      {marked && <View style={styles.errorMark} />}
      {hinted && <View style={styles.hintMark} />}
    </Animated.View>
  );
});

/** What a screen reader says about a square, on the 3D board and on the flat one. */
export function squareAccessibility({ row, column, number, letter, marked, hinted, solved, selected }: {
  row: number; column: number; number: number | undefined; letter: string | undefined; marked: boolean; hinted: boolean; solved: boolean; selected: boolean;
}) {
  return {
    accessibilityRole: 'button' as const,
    accessibilityState: { selected, disabled: solved },
    accessibilityLabel: `${number ? `Number ${number}, ` : ''}row ${row + 1}, column ${column + 1}, ${letter || 'empty'}${marked ? ', incorrect' : ''}${hinted ? ', revealed' : ''}`,
  };
}

type Styles = ReturnType<typeof createStyles>;

/** The little corner on a square that a hint filled in, on both boards. */
export function hintMark(colors: ThemeColors) {
  return { position: 'absolute', top: 0, right: 0, width: 0, height: 0, borderTopWidth: 8, borderLeftWidth: 8, borderTopColor: colors.amber, borderLeftColor: 'transparent' } as const;
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    plane: { position: 'absolute' },
    rim: { position: 'absolute', backgroundColor: colors.slabTop },
    floor: { backgroundColor: colors.boardFrame },
    face: { position: 'absolute', borderRadius: 3, backgroundColor: colors.face, borderWidth: 1, borderColor: colors.faceEdge, justifyContent: 'center', alignItems: 'center' },
    faceWord: { backgroundColor: colors.sage, borderColor: colors.wordEdge },
    faceCurrent: { backgroundColor: colors.gold, borderColor: colors.currentEdge },
    faceSolved: { backgroundColor: colors.tileSolved },
    faceWrong: { backgroundColor: colors.blush },
    faceWrongCurrent: { backgroundColor: colors.blushCurrent, borderColor: colors.blush },
    number: { fontFamily: sans, position: 'absolute', left: 1.5, top: 0, color: colors.pine, fontWeight: '600', includeFontPadding: false },
    letter: { fontFamily: sans, width: '100%', textAlign: 'center', color: colors.pine, fontWeight: '700', includeFontPadding: false },
    currentText: { color: colors.tileCurrentText },
    wrongText: { color: colors.red },
    wrongCurrentText: { color: colors.tileWrongCurrentText },
    hintMark: hintMark(colors),
    errorMark: { width: 5, height: 5, borderRadius: 3, position: 'absolute', right: 3, bottom: 3, backgroundColor: colors.red },
  });
}

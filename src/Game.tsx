import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { ScrollViewInstance } from 'react-native';
import { Animated, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { haptics, useGamePaused, usePersistentState, useSafeAreaInsets } from '@wylnn/sdk';
import { Celebration } from './Celebration';
import {
  advance,
  buildSchedule,
  erase,
  formatLocalDateKey,
  isSolved,
  nextUnsolved,
  openPuzzle,
  selectTile,
  step,
  wrongCells,
} from './crossword';
import type { Letters, Puzzle, ScheduledDay, Selection } from './crossword';
import { dailyPuzzleSpecs } from './puzzles';
import type { WordOfTheDay } from './puzzles';
import { themes } from './theme';
import type { ThemeColors, ThemeMode } from './theme';

const empty: Letters = {};
/** The chosen day only counts on the date it was chosen on, so the game opens on the newest puzzle each day. */
type Save = { selected?: { date: string; on: string }; boards: Record<string, Letters> };
type Settings = { theme: ThemeMode; autoCheck: boolean; knowsDirection?: boolean };
type Message = { text: string; error?: boolean };
type Overlay = 'word' | 'restart' | 'settings' | null;

const serif = Platform.select({ ios: 'Georgia', android: 'serif', default: 'serif' });
const sans = Platform.select({ ios: 'System', android: 'sans-serif', default: 'sans-serif' });

const MAX_WIDTH = 500;
const DAY_GAP = 3;
const STRIP_PADDING = 4;

export function Game() {
  const insets = useSafeAreaInsets();
  const paused = useGamePaused();
  const { height, width } = useWindowDimensions();
  const [todayKey, setTodayKey] = useState(() => formatLocalDateKey(new Date()));
  const [save, setSave, loaded] = usePersistentState<Save>('crossword-daily-v1', { boards: {} });
  const [settings, setSettings, settingsLoaded] = usePersistentState<Settings>('crossword-settings-v1', {
    theme: 'light',
    autoCheck: false,
  });
  const [cursor, setCursor] = useState<{ dateKey: string; selection: Selection } | null>(null);
  const [marks, setMarks] = useState<number[]>([]);
  const [feedback, setFeedback] = useState<Message | null>(null);
  const [overlay, setOverlay] = useState<Overlay>(null);
  const [bodyHeight, setBodyHeight] = useState(0);
  const [headerHeight, setHeaderHeight] = useState(64);
  const [celebrationId, setCelebrationId] = useState(0);

  const themeMode: ThemeMode = settings.theme === 'dark' ? 'dark' : 'light';
  const theme = themes[themeMode];
  const styles = useMemo(() => createStyles(theme), [theme]);

  const schedule = useMemo(() => buildSchedule(dailyPuzzleSpecs, todayKey), [todayKey]);
  const newest = schedule.length - 1;
  const savedIndex = save.selected?.on === todayKey ? schedule.findIndex((item) => item.dateKey === save.selected?.date) : -1;
  const dayIndex = savedIndex >= 0 ? savedIndex : newest;
  const day = schedule[dayIndex]!;
  const puzzle = day.puzzle;
  const letters = save.boards[day.dateKey] ?? empty;
  const selection = cursor?.dateKey === day.dateKey ? cursor.selection : openPuzzle(puzzle, letters);
  const filled = puzzle.tiles.filter((tile, cell) => tile && letters[cell]).length;
  const solved = isSolved(puzzle, letters);
  const activeMarks = useMemo(
    () => (settings.autoCheck ? wrongCells(puzzle, letters) : marks),
    [settings.autoCheck, puzzle, letters, marks],
  );
  const complete = schedule.map((item) => isSolved(item.puzzle, save.boards[item.dateKey] ?? empty));
  const allSolved = complete.every(Boolean);
  const nextDay = nextUnsolved(complete, dayIndex);
  const dateCaps = `${day.dayShort}, ${day.dateLabel}`.toUpperCase();

  const compact = height - insets.top - insets.bottom < 700;
  const side = width < 365 ? 12 : 18;
  const contentWidth = Math.min(MAX_WIDTH, width - insets.left - insets.right) - side * 2;
  const gridFull = !solved && filled === puzzle.total;
  const showHint = settingsLoaded && !settings.knowsDirection;
  // What the usual two-line clue, the gaps and the padding take from the height, next to the puzzle header.
  const reserved = headerHeight + (compact ? 80 : 92) + (showHint ? 18 : 0);
  const heightBudget = bodyHeight ? bodyHeight - reserved : contentWidth;
  const cellSize = Math.floor(Math.min(
    (contentWidth - 2) / puzzle.width,
    Math.max(24, (heightBudget - 2) / puzzle.height),
    44,
  ));

  const toRevisit = (count: number) => `${count} ${count === 1 ? 'letter' : 'letters'} to revisit.`;
  const message: Message | null = solved ? null : feedback ?? (!gridFull ? null
    : activeMarks.length ? { text: `Grid full! ${toRevisit(activeMarks.length)}`, error: true }
    : { text: 'Grid full! Tap ✓ to check your letters.' });

  useEffect(() => {
    if (!feedback) return;
    const timer = setTimeout(() => setFeedback(null), 3500);
    return () => clearTimeout(timer);
  }, [feedback]);

  useEffect(() => {
    if (paused) {
      setOverlay(null);
      return;
    }
    const currentKey = formatLocalDateKey(new Date());
    if (currentKey !== todayKey) setTodayKey(currentKey);
  }, [paused, todayKey]);

  function select(next: Selection) {
    setCursor({ dateKey: day.dateKey, selection: next });
  }

  function move(offset: 1 | -1) {
    if (paused || solved || !loaded) return;
    select(step(puzzle, selection, letters, offset, activeMarks));
    haptics.selection();
  }

  function pick(cell: number) {
    if (paused || solved || !loaded) return;
    const next = selectTile(puzzle, selection, cell);
    if (cell === selection.cell && next.entry !== selection.entry && !settings.knowsDirection) {
      setSettings((previous) => ({ ...previous, knowsDirection: true }));
    }
    select(next);
    haptics.selection();
  }

  const latestPick = useRef(pick);
  latestPick.current = pick;
  const pickCell = useCallback((cell: number) => latestPick.current(cell), []);

  function flipDirection() {
    pick(selection.cell);
  }

  function chooseDay(index: number) {
    if (paused || !loaded || index === dayIndex) return;
    const target = schedule[index];
    if (!target) return;
    setCursor(null);
    setMarks([]);
    setFeedback(null);
    setOverlay(null);
    setCelebrationId(0);
    setSave((previous) => ({ ...previous, selected: { date: target.dateKey, on: todayKey } }));
    haptics.selection();
  }

  function storeBoard(next: Letters, nextSelection: Selection, changed: number, typedLetter?: string) {
    const wasSolved = solved;
    const nowSolved = isSolved(puzzle, next);
    setSave((previous) => ({ ...previous, boards: { ...previous.boards, [day.dateKey]: next } }));
    select(nextSelection);
    setMarks((previous) => previous.filter((cell) => cell !== changed));
    setFeedback(null);
    if (!wasSolved && nowSolved) {
      setCelebrationId((id) => id + 1);
    } else if (settings.autoCheck && typedLetter) {
      const tile = puzzle.tiles[changed];
      if (tile && tile.answer !== typedLetter) {
        haptics.notify('warning');
        return;
      }
    }
    haptics.selection();
  }

  function type(letter: string) {
    if (paused || solved || !loaded) return;
    const next = { ...letters, [selection.cell]: letter };
    storeBoard(next, advance(puzzle, selection, next), selection.cell, letter);
  }

  function backspace() {
    if (paused || solved || !loaded) return;
    const next = erase(selection, letters);
    storeBoard(next.letters, next.selection, next.selection.cell);
  }

  function check() {
    if (paused || !loaded) return;
    const wrong = wrongCells(puzzle, letters);
    setMarks(wrong);
    setFeedback(!filled ? { text: 'Enter a letter to check it.' } : wrong.length ? { text: toRevisit(wrong.length), error: true } : { text: 'All entered letters look good.' });
    haptics.notify(wrong.length ? 'warning' : 'success');
  }

  function restart() {
    if (paused || !loaded) return;
    setSave((previous) => ({ ...previous, boards: { ...previous.boards, [day.dateKey]: {} } }));
    setCursor(null);
    setMarks([]);
    setFeedback(null);
    setOverlay(null);
    setCelebrationId(0);
  }

  function setThemeMode(mode: ThemeMode) {
    setSettings((previous) => ({ ...previous, theme: mode }));
    haptics.selection();
  }

  function toggleAutoCheck() {
    setSettings((previous) => {
      const nextAutoCheck = !previous.autoCheck;
      if (!nextAutoCheck) setMarks([]);
      return { ...previous, autoCheck: nextAutoCheck };
    });
    setFeedback(null);
    haptics.selection();
  }

  return (
    <View style={[styles.screen, { paddingTop: insets.top, paddingBottom: insets.bottom, paddingLeft: insets.left, paddingRight: insets.right }]}>
      <View style={styles.main} accessibilityElementsHidden={overlay !== null} importantForAccessibility={overlay ? 'no-hide-descendants' : 'auto'}>
        <View style={[styles.masthead, { paddingHorizontal: side }, compact && styles.mastheadCompact]}>
          <View style={styles.mark} accessible={false}>
            <View style={styles.markRow}><View style={styles.markCream} /><View style={styles.markGold} /></View>
            <View style={styles.markRow}><View style={styles.markEmpty} /><View style={styles.markCream} /></View>
          </View>
          <View style={styles.brand}>
            <Text style={styles.brandKicker}>DAILY EXPERT CHALLENGE</Text>
            <Text accessibilityRole="header" style={styles.brandTitle}>Crosswords</Text>
          </View>
          <Pressable
            testID="settings-button"
            accessibilityRole="button"
            accessibilityLabel="Settings"
            onPress={() => { setOverlay('settings'); haptics.selection(); }}
            style={({ pressed }) => [styles.gearButton, pressed && styles.pressed]}
          >
            <GearIcon color={theme.pine} innerColor={theme.smallButton} />
          </Pressable>
        </View>

        <DayStrip schedule={schedule} dayIndex={dayIndex} complete={complete} width={contentWidth} compact={compact} disabled={!loaded}
          styles={styles} onChoose={chooseDay} />

        <View style={styles.body} onLayout={(event) => setBodyHeight(event.nativeEvent.layout.height)}>
          <ScrollView key={day.dateKey} style={styles.puzzleScroll} showsVerticalScrollIndicator={false} contentContainerStyle={[styles.bodyContent, { paddingHorizontal: side }, compact && styles.bodyCompact]}>
            <View onLayout={(event) => setHeaderHeight(event.nativeEvent.layout.height)}>
              <View style={styles.puzzleHeader}>
                <View style={styles.puzzleIntro}>
                  <Text accessibilityRole="header" style={[styles.puzzleTitle, compact && styles.puzzleTitleCompact]}>{puzzle.title}</Text>
                  <StatusLine meta={`${day.isToday ? 'TODAY · ' : ''}${dateCaps} · EXPERT`} today={day.isToday} message={message} styles={styles} />
                </View>
                {!solved && !settings.autoCheck && (
                  <IconButton testID="check-button" label="Check letters" onPress={check} styles={styles} active={gridFull && !activeMarks.length}>
                    <Text allowFontScaling={false} style={[styles.iconGlyph, gridFull && !activeMarks.length && styles.tileCurrentText]}>✓</Text>
                  </IconButton>
                )}
                <IconButton testID="word-button" label="Word of the Day" styles={styles} onPress={() => { setOverlay('word'); haptics.selection(); }}>
                  <Text allowFontScaling={false} style={[styles.iconGlyph, styles.starGlyph]}>★</Text>
                </IconButton>
              </View>
            </View>

            <View style={styles.boardArea}>
              <Board puzzle={puzzle} selection={selection} letters={letters} marks={activeMarks} size={cellSize} solved={solved}
                styles={styles} onPick={pickCell} />
            </View>

            {solved && (
              <View style={styles.winCard} accessibilityLiveRegion="polite">
                <View style={styles.winBadge}><Text style={styles.winBadgeText}>✓</Text></View>
                <View style={styles.winText}>
                  <Text style={styles.winTitle}>{allSolved ? 'All caught up!' : 'Puzzle solved!'}</Text>
                  <Text style={styles.winCopy}>{allSolved ? `All ${schedule.length} expert puzzles solved.` : `${day.dayFull}’s expert grid is in the books.`}</Text>
                </View>
              </View>
            )}

            {solved && (
              <View style={styles.winActions}>
                <SmallButton label="Play again" onPress={() => setOverlay('restart')} styles={styles} />
                {nextDay !== undefined && (
                  <Pressable accessibilityRole="button" onPress={() => chooseDay(nextDay)}
                    style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}>
                    <Text style={styles.primaryLabel}>Next puzzle  ›</Text>
                  </Pressable>
                )}
              </View>
            )}
          </ScrollView>

          {!solved && (
            <View style={[styles.clueCard, { marginHorizontal: side }, compact && styles.clueCardCompact]}>
              <Arrow direction={-1} onPress={() => move(-1)} styles={styles} />
              <Pressable
                testID="active-clue-button"
                accessibilityRole="button"
                accessibilityLiveRegion="polite"
                accessibilityState={{ disabled: !loaded }}
                accessibilityLabel={selection.entry.clue}
                accessibilityHint={`Switches to ${selection.entry.direction === 'Across' ? 'Down' : 'Across'} on the current square`}
                disabled={!loaded}
                onPress={flipDirection}
                style={({ pressed }) => [styles.clueContent, pressed && styles.clueContentPressed]}>
                <Text testID="active-clue" style={styles.clueText}>{selection.entry.clue}</Text>
                {showHint && <Text style={styles.clueHint}>Tap here to switch direction</Text>}
              </Pressable>
              <Arrow direction={1} onPress={() => move(1)} styles={styles} />
            </View>
          )}
        </View>

        {!solved && <Keyboard compact={compact} onLetter={type} onErase={backspace} onNext={() => move(1)} styles={styles} />}
      </View>

      {celebrationId > 0 && (
        <Celebration
          celebrationId={celebrationId}
          width={width}
          height={height}
          onDone={() => setCelebrationId(0)}
        />
      )}

      {overlay && (
        <View style={styles.overlay} accessibilityViewIsModal>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setOverlay(null)} accessible={false} />
          <View style={styles.sheet}>
            <View style={styles.sheetHeader}>
              <View style={styles.sheetTitles}>
                <Text style={styles.brandKicker}>
                  {overlay === 'settings' ? 'PREFERENCES' : overlay === 'word' ? `MERRIAM-WEBSTER · ${dateCaps}` : dateCaps}
                </Text>
                <Text accessibilityRole="header" style={styles.sheetTitle}>
                  {overlay === 'word' ? 'Word of the Day' : overlay === 'settings' ? 'Settings' : 'Play again?'}
                </Text>
              </View>
              <SmallButton label="Close" onPress={() => setOverlay(null)} styles={styles} />
            </View>
            {overlay === 'word' ? (
              <WordCard word={puzzle.word} styles={styles} />
            ) : overlay === 'settings' ? (
              <View style={styles.settingsBody}>
                <View style={styles.settingSection}>
                  <Text style={styles.settingLabel}>Theme</Text>
                  <View style={styles.directionTabs}>
                    {([
                      { id: 'light', label: 'Light' },
                      { id: 'dark', label: 'Dark' },
                    ] as const).map((option) => (
                      <Pressable
                        key={option.id}
                        testID={`theme-${option.id}`}
                        accessibilityRole="tab"
                        accessibilityState={{ selected: themeMode === option.id }}
                        style={[styles.directionTab, themeMode === option.id && styles.directionTabActive]}
                        onPress={() => setThemeMode(option.id)}
                      >
                        <Text style={[styles.directionLabel, themeMode === option.id && styles.directionLabelActive]}>
                          {option.label}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                </View>

                <Pressable
                  testID="auto-check-toggle"
                  accessibilityRole="switch"
                  accessibilityState={{ checked: settings.autoCheck }}
                  accessibilityLabel="Auto-check letters"
                  onPress={toggleAutoCheck}
                  style={({ pressed }) => [styles.settingToggleRow, pressed && styles.pressed]}
                >
                  <View style={styles.settingToggleText}>
                    <Text style={styles.settingLabel}>Auto-check letters</Text>
                    <Text style={styles.settingDescription}>
                      Automatically highlights wrong letters as you type.
                    </Text>
                  </View>
                  <View style={[styles.toggleTrack, settings.autoCheck && styles.toggleTrackOn]}>
                    <View style={[styles.toggleThumb, settings.autoCheck && styles.toggleThumbOn]} />
                  </View>
                </Pressable>
              </View>
            ) : (
              <>
                <Text style={styles.restartCopy}>This clears the letters in this day’s puzzle. Your other days stay as they are.</Text>
                <Pressable accessibilityRole="button" onPress={restart} style={({ pressed }) => [styles.primaryButton, styles.restartButton, pressed && styles.pressed]}>
                  <Text style={styles.primaryLabel}>Restart puzzle</Text>
                </Pressable>
              </>
            )}
          </View>
        </View>
      )}
    </View>
  );
}

type Styles = ReturnType<typeof createStyles>;

function GearIcon({ color, innerColor }: { color: string; innerColor: string }) {
  return (
    <View style={{ width: 20, height: 20, alignItems: 'center', justifyContent: 'center' }} accessible={false}>
      {[0, 45, 90, 135].map((deg) => (
        <View
          key={deg}
          style={{
            position: 'absolute',
            width: 4,
            height: 18,
            borderRadius: 1.5,
            backgroundColor: color,
            transform: [{ rotate: `${deg}deg` }],
          }}
        />
      ))}
      <View
        style={{
          width: 13,
          height: 13,
          borderRadius: 6.5,
          backgroundColor: color,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <View
          style={{
            width: 5.5,
            height: 5.5,
            borderRadius: 2.75,
            backgroundColor: innerColor,
          }}
        />
      </View>
    </View>
  );
}

function IconButton({ label, testID, onPress, styles, active, children }: {
  label: string; testID: string; onPress: () => void; styles: Styles; active?: boolean; children: ReactNode;
}) {
  return (
    <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={label} hitSlop={4} onPress={onPress}
      style={({ pressed }) => [styles.gearButton, active && styles.tileCurrent, pressed && styles.pressed]}>
      {children}
    </Pressable>
  );
}

/** The date, which gives its place to a message for as long as there is one. It keeps its height, so the board stays still. */
function StatusLine({ meta, today, message, styles }: { meta: string; today: boolean; message: Message | null; styles: Styles }) {
  const shown = useRef(new Animated.Value(0)).current;
  const [last, setLast] = useState<Message | null>(message);
  const visible = message !== null;
  if (message && (message.text !== last?.text || message.error !== last?.error)) setLast(message);

  useEffect(() => {
    const fade = Animated.timing(shown, { toValue: visible ? 1 : 0, duration: visible ? 160 : 400, useNativeDriver: true });
    fade.start();
    return () => fade.stop();
  }, [shown, visible]);

  return (
    <View>
      <Animated.Text numberOfLines={1} style={[styles.dayMeta, today && styles.dayMetaToday, { opacity: shown.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }) }]}>
        {meta}
      </Animated.Text>
      <Animated.Text numberOfLines={1} accessibilityLiveRegion="polite" accessibilityElementsHidden={!visible} importantForAccessibility={visible ? 'auto' : 'no-hide-descendants'}
        style={[styles.message, last?.error && styles.feedbackError, { opacity: shown }]}>
        {last?.text}
      </Animated.Text>
    </View>
  );
}

/** Every available day in a row that scrolls sideways, with today at the right end. */
function DayStrip({ schedule, dayIndex, complete, width, compact, disabled, styles, onChoose }: {
  schedule: ScheduledDay[]; dayIndex: number; complete: boolean[]; width: number; compact: boolean; disabled: boolean; styles: Styles;
  onChoose: (index: number) => void;
}) {
  const scroll = useRef<ScrollViewInstance>(null);
  // Six and a half days fit, so the day that is cut off shows that there are more.
  const tabWidth = Math.floor(width / 6.5) - DAY_GAP;
  const end = STRIP_PADDING * 2 + schedule.length * (tabWidth + DAY_GAP) - DAY_GAP - width;
  // The chosen day goes in the middle, as far as the ends of the strip allow.
  const offset = Math.max(0, Math.min(end, STRIP_PADDING + dayIndex * (tabWidth + DAY_GAP) - (width - tabWidth) / 2));

  // Only where the strip starts: a new value here would jump to a tapped day instead of gliding to it.
  const [start] = useState({ x: offset, y: 0 });

  useEffect(() => {
    scroll.current?.scrollTo({ x: offset, animated: true });
  }, [offset]);

  return (
    <View style={[styles.dayWrap, { width }]}>
      <ScrollView ref={scroll} horizontal showsHorizontalScrollIndicator={false} contentOffset={start}
        onContentSizeChange={() => scroll.current?.scrollTo({ x: offset, animated: false })}
        accessibilityRole="tablist" contentContainerStyle={styles.dayRow}>
        {schedule.map((item, index) => {
          const active = index === dayIndex;
          const done = complete[index] ?? false;
          return (
            <Pressable key={item.dateKey} testID={`day-${item.dateKey}`} accessibilityRole="tab"
              accessibilityState={{ selected: active, disabled }}
              accessibilityLabel={`${item.isToday ? 'Today, ' : ''}${item.dayFull}, ${item.dateLabel}, ${item.puzzle.title}${done ? ', solved' : ''}`}
              disabled={disabled} onPress={() => onChoose(index)}
              style={({ pressed }) => [
                styles.dayTab,
                { width: tabWidth },
                compact && styles.dayTabCompact,
                done && !active && styles.dayTabSolved,
                item.isToday && !active && styles.dayTabToday,
                active && styles.dayTabActive,
                pressed && styles.pressed,
              ]}>
              <Text allowFontScaling={false} numberOfLines={1} style={[styles.dayShort, item.isToday && !active && styles.dayShortToday, active && styles.dayShortActive]}>
                {item.dayShort.toUpperCase()}
              </Text>
              <Text allowFontScaling={false} numberOfLines={1} style={[styles.dayNum, done && !active && styles.dayNumSolved, active && styles.dayNumActive]}>
                {item.dayNumber === 1 ? item.dateLabel : item.dayNumber}
              </Text>
              <View style={styles.dayStatus}>
                {done ? (
                  <Text allowFontScaling={false} style={[styles.dayCheck, active && styles.dayCheckActive]}>✓</Text>
                ) : item.isToday ? (
                  <View style={[styles.todayDot, active && styles.todayDotActive]} />
                ) : null}
              </View>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

function WordCard({ word, styles }: { word: WordOfTheDay; styles: Styles }) {
  return (
    <ScrollView style={styles.wordCard} contentContainerStyle={styles.wordBody}>
      <View>
        <Text testID="word-of-the-day" style={styles.wordName}>{word.word}</Text>
        <Text style={styles.wordMeta}>{word.partOfSpeech}  ·  {word.pronunciation}</Text>
      </View>
      <Text style={styles.wordMeaning}>{word.meaning}</Text>
      <Text style={styles.wordExample}>“{word.example}”</Text>
      <View style={styles.wordOrigin}>
        <Text style={styles.brandKicker}>DID YOU KNOW?</Text>
        <Text style={styles.wordOriginText}>{word.origin}</Text>
      </View>
    </ScrollView>
  );
}

function Board({ puzzle, selection, letters, marks, size, solved, styles, onPick }: {
  puzzle: Puzzle; selection: Selection; letters: Letters; marks: number[]; size: number; solved: boolean; styles: Styles; onPick: (cell: number) => void;
}) {
  return (
    <View style={styles.boardFrame}>
      {puzzle.rows.map((_, row) => (
        <View key={row} style={styles.boardRow}>
          {puzzle.tiles.slice(row * puzzle.width, (row + 1) * puzzle.width).map((tile, column) => {
            const cell = row * puzzle.width + column;
            return tile ? (
              <BoardTile key={cell} cell={cell} row={row} column={column} number={tile.number} letter={letters[cell]} size={size}
                current={!solved && cell === selection.cell} inEntry={!solved && selection.entry.cells.includes(cell)}
                marked={marks.includes(cell)} solved={solved} styles={styles} onPick={onPick} />
            ) : <View key={cell} style={{ width: size, height: size }} />;
          })}
        </View>
      ))}
    </View>
  );
}

/** Memoized, so a key press only redraws the squares it changes. */
const BoardTile = memo(function BoardTile({ cell, row, column, number, letter, size, current, inEntry, marked, solved, styles, onPick }: {
  cell: number; row: number; column: number; number: number | undefined; letter: string | undefined; size: number;
  current: boolean; inEntry: boolean; marked: boolean; solved: boolean; styles: Styles; onPick: (cell: number) => void;
}) {
  return (
    <Pressable testID={`cell-${cell}`} disabled={solved} onPress={() => onPick(cell)} accessibilityRole="button"
      accessibilityState={{ selected: current, disabled: solved }}
      accessibilityLabel={`${number ? `Number ${number}, ` : ''}row ${row + 1}, column ${column + 1}, ${letter || 'empty'}${marked ? ', incorrect' : ''}`}
      style={[styles.tile, { width: size, height: size }, inEntry && styles.tileInEntry, solved && styles.tileSolved, current && styles.tileCurrent, marked && styles.tileWrong, marked && current && styles.tileWrongCurrent]}>
      {number !== undefined && (
        <Text allowFontScaling={false} style={[styles.tileNumber, { fontSize: Math.max(7, Math.min(11, Math.round(size * 0.27))) }, current && !marked && styles.tileCurrentText]}>
          {number}
        </Text>
      )}
      {letter ? (
        <Text allowFontScaling={false} style={[styles.tileLetter, { fontSize: Math.round(size * 0.54), paddingTop: Math.round(size * 0.16) }, current && !marked && styles.tileCurrentText, marked && styles.feedbackError, marked && current && styles.tileWrongCurrentText]}>
          {letter}
        </Text>
      ) : null}
      {marked && <View style={styles.errorMark} />}
    </Pressable>
  );
});

function Arrow({ direction, onPress, styles }: { direction: -1 | 1; onPress: () => void; styles: Styles }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={direction < 0 ? 'Previous clue' : 'Next clue'} onPress={onPress}
      style={({ pressed }) => [styles.arrow, pressed && styles.pressed]}>
      <Text style={styles.arrowGlyph}>{direction < 0 ? '‹' : '›'}</Text>
    </Pressable>
  );
}

function SmallButton({ label, onPress, styles }: { label: string; onPress: () => void; styles: Styles }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.smallButton, pressed && styles.pressed]}>
      <Text style={styles.smallButtonLabel}>{label}</Text>
    </Pressable>
  );
}

function Keyboard({ compact, onLetter, onErase, onNext, styles }: { compact: boolean; onLetter: (letter: string) => void; onErase: () => void; onNext: () => void; styles: Styles }) {
  const rows = ['QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM'];
  return (
    <View style={[styles.keyboard, compact && styles.keyboardCompact]}>
      {rows.map((row, index) => (
        <View key={row} style={[styles.keyRow, index === 1 && styles.middleKeyRow]}>
          {index === 2 && <Key label="›" name="Next clue" action onPress={onNext} compact={compact} styles={styles} />}
          {Array.from(row, (letter) => <Key key={letter} label={letter} onPress={() => onLetter(letter)} compact={compact} styles={styles} />)}
          {index === 2 && <Key label="⌫" name="Delete letter" action onPress={onErase} compact={compact} styles={styles} />}
        </View>
      ))}
    </View>
  );
}

function Key({ label, name, onPress, action, compact, styles }: { label: string; name?: string; onPress: () => void; action?: boolean; compact: boolean; styles: Styles }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={name ?? label} testID={action ? undefined : `key-${label}`} onPress={onPress}
      style={({ pressed }) => [styles.key, compact && styles.keyCompact, action && styles.keyAction, pressed && styles.keyPressed]}>
      <Text allowFontScaling={false} style={[styles.keyLabel, action && styles.keyActionLabel]}>{label}</Text>
    </Pressable>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.paper },
    main: { flex: 1, width: '100%', maxWidth: MAX_WIDTH, alignSelf: 'center' },
    masthead: { flexDirection: 'row', gap: 10, alignItems: 'center', paddingTop: 6, paddingBottom: 10, marginRight: 56 },
    mastheadCompact: { paddingTop: 3, paddingBottom: 6 },
    mark: { width: 36, height: 36, borderRadius: 11, backgroundColor: colors.markBg, justifyContent: 'center', alignItems: 'center', gap: 2 },
    markRow: { flexDirection: 'row', gap: 2 },
    markCream: { width: 7, height: 7, backgroundColor: colors.markCream, borderRadius: 1 },
    markGold: { width: 7, height: 7, backgroundColor: colors.gold, borderRadius: 1 },
    markEmpty: { width: 7, height: 7 },
    brand: { flex: 1, flexShrink: 1 },
    brandKicker: { fontFamily: sans, color: colors.muted, fontWeight: '800', fontSize: 9, letterSpacing: 1.65 },
    brandTitle: { fontFamily: serif, fontSize: 27, lineHeight: 31, fontWeight: '700', color: colors.pine },
    gearButton: { width: 38, height: 38, borderRadius: 11, backgroundColor: colors.smallButton, alignItems: 'center', justifyContent: 'center' },
    dayWrap: { alignSelf: 'center', backgroundColor: colors.dayWrap, borderRadius: 14, overflow: 'hidden' },
    dayRow: { gap: DAY_GAP, padding: STRIP_PADDING },
    dayTab: { minHeight: 48, paddingVertical: 4, paddingHorizontal: 2, alignItems: 'center', justifyContent: 'center', gap: 1, borderRadius: 10 },
    dayTabCompact: { minHeight: 44, paddingVertical: 3 },
    dayTabToday: { backgroundColor: colors.dayTabToday, borderWidth: 1, borderColor: colors.dayTabTodayBorder },
    dayTabSolved: { backgroundColor: colors.dayTabSolved },
    dayTabActive: { backgroundColor: colors.activeTabBg },
    dayShort: { fontFamily: sans, fontWeight: '800', fontSize: 9, letterSpacing: 0.4, color: colors.muted, includeFontPadding: false },
    dayShortToday: { color: colors.amber },
    dayShortActive: { color: colors.dayShortActive },
    dayNum: { fontFamily: sans, fontVariant: ['tabular-nums'], fontWeight: '800', fontSize: 13, color: colors.pine, includeFontPadding: false },
    dayNumSolved: { color: colors.dayNumSolved },
    dayNumActive: { color: colors.activeTabText },
    dayStatus: { height: 10, justifyContent: 'center' },
    dayCheck: { fontFamily: sans, fontSize: 9, lineHeight: 10, fontWeight: '800', color: colors.dayNumSolved, includeFontPadding: false },
    dayCheckActive: { color: colors.activeTabSolvedText },
    todayDot: { width: 4, height: 4, borderRadius: 2, backgroundColor: colors.todayDot },
    todayDotActive: { backgroundColor: colors.todayDotActive },
    body: { flex: 1 },
    puzzleScroll: { flex: 1 },
    bodyContent: { flexGrow: 1, paddingTop: 9, paddingBottom: 8, gap: 8 },
    bodyCompact: { paddingTop: 6, paddingBottom: 6, gap: 6 },
    puzzleHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    puzzleIntro: { flex: 1 },
    dayMeta: { fontFamily: sans, color: colors.muted, fontWeight: '800', fontSize: 10, lineHeight: 16, letterSpacing: 1.1, marginTop: 1 },
    dayMetaToday: { color: colors.amber },
    puzzleTitle: { fontFamily: serif, fontSize: 24, fontWeight: '700', color: colors.pine },
    puzzleTitleCompact: { fontSize: 21 },
    message: { fontFamily: sans, position: 'absolute', left: 0, right: 0, top: 1, fontSize: 12, lineHeight: 16, color: colors.pine, fontWeight: '700' },
    iconGlyph: { fontFamily: sans, color: colors.pine, fontSize: 18, fontWeight: '800', includeFontPadding: false },
    starGlyph: { color: colors.amber, fontSize: 21 },
    boardArea: { flexGrow: 1, justifyContent: 'center' },
    boardFrame: { alignSelf: 'center', backgroundColor: colors.boardFrame, padding: 1, borderRadius: 4, overflow: 'hidden' },
    boardRow: { flexDirection: 'row' },
    tile: { backgroundColor: colors.white, borderWidth: 0.5, borderColor: colors.tileBorder, justifyContent: 'center', alignItems: 'center' },
    tileInEntry: { backgroundColor: colors.sage },
    tileCurrent: { backgroundColor: colors.gold },
    tileSolved: { backgroundColor: colors.tileSolved },
    tileWrong: { backgroundColor: colors.blush },
    tileWrongCurrent: { backgroundColor: colors.blushCurrent },
    tileNumber: { fontFamily: sans, position: 'absolute', left: 2, top: 1, color: colors.pine, fontWeight: '600', includeFontPadding: false },
    tileLetter: { fontFamily: sans, width: '100%', textAlign: 'center', color: colors.pine, fontWeight: '700', includeFontPadding: false },
    tileCurrentText: { color: colors.tileCurrentText },
    tileWrongCurrentText: { color: colors.tileWrongCurrentText },
    errorMark: { width: 5, height: 5, borderRadius: 3, position: 'absolute', right: 3, bottom: 3, backgroundColor: colors.red },
    clueCard: { flexDirection: 'row', alignItems: 'center', minHeight: 60, marginBottom: 8, borderRadius: 13, borderColor: colors.line, borderWidth: 1, backgroundColor: colors.white },
    clueCardCompact: { minHeight: 54, marginBottom: 6 },
    clueContent: { flex: 1, alignSelf: 'stretch', justifyContent: 'center', gap: 2, marginVertical: 2, paddingVertical: 5, paddingHorizontal: 6, borderRadius: 9 },
    clueContentPressed: { backgroundColor: colors.cluePressed, opacity: 0.85 },
    clueText: { fontFamily: sans, color: colors.pine, fontSize: 15, lineHeight: 20, fontWeight: '600' },
    clueHint: { fontFamily: sans, color: colors.muted, fontSize: 11, lineHeight: 14 },
    arrow: { minWidth: 42, minHeight: 44, alignSelf: 'stretch', justifyContent: 'center', alignItems: 'center' },
    arrowGlyph: { fontFamily: sans, color: colors.pine, fontSize: 30, lineHeight: 33, fontWeight: '400', includeFontPadding: false },
    smallButton: { minHeight: 42, borderRadius: 9, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 10, backgroundColor: colors.smallButton },
    smallButtonLabel: { fontFamily: sans, color: colors.pine, fontSize: 12, fontWeight: '800' },
    feedbackError: { color: colors.red },
    keyboard: { backgroundColor: colors.keyboard, borderTopWidth: 1, borderColor: colors.line, gap: 5, paddingHorizontal: 6, paddingTop: 8, paddingBottom: 5 },
    keyboardCompact: { paddingTop: 5, paddingBottom: 3, gap: 4 },
    keyRow: { flexDirection: 'row', gap: 4 },
    middleKeyRow: { marginHorizontal: '4.8%' },
    key: { flex: 1, minHeight: 43, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.white, borderRadius: 7, borderBottomWidth: 2, borderColor: colors.keyBorder },
    keyCompact: { minHeight: 37 },
    keyAction: { flex: 1.45, backgroundColor: colors.keyAction },
    keyPressed: { backgroundColor: colors.gold },
    keyLabel: { fontFamily: sans, width: '100%', textAlign: 'center', color: colors.pine, fontSize: 16, fontWeight: '700', includeFontPadding: false },
    keyActionLabel: { fontSize: 21 },
    pressed: { opacity: 0.64 },
    winCard: { flexDirection: 'row', gap: 12, alignItems: 'center', padding: 13, backgroundColor: colors.winCardBg, borderRadius: 13 },
    winBadge: { width: 37, height: 37, borderRadius: 19, backgroundColor: colors.winBadgeBg, alignItems: 'center', justifyContent: 'center' },
    winBadgeText: { fontFamily: sans, color: colors.winBadgeText, fontSize: 21, fontWeight: '800' },
    winText: { flex: 1 },
    winTitle: { color: colors.winCardTitle, fontFamily: serif, fontSize: 22, fontWeight: '700' },
    winCopy: { fontFamily: sans, color: colors.winCardCopy, fontSize: 13, marginTop: 2 },
    winActions: { flexDirection: 'row', justifyContent: 'space-between', gap: 10 },
    primaryButton: { backgroundColor: colors.primaryBtnBg, alignItems: 'center', justifyContent: 'center', borderRadius: 10, paddingHorizontal: 14, minHeight: 44 },
    primaryLabel: { fontFamily: sans, fontSize: 14, fontWeight: '800', color: colors.primaryBtnText },
    overlay: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: colors.overlay, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 55 },
    sheet: { backgroundColor: colors.paper, borderRadius: 19, padding: 17, width: '100%', maxWidth: 440, maxHeight: '84%' },
    sheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12, gap: 9 },
    sheetTitles: { flex: 1 },
    sheetTitle: { fontFamily: serif, fontSize: 28, fontWeight: '700', color: colors.pine },
    directionTabs: { flexDirection: 'row', gap: 6, paddingBottom: 9 },
    directionTab: { flex: 1, minHeight: 40, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.keyboard, borderRadius: 8 },
    directionTabActive: { backgroundColor: colors.activeTabBg },
    directionLabel: { fontFamily: sans, fontSize: 13, fontWeight: '800', color: colors.pine },
    directionLabelActive: { color: colors.activeTabText },
    wordCard: { flexGrow: 0, flexShrink: 1 },
    wordBody: { gap: 12 },
    wordName: { fontFamily: serif, fontSize: 34, lineHeight: 42, fontWeight: '700', color: colors.amber },
    wordMeta: { fontFamily: sans, fontSize: 13, lineHeight: 18, color: colors.muted, fontWeight: '600' },
    wordMeaning: { fontFamily: sans, fontSize: 17, lineHeight: 24, color: colors.pine, fontWeight: '600' },
    wordExample: { fontFamily: serif, fontSize: 16, lineHeight: 23, fontStyle: 'italic', color: colors.muted },
    wordOrigin: { gap: 5, padding: 12, borderRadius: 12, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line },
    wordOriginText: { fontFamily: sans, fontSize: 14, lineHeight: 20, color: colors.pine },
    restartCopy: { fontFamily: sans, color: colors.muted, fontSize: 15, lineHeight: 21 },
    restartButton: { marginTop: 16, alignSelf: 'stretch' },
    settingsBody: { gap: 14, paddingTop: 2 },
    settingSection: { gap: 8 },
    settingLabel: { fontFamily: sans, fontSize: 15, fontWeight: '700', color: colors.pine },
    settingDescription: { fontFamily: sans, fontSize: 12, lineHeight: 17, color: colors.muted, marginTop: 2 },
    settingToggleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 14, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 12, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line },
    settingToggleText: { flex: 1 },
    toggleTrack: { width: 48, height: 28, borderRadius: 14, backgroundColor: colors.toggleTrackOff, padding: 3, justifyContent: 'center' },
    toggleTrackOn: { backgroundColor: colors.toggleTrackOn },
    toggleThumb: { width: 22, height: 22, borderRadius: 11, backgroundColor: colors.toggleThumb },
    toggleThumbOn: { alignSelf: 'flex-end' },
  });
}

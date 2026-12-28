import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Animated, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { haptics, useGamePaused, usePersistentState, useSafeAreaInsets } from '@wylnn/sdk';
import { Celebration } from './Celebration';
import {
  advance,
  buildWeeklySchedule,
  erase,
  formatLocalDateKey,
  isSolved,
  openEntry,
  selectTile,
  wrongCells,
} from './crossword';
import type { Direction, Entry, Letters, Puzzle, Selection } from './crossword';
import { dailyPuzzleSpecs } from './puzzles';
import { themes } from './theme';
import type { ThemeColors, ThemeMode } from './theme';

const empty: Letters = {};
type Save = { selectedDate?: string; boards: Record<string, Letters> };
type Settings = { theme: ThemeMode; autoCheck: boolean; knowsDirection?: boolean };
type Message = { text: string; error?: boolean };
type Overlay = 'clues' | 'restart' | 'settings' | null;

const serif = Platform.select({ ios: 'Georgia', android: 'serif', default: 'serif' });
const sans = Platform.select({ ios: 'System', android: 'sans-serif', default: 'sans-serif' });
const digits = (value: number) => String(value).padStart(2, '0');
const clueLabel = (entry: Entry) => `${entry.number} ${entry.direction}`;

export function Game() {
  const insets = useSafeAreaInsets();
  const paused = useGamePaused();
  const { height, width } = useWindowDimensions();
  const [todayKey, setTodayKey] = useState(() => formatLocalDateKey(new Date()));
  const [save, setSave, loaded] = usePersistentState<Save>('crossword-weekly-v1', { boards: {} });
  const [settings, setSettings, settingsLoaded] = usePersistentState<Settings>('crossword-settings-v1', {
    theme: 'light',
    autoCheck: false,
  });
  const [cursor, setCursor] = useState<{ dateKey: string; selection: Selection } | null>(null);
  const [marks, setMarks] = useState<number[]>([]);
  const [feedback, setFeedback] = useState<Message | null>(null);
  const [overlay, setOverlay] = useState<Overlay>(null);
  const [clueDirection, setClueDirection] = useState<Direction>('Across');
  const [bodyHeight, setBodyHeight] = useState(0);
  const [headerHeight, setHeaderHeight] = useState(68);
  const [celebrationId, setCelebrationId] = useState(0);

  const themeMode: ThemeMode = settings.theme === 'dark' ? 'dark' : 'light';
  const theme = themes[themeMode];
  const styles = useMemo(() => createStyles(theme), [theme]);

  const schedule = useMemo(() => {
    const [year, month, dayOfMonth] = todayKey.split('-').map(Number);
    return buildWeeklySchedule(dailyPuzzleSpecs, new Date(year!, month! - 1, dayOfMonth!, 12, 0, 0, 0));
  }, [todayKey]);

  const savedIndex = save.selectedDate ? schedule.findIndex((item) => item.dateKey === save.selectedDate) : -1;
  const dayIndex = savedIndex >= 0 ? savedIndex : 0;
  const day = schedule[dayIndex]!;
  const puzzle = day.puzzle;
  const letters = save.boards[day.dateKey] ?? empty;
  const selection = cursor?.dateKey === day.dateKey ? cursor.selection : openEntry(puzzle.entries[0]!, letters);
  const filled = puzzle.tiles.filter((tile, cell) => tile && letters[cell]).length;
  const solved = isSolved(puzzle, letters);
  const activeMarks = useMemo(
    () => (settings.autoCheck ? wrongCells(puzzle, letters) : marks),
    [settings.autoCheck, puzzle, letters, marks],
  );
  const complete = schedule.map((item) => isSolved(item.puzzle, save.boards[item.dateKey] ?? empty));
  const allSolved = complete.every(Boolean);
  const nextDayOffset = [...complete.slice(dayIndex + 1), ...complete.slice(0, dayIndex)]
    .findIndex((done) => !done);
  const dayMeta = `${day.isToday ? 'TODAY · ' : ''}${puzzle.dayShort.toUpperCase()}, ${day.dateLabel.toUpperCase()} · ${puzzle.difficulty.toUpperCase()}`;

  const compact = height - insets.top - insets.bottom < 670;
  const side = width < 365 ? 12 : 18;
  const contentWidth = width - insets.left - insets.right - side * 2;
  const gridFull = !solved && filled === puzzle.total;
  const showHint = settingsLoaded && !settings.knowsDirection;
  // What a full clue card (three lines), the gaps and the padding take from the height, next to the puzzle header.
  const reserved = headerHeight + (compact ? 110 : 124);
  const heightBudget = bodyHeight ? bodyHeight - reserved : contentWidth;
  const cellSize = Math.floor(Math.min(
    (contentWidth - 2) / puzzle.width,
    Math.max(compact ? 30 : 34, (heightBudget - 2) / puzzle.height),
    56,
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

  function move(offset: number) {
    if (paused || solved || !loaded) return;
    const at = puzzle.entries.indexOf(selection.entry);
    const next = (at + offset + puzzle.entries.length) % puzzle.entries.length;
    select(openEntry(puzzle.entries[next]!, letters));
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
    setSave((previous) => ({ ...previous, selectedDate: target.dateKey }));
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
            <Text style={styles.brandKicker}>7-DAY EXPERT CHALLENGE</Text>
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

        <View style={[styles.dayWrap, { marginHorizontal: side }]} accessibilityRole="tablist">
          {schedule.map((item, index) => {
            const active = index === dayIndex;
            const done = complete[index] ?? false;
            return (
              <Pressable key={item.dateKey} testID={`day-${item.dateKey}`} accessibilityRole="tab"
                accessibilityState={{ selected: active, disabled: !loaded }}
                accessibilityLabel={`${item.isToday ? 'Today, ' : ''}${item.puzzle.dayFull}, ${item.dateLabel}, ${item.puzzle.title}${done ? ', solved' : ''}`}
                disabled={!loaded} onPress={() => chooseDay(index)}
                style={({ pressed }) => [
                  styles.dayTab,
                  compact && styles.dayTabCompact,
                  done && !active && styles.dayTabSolved,
                  item.isToday && !active && styles.dayTabToday,
                  active && styles.dayTabActive,
                  pressed && styles.pressed,
                ]}>
                <Text allowFontScaling={false} numberOfLines={1} style={[styles.dayShort, item.isToday && !active && styles.dayShortToday, active && styles.dayShortActive]}>
                  {item.puzzle.dayShort.toUpperCase()}
                </Text>
                <Text allowFontScaling={false} numberOfLines={1} style={[styles.dayNum, done && !active && styles.dayNumSolved, active && styles.dayNumActive, active && done && styles.dayNumActiveSolved]}>
                  {done ? '✓' : item.dayNumber}
                </Text>
                <View style={[styles.todayDot, !item.isToday && styles.todayDotHidden, active && item.isToday && styles.todayDotActive]} />
              </Pressable>
            );
          })}
        </View>

        <View style={styles.body} onLayout={(event) => setBodyHeight(event.nativeEvent.layout.height)}>
          <ScrollView key={day.dateKey} showsVerticalScrollIndicator={false} contentContainerStyle={[styles.bodyContent, { paddingHorizontal: side }, compact && styles.bodyCompact]}>
            <View onLayout={(event) => setHeaderHeight(event.nativeEvent.layout.height)}>
              <View style={styles.puzzleHeader}>
                <View style={styles.puzzleIntro}>
                  <Text style={[styles.dayMeta, day.isToday && styles.dayMetaToday]}>{dayMeta}</Text>
                  <Text accessibilityRole="header" style={[styles.puzzleTitle, compact && styles.puzzleTitleCompact]}>{puzzle.title}</Text>
                </View>
                {!solved && (
                  <>
                    {!settings.autoCheck && (
                      <IconButton testID="check-button" label="Check letters" onPress={check} styles={styles} active={gridFull && !activeMarks.length}>
                        <Text allowFontScaling={false} style={[styles.checkGlyph, gridFull && !activeMarks.length && styles.tileCurrentText]}>✓</Text>
                      </IconButton>
                    )}
                    <IconButton testID="clues-button" label="All clues" styles={styles}
                      onPress={() => { setClueDirection(selection.entry.direction); setOverlay('clues'); haptics.selection(); }}>
                      <ListIcon color={theme.pine} />
                    </IconButton>
                  </>
                )}
              </View>
              <StatusLine subtitle={puzzle.subtitle} message={message} styles={styles} />
            </View>

            <View style={styles.boardArea}>
              <Board puzzle={puzzle} selection={selection} letters={letters} marks={activeMarks} size={cellSize} solved={solved}
                styles={styles} onPick={pick} />
            </View>

            {solved ? (
              <View style={styles.winCard} accessibilityLiveRegion="polite">
                <View style={styles.winBadge}><Text style={styles.winBadgeText}>✓</Text></View>
                <View style={styles.winText}>
                  <Text style={styles.winTitle}>{allSolved ? 'Week complete!' : 'Puzzle solved!'}</Text>
                  <Text style={styles.winCopy}>{allSolved ? 'All 7 expert challenges solved.' : `${puzzle.dayFull}’s expert grid is in the books.`}</Text>
                </View>
              </View>
            ) : (
              <View style={styles.clueCard}>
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

            {solved && (
              <View style={styles.winActions}>
                <SmallButton label="Play again" onPress={() => setOverlay('restart')} styles={styles} />
                {!allSolved && nextDayOffset >= 0 && (
                  <Pressable accessibilityRole="button" onPress={() => chooseDay((dayIndex + nextDayOffset + 1) % schedule.length)}
                    style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}>
                    <Text style={styles.primaryLabel}>Next day  ›</Text>
                  </Pressable>
                )}
              </View>
            )}
          </ScrollView>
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
                  {overlay === 'settings'
                    ? 'PREFERENCES'
                    : `${puzzle.dayShort.toUpperCase()}, ${day.dateLabel.toUpperCase()}  ·  DAY ${digits(dayIndex + 1)} / ${digits(schedule.length)}`}
                </Text>
                <Text accessibilityRole="header" style={styles.sheetTitle}>
                  {overlay === 'clues' ? 'All clues' : overlay === 'settings' ? 'Settings' : 'Play again?'}
                </Text>
              </View>
              <SmallButton label="Close" onPress={() => setOverlay(null)} styles={styles} />
            </View>
            {overlay === 'clues' ? (
              <>
                <View style={styles.directionTabs}>
                  {(['Across', 'Down'] as const).map((direction) => (
                    <Pressable key={direction} accessibilityRole="tab" accessibilityState={{ selected: clueDirection === direction }}
                      style={[styles.directionTab, clueDirection === direction && styles.directionTabActive]} onPress={() => setClueDirection(direction)}>
                      <Text style={[styles.directionLabel, clueDirection === direction && styles.directionLabelActive]}>{direction}</Text>
                    </Pressable>
                  ))}
                </View>
                <ScrollView key={clueDirection} style={styles.clueList}>
                  {puzzle.groups[clueDirection].map((entry) => (
                    <Pressable key={entry.id} accessibilityRole="button" accessibilityState={{ selected: entry === selection.entry }}
                      accessibilityLabel={`${clueLabel(entry)}, ${entry.clue}, ${entry.cells.length} letters`}
                      onPress={() => { select(openEntry(entry, letters)); setOverlay(null); haptics.selection(); }}
                      style={({ pressed }) => [styles.clueRow, entry === selection.entry && styles.clueRowActive, pressed && styles.pressed]}>
                      <Text style={styles.rowNumber}>{entry.number}</Text>
                      <Text style={styles.rowClue}>{entry.clue}</Text>
                      <Text style={styles.rowLength}>{entry.cells.length}</Text>
                    </Pressable>
                  ))}
                </ScrollView>
              </>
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

function ListIcon({ color }: { color: string }) {
  return (
    <View style={{ width: 18, gap: 3 }} accessible={false}>
      {[0, 1, 2].map((row) => (
        <View key={row} style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
          <View style={{ width: 3, height: 3, borderRadius: 1.5, backgroundColor: color }} />
          <View style={{ flex: 1, height: 2, borderRadius: 1, backgroundColor: color }} />
        </View>
      ))}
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

/** The subtitle, which gives its place to a message for as long as there is one. It keeps its height, so the board stays still. */
function StatusLine({ subtitle, message, styles }: { subtitle: string; message: Message | null; styles: Styles }) {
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
      <Animated.Text style={[styles.subtitle, { opacity: shown.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }) }]}>{subtitle}</Animated.Text>
      <Animated.Text accessibilityLiveRegion="polite" accessibilityElementsHidden={!visible} importantForAccessibility={visible ? 'auto' : 'no-hide-descendants'}
        style={[styles.subtitle, styles.message, last?.error && styles.feedbackError, { opacity: shown }]}>
        {last?.text}
      </Animated.Text>
    </View>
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
            const current = !solved && cell === selection.cell;
            const inEntry = !solved && selection.entry.cells.includes(cell);
            const marked = marks.includes(cell);
            return tile ? (
              <Pressable key={cell} testID={`cell-${cell}`} disabled={solved} onPress={() => onPick(cell)} accessibilityRole="button"
                accessibilityState={{ selected: current, disabled: solved }}
                accessibilityLabel={`${tile.number ? `Number ${tile.number}, ` : ''}row ${row + 1}, column ${column + 1}, ${letters[cell] || 'empty'}${marked ? ', incorrect' : ''}`}
                style={[styles.tile, { width: size, height: size }, inEntry && styles.tileInEntry, solved && styles.tileSolved, current && styles.tileCurrent, marked && styles.tileWrong, marked && current && styles.tileWrongCurrent]}>
                {tile.number !== undefined && (
                  <Text allowFontScaling={false} style={[styles.tileNumber, { fontSize: size < 35 ? 9 : 11 }, current && !marked && styles.tileCurrentText]}>
                    {tile.number}
                  </Text>
                )}
                {letters[cell] ? (
                  <Text allowFontScaling={false} style={[styles.tileLetter, { fontSize: Math.round(size * 0.48) }, current && !marked && styles.tileCurrentText, marked && styles.feedbackError, marked && current && styles.tileWrongCurrentText]}>
                    {letters[cell]}
                  </Text>
                ) : null}
                {marked && <View style={styles.errorMark} />}
              </Pressable>
            ) : <View key={cell} style={{ width: size, height: size }} />;
          })}
        </View>
      ))}
    </View>
  );
}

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
    main: { flex: 1, width: '100%', maxWidth: 500, alignSelf: 'center' },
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
    dayWrap: { flexDirection: 'row', gap: 3, backgroundColor: colors.dayWrap, borderRadius: 14, padding: 4 },
    dayTab: { flex: 1, minHeight: 48, paddingVertical: 4, paddingHorizontal: 2, alignItems: 'center', justifyContent: 'center', gap: 2, borderRadius: 10 },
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
    dayNumActiveSolved: { color: colors.activeTabSolvedText },
    todayDot: { width: 4, height: 4, borderRadius: 2, backgroundColor: colors.todayDot },
    todayDotActive: { backgroundColor: colors.todayDotActive },
    todayDotHidden: { opacity: 0 },
    body: { flex: 1 },
    bodyContent: { flexGrow: 1, paddingTop: 12, paddingBottom: 10, gap: 10 },
    bodyCompact: { paddingTop: 8, paddingBottom: 6, gap: 7 },
    puzzleHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    puzzleIntro: { flex: 1 },
    dayMeta: { fontFamily: sans, color: colors.muted, fontWeight: '800', fontSize: 10, letterSpacing: 1.1, marginBottom: 1 },
    dayMetaToday: { color: colors.amber },
    puzzleTitle: { fontFamily: serif, fontSize: 24, fontWeight: '700', color: colors.pine },
    puzzleTitleCompact: { fontSize: 21 },
    subtitle: { fontFamily: sans, fontSize: 12, lineHeight: 16, color: colors.muted, marginTop: 2 },
    message: { position: 'absolute', left: 0, right: 0, top: 0, color: colors.pine, fontWeight: '700' },
    checkGlyph: { fontFamily: sans, color: colors.pine, fontSize: 18, fontWeight: '800', includeFontPadding: false },
    boardArea: { flexGrow: 1, justifyContent: 'center' },
    boardFrame: { alignSelf: 'center', backgroundColor: colors.boardFrame, padding: 1, borderRadius: 4, overflow: 'hidden' },
    boardRow: { flexDirection: 'row' },
    tile: { backgroundColor: colors.white, borderWidth: 0.5, borderColor: colors.tileBorder, justifyContent: 'center', alignItems: 'center' },
    tileInEntry: { backgroundColor: colors.sage },
    tileCurrent: { backgroundColor: colors.gold },
    tileSolved: { backgroundColor: colors.tileSolved },
    tileWrong: { backgroundColor: colors.blush },
    tileWrongCurrent: { backgroundColor: colors.blushCurrent },
    tileNumber: { fontFamily: sans, position: 'absolute', left: 3, top: 1, color: colors.pine, fontWeight: '600', includeFontPadding: false },
    tileLetter: { fontFamily: sans, width: '100%', textAlign: 'center', color: colors.pine, paddingTop: 4, fontWeight: '700', includeFontPadding: false },
    tileCurrentText: { color: colors.tileCurrentText },
    tileWrongCurrentText: { color: colors.tileWrongCurrentText },
    errorMark: { width: 5, height: 5, borderRadius: 3, position: 'absolute', right: 3, bottom: 3, backgroundColor: colors.red },
    clueCard: { flexDirection: 'row', alignItems: 'center', minHeight: 70, borderRadius: 13, borderColor: colors.line, borderWidth: 1, backgroundColor: colors.white },
    clueContent: { flex: 1, alignSelf: 'stretch', justifyContent: 'center', gap: 4, marginVertical: 4, paddingVertical: 6, paddingHorizontal: 6, borderRadius: 9 },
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
    clueList: { flexGrow: 0, flexShrink: 1 },
    clueRow: { flexDirection: 'row', alignItems: 'center', gap: 9, paddingVertical: 9, paddingHorizontal: 7, minHeight: 43, borderBottomWidth: 1, borderColor: colors.line },
    clueRowActive: { backgroundColor: colors.sage, borderRadius: 6 },
    rowNumber: { fontFamily: sans, width: 23, color: colors.pine, fontSize: 12, fontWeight: '800' },
    rowClue: { fontFamily: sans, flex: 1, color: colors.pine, fontSize: 14, lineHeight: 19 },
    rowLength: { fontFamily: sans, color: colors.muted, fontSize: 12, fontWeight: '600' },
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

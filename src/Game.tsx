import { useEffect, useMemo, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { haptics, useGamePaused, usePersistentState, useSafeAreaInsets } from '@wylnn/sdk';
import {
  advance,
  buildWeeklySchedule,
  erase,
  formatLocalDateKey,
  isSolved,
  openEntry,
  selectTile,
  toggleDirection,
  wrongCells,
} from './crossword';
import type { Direction, Entry, Letters, Puzzle, Selection } from './crossword';
import { dailyPuzzleSpecs } from './puzzles';

const empty: Letters = {};
type Save = { selectedDate?: string; boards: Record<string, Letters> };
type Overlay = 'clues' | 'restart' | null;

const colors = {
  paper: '#F8F6EE', white: '#FFFDF7', pine: '#18392E', muted: '#4F665A',
  line: '#D6DBCD', sage: '#DFEADB', keyboard: '#E8EDE1', gold: '#F3CC78',
  amber: '#9A6914', blush: '#F7DED6', red: '#8F3B30',
};
const serif = Platform.select({ ios: 'Georgia', android: 'serif', default: 'serif' });
const digits = (value: number) => String(value).padStart(2, '0');
const clueLabel = (entry: Entry) => `${entry.number} ${entry.direction}`;

export function Game() {
  const insets = useSafeAreaInsets();
  const paused = useGamePaused();
  const { height, width } = useWindowDimensions();
  const [todayKey, setTodayKey] = useState(() => formatLocalDateKey(new Date()));
  const [save, setSave, loaded] = usePersistentState<Save>('crossword-weekly-v1', { boards: {} });
  const [cursor, setCursor] = useState<{ dateKey: string; selection: Selection } | null>(null);
  const [marks, setMarks] = useState<number[]>([]);
  const [feedback, setFeedback] = useState('');
  const [overlay, setOverlay] = useState<Overlay>(null);
  const [clueDirection, setClueDirection] = useState<Direction>('Across');
  const [bodyHeight, setBodyHeight] = useState(0);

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
  const complete = schedule.map((item) => isSolved(item.puzzle, save.boards[item.dateKey] ?? empty));
  const allSolved = complete.every(Boolean);
  const nextDayOffset = [...complete.slice(dayIndex + 1), ...complete.slice(0, dayIndex)]
    .findIndex((done) => !done);
  const dayMeta = `${day.isToday ? 'TODAY · ' : ''}${puzzle.dayShort.toUpperCase()}, ${day.dateLabel.toUpperCase()} · ${puzzle.difficulty.toUpperCase()}`;

  const compact = height - insets.top - insets.bottom < 670;
  const side = width < 365 ? 12 : 18;
  const contentWidth = width - insets.left - insets.right - side * 2;
  const gridLimit = Math.min(contentWidth, compact ? 278 : 324);
  const heightBudget = bodyHeight ? bodyHeight - (compact ? 202 : 222) : gridLimit;
  const cellSize = Math.floor(Math.min(
    (gridLimit - 2) / puzzle.width,
    Math.max(compact ? 30 : 34, (heightBudget - 2) / puzzle.height),
    52,
  ));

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

  function flipDirection() {
    if (paused || solved || !loaded) return;
    select(toggleDirection(puzzle, selection));
    haptics.selection();
  }

  function chooseDay(index: number) {
    if (paused || !loaded || index === dayIndex) return;
    const target = schedule[index];
    if (!target) return;
    setCursor(null);
    setMarks([]);
    setFeedback('');
    setOverlay(null);
    setSave((previous) => ({ ...previous, selectedDate: target.dateKey }));
    haptics.selection();
  }

  function storeBoard(next: Letters, nextSelection: Selection, changed: number) {
    setSave((previous) => ({ ...previous, boards: { ...previous.boards, [day.dateKey]: next } }));
    select(nextSelection);
    setMarks((previous) => previous.filter((cell) => cell !== changed));
    setFeedback('');
    if (isSolved(puzzle, next)) haptics.notify('success');
  }

  function type(letter: string) {
    if (paused || solved || !loaded) return;
    const next = { ...letters, [selection.cell]: letter };
    storeBoard(next, advance(puzzle, selection, next), selection.cell);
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
    setFeedback(!filled ? 'Enter a letter to check it.' : wrong.length ? `${wrong.length} ${wrong.length === 1 ? 'letter' : 'letters'} to revisit.` : 'All entered letters look good.');
    haptics.notify(wrong.length ? 'warning' : 'success');
  }

  function restart() {
    if (paused || !loaded) return;
    setSave((previous) => ({ ...previous, boards: { ...previous.boards, [day.dateKey]: {} } }));
    setCursor(null);
    setMarks([]);
    setFeedback('');
    setOverlay(null);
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
            <View style={styles.puzzleHeader}>
              <View style={styles.puzzleIntro}>
                <Text style={[styles.dayMeta, day.isToday && styles.dayMetaToday]}>{dayMeta}</Text>
                <Text accessibilityRole="header" style={[styles.puzzleTitle, compact && styles.puzzleTitleCompact]}>{puzzle.title}</Text>
                <Text style={styles.subtitle}>{puzzle.subtitle}</Text>
              </View>
              <View accessible accessibilityLabel={`${filled} of ${puzzle.total} squares filled`} style={styles.meter}>
                <Text style={styles.meterNumber}>{filled}<Text style={styles.meterTotal}> / {puzzle.total}</Text></Text>
                <View style={styles.meterTrack}><View style={[styles.meterFill, { width: `${filled / puzzle.total * 100}%` }]} /></View>
              </View>
            </View>

            <Board puzzle={puzzle} selection={selection} letters={letters} marks={marks} size={cellSize} solved={solved}
              onPick={(cell) => {
                if (paused || solved || !loaded) return;
                select(selectTile(puzzle, selection, cell));
                haptics.selection();
              }} />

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
                <Arrow direction={-1} onPress={() => move(-1)} />
                <Pressable
                  testID="active-clue-button"
                  accessibilityRole="button"
                  accessibilityLiveRegion="polite"
                  accessibilityState={{ disabled: !loaded }}
                  accessibilityLabel={`${clueLabel(selection.entry)}, ${selection.entry.cells.length} letters, ${selection.entry.clue}`}
                  accessibilityHint={`Switches to ${selection.entry.direction === 'Across' ? 'Down' : 'Across'} on the current square`}
                  disabled={!loaded}
                  onPress={flipDirection}
                  style={({ pressed }) => [styles.clueContent, pressed && styles.clueContentPressed]}>
                  <View style={styles.clueMetaRow}>
                    <View style={styles.directionBadge}>
                      <Text style={styles.clueMeta}>{clueLabel(selection.entry)}</Text>
                      <Text style={styles.directionSwitch} accessible={false}>⇄</Text>
                    </View>
                    <Text style={styles.clueLength}>{selection.entry.cells.length} letters</Text>
                  </View>
                  <Text testID="active-clue" style={styles.clueText}>{selection.entry.clue}</Text>
                </Pressable>
                <Arrow direction={1} onPress={() => move(1)} />
              </View>
            )}

            {solved ? (
              <View style={styles.winActions}>
                <SmallButton label="Play again" onPress={() => setOverlay('restart')} />
                {!allSolved && nextDayOffset >= 0 && (
                  <Pressable accessibilityRole="button" onPress={() => chooseDay((dayIndex + nextDayOffset + 1) % schedule.length)}
                    style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}>
                    <Text style={styles.primaryLabel}>Next day  ›</Text>
                  </Pressable>
                )}
              </View>
            ) : (
              <View style={styles.toolbar}>
                <SmallButton label="All clues" onPress={() => { setClueDirection(selection.entry.direction); setOverlay('clues'); }} />
                <Text accessibilityLiveRegion="polite" style={[styles.feedback, marks.length > 0 && styles.feedbackError]}>
                  {marks.length ? `${marks.length} ${marks.length === 1 ? 'letter' : 'letters'} to revisit.` : feedback || (filled === puzzle.total ? 'Grid full! Check for letters to revisit.' : 'Tap the clue or gold square to switch direction.')}
                </Text>
                <SmallButton label="Check" onPress={check} />
              </View>
            )}
          </ScrollView>
        </View>

        {!solved && <Keyboard compact={compact} onLetter={type} onErase={backspace} onNext={() => move(1)} />}
      </View>

      {overlay && (
        <View style={styles.overlay} accessibilityViewIsModal>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setOverlay(null)} accessible={false} />
          <View style={styles.sheet}>
            <View style={styles.sheetHeader}>
              <View style={styles.sheetTitles}>
                <Text style={styles.brandKicker}>{puzzle.dayShort.toUpperCase()}, {day.dateLabel.toUpperCase()}  ·  DAY {digits(dayIndex + 1)} / {digits(schedule.length)}</Text>
                <Text accessibilityRole="header" style={styles.sheetTitle}>{overlay === 'clues' ? 'All clues' : 'Play again?'}</Text>
              </View>
              <SmallButton label="Close" onPress={() => setOverlay(null)} />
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

function Board({ puzzle, selection, letters, marks, size, solved, onPick }: {
  puzzle: Puzzle; selection: Selection; letters: Letters; marks: number[]; size: number; solved: boolean; onPick: (cell: number) => void;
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
                {tile.number !== undefined && <Text allowFontScaling={false} style={[styles.tileNumber, { fontSize: size < 35 ? 9 : 11 }]}>{tile.number}</Text>}
                <Text allowFontScaling={false} style={[styles.tileLetter, { fontSize: Math.round(size * 0.48) }, marked && styles.feedbackError]}>{letters[cell] ?? ''}</Text>
                {marked && <View style={styles.errorMark} />}
              </Pressable>
            ) : <View key={cell} style={{ width: size, height: size }} />;
          })}
        </View>
      ))}
    </View>
  );
}

function Arrow({ direction, onPress }: { direction: -1 | 1; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={direction < 0 ? 'Previous clue' : 'Next clue'} onPress={onPress}
      style={({ pressed }) => [styles.arrow, pressed && styles.pressed]}>
      <Text style={styles.arrowGlyph}>{direction < 0 ? '‹' : '›'}</Text>
    </Pressable>
  );
}

function SmallButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.smallButton, pressed && styles.pressed]}>
      <Text style={styles.smallButtonLabel}>{label}</Text>
    </Pressable>
  );
}

function Keyboard({ compact, onLetter, onErase, onNext }: { compact: boolean; onLetter: (letter: string) => void; onErase: () => void; onNext: () => void }) {
  const rows = ['QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM'];
  return (
    <View style={[styles.keyboard, compact && styles.keyboardCompact]}>
      {rows.map((row, index) => (
        <View key={row} style={[styles.keyRow, index === 1 && styles.middleKeyRow]}>
          {index === 2 && <Key label="›" name="Next clue" action onPress={onNext} compact={compact} />}
          {Array.from(row, (letter) => <Key key={letter} label={letter} onPress={() => onLetter(letter)} compact={compact} />)}
          {index === 2 && <Key label="⌫" name="Delete letter" action onPress={onErase} compact={compact} />}
        </View>
      ))}
    </View>
  );
}

function Key({ label, name, onPress, action, compact }: { label: string; name?: string; onPress: () => void; action?: boolean; compact: boolean }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={name ?? label} testID={action ? undefined : `key-${label}`} onPress={onPress}
      style={({ pressed }) => [styles.key, compact && styles.keyCompact, action && styles.keyAction, pressed && styles.keyPressed]}>
      <Text allowFontScaling={false} style={[styles.keyLabel, action && styles.keyActionLabel]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.paper },
  main: { flex: 1, width: '100%', maxWidth: 500, alignSelf: 'center' },
  masthead: { flexDirection: 'row', gap: 10, alignItems: 'center', paddingTop: 6, paddingBottom: 10, marginRight: 56 },
  mastheadCompact: { paddingTop: 3, paddingBottom: 6 },
  mark: { width: 36, height: 36, borderRadius: 11, backgroundColor: colors.pine, justifyContent: 'center', alignItems: 'center', gap: 2 },
  markRow: { flexDirection: 'row', gap: 2 },
  markCream: { width: 7, height: 7, backgroundColor: colors.white, borderRadius: 1 },
  markGold: { width: 7, height: 7, backgroundColor: colors.gold, borderRadius: 1 },
  markEmpty: { width: 7, height: 7 },
  brand: { flexShrink: 1 },
  brandKicker: { color: colors.muted, fontWeight: '800', fontSize: 9, letterSpacing: 1.65 },
  brandTitle: { fontFamily: serif, fontSize: 27, lineHeight: 31, fontWeight: '700', color: colors.pine },
  dayWrap: { flexDirection: 'row', gap: 3, backgroundColor: '#EBEEE4', borderRadius: 14, padding: 4 },
  dayTab: { flex: 1, minHeight: 48, paddingVertical: 4, paddingHorizontal: 2, alignItems: 'center', justifyContent: 'center', gap: 2, borderRadius: 10 },
  dayTabCompact: { minHeight: 44, paddingVertical: 3 },
  dayTabToday: { backgroundColor: '#F5F0DF', borderWidth: 1, borderColor: '#DEC484' },
  dayTabSolved: { backgroundColor: '#E1ECDC' },
  dayTabActive: { backgroundColor: colors.pine },
  dayShort: { fontWeight: '800', fontSize: 9, letterSpacing: 0.4, color: colors.muted, includeFontPadding: false },
  dayShortToday: { color: colors.amber },
  dayShortActive: { color: '#C6D6C7' },
  dayNum: { fontVariant: ['tabular-nums'], fontWeight: '800', fontSize: 13, color: colors.pine, includeFontPadding: false },
  dayNumSolved: { color: '#2B684A' },
  dayNumActive: { color: colors.white },
  dayNumActiveSolved: { color: colors.gold },
  todayDot: { width: 4, height: 4, borderRadius: 2, backgroundColor: '#C98F1E' },
  todayDotActive: { backgroundColor: colors.gold },
  todayDotHidden: { opacity: 0 },
  body: { flex: 1 },
  bodyContent: { paddingTop: 12, paddingBottom: 5, gap: 10 },
  bodyCompact: { paddingTop: 8, gap: 7 },
  puzzleHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  puzzleIntro: { flex: 1 },
  dayMeta: { color: colors.muted, fontWeight: '800', fontSize: 10, letterSpacing: 1.1, marginBottom: 1 },
  dayMetaToday: { color: colors.amber },
  puzzleTitle: { fontFamily: serif, fontSize: 24, fontWeight: '700', color: colors.pine },
  puzzleTitleCompact: { fontSize: 21 },
  subtitle: { fontSize: 12, lineHeight: 16, color: colors.muted, marginTop: 2 },
  meter: { gap: 5, minWidth: 55, alignItems: 'stretch' },
  meterNumber: { textAlign: 'right', fontSize: 12, fontWeight: '800', color: colors.pine, fontVariant: ['tabular-nums'] },
  meterTotal: { color: colors.muted, fontWeight: '600' },
  meterTrack: { height: 4, borderRadius: 2, backgroundColor: colors.line, overflow: 'hidden' },
  meterFill: { height: 4, borderRadius: 2, backgroundColor: '#518365' },
  boardFrame: { alignSelf: 'center', backgroundColor: colors.pine, padding: 1, borderRadius: 4, overflow: 'hidden' },
  boardRow: { flexDirection: 'row' },
  tile: { backgroundColor: colors.white, borderWidth: 0.5, borderColor: colors.pine, justifyContent: 'center', alignItems: 'center' },
  tileInEntry: { backgroundColor: colors.sage },
  tileCurrent: { backgroundColor: colors.gold },
  tileSolved: { backgroundColor: '#EDF3E6' },
  tileWrong: { backgroundColor: colors.blush },
  tileWrongCurrent: { backgroundColor: '#F0B6A7' },
  tileNumber: { position: 'absolute', left: 3, top: 1, color: colors.pine, fontWeight: '600', includeFontPadding: false },
  tileLetter: { color: colors.pine, paddingTop: 4, fontWeight: '700', includeFontPadding: false },
  errorMark: { width: 5, height: 5, borderRadius: 3, position: 'absolute', right: 3, bottom: 3, backgroundColor: colors.red },
  clueCard: { flexDirection: 'row', alignItems: 'center', minHeight: 70, borderRadius: 13, borderColor: colors.line, borderWidth: 1, backgroundColor: colors.white },
  clueContent: { flex: 1, alignSelf: 'stretch', justifyContent: 'center', gap: 4, marginVertical: 4, paddingVertical: 6, paddingHorizontal: 6, borderRadius: 9 },
  clueContentPressed: { backgroundColor: '#EDF2E6', opacity: 0.85 },
  clueMetaRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  directionBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: colors.sage, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
  clueMeta: { color: colors.pine, fontSize: 11, fontWeight: '800', letterSpacing: 0.65, textTransform: 'uppercase', includeFontPadding: false },
  directionSwitch: { color: colors.muted, fontSize: 11, fontWeight: '700', includeFontPadding: false },
  clueLength: { color: colors.muted, fontSize: 11, fontWeight: '600' },
  clueText: { color: colors.pine, fontSize: 15, lineHeight: 20, fontWeight: '600' },
  arrow: { minWidth: 42, minHeight: 44, alignSelf: 'stretch', justifyContent: 'center', alignItems: 'center' },
  arrowGlyph: { color: colors.pine, fontSize: 30, lineHeight: 33, fontWeight: '400', includeFontPadding: false },
  toolbar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 7, marginTop: -4 },
  smallButton: { minHeight: 42, borderRadius: 9, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 10, backgroundColor: '#EDF0E6' },
  smallButtonLabel: { color: colors.pine, fontSize: 12, fontWeight: '800' },
  feedback: { flex: 1, textAlign: 'center', color: colors.muted, fontSize: 11, lineHeight: 14 },
  feedbackError: { color: colors.red },
  keyboard: { backgroundColor: colors.keyboard, borderTopWidth: 1, borderColor: colors.line, gap: 5, paddingHorizontal: 6, paddingTop: 8, paddingBottom: 5 },
  keyboardCompact: { paddingTop: 5, paddingBottom: 3, gap: 4 },
  keyRow: { flexDirection: 'row', gap: 4 },
  middleKeyRow: { marginHorizontal: '4.8%' },
  key: { flex: 1, minHeight: 43, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.white, borderRadius: 7, borderBottomWidth: 2, borderColor: '#C8D2C4' },
  keyCompact: { minHeight: 37 },
  keyAction: { flex: 1.45, backgroundColor: '#CFDECC' },
  keyPressed: { backgroundColor: colors.gold },
  keyLabel: { color: colors.pine, fontSize: 16, fontWeight: '700', includeFontPadding: false },
  keyActionLabel: { fontSize: 21 },
  pressed: { opacity: 0.64 },
  winCard: { flexDirection: 'row', gap: 12, alignItems: 'center', padding: 13, backgroundColor: colors.pine, borderRadius: 13 },
  winBadge: { width: 37, height: 37, borderRadius: 19, backgroundColor: colors.gold, alignItems: 'center', justifyContent: 'center' },
  winBadgeText: { color: colors.pine, fontSize: 21, fontWeight: '800' },
  winText: { flex: 1 },
  winTitle: { color: colors.white, fontFamily: serif, fontSize: 22, fontWeight: '700' },
  winCopy: { color: colors.sage, fontSize: 13, marginTop: 2 },
  winActions: { flexDirection: 'row', justifyContent: 'space-between', gap: 10 },
  primaryButton: { backgroundColor: colors.pine, alignItems: 'center', justifyContent: 'center', borderRadius: 10, paddingHorizontal: 14, minHeight: 44 },
  primaryLabel: { fontSize: 14, fontWeight: '800', color: colors.white },
  overlay: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: '#142B22A6', justifyContent: 'center', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 55 },
  sheet: { backgroundColor: colors.paper, borderRadius: 19, padding: 17, width: '100%', maxWidth: 440, maxHeight: '84%' },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12, gap: 9 },
  sheetTitles: { flex: 1 },
  sheetTitle: { fontFamily: serif, fontSize: 28, fontWeight: '700', color: colors.pine },
  directionTabs: { flexDirection: 'row', gap: 6, paddingBottom: 9 },
  directionTab: { flex: 1, minHeight: 40, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.keyboard, borderRadius: 8 },
  directionTabActive: { backgroundColor: colors.pine },
  directionLabel: { fontSize: 13, fontWeight: '800', color: colors.pine },
  directionLabelActive: { color: colors.white },
  clueList: { flexGrow: 0, flexShrink: 1 },
  clueRow: { flexDirection: 'row', alignItems: 'center', gap: 9, paddingVertical: 9, paddingHorizontal: 7, minHeight: 43, borderBottomWidth: 1, borderColor: colors.line },
  clueRowActive: { backgroundColor: colors.sage, borderRadius: 6 },
  rowNumber: { width: 23, color: colors.pine, fontSize: 12, fontWeight: '800' },
  rowClue: { flex: 1, color: colors.pine, fontSize: 14, lineHeight: 19 },
  rowLength: { color: colors.muted, fontSize: 12, fontWeight: '600' },
  restartCopy: { color: colors.muted, fontSize: 15, lineHeight: 21 },
  restartButton: { marginTop: 16, alignSelf: 'stretch' },
});

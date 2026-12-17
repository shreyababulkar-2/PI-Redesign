import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { EDIT_BLUE, Field, caretToEnd, editPress } from './editing';
import { pointer } from '../../theme/cursor';
import { colors, fonts } from '../../theme';
import { MemoBars, MemoCallout, MemoChart, MemoKpis, MemoPillars, MemoTable, MemoTimeline } from '../../data/icMemo';

/** Column widths as shares of the table (Figma: 154 / 156 / 247 of 560). */
const COLS = [{ flex: 154 }, { flex: 156 }, { flex: 247 }];

/** A table cell: row -1 is the header. */
export type CellRef = { r: number; c: number };
/** What is selected inside a table, from the whole table down to one cell. */
export type TableSel = { kind: 'table' } | { kind: 'cell'; r: number; c: number };

type TableProps = {
  block: MemoTable;
  k: number;
  tight: boolean;
  sel?: TableSel | null;
  onSelect?: (sel: TableSel) => void;
  onCellChange?: (cell: CellRef, value: string) => void;
};

/**
 * A table (Figma 1715:72833). It is selected whole, and the only thing that can be done with it is to delete it; the
 * assistant never sees a table, a column or a row on its own. A click on a cell types into that cell as plain text.
 */
export function MemoTableBlock({ block, k, tight, sel, onSelect, onCellChange }: TableProps) {
  const pad = (tight ? 3 : 5) * k;
  const text = { fontSize: 10 * k, lineHeight: 14 * k };
  const editable = !!onSelect;
  const editing = (r: number, c: number) => sel?.kind === 'cell' && sel.r === r && sel.c === c;

  const cell = (r: number, c: number, value: string, cellStyle: object, textStyle: object, pill: boolean) => (
    <Pressable
      key={c}
      accessibilityRole="button"
      accessibilityLabel="Edit cell"
      disabled={!editable}
      onPress={editPress(`${block.id}:${r}:${c}`, editing(r, c), () => onSelect?.({ kind: 'cell', r, c }))}
      style={[cellStyle, { paddingVertical: pad }, COLS[c], editable && pointer, editing(r, c) && styles.cellEditing]}
    >
      {pill && !editing(r, c) ? (
        <LevelPill level={value} k={k} />
      ) : (
        <View>
          <Text style={[textStyle, text, editing(r, c) && { color: 'transparent' }]}>{value + '\u200b'}</Text>
          {editing(r, c) && (
            <TextInput
              autoFocus
              onFocus={caretToEnd}
              multiline
              scrollEnabled={false}
              value={value}
              onChangeText={(v) => onCellChange?.({ r, c }, v)}
              selectionColor={colors.pine700}
              style={[textStyle, text, styles.cellInput]}
            />
          )}
        </View>
      )}
    </Pressable>
  );

  return (
    <View style={styles.tableWrap}>
      <View style={styles.table}>
        <View style={styles.headRow}>
          {block.columns.map((h, c) => cell(-1, c, h, styles.headCell, styles.headText, false))}
        </View>
        {block.rows.map((row, i) => (
          <View key={i} style={[styles.row, i < block.rows.length - 1 && styles.rowLine]}>
            {row.map((v, c) =>
              cell(i, c, v, c === 0 ? styles.labelCell : styles.cell, c === 0 ? styles.labelText : styles.cellText, block.pill === c),
            )}
          </View>
        ))}
      </View>

    </View>
  );
}

/** High / Medium / Low in slate steps: darker means more serious. */
function LevelPill({ level, k }: { level: string; k: number }) {
  const tone = LEVELS[level] ?? LEVELS.Low;
  return (
    <View style={[styles.pill, { paddingHorizontal: 6 * k, paddingVertical: 1 * k, borderRadius: 4 * k, backgroundColor: tone.bg }]}>
      <Text style={[styles.pillText, { fontSize: 9.5 * k, lineHeight: 14 * k, color: tone.fg }]}>{level}</Text>
    </View>
  );
}
const LEVELS: Record<string, { bg: string; fg: string }> = {
  High: { bg: colors.slate800, fg: colors.white },
  Medium: { bg: colors.slate200, fg: colors.slate800 },
  Low: { bg: colors.slate100, fg: colors.slate600 },
};

/** Charts stay in the product's own colours: pine for the subject, a pale pine for ranges and estimates, slate for peers. */
const TONES = { primary: colors.pine700, range: colors.pine100, secondary: colors.slate400 } as const;
const SCALE = 26; // axis runs 0–26%

export function MemoChartBlock({ block, k }: { block: MemoChart; k: number }) {
  return (
    <View style={styles.chart}>
      <View style={styles.ticks}>
        {block.ticks.map((t) => (
          <Text key={t} style={[styles.tick, { fontSize: 10 * k, lineHeight: 14 * k }]}>
            {t}
          </Text>
        ))}
      </View>
      <View style={styles.plot}>
        <View pointerEvents="none" style={styles.grid}>
          {block.ticks.map((t) => (
            <View key={t} style={styles.gridLine} />
          ))}
        </View>
        {block.bars.map((b) => (
          <View key={b.label} style={styles.barRow}>
            <Text
              style={[
                styles.barLabel,
                { fontSize: 10 * k, lineHeight: 14 * k },
                b.offset ? { marginLeft: `${((b.offset - 4) / SCALE) * 100}%` } : null,
              ]}
            >
              {b.label}
            </Text>
            <View
              style={[
                styles.bar,
                {
                  height: 14 * k,
                  width: `${(b.width / SCALE) * 100}%`,
                  backgroundColor: TONES[b.tone],
                  marginLeft: b.offset ? `${(b.offset / SCALE) * 100}%` : 0,
                },
              ]}
            />
          </View>
        ))}
      </View>
    </View>
  );
}

/** A row of headline numbers between two hairlines, split by thin vertical rules (no boxes). */
export function MemoKpisBlock({ block, k }: { block: MemoKpis; k: number }) {
  return (
    <View style={[styles.kpis, { paddingVertical: 12 * k }]}>
      {block.items.map((it, i) => (
        <View key={i} style={[styles.kpi, i > 0 && styles.kpiDivider, { paddingLeft: i > 0 ? 14 * k : 0, paddingRight: 8 * k, gap: 2 * k }]}>
          <Field owner={block.id} path={`items.${i}.value`} value={it.value} style={[styles.kpiValue, { fontSize: 20 * k, lineHeight: 26 * k }]} />
          <Field owner={block.id} path={`items.${i}.label`} value={it.label} style={[styles.kpiLabel, { fontSize: 10 * k, lineHeight: 14 * k }]} />
          <Field owner={block.id} path={`items.${i}.note`} value={it.note} style={[styles.kpiNote, { fontSize: 9.5 * k, lineHeight: 13 * k }]} />
        </View>
      ))}
    </View>
  );
}

/** Vertical bars with the value on top and the period underneath; estimates are pale with a dashed edge. */
export function MemoBarsBlock({ block, k }: { block: MemoBars; k: number }) {
  const max = Math.max(...block.items.map((i) => i.value));
  const plot = 104 * k;
  return (
    <View style={{ gap: 10 * k }}>
      <Field owner={block.id} path="title" value={block.title} style={[styles.barsTitle, { fontSize: 10 * k, lineHeight: 14 * k }]} />
      <View style={[styles.barsPlot, { height: plot + 18 * k, gap: 10 * k }]}>
        {block.items.map((it) => (
          <View key={it.label} style={styles.barsCol}>
            <Text style={[styles.barsValue, { fontSize: 9.5 * k, lineHeight: 13 * k }, it.projected && { color: colors.slate500 }]}>{it.display}</Text>
            <View
              style={[
                styles.barsBar,
                { height: (it.value / max) * plot },
                it.projected ? styles.barsProjected : { backgroundColor: TONES.primary },
              ]}
            />
          </View>
        ))}
      </View>
      <View style={[styles.barsAxis, { gap: 10 * k }]}>
        {block.items.map((it) => (
          <Text key={it.label} style={[styles.barsLabel, { fontSize: 9.5 * k, lineHeight: 13 * k }]}>
            {it.label}
          </Text>
        ))}
      </View>
    </View>
  );
}

/** Three numbered reasons, side by side: open columns under a hairline, no cards. */
export function MemoPillarsBlock({ block, k }: { block: MemoPillars; k: number }) {
  return (
    <View style={[styles.pillars, { gap: 20 * k }]}>
      {block.items.map((it, i) => (
        <View key={i} style={[styles.pillar, { paddingTop: 10 * k, gap: 4 * k }]}>
          <Text style={[styles.pillarNum, { fontSize: 10 * k, lineHeight: 14 * k }]}>{String(i + 1).padStart(2, '0')}</Text>
          <Field
            owner={block.id}
            path={`items.${i}.title`}
            value={it.title}
            style={[styles.pillarTitle, { fontSize: 12 * k, lineHeight: 17 * k }]}
          />
          <Field owner={block.id} path={`items.${i}.text`} value={it.text} style={[styles.pillarText, { fontSize: 10 * k, lineHeight: 15 * k }]} />
        </View>
      ))}
    </View>
  );
}

/** Milestones on a horizontal line. */
export function MemoTimelineBlock({ block, k }: { block: MemoTimeline; k: number }) {
  return (
    <View style={styles.timeline}>
      {block.items.map((it, i) => (
        <View key={i} style={[styles.milestone, { gap: 8 * k }]}>
          <View style={styles.track}>
            <View style={[styles.dot, { width: 9 * k, height: 9 * k, borderRadius: 4.5 * k }]} />
            {i < block.items.length - 1 && <View style={styles.trackLine} />}
          </View>
          <Field owner={block.id} path={`items.${i}.year`} value={it.year} style={[styles.year, { fontSize: 13 * k, lineHeight: 18 * k }]} />
          <View style={{ paddingRight: 16 * k }}>
            <Field
              owner={block.id}
              path={`items.${i}.text`}
              value={it.text}
              style={[styles.milestoneText, { fontSize: 10 * k, lineHeight: 14 * k }]}
            />
          </View>
        </View>
      ))}
    </View>
  );
}

/** A note with a short label, e.g. the IC ask: a pine rule on the left and no fill. */
export function MemoCalloutBlock({ block, k }: { block: MemoCallout; k: number }) {
  return (
    <View style={[styles.callout, { paddingVertical: 2 * k, paddingLeft: 12 * k, gap: 3 * k }]}>
      <Field owner={block.id} path="label" value={block.label} style={[styles.calloutLabel, { fontSize: 9 * k, lineHeight: 12 * k }]} />
      <Field owner={block.id} path="text" value={block.text} style={[styles.calloutText, { fontSize: 11.5 * k, lineHeight: 17 * k }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  tableWrap: { position: 'relative' },
  // The cell being typed in: a 1.5px blue edge drawn inside the cell, so nothing shifts.
  cellEditing: { boxShadow: `inset 0 0 0 1.5px ${EDIT_BLUE}`, backgroundColor: 'rgba(53,89,233,0.06)' } as object,
  cellInput: {
    position: 'absolute',
    // The text underneath sizes the box, so it never needs to scroll: hide the textarea's scrollbar and resize grip.
    overflow: 'hidden',
    resize: 'none',
    scrollbarWidth: 'none',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    padding: 0,
    margin: 0,
    borderWidth: 0,
    backgroundColor: 'transparent',
    outlineStyle: 'none',
  } as object,
  pill: { alignSelf: 'flex-start' },
  pillText: { fontFamily: fonts.geistMedium, letterSpacing: 0.1 },
  kpis: { flexDirection: 'row', borderTopWidth: 1, borderBottomWidth: 1, borderColor: colors.slate200 },
  kpi: { flex: 1 },
  kpiDivider: { borderLeftWidth: 1, borderLeftColor: colors.slate200 },
  kpiValue: { fontFamily: fonts.geistSemiBold, color: colors.slate900, letterSpacing: 0.1 },
  kpiLabel: { fontFamily: fonts.geistMedium, color: colors.slate700 },
  kpiNote: { fontFamily: fonts.geistRegular, color: colors.slate500 },
  barsTitle: { fontFamily: fonts.geistMedium, color: colors.slate600 },
  barsPlot: { flexDirection: 'row', alignItems: 'flex-end', borderBottomWidth: 1, borderBottomColor: colors.slate200 },
  barsCol: { flex: 1, alignItems: 'center', justifyContent: 'flex-end', gap: 3 },
  barsValue: { fontFamily: fonts.geistMedium, color: colors.slate700 },
  barsBar: { width: '58%', maxWidth: 34, borderTopLeftRadius: 2, borderTopRightRadius: 2 },
  barsProjected: { backgroundColor: colors.pine100, borderWidth: 1, borderBottomWidth: 0, borderStyle: 'dashed', borderColor: colors.pine700 },
  barsAxis: { flexDirection: 'row' },
  barsLabel: { flex: 1, textAlign: 'center', fontFamily: fonts.geistRegular, color: colors.slate500 },
  pillars: { flexDirection: 'row' },
  pillar: { flex: 1, borderTopWidth: 1, borderTopColor: colors.slate200 },
  pillarNum: { fontFamily: fonts.geistMedium, color: colors.pine700, fontVariant: ['tabular-nums'] },
  pillarTitle: { fontFamily: fonts.geistSemiBold, color: colors.slate900 },
  pillarText: { fontFamily: fonts.geistRegular, color: colors.slate600, letterSpacing: 0.05 },
  timeline: { flexDirection: 'row' },
  milestone: { flex: 1 },
  track: { flexDirection: 'row', alignItems: 'center' },
  dot: { backgroundColor: colors.pine700 },
  trackLine: { flex: 1, height: 1, backgroundColor: colors.slate200, marginLeft: 4 },
  year: { fontFamily: fonts.geistSemiBold, color: colors.slate900 },
  milestoneText: { fontFamily: fonts.geistRegular, color: colors.slate600 },
  callout: { borderLeftWidth: 2, borderLeftColor: colors.pine700 },
  calloutLabel: { fontFamily: fonts.geistMedium, color: colors.pine700, textTransform: 'uppercase', letterSpacing: 0.6 },
  calloutText: { fontFamily: fonts.geistMedium, color: colors.slate900 },
  table: { borderRadius: 8, borderWidth: 1, borderColor: colors.slate200, overflow: 'hidden' },
  headRow: { flexDirection: 'row', backgroundColor: '#ded9da' },
  headCell: { paddingHorizontal: 12, backgroundColor: '#ded9da' },
  headText: { fontFamily: fonts.geistSemiBold, fontSize: 11, lineHeight: 16, letterSpacing: 0.06, color: colors.slate700 },
  row: { flexDirection: 'row', alignItems: 'stretch' },
  rowLine: { borderBottomWidth: 1, borderBottomColor: colors.slate200 },
  labelCell: { paddingHorizontal: 12, backgroundColor: colors.slate50, justifyContent: 'center' },
  cell: { paddingHorizontal: 12, backgroundColor: colors.white, justifyContent: 'center' },
  labelText: { fontFamily: fonts.geistRegular, fontSize: 11, lineHeight: 16, letterSpacing: 0.06, color: colors.slate800 },
  cellText: { fontFamily: fonts.geistSemiBold, fontSize: 11, lineHeight: 16, letterSpacing: 0.06, color: colors.slate800 },
  chart: { gap: 8 },
  ticks: { flexDirection: 'row', justifyContent: 'space-between', paddingRight: 24 },
  tick: { fontFamily: fonts.geistRegular, fontSize: 10, lineHeight: 14, color: colors.slate600 },
  plot: { paddingVertical: 8, gap: 18 },
  grid: { ...StyleSheet.absoluteFill, flexDirection: 'row', justifyContent: 'space-between' },
  gridLine: { width: 1, backgroundColor: colors.slate200 },
  barRow: { gap: 4 },
  barLabel: { fontFamily: fonts.geistRegular, fontSize: 10, lineHeight: 14, color: colors.slate700, paddingHorizontal: 8 },
  bar: { height: 14, borderRadius: 2 },
});

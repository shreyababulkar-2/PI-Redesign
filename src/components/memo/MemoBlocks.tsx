import { useState } from 'react';
import { LayoutChangeEvent, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { EDIT_BLUE, Field, caretToEnd, editPress } from './editing';
import { pointer } from '../../theme/cursor';
import { colors, fonts } from '../../theme';
import { MemoBars, MemoCallout, MemoChart, MemoKpis, MemoPillars, MemoTable, MemoTimeline } from '../../data/icMemo';

/** Column widths as shares of the table (Figma: 154 / 156 / 247 of 560). */
const COLS = [{ flex: 154 }, { flex: 156 }, { flex: 247 }];

/** A table cell: row -1 is the header. */
export type CellRef = { r: number; c: number };
/** What is selected inside a table, from the whole table down to one cell. */
export type TableSel = { kind: 'table' } | { kind: 'col'; c: number } | { kind: 'row'; r: number } | { kind: 'cell'; r: number; c: number };

type Box = { x: number; y: number; w: number; h: number };

type TableProps = {
  block: MemoTable;
  k: number;
  tight: boolean;
  sel?: TableSel | null;
  onSelect?: (sel: TableSel) => void;
  onCellChange?: (cell: CellRef, value: string) => void;
};

/**
 * A table you edit like an HTML table, drawn 1:1 with Figma 1715:72833 (hover shows only the table outline). Selection
 * levels live in invisible tap areas in the 8px band between the outline and the table: the band above a column
 * selects that column, the band left of a row selects that row, and the rest of the ring (see SelectableBlock)
 * selects the whole table. A click on a cell types into it.
 */
export function MemoTableBlock({ block, k, tight, sel, onSelect, onCellChange }: TableProps) {
  // The tap area under the pointer, so the column or row it would select is outlined.
  const [zone, setZone] = useState<{ kind: 'col'; c: number } | { kind: 'row'; r: number } | null>(null);
  const [cols, setCols] = useState<Box[]>([]);
  const [rows, setRows] = useState<Box[]>([]); // index 0 is the header row
  const pad = (tight ? 3 : 5) * k;
  const text = { fontSize: 10 * k, lineHeight: 14 * k };
  const editable = !!onSelect;
  const editing = (r: number, c: number) => sel?.kind === 'cell' && sel.r === r && sel.c === c;

  const measureCol = (c: number) => (e: LayoutChangeEvent) => {
    const { x, width } = e.nativeEvent.layout;
    setCols((all) => (all[c]?.x === x && all[c]?.w === width ? all : Object.assign([...all], { [c]: { x: x + 1, y: 0, w: width, h: 0 } })));
  };
  const measureRow = (r: number) => (e: LayoutChangeEvent) => {
    const { y, height } = e.nativeEvent.layout;
    setRows((all) =>
      all[r + 1]?.y === y + 1 && all[r + 1]?.h === height ? all : Object.assign([...all], { [r + 1]: { x: 0, y: y + 1, w: 0, h: height } }),
    );
  };
  const tableH = rows.length ? rows[rows.length - 1].y + rows[rows.length - 1].h - 1 : 0;
  const tableW = cols.length ? cols[cols.length - 1].x + cols[cols.length - 1].w - 1 : 0;
  const rect = (r: number | null, c: number | null): Box | null => {
    const col = c == null ? { x: 1, w: tableW } : cols[c];
    const row = r == null ? { y: 1, h: tableH } : rows[r + 1];
    return col && row ? { x: col.x, y: row.y, w: col.w, h: row.h } : null;
  };
  const selRect =
    sel?.kind === 'col' ? rect(null, sel.c) : sel?.kind === 'row' ? rect(sel.r, null) : sel?.kind === 'cell' ? rect(sel.r, sel.c) : null;
  const hoverRect = zone?.kind === 'col' ? rect(null, zone.c) : zone?.kind === 'row' ? rect(zone.r, null) : null;
  const BAND = 8; // the gap between the table edge and its outline

  const cell = (r: number, c: number, value: string, cellStyle: object, textStyle: object, pill: boolean) => (
    <Pressable
      key={c}
      onLayout={r === -1 ? measureCol(c) : undefined}
      accessibilityRole="button"
      accessibilityLabel="Edit cell"
      disabled={!editable}
      onPress={editPress(`${block.id}:${r}:${c}`, editing(r, c), () => onSelect?.({ kind: 'cell', r, c }))}
      style={[cellStyle, { paddingVertical: pad }, COLS[c], editable && pointer]}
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
        <View onLayout={measureRow(-1)} style={styles.headRow}>
          {block.columns.map((h, c) => cell(-1, c, h, styles.headCell, styles.headText, false))}
        </View>
        {block.rows.map((row, i) => (
          <View key={i} onLayout={measureRow(i)} style={[styles.row, i < block.rows.length - 1 && styles.rowLine]}>
            {row.map((v, c) =>
              cell(i, c, v, c === 0 ? styles.labelCell : styles.cell, c === 0 ? styles.labelText : styles.cellText, block.pill === c),
            )}
          </View>
        ))}
      </View>

      {hoverRect && (
        <View pointerEvents="none" style={[styles.hoverRect, { left: hoverRect.x, top: hoverRect.y, width: hoverRect.w, height: hoverRect.h }]} />
      )}
      {selRect && <View pointerEvents="none" style={[styles.selRect, { left: selRect.x, top: selRect.y, width: selRect.w, height: selRect.h }]} />}

      {editable &&
        cols.map((col, c) =>
          col ? (
            <TapArea
              key={`c${c}`}
              label={`Select column ${block.columns[c]}`}
              style={{ left: col.x, top: -BAND, width: col.w, height: BAND }}
              onHover={(on) => setZone((z) => (on ? { kind: 'col', c } : z?.kind === 'col' && z.c === c ? null : z))}
              onPress={() => onSelect?.({ kind: 'col', c })}
            />
          ) : null,
        )}
      {editable &&
        rows.map((row, i) =>
          row ? (
            <TapArea
              key={`r${i}`}
              label="Select row"
              style={{ left: -BAND, top: row.y, width: BAND, height: row.h }}
              onHover={(on) => setZone((z) => (on ? { kind: 'row', r: i - 1 } : z?.kind === 'row' && z.r === i - 1 ? null : z))}
              onPress={() => onSelect?.({ kind: 'row', r: i - 1 })}
            />
          ) : null,
        )}
    </View>
  );
}

/** An invisible tap area in the band around the table; it has no look of its own. */
function TapArea({ label, style, onHover, onPress }: { label: string; style: object; onHover: (on: boolean) => void; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      onHoverIn={() => onHover(true)}
      onHoverOut={() => onHover(false)}
      style={[styles.tapArea, style, pointer]}
    />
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

const TONES = { primary: '#3355e8', range: '#d6e0fb', secondary: '#69a367' } as const;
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
                  height: 18 * k,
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

/** A row of headline numbers, each with a label and a short note. */
export function MemoKpisBlock({ block, k }: { block: MemoKpis; k: number }) {
  return (
    <View style={[styles.kpis, { gap: 8 * k }]}>
      {block.items.map((it, i) => (
        <View key={i} style={[styles.kpi, { padding: 10 * k, gap: 2 * k, borderRadius: 6 * k }]}>
          <Field owner={block.id} path={`items.${i}.value`} value={it.value} style={[styles.kpiValue, { fontSize: 17 * k, lineHeight: 22 * k }]} />
          <Field owner={block.id} path={`items.${i}.label`} value={it.label} style={[styles.kpiLabel, { fontSize: 10 * k, lineHeight: 14 * k }]} />
          <Field owner={block.id} path={`items.${i}.note`} value={it.note} style={[styles.kpiNote, { fontSize: 9.5 * k, lineHeight: 13 * k }]} />
        </View>
      ))}
    </View>
  );
}

/** Vertical bars with the value on top and the period underneath. */
export function MemoBarsBlock({ block, k }: { block: MemoBars; k: number }) {
  const max = Math.max(...block.items.map((i) => i.value));
  const plot = 112 * k;
  return (
    <View style={{ gap: 8 * k }}>
      <Field owner={block.id} path="title" value={block.title} style={[styles.barsTitle, { fontSize: 10 * k, lineHeight: 14 * k }]} />
      <View style={[styles.barsPlot, { height: plot + 18 * k, gap: 8 * k }]}>
        {block.items.map((it) => (
          <View key={it.label} style={styles.barsCol}>
            <Text style={[styles.barsValue, { fontSize: 9.5 * k, lineHeight: 13 * k }]}>{it.display}</Text>
            <View
              style={{
                height: (it.value / max) * plot,
                backgroundColor: it.projected ? TONES.range : TONES.primary,
                borderTopLeftRadius: 2,
                borderTopRightRadius: 2,
                alignSelf: 'stretch',
              }}
            />
          </View>
        ))}
      </View>
      <View style={[styles.barsAxis, { gap: 8 * k }]}>
        {block.items.map((it) => (
          <Text key={it.label} style={[styles.barsLabel, { fontSize: 9.5 * k, lineHeight: 13 * k }]}>
            {it.label}
          </Text>
        ))}
      </View>
    </View>
  );
}

/** Three numbered reasons, side by side. */
export function MemoPillarsBlock({ block, k }: { block: MemoPillars; k: number }) {
  return (
    <View style={[styles.pillars, { gap: 8 * k }]}>
      {block.items.map((it, i) => (
        <View key={i} style={[styles.pillar, { padding: 10 * k, gap: 4 * k, borderRadius: 6 * k }]}>
          <Text style={[styles.pillarNum, { fontSize: 10 * k, lineHeight: 14 * k }]}>{String(i + 1).padStart(2, '0')}</Text>
          <Field
            owner={block.id}
            path={`items.${i}.title`}
            value={it.title}
            style={[styles.pillarTitle, { fontSize: 11.5 * k, lineHeight: 16 * k }]}
          />
          <Field owner={block.id} path={`items.${i}.text`} value={it.text} style={[styles.pillarText, { fontSize: 10 * k, lineHeight: 14.5 * k }]} />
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
        <View key={i} style={[styles.milestone, { gap: 6 * k }]}>
          <View style={styles.track}>
            <View style={[styles.dot, { width: 8 * k, height: 8 * k, borderRadius: 4 * k }]} />
            {i < block.items.length - 1 && <View style={styles.trackLine} />}
          </View>
          <Field owner={block.id} path={`items.${i}.year`} value={it.year} style={[styles.year, { fontSize: 12 * k, lineHeight: 16 * k }]} />
          <View style={{ paddingRight: 12 * k }}>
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

/** A highlighted note with a short label, e.g. the IC ask. */
export function MemoCalloutBlock({ block, k }: { block: MemoCallout; k: number }) {
  return (
    <View style={[styles.callout, { paddingVertical: 8 * k, paddingHorizontal: 12 * k, gap: 2 * k, borderRadius: 6 * k }]}>
      <Field owner={block.id} path="label" value={block.label} style={[styles.calloutLabel, { fontSize: 9 * k, lineHeight: 12 * k }]} />
      <Field owner={block.id} path="text" value={block.text} style={[styles.calloutText, { fontSize: 11 * k, lineHeight: 16 * k }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  tableWrap: { position: 'relative' },
  hoverRect: { position: 'absolute', borderWidth: 1, borderColor: EDIT_BLUE, borderRadius: 2 },
  selRect: { position: 'absolute', borderWidth: 1.5, borderColor: EDIT_BLUE, borderRadius: 2, backgroundColor: 'rgba(53,89,233,0.06)' },
  tapArea: { position: 'absolute', zIndex: 3, outlineStyle: 'none' } as object,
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
  kpis: { flexDirection: 'row' },
  kpi: { flex: 1, backgroundColor: colors.slate50, borderWidth: 1, borderColor: colors.slate100 },
  kpiValue: { fontFamily: fonts.geistSemiBold, color: colors.pine800, letterSpacing: 0.1 },
  kpiLabel: { fontFamily: fonts.geistMedium, color: colors.slate700 },
  kpiNote: { fontFamily: fonts.geistRegular, color: colors.slate500 },
  barsTitle: { fontFamily: fonts.geistMedium, color: colors.slate600 },
  barsPlot: { flexDirection: 'row', alignItems: 'flex-end', borderBottomWidth: 1, borderBottomColor: colors.slate200 },
  barsCol: { flex: 1, alignItems: 'center', gap: 2 },
  barsValue: { fontFamily: fonts.geistMedium, color: colors.slate700 },
  barsAxis: { flexDirection: 'row' },
  barsLabel: { flex: 1, textAlign: 'center', fontFamily: fonts.geistRegular, color: colors.slate500 },
  pillars: { flexDirection: 'row' },
  pillar: { flex: 1, backgroundColor: colors.slate50, borderTopWidth: 2, borderTopColor: colors.pine700 },
  pillarNum: { fontFamily: fonts.geistMedium, color: colors.pine700 },
  pillarTitle: { fontFamily: fonts.geistSemiBold, color: colors.slate800 },
  pillarText: { fontFamily: fonts.geistRegular, color: colors.slate700, letterSpacing: 0.05 },
  timeline: { flexDirection: 'row' },
  milestone: { flex: 1 },
  track: { flexDirection: 'row', alignItems: 'center' },
  dot: { backgroundColor: colors.pine700 },
  trackLine: { flex: 1, height: 1, backgroundColor: colors.slate200, marginLeft: 4 },
  year: { fontFamily: fonts.geistSemiBold, color: colors.pine800 },
  milestoneText: { fontFamily: fonts.geistRegular, color: colors.slate700 },
  callout: { backgroundColor: colors.dew75, borderLeftWidth: 3, borderLeftColor: colors.pine700 },
  calloutLabel: { fontFamily: fonts.geistMedium, color: colors.pine800, textTransform: 'uppercase', letterSpacing: 0.5 },
  calloutText: { fontFamily: fonts.geistMedium, color: colors.slate800 },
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
  plot: { backgroundColor: colors.slate50, paddingVertical: 8, gap: 20 },
  grid: { ...StyleSheet.absoluteFill, flexDirection: 'row', justifyContent: 'space-between' },
  gridLine: { width: 1, backgroundColor: colors.slate200 },
  barRow: { gap: 4 },
  barLabel: { fontFamily: fonts.geistRegular, fontSize: 10, lineHeight: 14, color: colors.slate700, paddingHorizontal: 8 },
  bar: { height: 18 },
});

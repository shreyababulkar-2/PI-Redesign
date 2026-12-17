import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Animated, Easing, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { colors, fonts } from '../../theme';
import { pointer } from '../../theme/cursor';
import { appear, press, transition } from '../../theme/motion';
import { useHover } from '../../hooks/useHover';
import { MemoSlide } from '../../data/icMemo';
import { MemoJob, MemoView, useMemoAssistant } from '../../state/memoAssistant';
import { WithTooltip } from '../Tooltip';
import { Icon } from '../Icon';

/**
 * The states a slide goes through while the assistant edits it (Figma "Edit slide via assistant", 2195:14226):
 * working (blurred, with a pill), review (a container with Original / Updated, compare, Discard and Accept), the
 * side-by-side compare, and the dock at the bottom that counts the slides still being worked on.
 */

/** Slide outline blue while reviewing the original (indicative-info-700), and the working amber (indicative-neutral-600). */
export const REVIEW_BLUE = '#2547d0';
const WORKING_EDGE = '#e6a819';
const WORKING_INK = '#86661d';
const WORKING_LINE = '#a78025';
const WORKING_FILL = '#f8f6ee';

type RenderSlide = (slide: MemoSlide, index: number) => React.ReactNode;

/** Laid over a slide while the assistant rewrites it: a pale veil with a soft blur, an amber edge and a pill. */
export function WorkingOverlay() {
  return (
    <View pointerEvents="none" style={styles.working}>
      <View style={styles.veil} />
      <View style={styles.workingPill}>
        <Icon name="reviewSparkle" size={12} />
        <Text style={styles.workingText}>Assistant is working on this slide...</Text>
      </View>
    </View>
  );
}

/** The slide, or the slides it became, in a container with the review controls on top. */
/** Blue while the slide is the assistant's context, green otherwise. Original or Updated does not change it. */
export function ReviewContainer({
  job,
  index,
  renderSlide,
  selected,
  onSelect,
}: {
  job: MemoJob;
  index: number;
  renderSlide: RenderSlide;
  selected: boolean;
  onSelect: () => void;
}) {
  const memo = useMemoAssistant();
  const updated = job.view === 'updated';
  return (
    <View
      onPointerDown={onSelect}
      style={[styles.container, selected ? styles.containerSelected : styles.containerDefault, transition(['border-color', 'background-color']), appear(0)]}
    >
      <ReviewBar job={job} />
      {updated ? job.updated.map((sl, i) => renderSlide(sl, index + i)) : renderSlide(job.original, index)}
      {job.comparing && <CompareModal job={job} index={index} renderSlide={renderSlide} onClose={() => memo.compare(job.id, false)} />}
    </View>
  );
}

function ReviewBar({ job }: { job: MemoJob }) {
  const memo = useMemoAssistant();
  return (
    <View style={styles.bar}>
      <View style={styles.barLeft}>
        <WithTooltip text="Compare side by side" style={styles.compareWrap}>
          <CompareButton onPress={() => memo.compare(job.id, true)} />
        </WithTooltip>
        <SegmentedControl view={job.view} onChange={(v) => memo.setView(job.id, v)} />
      </View>
      <DecisionButtons job={job} />
    </View>
  );
}

function DecisionButtons({ job }: { job: MemoJob }) {
  const memo = useMemoAssistant();
  return (
    <View style={styles.barRight}>
      <TextButton label="Discard" onPress={() => memo.discard(job.id)} />
      <TextButton label="Accept" primary onPress={() => memo.accept(job.id)} />
    </View>
  );
}

/** Original / Updated. One pill slides between the two labels (interruptible, so quick toggles never queue up). */
function SegmentedControl({ view, onChange }: { view: MemoView; onChange: (v: MemoView) => void }) {
  const [box, setBox] = useState<Record<string, { x: number; w: number }>>({});
  const at = box[view];
  return (
    <View style={styles.segment}>
      {at && (
        <View
          pointerEvents="none"
          style={[styles.segThumb, { left: at.x, width: at.w }, transition(['left', 'width'], 220)]}
        />
      )}
      {(['original', 'updated'] as const).map((v) => (
        <Segment
          key={v}
          label={v === 'original' ? 'Original' : 'Updated'}
          on={view === v}
          onPress={() => onChange(v)}
          onLayout={(x, w) => setBox((b) => (b[v]?.x === x && b[v]?.w === w ? b : { ...b, [v]: { x, w } }))}
        />
      ))}
    </View>
  );
}

function Segment({ label, on, onPress, onLayout }: { label: string; on: boolean; onPress: () => void; onLayout: (x: number, w: number) => void }) {
  const { hovered, handlers } = useHover();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      onPress={onPress}
      onLayout={(e) => onLayout(e.nativeEvent.layout.x, e.nativeEvent.layout.width)}
      {...handlers}
      style={[styles.segItem, !on && hovered && styles.segHover, transition(['background-color']), pointer]}
    >
      <Text style={[styles.segText, on && styles.segTextOn, transition(['color'], 220)]}>{label}</Text>
    </Pressable>
  );
}

/** The compare button is the Figma export whole: a 32px white chip with its hairline and the glyph (Floating nav – actions). */
function CompareButton({ onPress }: { onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Compare side by side"
      onPress={onPress}
      style={({ pressed }) => [styles.compare, pointer, press(pressed)]}
    >
      <Icon name="reviewCompare" size={32} />
    </Pressable>
  );
}

function TextButton({ label, primary, large, onPress }: { label: string; primary?: boolean; large?: boolean; onPress: () => void }) {
  const { hovered, handlers } = useHover();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      {...handlers}
      style={({ pressed }) => [
        styles.button,
        large && styles.buttonLarge,
        primary ? styles.buttonPrimary : styles.buttonPlain,
        hovered && (primary ? styles.buttonPrimaryHover : styles.buttonPlainHover),
        transition(['background-color', 'opacity']),
        pointer,
        press(pressed),
      ]}
    >
      {primary && <Icon name={large ? 'reviewAccept16' : 'reviewAccept12'} size={large ? 16 : 12} />}
      <Text style={[styles.buttonText, primary && { color: colors.white }]}>{label}</Text>
    </Pressable>
  );
}

/** Original and Updated next to each other, with the same Discard / Accept underneath (Figma 2195:15680). */
function CompareModal({ job, index, renderSlide, onClose }: { job: MemoJob; index: number; renderSlide: RenderSlide; onClose: () => void }) {
  const memo = useMemoAssistant();
  const modal = (
    <View style={styles.scrim}>
      <View style={styles.modal}>
        <View style={styles.modalHead}>
          <Text style={styles.modalTitle}>Compare &amp; review changes</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={[styles.close, pointer]}>
            <Icon name="reviewClose" size={18} />
          </Pressable>
        </View>
        <View style={styles.columns}>
          <Column label="Original">{renderSlide(job.original, index)}</Column>
          <Column label="Updated">{job.updated.map((sl, i) => renderSlide(sl, index + i))}</Column>
        </View>
        <View style={styles.modalFoot}>
          <TextButton large label="Discard" onPress={() => memo.discard(job.id)} />
          <TextButton large primary label="Accept changes" onPress={() => memo.accept(job.id)} />
        </View>
      </View>
    </View>
  );
  if (Platform.OS === 'web' && typeof document !== 'undefined') return createPortal(modal, document.body);
  return modal;
}

function Column({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View style={styles.column}>
      <View style={styles.columnHead}>
        <Text style={styles.columnLabel}>{label}</Text>
      </View>
      <ScrollView style={styles.columnBody} contentContainerStyle={styles.columnContent} showsVerticalScrollIndicator={false}>
        {children}
      </ScrollView>
    </View>
  );
}

/**
 * Bottom centre of the window: the "Slide 3 has been updated!" toast above a pill that counts the slides still being
 * worked on (Figma 2195:17318). The pill opens a list of those slides; each row jumps to its slide.
 */
export function StatusDock({
  toast,
  working,
  onGo,
}: {
  toast: string | null;
  working: { slideId: string; label: string }[];
  onGo: (slideId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const n = working.length;
  const dock = (
    <View pointerEvents="box-none" style={styles.dock}>
      {toast && (
        <View pointerEvents="none" style={[styles.toast, appear(0)]}>
          <Icon name="reviewToastCheck" size={16} />
          <Text style={styles.toastText}>{toast}</Text>
        </View>
      )}
      {n > 0 && open && (
        <View style={[styles.list, appear(0)]}>
          {working.map((w) => (
            <ListRow key={w.slideId} label={w.label} onPress={() => onGo(w.slideId)} />
          ))}
        </View>
      )}
      {n > 0 && (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          onPress={() => setOpen((o) => !o)}
          style={[styles.toast, styles.tasks, appear(0), pointer]}
        >
          <Spinner />
          <Text style={styles.pillText}>{`${n} ${n === 1 ? 'slide is' : 'slides are'} currently being worked on by the assistant.`}</Text>
          <Icon name="reviewChevronDown" size={15} style={open ? undefined : styles.flipped} />
        </Pressable>
      )}
    </View>
  );
  if (Platform.OS === 'web' && typeof document !== 'undefined') return createPortal(dock, document.body);
  return dock;
}

/** The Figma "Status" ring, turning. */
function Spinner() {
  const [turn] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(turn, { toValue: 1, duration: 900, easing: Easing.linear, useNativeDriver: Platform.OS !== 'web' }));
    loop.start();
    return () => loop.stop();
  }, [turn]);
  return (
    <Animated.View style={{ transform: [{ rotate: turn.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) }] }}>
      <Icon name="reviewWorking" size={12} />
    </Animated.View>
  );
}

function ListRow({ label, onPress }: { label: string; onPress: () => void }) {
  const { hovered, handlers } = useHover();
  return (
    <Pressable accessibilityRole="button" onPress={onPress} {...handlers} style={[styles.listRow, hovered && styles.listRowHover, transition(['background-color']), pointer]}>
      <Text style={styles.listText}>{label}</Text>
      <Icon name="reviewSourceLink" size={12} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  working: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', zIndex: 4 },
  veil: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: WORKING_EDGE,
    backgroundImage: 'linear-gradient(90deg, rgba(248,246,238,0.2) 0%, rgba(255,255,255,0.6) 50%, rgba(248,246,238,0.2) 100%)',
    backdropFilter: 'blur(2px)',
  } as object,
  workingPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 100,
    borderWidth: 1,
    borderColor: WORKING_LINE,
    backgroundColor: WORKING_FILL,
  },
  workingText: { fontFamily: fonts.geistMedium, fontSize: 11, lineHeight: 16, color: WORKING_INK },

  // 12px padding, 1.5px edge and a 10px corner, as in the design; the slide inside keeps its own 8px corner.
  container: { width: '100%', maxWidth: 768, alignSelf: 'center', padding: 12, gap: 12, borderRadius: 10, borderWidth: 1.5 },
  containerSelected: { borderColor: REVIEW_BLUE, backgroundColor: '#f5f8ff' },
  containerDefault: { borderColor: colors.pine700, backgroundColor: '#f0fcf3' },
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 4 },
  barLeft: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  barRight: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  compareWrap: { width: 30, height: 30 },
  // The export is 32px inside a 30px slot, so it bleeds 1px each side, as in the design.
  compare: { width: 32, height: 32, margin: -1 },
  segment: { flexDirection: 'row', alignItems: 'center', padding: 4, borderRadius: 100, borderWidth: 1, borderColor: colors.slate100, backgroundColor: colors.white },
  segItem: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 100 },
  // Sits under the labels; x comes from the item's layout, so it is already inside the 4px padding.
  segThumb: { position: 'absolute', top: 4, bottom: 4, borderRadius: 100, backgroundColor: colors.pine800 },
  segHover: { backgroundColor: colors.slate50 },
  segText: { fontFamily: fonts.geistMedium, fontSize: 11, lineHeight: 16, color: colors.slate600 },
  segTextOn: { color: colors.white },
  button: { height: 28, paddingHorizontal: 12, borderRadius: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4 },
  buttonPlain: { backgroundColor: colors.white, borderWidth: 1, borderColor: colors.slate200 },
  buttonPlainHover: { backgroundColor: colors.slate50 },
  buttonPrimary: {
    paddingLeft: 10,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    backgroundImage: `linear-gradient(118deg, ${colors.pine700} 4.6%, ${colors.pine900} 102.6%)`,
  } as object,
  buttonPrimaryHover: { opacity: 0.92 },
  buttonLarge: { width: 160, height: 34, paddingHorizontal: 16 },
  buttonText: { fontFamily: fonts.geistMedium, fontSize: 11, lineHeight: 16, color: colors.slate900 },

  scrim: {
    position: Platform.OS === 'web' ? ('fixed' as 'absolute') : 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    padding: 8,
    zIndex: 90,
    backgroundColor: 'rgba(0,0,0,0.6)',
    backdropFilter: 'blur(5px)',
  } as object,
  modal: { flex: 1, backgroundColor: colors.white, borderRadius: 12, borderWidth: 1, borderColor: colors.slate100, padding: 16, gap: 16 },
  modalHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  modalTitle: { fontFamily: fonts.geistMedium, fontSize: 14, lineHeight: 20, color: colors.slate800 },
  close: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center' },
  columns: { flex: 1, flexDirection: 'row', gap: 12, minHeight: 0 },
  column: { flex: 1, minWidth: 0, borderRadius: 12, overflow: 'hidden', backgroundColor: colors.slate50 },
  columnHead: { height: 40, paddingHorizontal: 16, justifyContent: 'center', backgroundColor: colors.pine800 },
  columnLabel: { fontFamily: fonts.geistRegular, fontSize: 11, lineHeight: 16, letterSpacing: 0.4, textTransform: 'uppercase', color: colors.white },
  columnBody: { flex: 1 },
  columnContent: { padding: 12, gap: 12 },
  modalFoot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12 },

  dock: {
    position: Platform.OS === 'web' ? ('fixed' as 'absolute') : 'absolute',
    left: 0,
    right: 0,
    bottom: 24,
    alignItems: 'center',
    gap: 8,
    zIndex: 60,
  },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingLeft: 12,
    paddingRight: 14,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: colors.slate800,
    boxShadow: '0 16px 48px rgba(24,27,37,0.18), 0 2px 6px rgba(24,27,37,0.06)',
  },
  // Figma 2195:17318: 12px left, 10px right, 8px between the ring, the text and the chevron.
  tasks: { gap: 8, paddingLeft: 12, paddingRight: 10 },
  pillText: { fontFamily: fonts.geistRegular, fontSize: 11, lineHeight: 16, color: colors.white },
  flipped: { transform: [{ rotate: '180deg' }] },
  toastText: { fontFamily: fonts.geistMedium, fontSize: 12, lineHeight: 18, color: colors.white },
  list: {
    alignSelf: 'center',
    minWidth: 320,
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 10,
    backgroundColor: colors.slate800,
    boxShadow: '0 16px 48px rgba(24,27,37,0.18), 0 2px 6px rgba(24,27,37,0.06)',
  },
  listRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 24, height: 16 },
  listRowHover: { opacity: 0.8 },
  listText: { fontFamily: fonts.geistRegular, fontSize: 11, lineHeight: 16, color: 'rgba(255,255,255,0.8)' },
});

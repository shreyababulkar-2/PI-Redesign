import { ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Easing, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { colors, fonts } from '../../theme';
import { appear, motion, press, transition } from '../../theme/motion';
import { pointer } from '../../theme/cursor';
import { WithTooltip } from '../Tooltip';
import { useHover } from '../../hooks/useHover';

/** Gap between the tick column and the panel (kept hoverable by transparent padding). */
const POPUP_GAP = 10;
const CLOSE_DELAY_MS = 80;
const CLOSE_FADE_MS = 90;
/** Thumbnail inside each card: 110px wide at 16:9 (Figma "Hover - IC note", 1522:8295). */
export const THUMB_W = 110;
export const THUMB_H = Math.round((THUMB_W * 9) / 16);

export type RailSlide = { id: string; label: string };

type Props = {
  slides: RailSlide[];
  activeId: string;
  onSelect: (id: string) => void;
  onAdd: () => void;
  /** Draws the miniature of a slide, THUMB_W × THUMB_H. */
  renderThumb: (id: string) => ReactNode;
  /** Docked: the panel stays open to the left of the slides instead of the ticks. */
  docked: boolean;
  onToggleDock: () => void;
};

/**
 * Slide navigation for the IC memo: one tick per slide on the left edge (active = 20px pine, others 14px slate,
 * same as the research note minimap). Hovering the ticks opens a panel of slide thumbnails; it stays open while the
 * pointer is over the ticks or the panel and closes shortly after it leaves both.
 */
export function SlideRail({ slides, activeId, onSelect, onAdd, renderThumb, docked, onToggleDock }: Props) {
  const [open, setOpen] = useState(false);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [mounted, setMounted] = useState(false);
  const [reveal] = useState(() => new Animated.Value(0));
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    Animated.timing(reveal, {
      toValue: open ? 1 : 0,
      duration: open ? motion.fast : CLOSE_FADE_MS,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start(({ finished }) => {
      if (finished && !open) setMounted(false);
    });
  }, [open, reveal]);

  const cancelClose = useCallback(() => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = null;
  }, []);
  const show = useCallback(() => {
    cancelClose();
    setMounted(true);
    setOpen(true);
  }, [cancelClose]);
  const hide = useCallback(() => {
    cancelClose();
    closeTimer.current = setTimeout(() => setOpen(false), CLOSE_DELAY_MS);
  }, [cancelClose]);
  useEffect(() => cancelClose, [cancelClose]);

  const panelProps = { slides, activeId, hoveredId, setHoveredId, onSelect, onAdd, renderThumb, docked, onToggleDock };
  if (docked)
    return (
      <View style={[styles.dockRoot, appear(0)]}>
        <Panel {...panelProps} />
      </View>
    );

  return (
    <View onPointerEnter={show} onPointerLeave={hide} style={styles.root}>
      <View style={styles.ticks}>
        {slides.map((s) => {
          const active = s.id === activeId;
          const hovered = s.id === hoveredId;
          return (
            <Pressable
              key={s.id}
              accessibilityRole="button"
              accessibilityLabel={`Go to ${s.label}`}
              accessibilityState={{ selected: active }}
              onPress={() => onSelect(s.id)}
              onHoverIn={() => setHoveredId(s.id)}
              onHoverOut={() => setHoveredId((cur) => (cur === s.id ? null : cur))}
              style={styles.tickRow}
            >
              <View
                style={[
                  styles.tick,
                  { width: active ? 20 : 14, backgroundColor: active ? colors.pine800 : hovered ? colors.slate500 : colors.slate300 },
                  transition(['width', 'background-color'], motion.base),
                ]}
              />
            </Pressable>
          );
        })}
      </View>

      {mounted && (
        <Animated.View
          style={[
            styles.popupAnchor,
            { opacity: reveal, transform: [{ translateX: reveal.interpolate({ inputRange: [0, 1], outputRange: [-6, 0] }) }] },
          ]}
        >
          <Panel {...panelProps} />
        </Animated.View>
      )}
    </View>
  );
}

type PanelProps = {
  slides: RailSlide[];
  activeId: string;
  hoveredId: string | null;
  setHoveredId: (id: string | null) => void;
  onSelect: (id: string) => void;
  onAdd: () => void;
  renderThumb: (id: string) => ReactNode;
  docked: boolean;
  onToggleDock: () => void;
};

/** The thumbnail panel: floating beside the ticks, or docked to the left of the slides (Figma "Default - IC note"). */
function Panel({ slides, activeId, hoveredId, setHoveredId, onSelect, onAdd, renderThumb, docked, onToggleDock }: PanelProps) {
  const dockHover = useHover();
  return (
    <View style={[styles.panel, docked && styles.panelDocked]}>
      <View style={styles.panelHeader}>
        <WithTooltip text={docked ? 'Collapse to side lines' : 'Dock panel to the left'} style={styles.dockWrap}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={docked ? 'Collapse slide panel' : 'Dock slide panel'}
            onPress={onToggleDock}
            {...dockHover.handlers}
            style={({ pressed }) => [styles.dock, dockHover.hovered && styles.dockHover, transition(['background-color']), pointer, press(pressed)]}
          >
            <Svg width={16} height={16} viewBox="0 0 16 16" fill="none">
              <Path
                d={docked ? 'M12 4.5 8.5 8l3.5 3.5M7.5 4.5 4 8l3.5 3.5' : 'M4 4.5 7.5 8 4 11.5M8.5 4.5 12 8l-3.5 3.5'}
                stroke={colors.slate600}
                strokeWidth={1}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </Svg>
          </Pressable>
        </WithTooltip>
      </View>

      <ScrollView style={styles.list} contentContainerStyle={styles.listContent} showsVerticalScrollIndicator={false}>
        {slides.map((s) => (
          <SlideCard
            key={s.id}
            slide={s}
            active={s.id === activeId}
            hovered={s.id === hoveredId}
            onHover={(on) => setHoveredId(on ? s.id : null)}
            onPress={() => onSelect(s.id)}
          >
            {renderThumb(s.id)}
          </SlideCard>
        ))}
      </ScrollView>

      {/* Fade the list out under the button, as in Figma. */}
      <View pointerEvents="none" style={styles.fade}>
        <Svg width="100%" height="100%" preserveAspectRatio="none" viewBox="0 0 10 10">
          <Defs>
            <LinearGradient id="railFade" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={colors.white} stopOpacity={0} />
              <Stop offset="0.55" stopColor={colors.white} stopOpacity={1} />
            </LinearGradient>
          </Defs>
          <Rect x="0" y="0" width="10" height="10" fill="url(#railFade)" />
        </Svg>
      </View>

      {/* Figma 1522:8506: pine gradient, a faint white edge fading down from the top, centred label, no icon. */}
      <Pressable accessibilityRole="button" onPress={onAdd} style={({ pressed }) => [styles.addButton, pointer, press(pressed)]}>
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <Svg width="100%" height="100%" preserveAspectRatio="none" viewBox="0 0 122 28">
            <Defs>
              <LinearGradient id="addFill" x1="0" y1="0.3" x2="1" y2="0.7">
                <Stop offset="0" stopColor={colors.pine700} />
                <Stop offset="1" stopColor={colors.pine900} />
              </LinearGradient>
              <LinearGradient id="addEdge" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={colors.white} stopOpacity={0.12} />
                <Stop offset="1" stopColor={colors.white} stopOpacity={0} />
              </LinearGradient>
            </Defs>
            <Rect x="0.5" y="0.5" width="121" height="27" rx="5.5" fill="url(#addFill)" stroke="url(#addEdge)" strokeWidth={1} />
          </Svg>
        </View>
        <Text style={styles.addLabel}>Add new slide</Text>
      </Pressable>
    </View>
  );
}

type CardProps = { slide: RailSlide; active: boolean; hovered: boolean; onHover: (on: boolean) => void; onPress: () => void; children: ReactNode };

/** One slide in the panel: its miniature with the slide name underneath. */
function SlideCard({ slide, active, hovered, onHover, onPress, children }: CardProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Go to ${slide.label}`}
      accessibilityState={{ selected: active }}
      onPress={onPress}
      onHoverIn={() => onHover(true)}
      onHoverOut={() => onHover(false)}
      style={[styles.card, active && styles.cardActive, hovered && !active && styles.cardHover, transition(['background-color']), pointer]}
    >
      <View pointerEvents="none" style={styles.thumb}>
        {children}
      </View>
      <Text numberOfLines={1} style={[styles.cardLabel, active && styles.cardLabelActive]}>
        {slide.label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // The slot spans from the top of the first slide to the bottom of the window; the ticks start 40px down.
  root: { position: 'absolute', left: 20, top: 40, zIndex: 10, ...pointer },
  dockRoot: { position: 'absolute', left: 0, top: 0, bottom: 8, width: 142, zIndex: 10 },
  ticks: { width: 20 },
  tickRow: { height: 10, width: 20, justifyContent: 'center', ...pointer },
  tick: { height: 2, borderRadius: 2 },
  // The panel's top sits 32px above the first tick (Figma: panel y 112, ticks y 144).
  popupAnchor: { position: 'absolute', top: -32, left: 20, paddingLeft: POPUP_GAP, zIndex: 10 },
  panel: {
    width: 142,
    height: 562,
    paddingHorizontal: 10,
    paddingTop: 8,
    paddingBottom: 8,
    gap: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.dew75,
    backgroundColor: colors.white,
    boxShadow: '2px 4px 12px rgba(0,0,0,0.15)',
  },
  // Docked (Figma 1522:8049): full height, 10px corners, lighter edge.
  panelDocked: { height: '100%', borderRadius: 10, borderColor: '#edeff3', boxShadow: '0 1px 2px rgba(15,23,41,0.04)' },
  dockHover: { backgroundColor: colors.slate100 },
  panelHeader: { height: 24, flexDirection: 'row', alignItems: 'center' },
  dockWrap: { width: 24, height: 24 },
  dock: { width: 24, height: 24, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  list: { flex: 1, marginHorizontal: -2 },
  listContent: { gap: 8, paddingHorizontal: 2, paddingBottom: 48 },
  card: { padding: 6, gap: 4, borderRadius: 6, backgroundColor: colors.slate50, borderWidth: 1, borderColor: 'transparent' },
  cardHover: { backgroundColor: colors.slate100 },
  cardActive: { backgroundColor: '#f0f5f4', borderColor: colors.dew75 },
  thumb: { width: THUMB_W, height: THUMB_H, borderRadius: 3, overflow: 'hidden', borderWidth: 1, borderColor: colors.slate200 },
  cardLabel: { fontFamily: fonts.geistRegular, fontSize: 11, lineHeight: 16, color: colors.slate500 },
  cardLabelActive: { fontFamily: fonts.geistMedium, color: colors.slate800 },
  fade: { position: 'absolute', left: 1, right: 1, bottom: 1, height: 96, borderBottomLeftRadius: 8, borderBottomRightRadius: 8, overflow: 'hidden' },
  addButton: { position: 'absolute', left: 9, bottom: 7, width: 122, height: 28, alignItems: 'center', justifyContent: 'center' },
  addLabel: { fontFamily: fonts.geistMedium, fontSize: 10, lineHeight: 16, letterSpacing: 0.12, color: colors.white },
});

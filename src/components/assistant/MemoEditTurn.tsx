import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { colors, fonts } from '../../theme';
import { pointer } from '../../theme/cursor';
import { press, transition } from '../../theme/motion';
import { useHover } from '../../hooks/useHover';
import { MemoTurn, targetLabel, useMemoAssistant } from '../../state/memoAssistant';
import { Icon } from '../Icon';
import { ActionButton, CopyButton } from './AnswerView';
import { FadeIn } from './FadeIn';
import { ShimmerText } from './ShimmerText';

/**
 * One request to edit IC memo text, as a pair of messages (Figma 1715:68743):
 * - the user's pine bubble, quoting the selected text above the prompt;
 * - the reply: "Thinking…" then "Thought for N secs", a line of text, and a card with the change.
 *
 * The card moves through review (old text struck through, new text in green, Accept / Cancel) → applying (Stop) →
 * applied (the new text and "Undo changes") or cancelled. An undo request gets its own reply: the reverted text.
 */
export function MemoEditTurn({ turn }: { turn: MemoTurn }) {
  const memo = useMemoAssistant();
  // An undo keeps saying "Thinking…" while the slide updates, as in the design; an edit shows its card meanwhile.
  const thinking = turn.phase === 'thinking' || (turn.kind === 'undo' && turn.phase === 'applying');
  return (
    <View style={styles.turn}>
      <FadeIn style={styles.userRow}>
        <View style={styles.bubble}>
          <View style={styles.quote}>
            <Text numberOfLines={2} style={styles.quoteText}>
              {turn.quote}
            </Text>
          </View>
          <Text style={styles.prompt}>{turn.prompt}</Text>
        </View>
      </FadeIn>

      <View style={styles.reply}>
        <Thought turn={turn} onToggle={() => memo.toggle(turn.id)} />
        {!thinking && (
          <FadeIn rise={4} duration={220} style={styles.replyBody}>
            {(turn.kind === 'edit' || turn.phase === 'reverted') && <Text style={styles.lead}>{turn.lead}</Text>}
            {turn.kind === 'edit' ? <EditCard turn={turn} /> : turn.phase === 'reverted' ? <RevertedCard turn={turn} /> : null}
            {turn.phase !== 'applying' && (
              <View style={styles.actions}>
                <CopyButton text={turn.after} />
                {turn.kind === 'edit' && (turn.phase === 'review' || turn.phase === 'cancelled') && (
                  <ActionButton icon="refresh" label="Regenerate" onPress={() => memo.regenerate(turn.id)} />
                )}
              </View>
            )}
          </FadeIn>
        )}
      </View>
    </View>
  );
}

/** "Thinking…" (shimmering, with a live counter) and then "Thought for N secs", which opens the steps. */
function Thought({ turn, onToggle }: { turn: MemoTurn; onToggle: () => void }) {
  const working = turn.phase === 'thinking' || (turn.kind === 'undo' && turn.phase === 'applying');
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!working) return;
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, [working]);
  const secs = working ? Math.max(1, Math.floor((now - turn.startedAt) / 1000)) : turn.thoughtSecs;
  const steps =
    turn.kind === 'undo'
      ? ['Finding the previous version', `Restoring ${targetLabel(turn.target)}`]
      : ['Reading the selected text', `Rewriting for "${turn.prompt}"`, 'Checking the key figures are kept'];
  return (
    <View style={styles.thought}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: turn.expanded }} onPress={onToggle} style={[styles.thoughtLine, pointer]}>
        {working ? (
          <ShimmerText style={styles.thoughtText} base={colors.slate500} shine={colors.slate900}>
            Thinking…
          </ShimmerText>
        ) : (
          <Text style={[styles.thoughtText, turn.expanded && { color: colors.pine700 }]}>{`Thought for ${secs} ${secs === 1 ? 'sec' : 'secs'}`}</Text>
        )}
        <Icon name="thoughtChevron" size={16} style={turn.expanded ? styles.flipped : undefined} />
      </Pressable>
      {turn.expanded && (
        <View style={styles.steps}>
          {steps.map((s) => (
            <Text key={s} style={styles.step}>
              {s}
            </Text>
          ))}
        </View>
      )}
    </View>
  );
}

function EditCard({ turn }: { turn: MemoTurn }) {
  const memo = useMemoAssistant();
  const applied = turn.phase === 'applied';
  return (
    <View style={styles.card}>
      <Text style={styles.cardLabel}>{targetLabel(turn.target)}</Text>
      {!applied && (
        <Text numberOfLines={3} style={styles.struck}>
          {turn.before}
        </Text>
      )}
      <View style={styles.newText}>
        <Text style={styles.newTextLabel}>{turn.after}</Text>
      </View>
      {turn.phase === 'review' && (
        <View style={styles.buttons}>
          <CardButton label="Accept" primary onPress={() => memo.accept(turn.id)} />
          <CardButton label="Cancel" onPress={() => memo.cancel(turn.id)} />
        </View>
      )}
      {turn.phase === 'applying' && (
        <View style={styles.buttons}>
          <CardButton label="Stop" onPress={memo.stop} />
        </View>
      )}
      {turn.phase === 'cancelled' && <Text style={styles.status}>Cancelled</Text>}
      {/* Sent messages never change afterwards: the link stays as it was, and an edit can only be undone once. */}
      {applied && <UndoLink onPress={() => memo.undo(turn.id)} />}
    </View>
  );
}

/** The reply to "Undo this change": the text as it is again, on grey. */
function RevertedCard({ turn }: { turn: MemoTurn }) {
  return (
    <View style={styles.card}>
      <Text style={styles.cardLabel}>{targetLabel(turn.target)}</Text>
      <View style={[styles.newText, styles.revertedText]}>
        <Text numberOfLines={4} style={styles.newTextLabel}>
          {turn.after}
        </Text>
      </View>
    </View>
  );
}

function CardButton({ label, primary, onPress }: { label: string; primary?: boolean; onPress: () => void }) {
  const { hovered, handlers } = useHover();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      {...handlers}
      style={({ pressed }) => [
        styles.button,
        primary ? styles.primary : styles.secondary,
        hovered && (primary ? styles.primaryHover : styles.secondaryHover),
        transition(['background-color']),
        pointer,
        press(pressed),
      ]}
    >
      <Text style={[styles.buttonText, { color: primary ? colors.white : colors.slate800 }]}>{label}</Text>
    </Pressable>
  );
}

function UndoLink({ onPress }: { onPress: () => void }) {
  const { hovered, handlers } = useHover();
  return (
    <Pressable accessibilityRole="button" onPress={onPress} {...handlers} style={[styles.undo, pointer]}>
      <Svg width={12} height={12} viewBox="0 0 12 12" fill="none">
        <Path d="M4.5 2.5 2 5l2.5 2.5M2 5h5a3 3 0 0 1 0 6H6" stroke={colors.pine700} strokeWidth={1} strokeLinecap="round" strokeLinejoin="round" />
      </Svg>
      <Text style={[styles.undoText, hovered && styles.undoHover]}>Undo changes</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  turn: { width: '100%', gap: 20 },
  userRow: { width: '100%', alignItems: 'flex-end', paddingLeft: 32 },
  // The user's message about a memo edit is pine, with the selected text quoted inside it.
  bubble: {
    width: '73%',
    backgroundColor: colors.pine800,
    paddingHorizontal: 10,
    paddingTop: 10,
    paddingBottom: 8,
    gap: 8,
    borderTopLeftRadius: 8,
    borderTopRightRadius: 8,
    borderBottomLeftRadius: 8,
    borderBottomRightRadius: 4,
  },
  quote: {
    borderLeftWidth: 2,
    borderLeftColor: 'rgba(255,255,255,0.4)',
    paddingLeft: 8,
    paddingVertical: 4,
    paddingRight: 6,
    borderRadius: 2,
    backgroundColor: 'rgba(10,41,22,0.35)',
  },
  quoteText: { fontFamily: fonts.geistRegular, fontSize: 11, lineHeight: 14, color: 'rgba(255,255,255,0.75)' },
  prompt: { fontFamily: fonts.geistRegular, fontSize: 12, lineHeight: 18, color: colors.white },
  reply: { width: '100%', gap: 4 },
  replyBody: { gap: 12 },
  thought: { gap: 6 },
  thoughtLine: { flexDirection: 'row', alignItems: 'center', gap: 2, alignSelf: 'flex-start' },
  thoughtText: { fontFamily: fonts.geistRegular, fontSize: 11, lineHeight: 16, color: colors.slate500 },
  flipped: { transform: [{ rotate: '180deg' }] },
  steps: { gap: 4, paddingLeft: 8, borderLeftWidth: 1, borderLeftColor: colors.slate200 },
  step: { fontFamily: fonts.geistRegular, fontSize: 11, lineHeight: 16, color: colors.slate600 },
  lead: { fontFamily: fonts.geistRegular, fontSize: 12, lineHeight: 18, color: colors.slate800 },
  card: {
    borderWidth: 1,
    borderColor: colors.slate100,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingTop: 10,
    paddingBottom: 12,
    gap: 8,
    backgroundColor: colors.white,
  },
  cardLabel: { fontFamily: fonts.geistRegular, fontSize: 10, lineHeight: 14, color: colors.slate600 },
  struck: { fontFamily: fonts.geistRegular, fontSize: 11, lineHeight: 16, color: colors.slate400, textDecorationLine: 'line-through' },
  newText: { backgroundColor: colors.dew75, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 8 },
  revertedText: { backgroundColor: colors.slate50 },
  newTextLabel: { fontFamily: fonts.geistRegular, fontSize: 11, lineHeight: 16, color: colors.slate800 },
  buttons: { flexDirection: 'row', gap: 8 },
  button: { height: 28, paddingHorizontal: 12, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  primary: { backgroundColor: colors.pine800 },
  primaryHover: { backgroundColor: colors.pine900 },
  secondary: { backgroundColor: colors.white, borderWidth: 1, borderColor: colors.slate200 },
  secondaryHover: { backgroundColor: colors.slate50 },
  buttonText: { fontFamily: fonts.geistMedium, fontSize: 11, lineHeight: 16 },
  status: { fontFamily: fonts.geistRegular, fontSize: 10, lineHeight: 14, color: colors.slate500 },
  undo: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start' },
  undoText: { fontFamily: fonts.geistRegular, fontSize: 10, lineHeight: 14, color: colors.pine700 },
  undoHover: { textDecorationLine: 'underline' },
  actions: { flexDirection: 'row', gap: 4 },
});

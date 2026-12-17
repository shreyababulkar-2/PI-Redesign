import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, fonts } from '../../theme';
import { pointer } from '../../theme/cursor';
import { MemoJob, useMemoAssistant } from '../../state/memoAssistant';
import { Icon } from '../Icon';
import { ActionButton, CopyButton } from './AnswerView';
import { FadeIn } from './FadeIn';
import { ShimmerText } from './ShimmerText';

/**
 * One request to edit an IC memo slide, as a pair of messages (Figma "Edit slide via assistant", 2195:14226):
 * - the user's pine bubble, quoting the slide above the prompt;
 * - the reply: "Assistant is working" while the slide is being rewritten, then "Thought for N secs", a line of text
 *   and copy / regenerate. The review itself (Original / Updated, compare, Discard, Accept) lives on the slide.
 */
export function MemoEditTurn({ job }: { job: MemoJob }) {
  const memo = useMemoAssistant();
  const working = job.phase === 'working';
  const status = STATUS[job.phase];
  return (
    <View style={styles.turn}>
      <FadeIn style={styles.userRow}>
        <View style={styles.bubble}>
          <View style={styles.quote}>
            <Text numberOfLines={2} style={styles.quoteText}>
              {job.quote}
            </Text>
          </View>
          <Text numberOfLines={4} style={styles.prompt}>
            {job.prompt}
          </Text>
        </View>
      </FadeIn>

      <View style={styles.reply}>
        {working ? (
          <ShimmerText style={styles.workingText} base={colors.pine700} shine={colors.pine900}>
            Assistant is working…
          </ShimmerText>
        ) : (
          <Thought job={job} onToggle={() => memo.toggle(job.id)} />
        )}
        {!working && (
          <FadeIn rise={4} duration={220} style={styles.replyBody}>
            <Text style={styles.lead}>{job.phase === 'cancelled' ? 'You stopped this request. The slide is unchanged.' : job.lead}</Text>
            {status && <Text style={styles.status}>{status}</Text>}
            <View style={styles.actions}>
              <CopyButton text={job.updated.map((sl) => sl.title).join(', ')} />
              {job.phase !== 'accepted' && <ActionButton icon="refresh" label="Regenerate" onPress={() => memo.regenerate(job.id)} />}
            </View>
          </FadeIn>
        )}
      </View>
    </View>
  );
}

const STATUS: Partial<Record<MemoJob['phase'], string>> = {
  accepted: 'Changes accepted',
  discarded: 'Changes discarded',
};

/** "Thought for N secs", which opens the steps. */
function Thought({ job, onToggle }: { job: MemoJob; onToggle: () => void }) {
  const secs = job.thoughtSecs || 1;
  const steps = ['Reading the selected slide', `Rewriting for "${job.prompt}"`, 'Checking the key figures are kept'];
  return (
    <View style={styles.thought}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: job.expanded }} onPress={onToggle} style={[styles.thoughtLine, pointer]}>
        <Text style={[styles.thoughtText, job.expanded && { color: colors.pine700 }]}>{`Thought for ${secs} ${secs === 1 ? 'sec' : 'secs'}`}</Text>
        <Icon name="thoughtChevron" size={16} style={job.expanded ? styles.flipped : undefined} />
      </Pressable>
      {job.expanded && (
        <View style={styles.steps}>
          {steps.map((st) => (
            <Text key={st} style={styles.step}>
              {st}
            </Text>
          ))}
        </View>
      )}
    </View>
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
  workingText: { fontFamily: fonts.geistRegular, fontSize: 11, lineHeight: 16 },
  status: { fontFamily: fonts.geistRegular, fontSize: 10, lineHeight: 14, color: colors.slate500 },
  actions: { flexDirection: 'row', gap: 4 },
});

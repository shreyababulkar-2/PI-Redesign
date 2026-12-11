/**
 * Canned rewrites for editing IC memo text through the assistant (Figma 1715:68743). The prototype has no model, so a
 * request is answered from what it asks for: shorter/concise trims to the opening sentence, expand adds a line, and
 * anything else tightens the wording. The two paragraphs used in the Figma flow get the exact copy from the design.
 */

/** The rewrites shown in the design, keyed by the opening words of the original. */
const DESIGNED: { starts: string; concise: string[]; shorter: string[] }[] = [
  {
    starts: 'Lenskart is the definitive market leader',
    concise: [
      "Lenskart leads India's organized eyewear retail at ~30% share, double Titan Eyeplus's ~15%, backed by omnichannel reach, vertical integration and technology.",
      "Lenskart leads India's organized eyewear retail with ~30% share, twice Titan Eyeplus's ~15%, driven by omnichannel reach, vertical integration and the tech-led CX.",
    ],
    shorter: [
      "Lenskart leads India's organized eyewear retail with ~30% share, about twice Titan Eyeplus's ~15%.",
      "Lenskart holds ~30% of India's organized eyewear retail, about twice Titan Eyeplus's ~15%.",
    ],
  },
];

export type Rewrite = {
  text: string;
  /** What the assistant says above the review card. */
  lead: string;
};

const firstSentence = (t: string) => {
  const m = t
    .replace(/\s+/g, ' ')
    .trim()
    .match(/^.*?[.!?](\s|$)/);
  return (m ? m[0] : t).trim();
};

/** `variant` changes the wording when the user asks to regenerate. */
export function rewrite(before: string, prompt: string, variant = 0): Rewrite {
  const ask = prompt.toLowerCase();
  const shorter = /short|brief|trim|cut|condense/.test(ask);
  const concise = shorter || /concise|tight|crisp|simplif/.test(ask);
  const expand = /expand|longer|elaborate|detail|more on/.test(ask);
  const designed = DESIGNED.find((d) => before.trim().startsWith(d.starts));
  if (designed && concise) {
    const list = shorter ? designed.shorter : designed.concise;
    return {
      text: list[variant % list.length],
      lead: shorter
        ? 'I made the paragraph shorter and kept the key figures. Review the change below.'
        : 'I shortened the paragraph and kept the key figures. Review the change below.',
    };
  }
  if (concise) {
    const one = firstSentence(before).replace(/\s*\([^)]*\)/g, '');
    return {
      text: variant % 2 ? one.replace(/\b(very|significantly|definitive|strong|aggressive)\s+/gi, '') : one,
      lead: 'I tightened the text and kept the key figures. Review the change below.',
    };
  }
  if (expand) {
    return {
      text: `${before.trim()} ${variant % 2 ? 'This is the main point the committee should weigh.' : 'We will confirm this in diligence before the IC meeting.'}`,
      lead: 'I added a line of context. Review the change below.',
    };
  }
  return {
    text: firstSentence(before) === before.trim() ? before.trim().replace(/\s+/g, ' ') : firstSentence(before),
    lead: 'I rewrote the text as asked. Review the change below.',
  };
}

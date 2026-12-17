import { MemoBlock, MemoSlide, MemoTable } from './icMemo';

/**
 * Canned rewrites for editing IC memo slides through the assistant (Figma "Edit slide via assistant", 2195:14226). The prototype has no model, so a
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


export type SlideRewrite = {
  /** The slide as rewritten; it comes back as several slides when the content no longer fits one. */
  slides: MemoSlide[];
  /** What the assistant says above the review. */
  lead: string;
};

/** The two rows the design adds to the valuation table when asked for more key values. */
const EXTRA_ROWS = [
  ['Invested capital', '₹300 Cr', 'Initial investment used in the MOIC calculation'],
  ['Estimated proceeds', '~₹893 Cr', 'Base-case proceeds on the ₹300 Cr investment'],
];
const EXPANSION = [
  'Its focus on innovation, efficient distribution, and customer-centric solutions has further strengthened its competitive positioning and reinforced its leadership in the eyewear market.',
  'Additionally, its expanding retail footprint and continued focus on product innovation have enabled Lenskart to strengthen brand loyalty, capture a larger share of the market, and drive sustainable long-term growth.',
  'Management has also indicated plans to deepen omnichannel reach through new store formats and expanded home try-on services, which should further support repeat purchase rates and customer lifetime value.',
];

/** A copy of a block that can sit beside the original without sharing ids. */
const fresh = (b: MemoBlock, tag: string): MemoBlock => {
  const copy = JSON.parse(JSON.stringify(b)) as MemoBlock;
  const rename = (x: MemoBlock) => {
    x.id = `${x.id}~${tag}`;
    if (x.kind === 'row') x.blocks.forEach(rename);
  };
  rename(copy);
  return copy;
};

/**
 * Rewrite a whole slide from what was asked. "Shorter" trims the copy, "more values / table" adds rows to a table,
 * and "include / expand" adds bullets and moves the table to a new slide below (so one slide can become two).
 * Anything else tightens the copy.
 */
export function rewriteSlide(slide: MemoSlide, prompt: string, variant = 0): SlideRewrite {
  const ask = prompt.toLowerCase();
  const shorter = /short|brief|trim|cut|condense|concise|tight|crisp|simplif/.test(ask);
  const more = /value|metric|table|row|figure|number|add/.test(ask);
  const split = /split|two slides|2 slides|break (it |this )?(up|into)|separate|divide|move .* (to|onto) (a )?(new|next)/.test(ask);
  const expand = /expand|longer|elaborate|detail|include|driver|more on|strategy|positioning/.test(ask) && !shorter;
  const tag = `u${variant}`;
  let blocks = slide.blocks.map((b) => fresh(b, tag));

  if (split && blocks.length > 1) {
    // Two slides: the lead copy stays, the rest moves to a new slide below.
    const tableAt = blocks.findIndex((b) => b.kind === 'table');
    const cut = tableAt > 0 ? tableAt : Math.ceil(blocks.length / 2);
    const title = tableAt > 0 ? 'Key figures' : `${slide.title}, continued`;
    return {
      slides: [
        { ...slide, blocks: blocks.slice(0, cut) },
        { id: `${slide.id}-n${variant}`, eyebrow: slide.eyebrow, title, blocks: blocks.slice(cut) },
      ],
      lead: `I split the selected slide in two: the summary stays, and “${title}” is a new slide below. Review the edits before accepting any changes.`,
    };
  }

  if (expand) {
    const tables = blocks.filter((b): b is MemoTable => b.kind === 'table');
    const rest = blocks.filter((b) => b.kind !== 'table');
    const first = rest.findIndex((b) => b.kind === 'text');
    if (first >= 0) {
      const lead = rest[first];
      if (lead.kind === 'text') {
        const intro = lead.text.split('\n').slice(-1)[0];
        rest.splice(
          first,
          1,
          { ...lead, text: intro },
          { id: `${slide.id}-bullets~${tag}`, kind: 'text', text: EXPANSION.map((t) => `• ${t}`).join('\n') },
        );
      }
    }
    const out: MemoSlide[] = [{ ...slide, blocks: rest }];
    if (tables.length) out.push({ id: `${slide.id}-n${variant}`, eyebrow: slide.eyebrow, title: 'Key financials', blocks: tables });
    return {
      slides: out,
      lead: tables.length
        ? 'I expanded the selected slide and moved the table to a new slide below. Review the edits before accepting any changes.'
        : 'I expanded the selected slide. Review the edits before accepting any changes.',
    };
  }

  blocks = blocks.map((b) => {
    if (b.kind === 'text' && (shorter || !more)) return { ...b, text: rewrite(b.text, shorter ? prompt : 'shorter', variant).text };
    if (b.kind === 'table' && more && b.columns.length === 3) {
      const have = new Set(b.rows.map((r) => r[0]));
      return { ...b, rows: [...b.rows, ...EXTRA_ROWS.filter((r) => !have.has(r[0]))] };
    }
    return b;
  });
  return {
    slides: [{ ...slide, blocks }],
    lead: 'I shortened the selected slide and kept the key figures. Review the edits before accepting any changes.',
  };
}

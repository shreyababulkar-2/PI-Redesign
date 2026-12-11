import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { rewrite } from '../data/memoRewrites';

/**
 * Editing IC memo text through the assistant (Figma 1715:68743). The memo page says what text is selected (a target),
 * the assistant sends the request here, and this store runs the turn and tells the memo what to show on the slide:
 *
 *   thinking → review (Accept / Cancel) → applying (slide shows "Editing…", card shows Stop) → applied ("Edited",
 *   "Undo changes") · or cancelled
 *
 * Undo is a new message in the conversation, not a change to the old one: "Undo this change" with the current text
 * quoted, then thinking → applying → reverted.
 */

/** Where a piece of memo text lives: `${owner}#${path}` addresses it (owner = slide or block id). */
export type MemoTarget = {
  owner: string;
  path: string;
  slideNumber: number;
  slideTitle: string;
};
export const targetKey = (t: Pick<MemoTarget, 'owner' | 'path'>) => `${t.owner}#${t.path}`;
/** The label the assistant uses for a target: "Slide 2 · Company at a glance". */
export const targetLabel = (t: MemoTarget) => `Slide ${t.slideNumber} · ${t.slideTitle}`;

export type MemoPhase = 'thinking' | 'review' | 'applying' | 'applied' | 'cancelled' | 'reverted';

export type MemoTurn = {
  id: number;
  kind: 'edit' | 'undo';
  /** When it was sent, to order it among the other messages and for the thinking counter. */
  startedAt: number;
  /** The quoted context in the user's bubble. */
  quote: string;
  prompt: string;
  target: MemoTarget;
  before: string;
  after: string;
  lead: string;
  phase: MemoPhase;
  thoughtSecs: number;
  expanded: boolean;
  variant: number;
  /** For an applied edit that has since been undone. */
  undone?: boolean;
};

/** What the slide shows on a target while the assistant works on it. */
export type MemoMark = 'updating' | 'edited';

type Applier = {
  /** Called as the assistant starts writing to a target. */
  begin?: (target: MemoTarget) => void;
  /** Current text at a target. */
  read: (target: MemoTarget) => string;
  /** Write text at a target (the memo records it for Ctrl+Z). */
  write: (target: MemoTarget, text: string) => void;
};

type Ctx = {
  turns: MemoTurn[];
  marks: Record<string, MemoMark>;
  busy: boolean;
  request: (prompt: string, quote: string, target: MemoTarget) => void;
  accept: (id: number) => void;
  cancel: (id: number) => void;
  stop: () => void;
  undo: (id: number) => void;
  regenerate: (id: number) => void;
  toggle: (id: number) => void;
  clearMark: (key: string) => void;
  reset: () => void;
  register: (applier: Applier | null) => void;
};

const MemoAssistantContext = createContext<Ctx | null>(null);

/** Timings, ms, a little randomised so it doesn't feel mechanical. */
const THINK_MS: [number, number] = [1600, 2600];
const UNDO_THINK_MS: [number, number] = [1100, 1600];
const APPLY_MS: [number, number] = [1300, 1800];
const between = ([a, b]: [number, number]) => a + Math.random() * (b - a);
const secsSince = (t: number) => Math.max(1, Math.round((Date.now() - t) / 1000));

export function MemoAssistantProvider({ children }: { children: ReactNode }) {
  const [turns, setTurns] = useState<MemoTurn[]>([]);
  const [marks, setMarks] = useState<Record<string, MemoMark>>({});
  const applier = useRef<Applier | null>(null);
  const nextId = useRef(1);
  const timers = useRef<Record<number, ReturnType<typeof setTimeout>[]>>({});

  const later = useCallback((id: number, fn: () => void, ms: number) => {
    (timers.current[id] ??= []).push(setTimeout(fn, ms));
  }, []);
  const clearFor = useCallback((id: number) => {
    timers.current[id]?.forEach(clearTimeout);
    delete timers.current[id];
  }, []);
  useEffect(() => () => Object.values(timers.current).flat().forEach(clearTimeout), []);

  const patch = useCallback((id: number, change: Partial<MemoTurn>) => {
    setTurns((all) => all.map((t) => (t.id === id ? { ...t, ...change } : t)));
  }, []);
  const mark = useCallback((key: string, value: MemoMark | null) => {
    setMarks((m) => {
      const next = { ...m };
      if (value) next[key] = value;
      else delete next[key];
      return next;
    });
  }, []);

  const request = useCallback(
    (prompt: string, quote: string, target: MemoTarget) => {
      const id = nextId.current++;
      const before = applier.current?.read(target) ?? quote;
      const r = rewrite(before, prompt);
      const startedAt = Date.now();
      setTurns((all) => [
        ...all,
        {
          id,
          kind: 'edit',
          startedAt,
          quote,
          prompt,
          target,
          before,
          after: r.text,
          lead: r.lead,
          phase: 'thinking',
          thoughtSecs: 0,
          expanded: false,
          variant: 0,
        },
      ]);
      later(id, () => patch(id, { phase: 'review', thoughtSecs: secsSince(startedAt) }), between(THINK_MS));
    },
    [later, patch],
  );

  const accept = useCallback(
    (id: number) => {
      const turn = turns.find((t) => t.id === id);
      if (!turn || turn.phase !== 'review') return;
      const key = targetKey(turn.target);
      patch(id, { phase: 'applying' });
      mark(key, 'updating');
      applier.current?.begin?.(turn.target);
      later(
        id,
        () => {
          applier.current?.write(turn.target, turn.after);
          mark(key, 'edited');
          patch(id, { phase: 'applied', lead: `Updated Slide ${turn.target.slideNumber}. You can undo this change if required.` });
        },
        between(APPLY_MS),
      );
    },
    [turns, later, patch, mark],
  );

  const cancel = useCallback((id: number) => patch(id, { phase: 'cancelled' }), [patch]);

  /** Stop whatever is running: thinking turns stop, and an edit being applied is cancelled before it lands. */
  const stop = useCallback(() => {
    setTurns((all) =>
      all.map((t) => {
        if (t.phase !== 'thinking' && t.phase !== 'applying') return t;
        clearFor(t.id);
        mark(targetKey(t.target), null);
        return { ...t, phase: 'cancelled', thoughtSecs: t.thoughtSecs || secsSince(t.startedAt) };
      }),
    );
  }, [clearFor, mark]);

  const undo = useCallback(
    (id: number) => {
      const edit = turns.find((t) => t.id === id);
      if (!edit || edit.phase !== 'applied' || edit.undone) return;
      const uid = nextId.current++;
      const key = targetKey(edit.target);
      const current = applier.current?.read(edit.target) ?? edit.after;
      const startedAt = Date.now();
      setTurns((all) => [
        ...all.map((t) => (t.id === id ? { ...t, undone: true } : t)),
        {
          id: uid,
          kind: 'undo',
          startedAt,
          quote: `Slide ${edit.target.slideNumber} · ${current}`,
          prompt: 'Undo this change',
          target: edit.target,
          before: current,
          after: edit.before,
          lead: `Reverted Slide ${edit.target.slideNumber} to the previous version.`,
          phase: 'thinking',
          thoughtSecs: 0,
          expanded: false,
          variant: 0,
        },
      ]);
      const think = between(UNDO_THINK_MS);
      later(
        uid,
        () => {
          patch(uid, { phase: 'applying' });
          mark(key, 'updating');
          applier.current?.begin?.(edit.target);
        },
        think,
      );
      later(
        uid,
        () => {
          applier.current?.write(edit.target, edit.before);
          mark(key, 'edited');
          patch(uid, { phase: 'reverted', thoughtSecs: secsSince(startedAt) });
        },
        think + between(APPLY_MS),
      );
    },
    [turns, later, patch, mark],
  );

  const regenerate = useCallback(
    (id: number) => {
      const turn = turns.find((t) => t.id === id);
      if (!turn || (turn.phase !== 'review' && turn.phase !== 'cancelled')) return;
      const variant = turn.variant + 1;
      const r = rewrite(turn.before, turn.prompt, variant);
      const startedAt = Date.now();
      patch(id, { phase: 'thinking', variant, after: r.text, lead: r.lead, startedAt });
      later(id, () => patch(id, { phase: 'review', thoughtSecs: secsSince(startedAt) }), between(THINK_MS));
    },
    [turns, later, patch],
  );

  const toggle = useCallback((id: number) => setTurns((all) => all.map((t) => (t.id === id ? { ...t, expanded: !t.expanded } : t))), []);
  const clearMark = useCallback((key: string) => mark(key, null), [mark]);
  const reset = useCallback(() => {
    Object.keys(timers.current).forEach((id) => clearFor(Number(id)));
    setTurns([]);
    setMarks({});
  }, [clearFor]);
  const register = useCallback((a: Applier | null) => {
    applier.current = a;
  }, []);

  const busy = turns.some((t) => t.phase === 'thinking' || t.phase === 'applying');
  const value = useMemo(
    () => ({ turns, marks, busy, request, accept, cancel, stop, undo, regenerate, toggle, clearMark, reset, register }),
    [turns, marks, busy, request, accept, cancel, stop, undo, regenerate, toggle, clearMark, reset, register],
  );
  return <MemoAssistantContext.Provider value={value}>{children}</MemoAssistantContext.Provider>;
}

export function useMemoAssistant(): Ctx {
  const ctx = useContext(MemoAssistantContext);
  if (!ctx) throw new Error('useMemoAssistant must be used inside <MemoAssistantProvider>');
  return ctx;
}

import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { MemoSlide } from '../data/icMemo';
import { rewriteSlide } from '../data/memoRewrites';

/**
 * Editing the IC memo through the assistant works on whole slides (Figma "Edit slide via assistant", 2195:14226).
 * Only a slide can be handed to the assistant as context; individual blocks, text and table parts cannot.
 *
 * A request becomes a job on one slide:
 *
 *   working (the slide is blurred and locked; the user keeps editing other slides; a minute at most) →
 *   review (the slide sits in a container with Original / Updated, a side-by-side compare, Discard and Accept) →
 *   accepted (the slide is replaced) · discarded (the original stays) · cancelled (stopped while working)
 *
 * Several slides can be worked on at once. The memo page registers an applier so this store can read a slide and
 * put the accepted version in its place.
 */

/** The slide a request is about. */
export type MemoTarget = {
  slideId: string;
  slideNumber: number;
  slideTitle: string;
};
/** The label the assistant uses for a slide: "Slide 3 - Market analysis". */
export const targetLabel = (t: MemoTarget) => `Slide ${t.slideNumber} - ${t.slideTitle}`;

export type MemoPhase = 'working' | 'review' | 'accepted' | 'discarded' | 'cancelled';
export type MemoView = 'original' | 'updated';

export type MemoJob = {
  id: number;
  /** When it was sent, for ordering among the chat messages and the thinking counter. */
  startedAt: number;
  /** The quoted context in the user's bubble. */
  quote: string;
  prompt: string;
  target: MemoTarget;
  original: MemoSlide;
  /** The slide as the assistant rewrote it; it can come back as several slides. */
  updated: MemoSlide[];
  lead: string;
  phase: MemoPhase;
  /** Which version the review container shows. */
  view: MemoView;
  /** The side-by-side compare is open. */
  comparing: boolean;
  thoughtSecs: number;
  expanded: boolean;
  variant: number;
};

type Applier = {
  /** The slide as it is now, or null if it was deleted. */
  read: (slideId: string) => MemoSlide | null;
  /** Replace a slide with the accepted slides (more than one when the assistant split it). */
  replace: (slideId: string, slides: MemoSlide[]) => void;
};

type Ctx = {
  jobs: MemoJob[];
  /** Jobs still being worked on. */
  working: MemoJob[];
  busy: boolean;
  /** The job on a slide that is working or waiting for review, if any. */
  jobFor: (slideId: string) => MemoJob | null;
  request: (prompt: string, quote: string, target: MemoTarget) => void;
  accept: (id: number) => void;
  discard: (id: number) => void;
  setView: (id: number, view: MemoView) => void;
  compare: (id: number, open: boolean) => void;
  stop: () => void;
  regenerate: (id: number) => void;
  toggle: (id: number) => void;
  reset: () => void;
  register: (applier: Applier | null) => void;
};

const MemoAssistantContext = createContext<Ctx | null>(null);

/**
 * How long a slide takes. The real assistant needs up to a minute; the prototype keeps it to a few seconds, and a
 * slide that is asked for later finishes later, so several can be seen overlapping.
 */
const WORK_MS: [number, number] = [5500, 8500];
const between = ([a, b]: [number, number]) => a + Math.random() * (b - a);
const secsSince = (t: number) => Math.max(1, Math.round((Date.now() - t) / 1000));

export function MemoAssistantProvider({ children }: { children: ReactNode }) {
  const [jobs, setJobs] = useState<MemoJob[]>([]);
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

  const patch = useCallback((id: number, change: Partial<MemoJob>) => {
    setJobs((all) => all.map((j) => (j.id === id ? { ...j, ...change } : j)));
  }, []);

  const request = useCallback(
    (prompt: string, quote: string, target: MemoTarget) => {
      const original = applier.current?.read(target.slideId);
      if (!original) return;
      const id = nextId.current++;
      const r = rewriteSlide(original, prompt);
      const startedAt = Date.now();
      setJobs((all) => [
        ...all,
        {
          id,
          startedAt,
          quote,
          prompt,
          target,
          original,
          updated: r.slides,
          lead: r.lead,
          phase: 'working',
          view: 'original',
          comparing: false,
          thoughtSecs: 0,
          expanded: false,
          variant: 0,
        },
      ]);
      later(id, () => patch(id, { phase: 'review', thoughtSecs: secsSince(startedAt) }), between(WORK_MS));
    },
    [later, patch],
  );

  const accept = useCallback(
    (id: number) => {
      const job = jobs.find((j) => j.id === id);
      if (!job || job.phase !== 'review') return;
      applier.current?.replace(job.target.slideId, job.updated);
      patch(id, { phase: 'accepted', comparing: false });
    },
    [jobs, patch],
  );

  const discard = useCallback((id: number) => patch(id, { phase: 'discarded', comparing: false }), [patch]);
  const setView = useCallback((id: number, view: MemoView) => patch(id, { view }), [patch]);
  const compare = useCallback((id: number, open: boolean) => patch(id, { comparing: open }), [patch]);

  /** Stop whatever is being worked on: the slides go back to normal. */
  const stop = useCallback(() => {
    setJobs((all) =>
      all.map((j) => {
        if (j.phase !== 'working') return j;
        clearFor(j.id);
        return { ...j, phase: 'cancelled', thoughtSecs: j.thoughtSecs || secsSince(j.startedAt) };
      }),
    );
  }, [clearFor]);

  const regenerate = useCallback(
    (id: number) => {
      const job = jobs.find((j) => j.id === id);
      if (!job || (job.phase !== 'review' && job.phase !== 'cancelled' && job.phase !== 'discarded')) return;
      const variant = job.variant + 1;
      const r = rewriteSlide(job.original, job.prompt, variant);
      const startedAt = Date.now();
      patch(id, { phase: 'working', variant, updated: r.slides, lead: r.lead, startedAt, view: 'original', comparing: false });
      later(id, () => patch(id, { phase: 'review', thoughtSecs: secsSince(startedAt) }), between(WORK_MS));
    },
    [jobs, later, patch],
  );

  const toggle = useCallback((id: number) => setJobs((all) => all.map((j) => (j.id === id ? { ...j, expanded: !j.expanded } : j))), []);
  const reset = useCallback(() => {
    Object.keys(timers.current).forEach((id) => clearFor(Number(id)));
    setJobs([]);
  }, [clearFor]);
  const register = useCallback((a: Applier | null) => {
    applier.current = a;
  }, []);

  const working = useMemo(() => jobs.filter((j) => j.phase === 'working'), [jobs]);
  const jobFor = useCallback(
    (slideId: string) => jobs.find((j) => j.target.slideId === slideId && (j.phase === 'working' || j.phase === 'review')) ?? null,
    [jobs],
  );
  const value = useMemo(
    () => ({
      jobs,
      working,
      busy: working.length > 0,
      jobFor,
      request,
      accept,
      discard,
      setView,
      compare,
      stop,
      regenerate,
      toggle,
      reset,
      register,
    }),
    [jobs, working, jobFor, request, accept, discard, setView, compare, stop, regenerate, toggle, reset, register],
  );
  return <MemoAssistantContext.Provider value={value}>{children}</MemoAssistantContext.Provider>;
}

export function useMemoAssistant(): Ctx {
  const ctx = useContext(MemoAssistantContext);
  if (!ctx) throw new Error('useMemoAssistant must be used inside <MemoAssistantProvider>');
  return ctx;
}

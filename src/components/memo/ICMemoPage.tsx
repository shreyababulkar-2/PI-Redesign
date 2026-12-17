import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { LayoutChangeEvent, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Svg, { Circle, Defs, G, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { colors, fonts } from '../../theme';
import { appear, leaving, press, transition } from '../../theme/motion';
import { pointer } from '../../theme/cursor';
import { useActiveTab } from '../../state/activeTab';
import { useHover } from '../../hooks/useHover';
import { WithTooltip } from '../Tooltip';
import { MemoBlock, MemoSlide, MemoText, TIDY_TEXT, initialSlides } from '../../data/icMemo';
import { SlideRail, THUMB_W } from './SlideRail';
import { NOTE_CONTENT_ID, useSelectionContext } from '../../state/selectionContext';
import { MemoTarget, targetLabel, useMemoAssistant } from '../../state/memoAssistant';
import { ReviewContainer, StatusDock, WorkingOverlay, REVIEW_BLUE } from './SlideReview';
import {
  MemoBarsBlock,
  MemoCalloutBlock,
  MemoChartBlock,
  MemoKpisBlock,
  MemoPillarsBlock,
  MemoTableBlock,
  MemoTimelineBlock,
  CellRef,
  TableSel,
} from './MemoBlocks';
import {
  EDIT_BLUE,
  EDIT_TINT,
  Field,
  MemoEditContext,
  caretToEnd,
  editPress,
  setPath,
  useMemoEdit,
} from './editing';

/**
 * IC memo tab with in-place editing (Figma 1849:20396). Click a block to edit it where it sits. A slide keeps its
 * 16:9 frame; when the text grows past it, the overflow is shaded and "Tidy up" offers to fix the whole slide: it
 * refreshes (skeleton), then either tightens the slide or moves the table to a new slide below it.
 */
const SLIDE_RATIO = 9 / 16;
const SLIDE_MAX = 768;
/** Overflow up to this many px is tightened in the same slide; more than that moves the table to a new slide. */
const TIGHTEN_LIMIT = 40;

/** Apply `fn` to every block, including the ones inside side-by-side rows. */
const mapBlocks = (blocks: MemoBlock[], fn: (b: MemoBlock) => MemoBlock): MemoBlock[] =>
  blocks.map((b) => (b.kind === 'row' ? { ...b, blocks: mapBlocks(b.blocks, fn) } : fn(b)));
/** Remove a block wherever it sits; a row left with one block collapses to that block. */
const dropBlock = (blocks: MemoBlock[], id: string): MemoBlock[] =>
  blocks
    .filter((b) => b.id !== id)
    .map((b) => {
      if (b.kind !== 'row') return b;
      const rest = dropBlock(b.blocks, id);
      return rest.length === 1 ? rest[0] : { ...b, blocks: rest };
    });

/** Kept outside the component: reading the clock is only done from event handlers. */
const timestamp = () => Date.now();

export const RAIL_SLOT_ID = 'memo-rail-slot';
const SLIDE_DOM_PREFIX = 'memo-slide-';
const blockDomId = (id: string) => `memo-block-${id}`;

/** While dragging: a grabbing cursor everywhere and no text selection. */
function setDragCursor(on: boolean) {
  if (typeof document === 'undefined') return;
  document.body.style.userSelect = on ? 'none' : '';
  document.body.style.cursor = on ? 'grabbing' : '';
}
const slideDomId = (id: string) => `${SLIDE_DOM_PREFIX}${id}`;

/** Find a block anywhere on a slide, including inside side-by-side rows. */
const findBlock = (blocks: MemoBlock[], id: string): MemoBlock | null => {
  for (const b of blocks) {
    if (b.id === id) return b;
    if (b.kind === 'row') {
      const hit = findBlock(b.blocks, id);
      if (hit) return hit;
    }
  }
  return null;
};

/** The list a block sits in: the slide's own blocks, or the side-by-side row holding it. */
const siblingsOf = (blocks: MemoBlock[], id: string): { list: MemoBlock[]; rowId: string | null } | null => {
  if (blocks.some((b) => b.id === id)) return { list: blocks, rowId: null };
  for (const b of blocks) if (b.kind === 'row' && b.blocks.some((c) => c.id === id)) return { list: b.blocks, rowId: b.id };
  return null;
};

/** Move block `id` to position `to` (counted before the move) in its list. */
const moveInList = (list: MemoBlock[], id: string, to: number): MemoBlock[] => {
  const from = list.findIndex((b) => b.id === id);
  if (from < 0) return list;
  const out = [...list];
  const [item] = out.splice(from, 1);
  out.splice(to > from ? to - 1 : to, 0, item);
  return out;
};

/** Every block on a slide in reading order, with side-by-side rows opened up. */
const flatBlocks = (blocks: MemoBlock[]): MemoBlock[] => blocks.flatMap((b) => (b.kind === 'row' ? flatBlocks(b.blocks) : [b]));

/** Insert `block` right after the block with id `afterId`, wherever it sits. */
const insertAfter = (blocks: MemoBlock[], afterId: string, block: MemoBlock): MemoBlock[] =>
  blocks.flatMap((b) => (b.id === afterId ? [b, block] : b.kind === 'row' ? [{ ...b, blocks: insertAfter(b.blocks, afterId, block) }] : [b]));

/** A deep copy of a block with new ids, so a duplicate or paste never shares ids with the original. */
const withFreshIds = (b: MemoBlock): MemoBlock => {
  const copy = JSON.parse(JSON.stringify(b)) as MemoBlock;
  copy.id = nextId();
  if (copy.kind === 'row') copy.blocks = copy.blocks.map(withFreshIds);
  return copy;
};

/** Esc steps out one level, like PowerPoint: a text in a block → that block, a table part → the table, else nothing. */
const escapeTarget = (slides: MemoSlide[], sel: string | null): string | null => {
  if (!sel) return null;
  const owner = ownerOf(sel);
  if (sel.includes('@')) return owner;
  if (sel.includes('#')) return slides.some((s) => s.id === owner) ? null : owner;
  return null;
};

/** The slide or block a selection id belongs to. */
const ownerOf = (id: string) => id.split(/[@#]/)[0];

/** `${blockId}@cell:r:c` → the table cell being edited. A table has no column or row selection: it is a whole table (delete it) or a cell (edit its text). */
const parseTableSel = (id: string): TableSel | null => {
  const [kind, a, b] = (id.split('@')[1] ?? '').split(':');
  return kind === 'cell' ? { kind: 'cell', r: Number(a), c: Number(b) } : null;
};
const tableSelId = (blockId: string, t: TableSel) => (t.kind === 'cell' ? `${blockId}@cell:${t.r}:${t.c}` : blockId);

type Snapshot = { slides: MemoSlide[]; tight: string[] };
const HISTORY_LIMIT = 100;
/** Keystrokes in the same block closer together than this undo as one step. */
const TYPING_GAP = 1000;

const nextId = (() => {
  let n = 0;
  return () => `n${++n}`;
})();

/** `onSlideChange` reports the title of the slide in view, for the floating header's chip. */
export function ICMemoPage({ onSlideChange }: { onSlideChange?: (title: string) => void }) {
  const { switching } = useActiveTab();
  const [slides, setSlides] = useState<MemoSlide[]>(initialSlides);
  // What is selected: a block id, or `${blockId}@${row}:${col}` for a table cell being edited.
  const [selected, setSelected] = useState<string | null>(null);
  const assistantContext = useSelectionContext();
  const memo = useMemoAssistant();
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [tightIds, setTightIds] = useState<string[]>([]);
  const [overflow, setOverflow] = useState<Record<string, number>>({});
  const [toast, setToast] = useState<string | null>(null);

  // Undo history (Ctrl/Cmd+Z, Shift for redo). Each entry is the deck as it was before a change.
  const past = useRef<Snapshot[]>([]);
  const future = useRef<Snapshot[]>([]);
  const lastTyping = useRef<{ block: string; at: number } | null>(null);
  const current = useRef<Snapshot>({ slides, tight: tightIds });
  useEffect(() => {
    current.current = { slides, tight: tightIds };
  }, [slides, tightIds]);
  const record = () => {
    past.current.push(current.current);
    if (past.current.length > HISTORY_LIMIT) past.current.shift();
    future.current = [];
  };
  const restore = useCallback((from: React.MutableRefObject<Snapshot[]>, to: React.MutableRefObject<Snapshot[]>) => {
    const snap = from.current.pop();
    if (!snap) return;
    to.current.push(current.current);
    lastTyping.current = null;
    setSlides(snap.slides);
    setTightIds(snap.tight);
    // Keep editing the selected block if it still exists after the jump.
    setSelected((sel) => (sel && snap.slides.some((sl) => JSON.stringify(sl.blocks).includes(`"id":"${sel}"`)) ? sel : null));
  }, []);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 3600);
    return () => clearTimeout(id);
  }, [toast]);

  const editText = (slideId: string, blockId: string, patch: Partial<MemoText>) => {
    // Typing in one block within a second counts as one step; formatting is always its own step.
    const now = timestamp();
    const typing = 'text' in patch && Object.keys(patch).length === 1;
    const last = lastTyping.current;
    if (!typing || !last || last.block !== blockId || now - last.at > TYPING_GAP) record();
    lastTyping.current = typing ? { block: blockId, at: now } : null;
    setSlides((all) =>
      all.map((s) =>
        s.id !== slideId
          ? s
          : {
              ...s,
              blocks: mapBlocks(s.blocks, (b) => (b.id === blockId && b.kind === 'text' ? { ...b, ...patch } : b)),
            },
      ),
    );
  };

  /**
   * The assistant only takes whole slides as context (Figma 2195:14226). Selecting a slide outlines it and puts
   * "Slide 3 - Market analysis" above the composer; the slide in the context is the single source of the outline.
   */
  const selectSlide = (slideId: string) => {
    const i = slides.findIndex((sl) => sl.id === slideId);
    if (i < 0 || memo.jobFor(slideId)) return;
    const memoTarget: MemoTarget = { slideId, slideNumber: i + 1, slideTitle: slides[i].title };
    assistantContext.set(targetLabel(memoTarget), { memoTarget });
  };
  const contextSlideId = (assistantContext.meta as { memoTarget?: MemoTarget } | null)?.memoTarget?.slideId ?? null;
  const selectedSlideId = assistantContext.text ? contextSlideId : null;
  const clearSlideContext = () => {
    if (contextSlideId) assistantContext.clear();
  };

  /**
   * Select a block, a text field or a table cell to edit or delete it. Blocks are never handed to the assistant on
   * their own: the slide they sit on is.
   */
  const select = (id: string | null) => {
    setSelected(id);
    if (!id) return;
    const slide = slides.find((sl) => sl.id === ownerOf(id) || findBlock(sl.blocks, ownerOf(id)));
    if (slide) selectSlide(slide.id);
  };

  /** Edit any text on a slide by its field address (owner = slide or block id). Typing in one field is one undo step. */
  const editField = (owner: string, path: string, value: string) => {
    const key = `${owner}#${path}`;
    const now = timestamp();
    const last = lastTyping.current;
    if (!last || last.block !== key || now - last.at > TYPING_GAP) record();
    lastTyping.current = { block: key, at: now };
    setSlides((all) =>
      all.map((s) =>
        s.id === owner ? setPath(s, path, value) : { ...s, blocks: mapBlocks(s.blocks, (b) => (b.id === owner ? setPath(b, path, value) : b)) },
      ),
    );
  };

  /** Edit one table cell (row -1 is the header). Typing in the same cell groups into one undo step. */
  const editCell = (slideId: string, blockId: string, { r, c }: CellRef, value: string) => {
    const key = `${blockId}@${r}:${c}`;
    const now = timestamp();
    const last = lastTyping.current;
    if (!last || last.block !== key || now - last.at > TYPING_GAP) record();
    lastTyping.current = { block: key, at: now };
    setSlides((all) =>
      all.map((s) =>
        s.id !== slideId
          ? s
          : {
              ...s,
              blocks: mapBlocks(s.blocks, (b) => {
                if (b.id !== blockId || b.kind !== 'table') return b;
                if (r < 0) return { ...b, columns: b.columns.map((h, j) => (j === c ? value : h)) };
                return { ...b, rows: b.rows.map((row, ri) => (ri !== r ? row : row.map((v, j) => (j === c ? value : v)))) };
              }),
            },
      ),
    );
  };

  const clearSlideRef = useRef(clearSlideContext);
  useEffect(() => {
    clearSlideRef.current = clearSlideContext;
  });
  // A click anywhere in the note column that isn't on a slide clears the selection (Esc is handled with the shortcuts). Clicks in the assistant
  // keep it, so you can ask about what you selected.
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const onDown = (e: PointerEvent) => {
      const t = e.target instanceof Element ? e.target : null;
      if (!t || !t.closest(`#${NOTE_CONTENT_ID}`)) return;
      if (t.closest(`[id^="${SLIDE_DOM_PREFIX}"]`)) return;
      setSelected(null);
      clearSlideRef.current();
    };
    window.addEventListener('pointerdown', onDown, true);
    return () => window.removeEventListener('pointerdown', onDown, true);
  }, []);

  const removeBlock = (slideId: string, blockId: string) => {
    record();
    setSelected(null);
    setSlides((all) => all.map((s) => (s.id !== slideId ? s : { ...s, blocks: dropBlock(s.blocks, blockId) })));
  };

  // ---- Slide navigation: ticks on the left edge, thumbnails on hover (Figma 1522:8295).
  const [railSlot, setRailSlot] = useState<Element | null>(null);
  const [activeSlide, setActiveSlide] = useState(slides[0].id);
  const [docked, setDocked] = useState(false);
  const activeTitle = slides.find((sl) => sl.id === activeSlide)?.title ?? slides[0]?.title ?? '';
  useEffect(() => onSlideChange?.(activeTitle), [activeTitle, onSlideChange]);
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    // The slot lives outside the scroll area (ResearchNoteScreen), so the rail stays put while slides scroll.
    const raf = requestAnimationFrame(() => setRailSlot(document.getElementById(RAIL_SLOT_ID)));
    return () => cancelAnimationFrame(raf);
  }, []);
  const slideKey = slides.map((sl) => sl.id).join(',');
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof IntersectionObserver === 'undefined') return;
    // A slide is "current" while it crosses a band about a third of the way down the window.
    const io = new IntersectionObserver(
      (entries) => {
        const hit = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (hit) setActiveSlide(hit.target.id.replace(SLIDE_DOM_PREFIX, ''));
      },
      { rootMargin: '-30% 0px -60% 0px' },
    );
    slideKey.split(',').forEach((id) => {
      const el = document.getElementById(slideDomId(id));
      if (el) io.observe(el);
    });
    return () => io.disconnect();
  }, [slideKey]);
  const goToSlide = useCallback((id: string) => {
    setActiveSlide(id);
    const el = Platform.OS === 'web' ? document.getElementById(slideDomId(id)) : null;
    if (!el) return;
    el.style.scrollMarginTop = '64px'; // land below the floating header
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, []);
  const addSlide = () => {
    record();
    const id = nextId();
    setSlides((all) => [
      ...all,
      { id, eyebrow: 'New slide', title: 'Untitled slide', blocks: [{ id: nextId(), kind: 'text', text: 'Click to start writing.' }] },
    ]);
    setTimeout(() => goToSlide(id), 60);
  };

  // The assistant reads a slide, and puts the accepted version in its place, through this (the change lands in Ctrl+Z
  // history like any other edit).
  const { register } = memo;
  useEffect(() => {
    register({
      read: (slideId) => current.current.slides.find((sl) => sl.id === slideId) ?? null,
      replace: (slideId, next) => {
        const at = current.current.slides.findIndex((sl) => sl.id === slideId);
        if (at < 0) return;
        record();
        lastTyping.current = null;
        // The first slide keeps the original's place and id; any extra slide the assistant made gets its own.
        const made = next.map((sl, k) => (k === 0 ? { ...sl, id: slideId } : { ...sl, id: nextId() }));
        setSlides((all) => {
          const i = all.findIndex((sl) => sl.id === slideId);
          return i < 0 ? all : [...all.slice(0, i), ...made, ...all.slice(i + 1)];
        });
        setSelected(null);
        setToast(`Slide ${at + 1} has been updated${made.length > 1 ? ', with a new slide added below.' : '!'}`);
      },
    });
    return () => register(null);
    // Registered once: reads and writes go through refs and state setters, so they always see the latest deck.
  }, [register]);

  // A slide the assistant starts on lets go of whatever was being edited in it.
  const workingKey = memo.working.map((j) => j.target.slideId).join(',');
  useEffect(() => {
    const ids = workingKey.split(',');
    setSelected((sel) => {
      if (!sel) return sel;
      const owner = ownerOf(sel);
      const slide = current.current.slides.find((sl) => sl.id === owner || findBlock(sl.blocks, owner));
      return slide && ids.includes(slide.id) ? null : sel;
    });
  }, [workingKey]);

  // When a slide's review is ready, it goes back into the assistant as context so a follow-up question is about it.
  const reviewed = useRef(new Set<number>());
  useEffect(() => {
    memo.jobs.forEach((j) => {
      if (j.phase !== 'review' || reviewed.current.has(j.id)) return;
      reviewed.current.add(j.id);
      if (!assistantContext.text) {
        const target: MemoTarget = { ...j.target };
        assistantContext.set(targetLabel(target), { memoTarget: target });
      }
    });
  }, [memo.jobs, assistantContext]);

  // ---- PowerPoint-style shortcuts. They act on the selected object; while you are typing, keys type as usual.
  const clipboard = useRef<MemoBlock | null>(null);
  const slideIndexOf = (id: string) => slides.findIndex((sl) => sl.id === id || !!findBlock(sl.blocks, id));

  /** Delete the selected block (a table is deleted whole; its cells only edit as text). */
  const deleteSelection = (sel: string) => {
    const blockId = ownerOf(sel);
    const i = slideIndexOf(blockId);
    if (i >= 0 && !sel.includes('@')) removeBlock(slides[i].id, blockId);
  };

  /** Put a copy of `block` (with fresh ids) right after `afterId`, or at the end of the slide in view. */
  const insertCopy = (block: MemoBlock, afterId: string | null) => {
    record();
    const copy = withFreshIds(block);
    const i = afterId ? slideIndexOf(afterId) : slides.findIndex((sl) => sl.id === activeSlide);
    if (i < 0) return;
    setSlides((all) =>
      all.map((s, si) =>
        si !== i ? s : { ...s, blocks: afterId && findBlock(s.blocks, afterId) ? insertAfter(s.blocks, afterId, copy) : [...s.blocks, copy] },
      ),
    );
    setSelected(copy.id);
  };

  /** Ctrl/Cmd+M: a new slide right after the one in view. */
  const addSlideAfterCurrent = () => {
    record();
    const id = nextId();
    const at = slides.findIndex((sl) => sl.id === activeSlide) + 1;
    setSlides((all) => [
      ...all.slice(0, at),
      { id, eyebrow: 'New slide', title: 'Untitled slide', blocks: [{ id: nextId(), kind: 'text', text: 'Click to start writing.' }] },
      ...all.slice(at),
    ]);
    setTimeout(() => goToSlide(id), 60);
  };

  const onShortcut = (e: KeyboardEvent) => {
    if (loadingId) return;
    const mod = e.metaKey || e.ctrlKey;
    const key = e.key.toLowerCase();
    const el = document.activeElement as HTMLElement | null;
    const typing = !!el && (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT' || el.isContentEditable);
    // Typing in the assistant (or anywhere outside the slides) is none of the memo's business.
    if (typing && !el?.closest(`[id^="${SLIDE_DOM_PREFIX}"]`)) return;
    const stop = () => e.preventDefault();

    if (mod && key === 'z') return (stop(), e.shiftKey ? restore(future, past) : restore(past, future));
    if (mod && key === 'y') return (stop(), restore(future, past));
    if (e.key === 'Escape') return selected ? setSelected(escapeTarget(slides, selected)) : clearSlideContext();

    if (typing) {
      // Bold / italic apply to the text block being edited.
      if (mod && (key === 'b' || key === 'i') && selected) {
        const i = slideIndexOf(selected);
        const block = i >= 0 ? findBlock(slides[i].blocks, selected) : null;
        if (block?.kind === 'text') {
          stop();
          editText(slides[i].id, block.id, key === 'b' ? { bold: !block.bold } : { italic: !block.italic });
        }
      }
      return;
    }

    if (e.ctrlKey && key === 'm') return (stop(), addSlideAfterCurrent());
    if (e.key === 'PageDown' || e.key === 'PageUp') {
      stop();
      const at = slides.findIndex((sl) => sl.id === activeSlide) + (e.key === 'PageDown' ? 1 : -1);
      if (slides[at]) goToSlide(slides[at].id);
      return;
    }
    if (mod && key === 'v' && clipboard.current) return (stop(), insertCopy(clipboard.current, selected ? ownerOf(selected) : null));
    if (!selected) return;

    const i = slideIndexOf(ownerOf(selected));
    const block = i >= 0 ? findBlock(slides[i].blocks, ownerOf(selected)) : null;
    if (e.key === 'Delete' || e.key === 'Backspace') return (stop(), deleteSelection(selected));
    if (mod && key === 'd' && block) return (stop(), insertCopy(block, block.id));
    if (mod && key === 'c' && block) return (stop(), (clipboard.current = block));
    if (e.key === 'Tab' && i >= 0) {
      stop();
      const order = flatBlocks(slides[i].blocks);
      const at = order.findIndex((b) => b.id === ownerOf(selected));
      const next = order[(at + (e.shiftKey ? -1 : 1) + order.length) % order.length];
      if (next) select(next.id);
    }
  };
  const shortcutRef = useRef(onShortcut);
  useEffect(() => {
    shortcutRef.current = onShortcut;
  });
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const onKey = (e: KeyboardEvent) => shortcutRef.current(e);
    window.addEventListener('keydown', onKey, true); // capture: RN-web inputs stop keydown from bubbling
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  // ---- Drag to reorder: pull a selected block by its gripper; a blue line shows where it will land.
  type Drag = { id: string; slideId: string; rowId: string | null; ids: string[]; to: number; line: { x: number; y: number; len: number } | null };
  const [drag, setDrag] = useState<Drag | null>(null);
  // The latest drag, for the pointer-up handler (it must not do its work inside a state updater).
  const dragNow = useRef<Drag | null>(null);
  useEffect(() => {
    dragNow.current = drag;
  }, [drag]);
  const startDrag = (id: string, x: number, y: number) => {
    const slide = slides.find((sl) => findBlock(sl.blocks, id));
    const sib = slide ? siblingsOf(slide.blocks, id) : null;
    if (!slide || !sib || sib.list.length < 2) return;
    const ids = sib.list.map((b) => b.id);
    setDrag({ id, slideId: slide.id, rowId: sib.rowId, ids, to: ids.indexOf(id), line: null });
    dropAt.current?.(x, y);
  };
  const dropAt = useRef<((x: number, y: number) => void) | null>(null);
  useEffect(() => {
    if (!drag || Platform.OS !== 'web') return;
    const across = !!drag.rowId; // blocks in a row move left/right, everything else up/down
    const rects = () => drag.ids.map((id) => document.getElementById(blockDomId(id))?.getBoundingClientRect() ?? null);
    const place = (x: number, y: number) => {
      const r = rects();
      let to = 0;
      r.forEach((b, i) => {
        if (b && (across ? x > b.left + b.width / 2 : y > b.top + b.height / 2)) to = i + 1;
      });
      const first = r.find(Boolean);
      const before = r[to - 1];
      const after = r[to];
      if (!first) return;
      const line = across
        ? { x: before && after ? (before.right + after.left) / 2 : before ? before.right + 4 : after!.left - 4, y: first.top, len: first.height }
        : { x: first.left, y: before && after ? (before.bottom + after.top) / 2 : before ? before.bottom + 4 : after!.top - 4, len: first.width };
      setDrag((d) => (d ? { ...d, to, line } : d));
    };
    dropAt.current = place;
    const onMove = (e: PointerEvent) => place(e.clientX, e.clientY);
    const finish = (commit: boolean) => {
      const d = dragNow.current;
      setDrag(null);
      if (!d || !commit) return;
      const from = d.ids.indexOf(d.id);
      if (d.to === from || d.to === from + 1) return;
      record();
      setSlides((all) =>
        all.map((sl) => {
          if (sl.id !== d.slideId) return sl;
          if (!d.rowId) return { ...sl, blocks: moveInList(sl.blocks, d.id, d.to) };
          return {
            ...sl,
            blocks: sl.blocks.map((b) => (b.id === d.rowId && b.kind === 'row' ? { ...b, blocks: moveInList(b.blocks, d.id, d.to) } : b)),
          };
        }),
      );
    };
    const onUp = () => finish(true);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        finish(false);
      }
    };
    setDragCursor(true);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('keydown', onKey, true);
    return () => {
      setDragCursor(false);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('keydown', onKey, true);
    };
    // Rebind only when a new drag starts; position updates come through setDrag.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drag?.id, drag?.slideId]);

  const removeSlide = (slideId: string) => {
    record();
    setSlides((all) => all.filter((s) => s.id !== slideId));
  };

  const setSlideOverflow = useCallback((slideId: string, px: number) => {
    setOverflow((o) => (Math.abs((o[slideId] ?? 0) - px) < 1 ? o : { ...o, [slideId]: px }));
  }, []);

  /** Tidy up: refresh the slide, then fix it by how far it overflows. */
  const startTidy = (slideId: string) => {
    record();
    setSelected(null);
    setLoadingId(slideId);
    setTimeout(() => {
      const over = overflow[slideId] ?? 0;
      setLoadingId(null);
      // The cover has no blocks to tighten or move: tidying it folds stray line breaks and blank lines back into its text.
      const cover = slides.find((sl) => sl.id === slideId)?.cover;
      if (cover) {
        const line = (t: string) => t.replace(/\s*\n+\s*/g, ' ').trim();
        const para = (t: string) => t.replace(/[ \t]*\n\s*\n+/g, '\n').trim();
        setSlides((all) =>
          all.map((sl) =>
            sl.id !== slideId || !sl.cover
              ? sl
              : {
                  ...sl,
                  eyebrow: line(sl.eyebrow),
                  title: line(sl.title),
                  cover: { stage: line(sl.cover.stage), summary: para(sl.cover.summary), note: line(sl.cover.note) },
                },
          ),
        );
        setToast(`Slide ${slideNumber(slides, slideId)} is tidied up.`);
        return;
      }
      const cleanCopy = (blocks: MemoBlock[]) =>
        blocks.map((b, k) => (b.kind === 'text' && k === 0 && b.text.length > 700 ? { ...b, text: TIDY_TEXT } : b));
      if (over <= TIGHTEN_LIMIT) {
        // Same slide: tidy the copy and tighten the spacing.
        setSlides((all) => all.map((s) => (s.id !== slideId ? s : { ...s, blocks: cleanCopy(s.blocks) })));
        setTightIds((ids) => (ids.includes(slideId) ? ids : [...ids, slideId]));
        setToast(`Slide ${slideNumber(slides, slideId)} is tidied up.`);
        return;
      }
      // New slide: the table moves to a copy of this slide's frame placed right below it.
      setSlides((all) => {
        const i = all.findIndex((s) => s.id === slideId);
        const src = all[i];
        const tables = src.blocks.filter((b) => b.kind === 'table');
        if (!tables.length) return all;
        const copy: MemoSlide = {
          id: nextId(),
          eyebrow: src.eyebrow,
          title: src.title,
          blocks: tables,
        };
        const out = [...all];
        out.splice(
          i,
          1,
          {
            ...src,
            blocks: cleanCopy(src.blocks.filter((b) => b.kind !== 'table')),
          },
          copy,
        );
        return out;
      });
      setToast(`Slide ${slideNumber(slides, slideId)} is tidied up, and a new slide has been added below the original.`);
    }, 1800);
  };

  /** A slide drawn as it is, for the review container and the compare view: nothing in it can be edited or selected. */
  const renderReadOnly = (sl: MemoSlide, i: number) => (
    <MemoEditContext.Provider key={sl.id} value={null}>
      <Slide
        index={i}
        slide={sl}
        switching={false}
        selected={null}
        onSelect={noopSelect}
        onSelectSlide={noopFn}
        onEdit={noopFn}
        onCellEdit={noopFn}
        onRemoveBlock={noopFn}
        onRemoveSlide={noopFn}
        loading={false}
        tight={false}
        onOverflow={noopFn}
        onTidy={noopFn}
        readOnly
      />
    </MemoEditContext.Provider>
  );

  return (
    <>
      {/* Docked, the slides start 12px after the 142px panel (Figma "Default - IC note"). */}
      <MemoEditContext.Provider value={{ selected, select, editField, startDrag, dragId: drag?.id ?? null }}>
        <View style={[styles.deck, docked && styles.deckDocked, transition(['padding-left'])]}>
          {slides.map((slide, i) => {
            const job = memo.jobFor(slide.id);
            if (job?.phase === 'review')
              return (
                <View key={slide.id} nativeID={slideDomId(slide.id)} style={styles.reviewWrap}>
                  <ReviewContainer
                    job={job}
                    index={i}
                    renderSlide={renderReadOnly}
                    selected={selectedSlideId === slide.id}
                    onSelect={() => {
                      setSelected(null);
                      selectSlide(slide.id);
                    }}
                  />
                </View>
              );
            return (
              <Slide
                key={slide.id}
                index={i}
                slide={slide}
                switching={switching}
                selected={selected}
                onSelect={select}
                onSelectSlide={() => {
                  setSelected(null);
                  selectSlide(slide.id);
                }}
                onCellEdit={(blockId, cell, value) => editCell(slide.id, blockId, cell, value)}
                onEdit={(blockId, patch) => editText(slide.id, blockId, patch)}
                onRemoveBlock={(blockId) => removeBlock(slide.id, blockId)}
                onRemoveSlide={() => removeSlide(slide.id)}
                loading={loadingId === slide.id}
                tight={tightIds.includes(slide.id)}
                onOverflow={(px) => setSlideOverflow(slide.id, px)}
                onTidy={() => startTidy(slide.id)}
                outlined={selectedSlideId === slide.id}
                working={job?.phase === 'working'}
              />
            );
          })}
        </View>
      </MemoEditContext.Provider>
      {railSlot &&
        createPortal(
          <SlideRail
            slides={slides.map((sl, i) => ({ id: sl.id, label: `Slide ${i + 1} - ${sl.eyebrow}` }))}
            activeId={activeSlide}
            onSelect={goToSlide}
            onAdd={addSlide}
            docked={docked}
            onToggleDock={() => setDocked((d) => !d)}
            renderThumb={(id) => {
              const i = slides.findIndex((sl) => sl.id === id);
              return <SlidePreview slide={slides[i]} index={i} />;
            }}
          />,
          railSlot,
        )}
      {drag?.line &&
        Platform.OS === 'web' &&
        createPortal(
          <View
            pointerEvents="none"
            style={[
              styles.dropLine,
              drag.rowId
                ? { left: drag.line.x - 1, top: drag.line.y, width: 2, height: drag.line.len }
                : { left: drag.line.x, top: drag.line.y - 1, width: drag.line.len, height: 2 },
            ]}
          />,
          document.body,
        )}
      <StatusDock
        toast={toast}
        working={memo.working.map((j) => ({ slideId: j.target.slideId, label: `Slide ${slideNumber(slides, j.target.slideId)}: ${j.target.slideTitle}` }))}
        onGo={goToSlide}
      />
    </>
  );
}

const noopFn = () => {};
const noopSelect = (_id: string | null) => {};

/** Slides are numbered from 1; slide 1 is the cover. */
function slideNumber(slides: MemoSlide[], id: string) {
  return slides.findIndex((s) => s.id === id) + 1;
}

type SlideProps = {
  index: number;
  slide: MemoSlide;
  switching: boolean;
  selected: string | null;
  onSelect: (id: string | null) => void;
  /** Click on the slide itself: the whole slide becomes the assistant's context. */
  onSelectSlide: () => void;
  onEdit: (blockId: string, patch: Partial<MemoText>) => void;
  onCellEdit: (blockId: string, cell: CellRef, value: string) => void;
  onRemoveBlock: (blockId: string) => void;
  onRemoveSlide: () => void;
  loading: boolean;
  tight: boolean;
  onOverflow: (px: number) => void;
  onTidy: () => void;
  /** The slide is selected as assistant context: outlined in blue. */
  outlined?: boolean;
  /** The assistant is rewriting it: blurred, locked, with a pill. */
  working?: boolean;
  /** Shown inside the review container or the compare view: no editing, no actions. */
  readOnly?: boolean;
};

function Slide({
  index,
  slide,
  switching,
  selected,
  onSelect,
  onSelectSlide,
  onEdit,
  onCellEdit,
  onRemoveBlock,
  onRemoveSlide,
  loading,
  tight,
  onOverflow,
  onTidy,
  outlined,
  working,
  readOnly,
}: SlideProps) {
  const locked = !!working || !!readOnly;
  // Pointer enter/leave bubble from everything inside the slide, so the hover holds while the pointer is on its blocks.
  const [hovered, setHovered] = useState(false);
  const dragId = useMemoEdit()?.dragId ?? null;
  const [width, setWidth] = useState(SLIDE_MAX);
  const [height, setHeight] = useState(0);
  const frame = Math.round(width * SLIDE_RATIO);
  const over = height > frame + 1 ? height - frame : 0;
  const onLayout = (e: LayoutChangeEvent) => {
    setWidth(e.nativeEvent.layout.width);
    setHeight(e.nativeEvent.layout.height);
  };
  useEffect(() => onOverflow(over), [over, onOverflow]);
  // Everything scales with the slide's width, as a real slide would, so the 16:9 frame always holds the same amount.
  const k = Math.min(1, width / SLIDE_MAX);
  const base = tight ? TIGHT : NORMAL;
  const unit = {
    font: base.font * k,
    line: base.line * k,
    gap: base.gap * k,
    k,
    tight,
  };
  // The cover is drawn on a 717px-wide Figma frame; c maps its numbers onto this slide.
  const c = width / COVER_W;

  return (
    <View
      nativeID={readOnly ? undefined : slideDomId(slide.id)}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      style={[styles.wrap, !readOnly && appear(index), leaving(switching)]}
    >
      {slide.cover ? (
        <Pressable
          onPress={onSelectSlide}
          disabled={locked}
          onLayout={onLayout}
          style={[styles.slide, styles.cover, { minHeight: frame, paddingHorizontal: 28 * c, paddingVertical: 24 * c }, locked && styles.noPointer]}
        >
          <CoverBackground />
          <View style={[loading && styles.coverLoading, transition(['opacity'])]}>
            <CoverContent index={index} slide={slide} c={c} />
          </View>
          {over > 0 && !loading && <OverflowZone dark frame={frame} onTidy={onTidy} />}
        </Pressable>
      ) : (
        <Pressable
          onPress={onSelectSlide}
          disabled={locked}
          onLayout={onLayout}
          style={[
            styles.slide,
            {
              minHeight: frame,
              paddingHorizontal: 24 * k,
              paddingTop: 16 * k,
              paddingBottom: 14 * k,
              gap: 12 * k,
            },
            locked && styles.noPointer,
          ]}
        >
          <View style={styles.header}>
            <View style={styles.eyebrowRow}>
              <Text style={styles.eyebrow}>{`Slide ${index + 1} - `}</Text>
              <Field owner={slide.id} path="eyebrow" value={slide.eyebrow} style={styles.eyebrow} />
            </View>
            <Field owner={slide.id} path="title" value={slide.title} style={styles.title} />
            <View style={styles.rule} />
          </View>

          <View style={[styles.body, { gap: unit.gap }]}>
            {slide.blocks.map(function render(block: MemoBlock): React.ReactNode {
              if (loading) return <Skeleton key={block.id} block={block} />;
              if (block.kind === 'row')
                return (
                  <View key={block.id} nativeID={blockDomId(block.id)} style={[styles.row, { gap: 16 * k }]}>
                    {block.blocks.map((child) => (
                      <View key={child.id} style={styles.rowCell}>
                        {render(child)}
                      </View>
                    ))}
                  </View>
                );
              return (
                <View key={block.id} nativeID={blockDomId(block.id)} style={[dragId === block.id && styles.dragging, transition(['opacity'])]}>
                  <Block
                    key={block.id}
                    block={block}
                    unit={unit}
                    selected={selected === block.id}
                    tableSel={selected === block.id ? { kind: 'table' } : selected?.startsWith(`${block.id}@`) ? parseTableSel(selected) : null}
                    onSelect={() => onSelect(block.id)}
                    onTableSelect={(t) => onSelect(tableSelId(block.id, t))}
                    onCellEdit={(c, v) => onCellEdit(block.id, c, v)}
                    onEdit={(patch) => onEdit(block.id, patch)}
                    onRemove={() => onRemoveBlock(block.id)}
                  />
                </View>
              );
            })}
          </View>

          {over > 0 && !loading && <OverflowZone frame={frame} onTidy={onTidy} />}
        </Pressable>
      )}

      {!locked && (
        <View pointerEvents="none" style={[styles.slideOutline, !outlined && styles.slideHover, { opacity: outlined || hovered ? 1 : 0 }, transition(['opacity'])]} />
      )}
      {working && <WorkingOverlay />}
      {!locked && <SlideActions onTidy={onTidy} onDelete={onRemoveSlide} />}
    </View>
  );
}

const NORMAL = { font: 11, line: 15, gap: 10 };
const COVER_W = 717;

/** Pine gradient behind the cover, dark at the top left (Figma 1522:8096). */
function CoverBackground() {
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Svg width="100%" height="100%" preserveAspectRatio="none" viewBox="0 0 100 100">
        <Defs>
          <LinearGradient id="cover" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={colors.pine900} />
            <Stop offset="1" stopColor={colors.pine700} />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100" height="100" fill="url(#cover)" />
      </Svg>
    </View>
  );
}

/** Slide 1: company name, deal stage, a short description and the confidentiality line, in white on pine. */
/** A slide drawn at full size and scaled down to a rail thumbnail; read-only. */
function SlidePreview({ slide, index }: { slide: MemoSlide; index: number }) {
  const unit = { ...NORMAL, k: 1, tight: false };
  const noop = () => {};
  const render = (block: MemoBlock): React.ReactNode =>
    block.kind === 'row' ? (
      <View key={block.id} style={[styles.row, { gap: 16 }]}>
        {block.blocks.map((child) => (
          <View key={child.id} style={styles.rowCell}>
            {render(child)}
          </View>
        ))}
      </View>
    ) : (
      <Block key={block.id} block={block} unit={unit} selected={false} onSelect={noop} onEdit={noop} onRemove={noop} />
    );
  return (
    <MemoEditContext.Provider value={null}>
      <View style={styles.preview}>
        {slide.cover ? (
          <View style={[styles.slide, styles.cover, styles.previewFill, { paddingHorizontal: 28 * (SLIDE_MAX / COVER_W) }]}>
            <CoverBackground />
            <CoverContent index={index} slide={slide} c={SLIDE_MAX / COVER_W} />
          </View>
        ) : (
          <View style={[styles.slide, styles.previewFill, { paddingHorizontal: 24, paddingTop: 16, paddingBottom: 14, gap: 12 }]}>
            <View style={styles.header}>
              <View style={styles.eyebrowRow}>
                <Text style={styles.eyebrow}>{`Slide ${index + 1} - `}</Text>
                <Field owner={slide.id} path="eyebrow" value={slide.eyebrow} style={styles.eyebrow} />
              </View>
              <Field owner={slide.id} path="title" value={slide.title} style={styles.title} />
              <View style={styles.rule} />
            </View>
            <View style={[styles.body, { gap: unit.gap }]}>{slide.blocks.map(render)}</View>
          </View>
        )}
      </View>
    </MemoEditContext.Provider>
  );
}

function CoverContent({ index, slide, c }: { index: number; slide: MemoSlide; c: number }) {
  const cover = slide.cover!;
  return (
    <View style={{ gap: 23 * c }}>
      <View style={{ gap: 7 * c }}>
        <View style={styles.eyebrowRow}>
          <Text style={[styles.coverEyebrow, { fontSize: 7.65 * c, lineHeight: 10 * c }]}>{`Slide ${index + 1} - `}</Text>
          <Field
            dark
            owner={slide.id}
            path="eyebrow"
            value={slide.eyebrow}
            style={[styles.coverEyebrow, { fontSize: 7.65 * c, lineHeight: 10 * c }]}
          />
        </View>
        <Field dark owner={slide.id} path="title" value={slide.title} style={[styles.coverTitle, { fontSize: 19 * c, lineHeight: 24 * c }]} />
      </View>
      <View style={styles.coverRule} />
      <View style={{ gap: 11 * c }}>
        <Field dark owner={slide.id} path="cover.stage" value={cover.stage} style={[styles.coverStage, { fontSize: 11.5 * c, lineHeight: 19 * c }]} />
        <Field
          dark
          owner={slide.id}
          path="cover.summary"
          value={cover.summary}
          style={[styles.coverSummary, { fontSize: 9.5 * c, lineHeight: 15.3 * c }]}
        />
        <View style={{ marginTop: 8 * c }}>
          <Field dark owner={slide.id} path="cover.note" value={cover.note} style={[styles.coverNote, { fontSize: 9.5 * c, lineHeight: 15.3 * c }]} />
        </View>
      </View>
    </View>
  );
}
const TIGHT = { font: 10, line: 14, gap: 8 };

/** The part of the slide beyond its 16:9 frame: shaded, with a dashed edge and the Tidy up pill. */
/**
 * `dark` is for the pine cover: a light wash would turn the green milky, so the overflow is dimmed with deep pine
 * instead and the dashed edge is light.
 */
function OverflowZone({ frame, onTidy, dark }: { frame: number; onTidy: () => void; dark?: boolean }) {
  return (
    <View pointerEvents="box-none" style={[styles.overflow, { top: frame }]}>
      <View pointerEvents="none" style={[styles.overflowTint, dark && styles.overflowTintDark]} />
      <View pointerEvents="none" style={[styles.overflowLine, dark && styles.overflowLineDark]} />
      <Pressable
        accessibilityRole="button"
        onPress={onTidy}
        style={({ pressed }) => [styles.tidyPill, dark && styles.tidyPillDark, pointer, press(pressed)]}
      >
        <Text style={styles.tidyText}>Content overflowing</Text>
        <View style={styles.pillDot} />
        <TidyIcon size={12} color={colors.white} />
        <Text style={styles.tidyAction}>Tidy up</Text>
      </Pressable>
    </View>
  );
}

type Unit = {
  font: number;
  line: number;
  gap: number;
  k: number;
  tight: boolean;
};

type BlockProps = {
  block: MemoBlock;
  unit: Unit;
  selected: boolean;
  /** For tables: what is selected inside the table (whole table, a column, a row or a cell). */
  tableSel?: TableSel | null;
  onTableSelect?: (sel: TableSel) => void;
  onCellEdit?: (cell: CellRef, value: string) => void;
  onSelect: () => void;
  onEdit: (patch: Partial<MemoText>) => void;
  onRemove: () => void;
};

/**
 * Every block behaves like an element in an HTML render: hover outlines it, click selects it and hands it to the
 * assistant as context. Text edits in place, table cells edit in place one at a time, and everything else (charts,
 * KPI tiles, pillars, timeline, callouts) is selected whole and changed through the assistant.
 */
function Block({ block, unit, selected, tableSel, onTableSelect, onCellEdit, onSelect, onEdit, onRemove }: BlockProps) {
  const k = unit.k;
  if (block.kind === 'row') return null;
  if (block.kind === 'text')
    return <EditableText block={block} unit={unit} selected={selected} onSelect={onSelect} onEdit={onEdit} onRemove={onRemove} />;
  const inner =
    block.kind === 'table' ? (
      <MemoTableBlock block={block} k={k} tight={unit.tight} sel={tableSel} onSelect={onTableSelect} onCellChange={onCellEdit} />
    ) : block.kind === 'chart' ? (
      <MemoChartBlock block={block} k={k} />
    ) : block.kind === 'kpis' ? (
      <MemoKpisBlock block={block} k={k} />
    ) : block.kind === 'bars' ? (
      <MemoBarsBlock block={block} k={k} />
    ) : block.kind === 'pillars' ? (
      <MemoPillarsBlock block={block} k={k} />
    ) : block.kind === 'timeline' ? (
      <MemoTimelineBlock block={block} k={k} />
    ) : (
      <MemoCalloutBlock block={block} k={k} />
    );
  return (
    <SelectableBlock id={block.id} table={block.kind === 'table'} selected={selected} onSelect={onSelect} onRemove={onRemove}>
      {inner}
    </SelectableBlock>
  );
}

/** Hover and selection chrome for a whole block: a blue outline drawn just outside it, so the layout never shifts. */
/**
 * Hover and selection chrome for a whole block. A clickable ring around the block selects it (for a table, the ring
 * between its edge and the outline selects the whole table); the blue outline shows on hover and when selected.
 */
function SelectableBlock({
  id,
  table,
  selected,
  onSelect,
  onRemove,
  children,
}: {
  id: string;
  table: boolean;
  selected: boolean;
  onSelect: () => void;
  onRemove: () => void;
  children: React.ReactNode;
}) {
  // Pointer enter/leave bubble from the cells and grips inside (Pressable hover would end on a nested Pressable).
  const [hovered, setHovered] = useState(false);
  const ring = table ? 14 : 6;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={table ? 'Select table' : 'Select block'}
      onPress={onSelect}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      style={[styles.selectable, { margin: -ring, padding: ring }, pointer]}
    >
      {children}
      <View
        pointerEvents="none"
        style={[
          styles.outline,
          {
            top: ring - (table ? 8 : 4),
            left: ring - (table ? 8 : 4),
            right: ring - (table ? 8 : 4),
            bottom: ring - (table ? 8 : 4),
            borderWidth: table ? 1.5 : 1,
          },
          { opacity: selected || hovered ? 1 : 0 },
          transition(['opacity']),
        ]}
      />
      {selected && <Gripper left={ring - (table ? 8 : 4)} blockId={id} />}
      {selected && (
        <DeleteChip label={table ? 'Delete table' : 'Delete block'} top={ring - (table ? 8 : 4)} right={ring - (table ? 8 : 4)} onPress={onRemove} />
      )}
    </Pressable>
  );
}

/**
 * The one action a selected table (or chart, KPI tile, timeline…) has: delete it. A dark chip pinned to the outline's
 * top-right corner, the same trash as the text toolbar. What these blocks say is changed through the whole slide.
 */
function DeleteChip({ label, top, right, onPress }: { label: string; top: number; right: number; onPress: () => void }) {
  const { hovered, handlers } = useHover();
  return (
    <View style={[styles.deleteChip, { top: top - 28, right }]}>
      <WithTooltip text={label} style={styles.deleteWrap}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={label}
          onPress={onPress}
          {...handlers}
          style={({ pressed }) => [styles.deleteButton, hovered && styles.toolButtonOn, transition(['background-color']), pointer, press(pressed)]}
        >
          <Glyph d={TRASH} color={colors.white} />
        </Pressable>
      </WithTooltip>
    </View>
  );
}

/**
 * The drag handle on a selected block (Figma 1715:73406): a 14×20 chip, #f5f7fa with a 1px #edeff3 edge and 2px
 * corners, holding six blue dots. It sits centred on the outline's left edge, half over the line. `left` is where that
 * edge is.
 */
function Gripper({ left, blockId }: { left: number; blockId: string }) {
  const edit = useMemoEdit();
  return (
    <View
      accessibilityLabel="Drag to move"
      onPointerDown={(e) => {
        const ne = e.nativeEvent as unknown as { clientX: number; clientY: number; preventDefault?: () => void };
        ne.preventDefault?.();
        edit?.startDrag?.(blockId, ne.clientX, ne.clientY);
      }}
      style={[styles.gripper, { left: left - 7 }, styles.grab]}
    >
      <Svg width={14} height={20} viewBox="0 0 14 20" style={styles.gripperDots}>
        {[0, 3, 6].flatMap((y) => [0, 3].map((x) => <Circle key={`${x}-${y}`} cx={4.7 + 0.81 + x} cy={6.2 + 0.81 + y} r={0.81} fill={EDIT_BLUE} />))}
      </Svg>
    </View>
  );
}

/**
 * A text block you edit where it sits. A plain Text always sets the layout (so the slide grows as you type) and a
 * transparent TextInput sits on top while the block is selected.
 */
function EditableText({ block, unit, selected, onSelect, onEdit, onRemove }: Omit<BlockProps, 'block'> & { block: MemoText }) {
  const { hovered, handlers } = useHover();
  const font = {
    fontSize: unit.font,
    lineHeight: unit.line,
    fontFamily: block.bold ? fonts.geistSemiBold : fonts.geistRegular,
    fontStyle: block.italic ? 'italic' : 'normal',
  } as const;
  return (
    <View style={styles.blockWrap}>
      {selected && <Toolbar block={block} onEdit={onEdit} onRemove={onRemove} />}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Edit text"
        onPress={editPress(block.id, selected, onSelect)}
        {...handlers}
        style={[
          styles.block,
          hovered && !selected && styles.blockHover,
          selected && styles.blockSelected,
          transition(['background-color', 'border-color']),
        ]}
      >
        {selected && <Gripper left={-1} blockId={block.id} />}
        <Text style={[styles.text, font, selected && { color: 'transparent' }]}>{block.text + '​'}</Text>
        {selected && (
          <TextInput
            autoFocus
            onFocus={caretToEnd}
            multiline
            scrollEnabled={false}
            value={block.text}
            onChangeText={(text) => onEdit({ text })}
            selectionColor={colors.pine700}
            style={[styles.text, font, styles.input]}
          />
        )}
      </Pressable>
    </View>
  );
}

/** Dark formatting bar above the selected block: bold, italic, bullets, delete. */
function Toolbar({ block, onEdit, onRemove }: { block: MemoText; onEdit: (p: Partial<MemoText>) => void; onRemove: () => void }) {
  return (
    <View style={styles.toolbar}>
      <ToolButton label="Bold" on={!!block.bold} onPress={() => onEdit({ bold: !block.bold })}>
        <Text style={styles.toolB}>B</Text>
      </ToolButton>
      <ToolButton label="Italic" on={!!block.italic} onPress={() => onEdit({ italic: !block.italic })}>
        <Text style={styles.toolI}>I</Text>
      </ToolButton>
      <ToolButton
        label="Bulleted list"
        onPress={() =>
          onEdit({
            text: block.text
              .split('\n')
              .map((l) => (l.startsWith('• ') ? l : `• ${l}`))
              .join('\n'),
          })
        }
      >
        <Glyph d={LIST} color={colors.white} />
      </ToolButton>
      <View style={styles.toolDivider} />
      <ToolButton label="Delete block" onPress={onRemove}>
        <Glyph d={TRASH} color={colors.white} />
      </ToolButton>
    </View>
  );
}

function ToolButton({ label, on, onPress, children }: { label: string; on?: boolean; onPress: () => void; children: React.ReactNode }) {
  const { hovered, handlers } = useHover();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      {...handlers}
      style={({ pressed }) => [styles.toolButton, (hovered || on) && styles.toolButtonOn, pointer, press(pressed)]}
    >
      {children}
    </Pressable>
  );
}

/** Grey bars standing in for the slide while Tidy up rebuilds it (Figma "loading state"). */
function Skeleton({ block }: { block: MemoBlock }) {
  const lines =
    block.kind === 'text' ? Math.min(6, Math.max(2, Math.ceil(block.text.length / 130))) : block.kind === 'table' || block.kind === 'row' ? 5 : 3;
  return (
    <View style={{ gap: 8 }}>
      {Array.from({ length: lines }, (_, i) => (
        <View key={i} style={[styles.skeleton, { width: i === lines - 1 ? '62%' : '100%' }]} />
      ))}
    </View>
  );
}

/** Comments, Tidy up, View sources and Delete, stacked to the right of each slide (Figma 1849:20422). */
function SlideActions({ onTidy, onDelete }: { onTidy: () => void; onDelete: () => void }) {
  return (
    <View style={styles.actions}>
      <SlideAction label="Comments" icon={<CommentIcon />} />
      <SlideAction label="Tidy up" icon={<TidyIcon />} onPress={onTidy} />
      <SlideAction label="View sources" icon={<SourceIcon />} />
      <SlideAction label="Delete slide" icon={<TrashIcon />} onPress={onDelete} />
    </View>
  );
}

function SlideAction({ label, icon, onPress }: { label: string; icon: React.ReactNode; onPress?: () => void }) {
  const { hovered, handlers } = useHover();
  return (
    <WithTooltip text={label} style={styles.actionWrap}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={onPress}
        {...handlers}
        style={({ pressed }) => [styles.actionButton, hovered && styles.actionHover, transition(['background-color']), pointer, press(pressed)]}
      >
        {icon}
      </Pressable>
    </WithTooltip>
  );
}

/* Slide action icons, drawn 1:1 from the Figma layers (16px, 1px stroke). */
const ICON = colors.slate600;
const CommentIcon = () => (
  <Svg width={16} height={16} viewBox="0 0 16 16" fill="none">
    <G transform="translate(2 2.25)">
      <Path
        d="M3.75 5.5a.25.25 0 1 1-.5 0 .25.25 0 0 1 .5 0Zm0 0H3.5m2.75 0a.25.25 0 1 1-.5 0 .25.25 0 0 1 .5 0Zm0 0H6m2.75 0a.25.25 0 1 1-.5 0 .25.25 0 0 1 .5 0Zm0 0H8.5M12 5.5C12 8.537 9.313 11 6 11c-.575 0-1.148-.075-1.703-.225a3.99 3.99 0 0 1-2.69.705 4.03 4.03 0 0 1-.317-.043c.33-.387.553-.852.652-1.35.06-.305-.089-.6-.311-.817C.62 8.285 0 6.96 0 5.5 0 2.463 2.687 0 6 0s6 2.463 6 5.5Z"
        stroke={ICON}
        strokeWidth={1}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </G>
  </Svg>
);
const TidyIcon = ({ color = ICON, size = 16 }: { color?: string; size?: number }) => (
  <Svg width={size} height={size} viewBox="0 0 16 16" fill="none">
    <G transform="translate(2.92 2.92)">
      <Path
        d="M7.615 1.166 8.495.286a.977.977 0 0 1 1.382 1.383L2.388 9.157a2.443 2.443 0 0 1-.989.589L0 10.163l.417-1.4a2.443 2.443 0 0 1 .589-.988l6.61-6.61Zm0 0L8.99 2.541"
        stroke={color}
        strokeWidth={1}
      />
    </G>
    <G transform="translate(1.4 1.4)">
      <Path
        d="M2.7 0c0 1.89.81 2.7 2.7 2.7-1.89 0-2.7.81-2.7 2.7 0-1.89-.81-2.7-2.7-2.7 1.89 0 2.7-.81 2.7-2.7Zm8.5 9.5c0 1.19.51 1.7 1.7 1.7-1.19 0-1.7.51-1.7 1.7 0-1.19-.51-1.7-1.7-1.7 1.19 0 1.7-.51 1.7-1.7Z"
        fill={color}
      />
    </G>
  </Svg>
);
const SourceIcon = () => (
  <Svg width={16} height={16} viewBox="0 0 16 16" fill="none">
    <G stroke={ICON} strokeWidth={1} strokeLinecap="round" strokeLinejoin="round">
      <Path
        transform="translate(3.2 2)"
        d="M0 5.4V1.2A1.2 1.2 0 0 1 1.2 0H6c.19 0 .378.037.554.11.176.072.335.179.47.314l2.152 2.152c.135.135.242.294.314.47.073.176.11.364.11.554v7.2a1.2 1.2 0 0 1-1.2 1.2H1.2A1.2 1.2 0 0 1 0 10.8V9a1.2 1.2 0 0 1 1.2-1.2h4.2"
      />
      <Path transform="translate(9.2 2)" d="M0 0v3a.6.6 0 0 0 .6.6h3" />
      <Path transform="translate(6.8 8)" d="M0 3.6 1.8 1.8 0 0" />
    </G>
  </Svg>
);
const TrashIcon = () => (
  <Svg width={16} height={16} viewBox="0 0 16 16" fill="none">
    <G transform="translate(2.92 2)">
      <Path
        d="m6.763 4.154-.213 5.538m-2.946 0-.213-5.538m6.134-1.975c.21.032.42.066.63.102m-.63-.102-.657 8.543a1.385 1.385 0 0 1-1.381 1.278H2.667a1.385 1.385 0 0 1-1.381-1.278L.629 2.179m8.896 0a32.94 32.94 0 0 0-2.141-.245M.629 2.179c-.21.031-.42.065-.629.101m.629-.101a32.94 32.94 0 0 1 2.14-.245m4.615 0v-.563c0-.726-.56-1.332-1.286-1.355a29.54 29.54 0 0 0-2.043 0c-.726.023-1.286.629-1.286 1.355v.563m4.615 0a29.952 29.952 0 0 0-4.615 0"
        stroke={ICON}
        strokeWidth={1}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </G>
  </Svg>
);

/* Heroicons (outline, 24 grid) for the text toolbar. */
const TRASH =
  'm14.74 9-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 0 0-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 0 0-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 0 0-7.5 0';
const LIST =
  'M8.25 6.75h12M8.25 12h12m-12 5.25h12M3.75 6.75h.007v.008H3.75V6.75Zm.375 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0ZM3.75 12h.007v.008H3.75V12Zm.375 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Zm-.375 5.25h.007v.008H3.75v-.008Zm.375 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Z';

function Glyph({ d, color, size = 16 }: { d: string; color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d={d} stroke={color} strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

const styles = StyleSheet.create({
  wrap: {
    width: '100%',
    maxWidth: SLIDE_MAX,
    alignSelf: 'center',
    position: 'relative',
  },
  slide: {
    backgroundColor: colors.white,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.slate200,
    paddingHorizontal: 24,
    paddingTop: 20,
    paddingBottom: 24,
    gap: 16,
    overflow: 'hidden',
  },
  cover: {
    borderWidth: 0,
    justifyContent: 'center',
    backgroundColor: colors.pine800,
  },
  coverEyebrow: {
    fontFamily: fonts.geistMedium,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
    color: 'rgba(255,255,255,0.8)',
  },
  coverTitle: {
    fontFamily: fonts.geistSemiBold,
    letterSpacing: 0.2,
    color: colors.white,
  },
  coverRule: { height: 1, backgroundColor: 'rgba(255,255,255,0.4)' },
  coverStage: {
    fontFamily: fonts.geistRegular,
    letterSpacing: 0.09,
    color: colors.white,
  },
  coverSummary: {
    fontFamily: fonts.geistRegular,
    letterSpacing: 0.07,
    color: 'rgba(255,255,255,0.8)',
  },
  coverNote: {
    fontFamily: fonts.geistRegular,
    letterSpacing: 0.07,
    color: colors.white,
  },
  header: { gap: 4 },
  dragging: { opacity: 0.4 },
  deleteChip: { position: 'absolute', zIndex: 6, padding: 2, borderRadius: 8, backgroundColor: colors.slate800 },
  deleteWrap: { width: 28, height: 28 },
  deleteButton: { width: 28, height: 28, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  noPointer: { pointerEvents: 'none' } as object,
  // The selected slide's edge: a 1.5px blue line over the card's own border (Figma 2195:14227).
  // Hover is the same edge, a hairline: it says "this whole slide can be picked" without competing with the selected state.
  slideHover: { borderWidth: 1, borderColor: REVIEW_BLUE },
  slideOutline: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: 8, borderWidth: 1.5, borderColor: REVIEW_BLUE },
  grab: { cursor: 'grab' } as object,
  dropLine: { position: 'fixed' as 'absolute', backgroundColor: EDIT_BLUE, borderRadius: 1, zIndex: 80 },
  coverLoading: { opacity: 0.35 },
  eyebrowRow: { flexDirection: 'row', alignItems: 'center' },
  deck: { alignSelf: 'stretch', alignItems: 'center', gap: 16 },
  reviewWrap: { width: '100%', maxWidth: SLIDE_MAX, alignSelf: 'center' },
  // Content starts 80px into the column; the docked panel ends 146px in (4 + 142), so 78 more puts the slides 12px after it.
  deckDocked: { paddingLeft: 78 },
  preview: {
    width: SLIDE_MAX,
    height: SLIDE_MAX * SLIDE_RATIO,
    transform: [{ scale: THUMB_W / SLIDE_MAX }],
    transformOrigin: 'top left',
  },
  previewFill: { flex: 1, borderWidth: 0, borderRadius: 0 },
  row: { flexDirection: 'row', alignItems: 'flex-start' },
  rowCell: { flex: 1, minWidth: 0 },
  eyebrow: {
    fontFamily: fonts.geistMedium,
    fontSize: 9,
    lineHeight: 12,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
    color: colors.slate500,
  },
  title: {
    fontFamily: fonts.geistSemiBold,
    fontSize: 18,
    lineHeight: 26,
    letterSpacing: 0.1,
    color: colors.pine800,
  },
  rule: { marginTop: 6, height: 1, backgroundColor: '#90bf89', opacity: 0.8 },
  body: {},
  blockWrap: { position: 'relative' },
  selectable: { position: 'relative', outlineStyle: 'none' } as object,
  outline: { position: 'absolute', borderColor: EDIT_BLUE, borderRadius: 4 },
  // The dots are measured from the chip's outer edge, so the drawing sits over the 1px border.
  gripperDots: { position: 'absolute', top: -1, left: -1 },
  gripper: {
    position: 'absolute',
    top: '50%',
    marginTop: -10,
    width: 14,
    height: 20,
    borderRadius: 2,
    borderWidth: 1,
    borderColor: '#edeff3',
    backgroundColor: colors.slate50,
    zIndex: 2,
  },
  block: {
    marginHorizontal: -8,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 2,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  blockHover: { borderColor: EDIT_BLUE, backgroundColor: EDIT_TINT },
  blockSelected: { borderColor: EDIT_BLUE, backgroundColor: EDIT_TINT },
  text: { color: colors.slate800, letterSpacing: 0.09, margin: 0, padding: 0 },
  input: {
    position: 'absolute',
    // The text underneath sizes the box, so it never needs to scroll: hide the textarea's scrollbar and resize grip.
    overflow: 'hidden',
    resize: 'none',
    scrollbarWidth: 'none',
    top: 4,
    left: 8,
    right: 8,
    bottom: 4,
    color: colors.slate800,
    backgroundColor: 'transparent',
    outlineStyle: 'none' as 'solid',
    borderWidth: 0,
  } as object,
  toolbar: {
    position: 'absolute',
    right: 0,
    top: -36,
    zIndex: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    padding: 4,
    borderRadius: 8,
    backgroundColor: colors.slate900,
  },
  toolButton: {
    width: 24,
    height: 24,
    borderRadius: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toolButtonOn: { backgroundColor: 'rgba(255,255,255,0.16)' },
  toolB: { fontFamily: fonts.geistSemiBold, fontSize: 12, color: colors.white },
  toolI: {
    fontFamily: fonts.geistRegular,
    fontStyle: 'italic',
    fontSize: 12,
    color: colors.white,
  },
  toolDivider: {
    width: 1,
    height: 14,
    marginHorizontal: 4,
    backgroundColor: 'rgba(255,255,255,0.24)',
  },
  skeleton: { height: 10, borderRadius: 4, backgroundColor: colors.slate100 },
  overflow: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  overflowTint: {
    ...StyleSheet.absoluteFill,
    backgroundColor: colors.slate100,
    opacity: 0.7,
  },
  overflowTintDark: { backgroundColor: colors.pine950, opacity: 0.55 },
  // On the cover the pine pill needs an edge to stand off the green.
  tidyPillDark: { borderWidth: 1, borderColor: 'rgba(255,255,255,0.28)' },
  overflowLineDark: { borderColor: 'rgba(255,255,255,0.5)' },
  overflowLine: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 0,
    borderTopWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.slate400,
  },
  tidyPill: {
    position: 'absolute',
    top: -12,
    right: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 24,
    paddingHorizontal: 10,
    borderRadius: 12,
    backgroundColor: colors.pine800,
  },
  tidyText: {
    fontFamily: fonts.geistMedium,
    fontSize: 11,
    lineHeight: 16,
    color: colors.white,
  },
  tidyAction: {
    fontFamily: fonts.geistMedium,
    fontSize: 11,
    lineHeight: 16,
    color: colors.white,
  },
  pillDot: {
    width: 3,
    height: 3,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.6)',
  },
  actions: { position: 'absolute', top: 0, right: -32, gap: 4, zIndex: 5 },
  actionWrap: { width: 28, height: 28 },
  actionButton: {
    width: 28,
    height: 28,
    borderRadius: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Figma 1715:68770: no fill at rest; a light fill only on hover.
  actionHover: { backgroundColor: colors.slate100 },
  toastLayer: {
    position: Platform.OS === 'web' ? ('fixed' as 'absolute') : 'absolute',
    left: 0,
    right: 0,
    bottom: 24,
    alignItems: 'center',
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
  toastIcon: { width: 20, height: 20, alignItems: 'center', justifyContent: 'center' },
  toastText: {
    fontFamily: fonts.geistMedium,
    fontSize: 12,
    lineHeight: 18,
    color: colors.white,
  },
});

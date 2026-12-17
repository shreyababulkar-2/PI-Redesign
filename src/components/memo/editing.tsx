import { createContext, useContext } from 'react';
import { Pressable, StyleSheet, Text, TextInput } from 'react-native';
import { colors } from '../../theme';
import { pointer } from '../../theme/cursor';
import { transition } from '../../theme/motion';
import { useHover } from '../../hooks/useHover';

/** Hover and selection share one blue (Figma 1715:68744): a 1px #3559e9 edge on a #f3f9fe tint, 4px corners. */
export const EDIT_BLUE = '#3559e9';
export const EDIT_TINT = '#f3f9fe';

/**
 * How slide content talks back to the memo. Every piece of text is a field addressed as `${owner}#${path}`, where
 * the owner is a slide or block id and the path points into it (e.g. `s4-kpis#items.2.value`). Without a provider
 * (the rail thumbnails) fields are read-only.
 */
export type MemoEdit = {
  selected: string | null;
  select: (id: string | null) => void;
  editField: (owner: string, path: string, value: string) => void;
  /** Start dragging a block by its gripper, from a window point. */
  startDrag?: (blockId: string, x: number, y: number) => void;
  /** The block being dragged, so it can fade while it moves. */
  dragId?: string | null;
};
export const MemoEditContext = createContext<MemoEdit | null>(null);

/**
 * Selected text on the pine cover: the browser's default highlight is pale, and white text on it can't be read. Text
 * selected in a cover input gets a translucent pale green behind white text instead (web only; added to the page once).
 */
if (typeof document !== 'undefined') {
  const style = (document.getElementById('memo-dark-selection') as HTMLStyleElement | null) ?? document.createElement('style');
  style.id = 'memo-dark-selection';
  // The same pale green as the light-slide highlight (pine-100), at low opacity so white text stays readable on it.
  style.textContent = '[data-memo-dark="true"]::selection { background: rgba(224, 248, 231, 0.28); color: #ffffff; }';
  if (!style.parentNode) document.head.appendChild(style);
}
export const useMemoEdit = () => useContext(MemoEditContext);

/**
 * Clicking into text, like a document editor. The text is plain until it is clicked, and only then does an input
 * appear over it, so the browser can't place the caret or select a word on its own. So: the first click notes where
 * in the text it landed and the input opens with the caret there; a second click within a moment selects the word.
 */
type InputLike = { value?: string; selectionStart?: number | null; setSelectionRange?: (a: number, b: number) => void };
let pendingCaret: number | null = null;
const lastPress = { at: 0, key: '' };
const DOUBLE_CLICK_MS = 450;

/** Character offset in the text under a window point (web). */
function offsetAtPoint(x: number, y: number): number | null {
  if (typeof document === 'undefined') return null;
  const doc = document as Document & {
    caretRangeFromPoint?: (x: number, y: number) => Range | null;
    caretPositionFromPoint?: (x: number, y: number) => { offset: number } | null;
  };
  const range = doc.caretRangeFromPoint?.(x, y);
  if (range) return range.startOffset;
  return doc.caretPositionFromPoint?.(x, y)?.offset ?? null;
}

/** Select the word around the caret. */
function selectWord(el: InputLike) {
  const v = el.value ?? '';
  let start = el.selectionStart ?? 0;
  let end = start;
  const isWord = (ch: string | undefined) => !!ch && /[\p{L}\p{N}_%₹'’.-]/u.test(ch);
  while (start > 0 && isWord(v[start - 1])) start--;
  while (end < v.length && isWord(v[end])) end++;
  el.setSelectionRange?.(start, end);
}

/**
 * Press handler for anything that opens text for editing. `key` identifies the text, `open` says whether its input is
 * already showing, and `select` opens it.
 */
export function editPress(key: string, open: boolean, select: () => void) {
  return (e: { nativeEvent: unknown }) => {
    const now = Date.now();
    const double = lastPress.key === key && now - lastPress.at < DOUBLE_CLICK_MS;
    lastPress.at = now;
    lastPress.key = key;
    if (open) {
      // The input is already there: a second click selects the word under the caret the browser just placed.
      if (double && typeof document !== 'undefined') selectWord(document.activeElement as unknown as InputLike);
      return;
    }
    const p = e.nativeEvent as { pageX?: number; pageY?: number };
    pendingCaret =
      p.pageX != null && p.pageY != null && typeof window !== 'undefined' ? offsetAtPoint(p.pageX - window.scrollX, p.pageY - window.scrollY) : null;
    select();
  };
}

/** onFocus for the input that just opened: put the caret where the click landed (or at the end). */
export const caretToEnd = (e: { target: unknown }) => {
  const el = e.target as InputLike;
  const len = el.value?.length ?? 0;
  const at = pendingCaret != null ? Math.min(pendingCaret, len) : len;
  pendingCaret = null;
  el.setSelectionRange?.(at, at);
};

type FieldProps = {
  owner: string;
  path: string;
  value: string;
  style: object | object[];
  /** On the dark cover: the same blue edge, with a faint white tint instead of the light blue fill (it would hide white text). */
  dark?: boolean;
};

/**
 * One editable piece of text, edited where it sits. Hover outlines it in blue; click selects it and opens a
 * TextInput laid exactly over the text, so the layout grows with what you type.
 */
export function Field({ owner, path, value, style, dark }: FieldProps) {
  const edit = useMemoEdit();
  const { hovered, handlers } = useHover();
  if (!edit) return <Text style={style}>{value}</Text>;
  const id = `${owner}#${path}`;
  const selected = edit.selected === id;
  const lit = hovered || selected;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Edit text"
      onPress={editPress(id, selected, () => edit.select(id))}
      {...handlers}
      style={[
        styles.field,
        lit && (dark ? styles.litDark : styles.lit),
        transition(['background-color', 'border-color']),
        pointer,
      ]}
    >
      <Text style={[style, selected && styles.hidden]}>{value + '​'}</Text>
      {selected && (
        <TextInput
          autoFocus
          onFocus={caretToEnd}
          multiline
          scrollEnabled={false}
          value={value}
          onChangeText={(v) => edit.editField(owner, path, v)}
          selectionColor={dark ? colors.white : colors.pine700}
          {...(dark ? ({ dataSet: { memoDark: 'true' } } as object) : null)}
          style={[style, styles.input]}
        />
      )}
    </Pressable>
  );
}

/** Read a value by dotted path ("items.2.value"). */
export function getPath(obj: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((o, key) => (o == null ? o : (o as Record<string, unknown>)[key]), obj);
}

/** Return a copy of `obj` with the value at the dotted path replaced; arrays stay arrays. */
export function setPath<T>(obj: T, path: string, value: unknown): T {
  const [head, ...rest] = path.split('.');
  const current = (obj as Record<string, unknown>)[head];
  const next = rest.length ? setPath(current, rest.join('.'), value) : value;
  if (Array.isArray(obj)) {
    const copy = [...obj];
    copy[Number(head)] = next;
    return copy as T;
  }
  return { ...(obj as object), [head]: next } as T;
}

const styles = StyleSheet.create({
  // Negative margins cancel the padding and border, so the outline sits around the text without moving it.
  field: {
    marginHorizontal: -5,
    marginVertical: -3,
    paddingHorizontal: 4,
    paddingVertical: 2,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  lit: { borderColor: EDIT_BLUE, backgroundColor: EDIT_TINT },
  litDark: { borderColor: EDIT_BLUE, backgroundColor: 'rgba(255,255,255,0.08)' },
  hidden: { color: 'transparent' },
  input: {
    position: 'absolute',
    // The text underneath sizes the box, so it never needs to scroll: hide the textarea's scrollbar and resize grip.
    overflow: 'hidden',
    resize: 'none',
    scrollbarWidth: 'none',
    top: 2,
    left: 4,
    right: 4,
    bottom: 2,
    padding: 0,
    margin: 0,
    borderWidth: 0,
    backgroundColor: 'transparent',
    outlineStyle: 'none',
  } as object,
});

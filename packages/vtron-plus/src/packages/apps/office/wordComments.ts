export interface CommentText {
  text: string;
  author: string;
  date: string;
  initials: string;
}
export interface WordCommentReply extends CommentText {
  id: string;
  parentId?: string;
}
export interface CommentThread extends CommentText {
  resolved: boolean;
  replies: WordCommentReply[];
}
export interface WordComment extends CommentThread {
  start: HTMLElement;
  end?: HTMLElement;
}
export const commentSelector = 'span[data-word-comment],span[data-word-comment-end]';

export function commentMarker(id: string, data?: CommentThread) {
  const marker = document.createElement('span');
  marker.contentEditable = 'false';
  if (data) {
    marker.dataset.wordComment = id;
    marker.dataset.author = data.author;
    marker.dataset.date = data.date;
    marker.dataset.initials = data.initials;
    if (data.resolved) marker.dataset.wordCommentResolved = '';
    if (data.replies.length) marker.dataset.wordCommentReplies = JSON.stringify(data.replies);
    marker.title = data.text;
    marker.tabIndex = 0;
    marker.setAttribute('role', 'button');
    marker.setAttribute('aria-label', '批注：' + data.text);
    // Blink inserts a line break when pasting an empty non-editable inline.
    const icon = document.createElement('i');
    icon.setAttribute('aria-hidden', 'true');
    marker.append(icon);
  } else {
    marker.dataset.wordCommentEnd = id;
    marker.setAttribute('aria-hidden', 'true');
  }
  return marker.outerHTML;
}
function commentReplies(value: string | undefined): WordCommentReply[] {
  if (!value) return [];
  try {
    const replies: unknown = JSON.parse(value);
    if (!Array.isArray(replies)) return [];
    const ids = new Set<string>();
    return replies.flatMap((reply) => {
      if (!reply || typeof reply.id !== 'string' || !reply.id || ids.has(reply.id) ||
          typeof reply.text !== 'string' || typeof reply.author !== 'string' ||
          typeof reply.date !== 'string' || typeof reply.initials !== 'string') return [];
      ids.add(reply.id);
      const { id, text, author, date, initials } = reply;
      const parentId = typeof reply.parentId === 'string' ? reply.parentId : undefined;
      return [{ id, text, author, date, initials, parentId }];
    });
  } catch {
    return [];
  }
}
export function commentText(node: HTMLElement): CommentThread {
  return {
    text: node.title,
    author: node.dataset.author || '',
    date: node.dataset.date || '',
    initials: node.dataset.initials || '',
    resolved: node.hasAttribute('data-word-comment-resolved'),
    replies: commentReplies(node.dataset.wordCommentReplies),
  };
}
export function wordComments(root: HTMLElement) {
  const all: WordComment[] = [];
  const pending = new Map<string, WordComment>();
  for (const marker of Array.from(root.querySelectorAll<HTMLElement>(commentSelector))) {
    if (marker.dataset.wordComment !== undefined) {
      const entry = { ...commentText(marker), start: marker };
      all.push(entry);
      pending.set(marker.dataset.wordComment, entry);
    } else {
      const key = marker.dataset.wordCommentEnd!;
      const entry = pending.get(key);
      if (entry) entry.end = marker;
      pending.delete(key);
    }
  }
  return all;
}

// Pair markers before reassigning IDs. A copied point or a partial range is
// independent of the original comment when pasted back into the same document.
export function rekeyComments(root: HTMLElement, makeId: (index: number) => string) {
  const records = wordComments(root);
  const ends = new Set<HTMLElement>();
  records.forEach((entry, i) => {
    const id = makeId(i);
    entry.start.dataset.wordComment = id;
    if (entry.end) {
      entry.end.dataset.wordCommentEnd = id;
      ends.add(entry.end);
    }
  });
  for (const end of Array.from(root.querySelectorAll<HTMLElement>('span[data-word-comment-end]')))
    if (!ends.has(end)) end.remove();
  return records;
}

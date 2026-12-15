import sanitizeHtml from 'sanitize-html';

export function sanitizeInput(input: unknown): string {
  if (typeof input !== 'string') return input as string;
  if (!input) return '';

  try {
    return sanitizeHtml(input, {
      allowedTags: [], // Disallow all HTML tags
      allowedAttributes: {},
      textFilter: function (text) {
        return text
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;');
      },
    });
  } catch {
    return input;
  }
}

// Dùng '!' làm escape char (ESCAPE '!') thay cho backslash: MySQL không chấp nhận
// string literal '\' (gây ER_PARSE_ERROR) nên mọi query LIKE/ESCAPE sẽ fail.
export function escapeLike(input: string): string {
  if (typeof input !== 'string') return input;
  return input.replace(/[!%_]/g, (m) => `!${m}`);
}

export function sanitizeObject<T>(obj: T): T {
  if (!obj || typeof obj !== 'object') return obj;

  const source = obj as Record<string, unknown>;
  const sanitized: Record<string, unknown> = Array.isArray(obj)
    ? ([] as unknown as Record<string, unknown>)
    : {};

  for (const key of Object.keys(source)) {
    const value = source[key];

    if (typeof value === 'string') {
      sanitized[key] = sanitizeInput(value);
    } else if (value && typeof value === 'object') {
      sanitized[key] = sanitizeObject(value);
    } else {
      sanitized[key] = value;
    }
  }

  return sanitized as T;
}

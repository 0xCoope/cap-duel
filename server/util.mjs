export class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export const dayOf = iso => iso.slice(0, 10);

export function weekStart(iso) {
  const date = new Date(iso);
  date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7);
  return date.toISOString().slice(0, 10) + 'T00:00:00.000Z';
}

export const daysBetween = (earlier, later) => (Date.parse(later) - Date.parse(earlier)) / 86400000;

export function transaction(db, action) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const value = action();
    db.exec('COMMIT');
    return value;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function shuffled(list) {
  const copy = [...list];
  if (copy.length < 2) return copy;
  const random = new Uint32Array(Math.min(copy.length - 1, 256));
  let cursor = random.length;
  for (let i = copy.length - 1; i > 0; i--) {
    const choices = i + 1;
    const bound = 0x100000000 - (0x100000000 % choices);
    // Discard the short tail to give each index the same probability.
    let sample;
    do {
      if (cursor === random.length) {
        crypto.getRandomValues(random);
        cursor = 0;
      }
      sample = random[cursor++];
    } while (sample >= bound);
    const j = sample % choices;
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function pagination(search) {
  function integer(name, fallback, min, max) {
    const value = search.get(name);
    if (value === null || value === '') return fallback;
    if (!/^\d+$/.test(value) || Number(value) < min || Number(value) > max) {
      throw new ApiError(400, 'invalid_page', 'Invalid pagination parameters.');
    }
    return Number(value);
  }
  return { offset: integer('offset', 0, 0, Number.MAX_SAFE_INTEGER), limit: integer('limit', 25, 1, 100) };
}

export function nextOffset(offset, limit, total) {
  return offset + limit < total ? offset + limit : null;
}

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export const fail = (status, message) => {
  throw new HttpError(status, message);
};

export function text(value, label, { min = 0, max = 200 } = {}) {
  const result = typeof value === 'string' ? value.trim() : '';
  if (result.length < min) fail(400, `${label}: ${min > 1 ? `legalább ${min} karakter kell` : 'kötelező kitölteni'}.`);
  if (result.length > max) fail(400, `${label}: legfeljebb ${max} karakter lehet.`);
  return result;
}

export function password(value) {
  if (typeof value !== 'string' || value.length < 8) fail(400, 'A jelszó legalább 8 karakter legyen.');
  // bcrypt ignores everything past 72 bytes
  if (Buffer.byteLength(value) > 72) fail(400, 'A jelszó túl hosszú.');
  return value;
}

export function username(value) {
  const result = text(value, 'Felhasználónév', { min: 3, max: 30 });
  if (!/^[\p{L}\p{N}._-]+$/u.test(result)) {
    fail(400, 'A felhasználónévben csak betű, szám, pont, kötőjel és aláhúzás lehet.');
  }
  return result;
}

export function date(value) {
  const valid =
    typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(Date.parse(value)) &&
    new Date(value).toISOString().startsWith(value);
  if (!valid) fail(400, 'Érvénytelen dátum.');
  return value;
}

export function optionalInt(value, label, min, max) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  if (!Number.isInteger(number) || number < min || number > max) {
    fail(400, `${label}: ${min} és ${max} közötti egész szám lehet.`);
  }
  return number;
}

export function exercises(value) {
  if (!Array.isArray(value) || value.length > 40) fail(400, 'Érvénytelen gyakorlatlista.');
  const seen = new Set();
  return value.map((item) => {
    const id = text(item?.id, 'Gyakorlat azonosító', { min: 1, max: 40 });
    if (seen.has(id)) fail(400, 'Ismétlődő gyakorlat azonosító.');
    seen.add(id);
    return {
      id,
      name: text(item.name, 'Gyakorlat neve', { min: 1, max: 80 }),
      sets: text(item.sets, 'Sorozat', { max: 12 }),
      reps: text(item.reps, 'Ismétlés', { max: 20 }),
      weight: text(item.weight, 'Súly', { max: 20 }),
      note: text(item.note, 'Megjegyzés', { max: 200 }),
    };
  });
}

export function ids(value) {
  if (!Array.isArray(value) || value.length > 500 || !value.every(Number.isInteger)) {
    fail(400, 'Érvénytelen kliens lista.');
  }
  return [...new Set(value)];
}

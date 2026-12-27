// All money is whole centavos. Text is parsed digit by digit, never with floating-point math.
export function parsePesos(text) {
  const clean = String(text ?? '').replace(/[₱,\s]/g, '');
  const m = /^(\d{0,11})(?:\.(\d{0,2}))?$/.exec(clean);
  if (!m || (!m[1] && !m[2])) return null;
  return Number(m[1] || 0) * 100 + Number((m[2] || '').padEnd(2, '0'));
}

export function centsToText(cents) {
  if (cents === null || cents === undefined) return '';
  const abs = Math.abs(cents);
  return `${cents < 0 ? '-' : ''}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

export function formatPeso(cents) {
  const [whole, dec] = centsToText(Math.abs(cents)).split('.');
  return `${cents < 0 ? '-' : ''}₱${whole.replace(/\B(?=(\d{3})+$)/g, ',')}.${dec}`;
}

// Splits by basis points (10000 = 100%). The leftover centavo goes to `extraTo` (the payer).
export function splitAmount(amount, shares, extraTo) {
  const out = {};
  let used = 0;
  for (const { user_id, bp } of shares) {
    out[user_id] = Math.floor((amount * bp) / 10000);
    used += out[user_id];
  }
  const receiver = extraTo in out ? extraTo : shares[0].user_id;
  out[receiver] += amount - used;
  return out;
}

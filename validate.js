// Server-side validation. Browser validation is only a convenience; this is the authority.
const isText = (v) => typeof v === 'string';
const clean = (v) => (isText(v) ? v.trim() : '');

export function luhn(digits) {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) { d *= 2; if (d > 9) d -= 9; }
    sum += d;
  }
  return sum % 10 === 0;
}

export const cardBrand = (n) =>
  /^4/.test(n) ? 'Visa' : /^(5[1-5]|2[2-7])/.test(n) ? 'Mastercard' : 'Card';

export const normalisePhone = (v) => (isText(v) ? v.replace(/[\s-]/g, '') : '');

export function validateOrder(body, menuById, now = new Date()) {
  const errors = {};
  const b = body && typeof body === 'object' ? body : {};

  const name = clean(b.name);
  if (!/^\p{L}[\p{L} .'-]{1,59}$/u.test(name)) errors.name = 'Enter your name (2–60 letters).';

  const phone = normalisePhone(b.phone);
  if (!/^01[0125]\d{8}$/.test(phone)) errors.phone = 'Enter an Egyptian mobile number, e.g. 01012345678.';

  const fulfilment = b.fulfilment;
  if (!['pickup', 'delivery'].includes(fulfilment)) errors.fulfilment = 'Choose pickup or delivery.';

  const address = clean(b.address);
  if (fulfilment === 'delivery' && (address.length < 10 || address.length > 200))
    errors.address = 'Delivery needs an address of 10–200 characters.';

  const notes = clean(b.notes);
  if (notes.length > 200) errors.notes = 'Notes can be at most 200 characters.';

  const paymentMethod = b.paymentMethod;
  if (!['cash', 'card'].includes(paymentMethod)) errors.paymentMethod = 'Choose cash or card.';

  let card = null;
  if (paymentMethod === 'card') {
    const number = isText(b.cardNumber) ? b.cardNumber.replace(/[\s-]/g, '') : '';
    if (!/^\d{13,19}$/.test(number) || !luhn(number)) errors.cardNumber = 'Card number is not valid.';
    const m = /^(0[1-9]|1[0-2])\/(\d{2})$/.exec(clean(b.cardExpiry));
    const expired = m && new Date(2000 + Number(m[2]), Number(m[1]), 1) <= now; // first day after expiry month
    if (!m || expired) errors.cardExpiry = 'Expiry must be MM/YY and not in the past.';
    if (!/^\d{3,4}$/.test(clean(b.cardCvv))) errors.cardCvv = 'CVV must be 3 or 4 digits.';
    if (!errors.cardNumber) card = { brand: cardBrand(number), last4: number.slice(-4) };
  }

  // Items: only {id, quantity} are read. Any price sent by the client is ignored.
  const lines = [];
  if (!Array.isArray(b.items) || b.items.length === 0 || b.items.length > 20) {
    errors.items = 'Your cart is empty.';
  } else {
    const seen = new Set();
    for (const it of b.items) {
      const item = it && menuById.get(it.id);
      if (!item) { errors.items = 'An item in your cart is not on the menu.'; break; }
      if (seen.has(it.id)) { errors.items = 'Each item may appear only once.'; break; }
      if (!Number.isInteger(it.quantity) || it.quantity < 1 || it.quantity > 10) {
        errors.items = 'Quantity must be a whole number from 1 to 10.'; break;
      }
      seen.add(it.id);
      lines.push({ id: item.id, name: item.name, unitPrice: item.price, quantity: it.quantity, lineTotal: item.price * it.quantity });
    }
  }

  return { errors, value: { name, phone, fulfilment, address: fulfilment === 'delivery' ? address : '', notes, paymentMethod, card, lines } };
}

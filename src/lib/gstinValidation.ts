const GSTIN_PATTERN = /^(?:0[1-9]|[1-2][0-9]|3[0-8]|97|99)[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const GSTIN_ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/** Checks the Indian GSTIN structure and its final mod-36 check character. */
export function isValidIndianGstinFormat(value: string): boolean {
  const gstin = value.trim().toUpperCase();
  if (!GSTIN_PATTERN.test(gstin)) return false;

  let sum = 0;
  let factor = 2;
  for (let index = 13; index >= 0; index -= 1) {
    const code = GSTIN_ALPHABET.indexOf(gstin[index]!);
    const product = code * factor;
    sum += Math.floor(product / 36) + (product % 36);
    factor = factor === 2 ? 1 : 2;
  }

  const checkCharacter = GSTIN_ALPHABET[(36 - (sum % 36)) % 36];
  return gstin[14] === checkCharacter;
}

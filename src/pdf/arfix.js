// Lam-alef ligatures come back from many producers with their two characters
// swapped ("والاتجاه" -> "واالتجاه", "الأولى" -> "األوىل"). The swap is
// recognisable: an alef immediately followed by alef/aleh/hamza-alef and then a
// lam. Only those three patterns are touched; ordinary "ال" is left alone.
const PAIRS = [
  ['اال', 'الا'],
  ['اإل', 'الإ'],
  ['األ', 'الأ'],
  ['اآل', 'الآ'],
  // alef maqsura + lam comes back swapped too ("على" -> "عىل", "إلى" -> "إىل")
  ['ىل', 'لى'],
];

export function fixArabicExtraction(text) {
  if (!text || !/[\u0600-\u06FF]/.test(text)) return text;
  let out = text;
  for (const [from, to] of PAIRS) out = out.split(from).join(to);
  return out;
}

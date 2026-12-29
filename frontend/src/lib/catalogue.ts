export const industries = {
  manufacturing: 'Manufacturing',
  pharmaceuticals: 'Pharmaceuticals',
  electrical: 'Electrical',
  groceries: 'Groceries',
  other: 'Other',
}

export type Industry = keyof typeof industries

// Examples only. A product's name or industry cannot establish its GST classification.
export const catalogue: Record<Industry, [string, string][]> = {
  manufacturing: [
    ['Hex bolts M10 × 50', 'Nos'], ['Hex nuts M10', 'Nos'],
    ['Flat washers M10', 'Nos'], ['Ball bearings 6204', 'Nos'],
  ],
  pharmaceuticals: [
    ['Disposable syringes 5 ml', 'Nos'], ['Sterile gauze', 'Pack'],
    ['Examination gloves', 'Box'], ['Cotton rolls', 'Nos'],
  ],
  electrical: [
    ['Copper cable 2.5 mm²', 'm'], ['MCB 16 A', 'Nos'],
    ['Relay 24 V', 'Nos'], ['Contactor 32 A', 'Nos'],
  ],
  groceries: [
    ['Rice', 'kg'], ['Sunflower oil', 'L'], ['Full cream milk', 'L'], ['Paneer', 'kg'],
  ],
  other: [
    ['A4 paper', 'Pack'], ['Packing tape', 'Roll'], ['Shipping cartons', 'Nos'],
  ],
}

export function exampleProduct(name: string | null, industry?: Industry) {
  return industry && catalogue[industry].find(([product]) => product === name)
}

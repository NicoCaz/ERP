// node scripts/test-product-matcher.ts (Node >= 22.6)
import assert from 'node:assert/strict';
import { matchProduct } from '../src/lib/server/inventory/matcher.ts';

const catalog = [
  { id: 'p1', name: 'Fernet Branca 750ml', sku: 'BRANCA-750', barcode: '7790001' },
  { id: 'p2', name: 'Cerveza Quilmes Clásica 1L', sku: 'QUILMES-1L', barcode: '7790002' },
  { id: 'p3', name: 'Coca Cola 2.25L Retornable', sku: 'COCA-225-RET', barcode: '7790003' },
  { id: 'p4', name: 'Vodka Smirnoff 700ml', sku: 'SMIRNOFF-700', barcode: '7790004' },
];

console.log('--- Ejecutando tests de Matcher ---');

// 1. Coincidencia exacta de nombre
const res1 = matchProduct('Fernet Branca 750ml', catalog);
assert.equal(res1.productId, 'p1', 'Debe machear p1 por nombre exacto');
console.log('✓ Test 1: Nombre exacto');

// 2. Coincidencia por SKU
const res2 = matchProduct('BRANCA-750', catalog);
assert.equal(res2.productId, 'p1', 'Debe machear p1 por SKU');
console.log('✓ Test 2: SKU exacto');

// 3. Coincidencia con mayúsculas y acentos normalizados
const res3 = matchProduct('CERVEZA QUILMES CLASICA 1L', catalog);
assert.equal(res3.productId, 'p2', 'Debe machear p2 normalizando tildes y mayúsculas');
console.log('✓ Test 3: Normalización de tildes y mayúsculas');

// 4. Coincidencia por tokens/palabras clave (ej: "QUILMES 1L")
const res4 = matchProduct('QUILMES 1L', catalog);
assert.equal(res4.productId, 'p2', 'Debe machear p2 con tokens');
console.log('✓ Test 4: Solapamiento de tokens');

// 5. Ítem que no existe en el catálogo
const res5 = matchProduct('VINO TINTO MALBEC RESERVA DESCONOCIDO 750', catalog);
assert.equal(res5.productId, null, 'No debe machear productos no existentes');
console.log('✓ Test 5: Producto no reconocido retorna null');

console.log('¡Todos los tests pasaron exitosamente!');

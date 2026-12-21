import { count } from '../format';

export const NO_CATEGORY = 'Sin Categoría';

export const products = (total: number) => count(total, 'producto', 'productos');
export const units = (quantity: number) => count(quantity, 'unidad', 'unidades');

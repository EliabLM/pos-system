import type { PaymentType } from '../generated/prisma/enums.js';
import type { BusinessType } from './business-type.js';

/**
 * What a new organization starts with, by giro (#357). Data only: the use case
 * that creates the organization writes it with the catalogue use cases.
 */
export interface InitialCatalog {
  categories: readonly { name: string; description: string }[];
  brands: readonly { name: string; description: string }[];
  unitMeasures: readonly { name: string; abbreviation: string }[];
}

/** The same for every giro. Without «Crédito»: sales reject it (#325). */
export const INITIAL_PAYMENT_METHODS: readonly { name: string; type: PaymentType }[] = [
  { name: 'Efectivo', type: 'CASH' },
  { name: 'Tarjeta', type: 'CARD' },
  { name: 'Cheque', type: 'CHECK' },
  { name: 'Transferencia', type: 'TRANSFER' },
  { name: 'Otro', type: 'OTHER' },
];

// Shoe store (sports footwear)
const FOOTWEAR_CATEGORIES = [
  { name: 'Calzado Hombre', description: 'Calzado deportivo para hombre' },
  { name: 'Calzado Mujer', description: 'Calzado deportivo para mujer' },
  { name: 'Calzado Niños', description: 'Calzado deportivo para niños' },
  { name: 'Zapatillas Running', description: 'Zapatillas especializadas para correr' },
  { name: 'Zapatillas Training', description: 'Zapatillas para entrenamiento y gimnasio' },
  { name: 'Zapatillas Basketball', description: 'Zapatillas de baloncesto' },
  { name: 'Zapatillas Fútbol', description: 'Guayos y zapatillas de fútbol' },
  { name: 'Zapatillas Casual', description: 'Calzado deportivo casual/lifestyle' },
  { name: 'Zapatillas Skateboarding', description: 'Zapatillas para skateboarding' },
  { name: 'Sandalias Deportivas', description: 'Sandalias y chancletas deportivas' },
] as const;

const FOOTWEAR_BRANDS = [
  { name: 'Nike', description: 'Marca estadounidense líder en calzado deportivo' },
  { name: 'Adidas', description: 'Marca alemana de calzado deportivo' },
  { name: 'Puma', description: 'Marca alemana de artículos deportivos' },
  { name: 'Reebok', description: 'Marca británica-estadounidense de calzado deportivo' },
  { name: 'New Balance', description: 'Marca estadounidense especializada en running' },
  { name: 'Asics', description: 'Marca japonesa especializada en calzado deportivo' },
  { name: 'Converse', description: 'Marca estadounidense icónica de zapatillas' },
  { name: 'Vans', description: 'Marca estadounidense de zapatillas skate' },
  { name: 'Under Armour', description: 'Marca estadounidense de ropa y calzado deportivo' },
  { name: 'Fila', description: 'Marca italiana de calzado deportivo' },
  { name: 'Skechers', description: 'Marca estadounidense de calzado lifestyle y deportivo' },
  { name: 'Jordan', description: 'Línea de Nike especializada en basketball' },
  { name: 'Mizuno', description: 'Marca japonesa especializada en calzado deportivo' },
  { name: 'Saucony', description: 'Marca estadounidense especializada en running' },
  { name: 'Brooks', description: 'Marca estadounidense especializada en running' },
  { name: 'Salomon', description: 'Marca francesa especializada en outdoor y trail' },
  { name: 'Hoka One One', description: 'Marca francesa especializada en running maximalista' },
  { name: 'On Running', description: 'Marca suiza de calzado de running premium' },
  { name: 'Crocs', description: 'Marca estadounidense de calzado cómodo' },
  { name: 'Timberland', description: 'Marca estadounidense de calzado outdoor y casual' },
] as const;

const FOOTWEAR_UNIT_MEASURES = [
  { name: 'Unidad', abbreviation: 'un' },
  { name: 'Par', abbreviation: 'par' },
  { name: 'Caja', abbreviation: 'cj' },
] as const;

// Liquor store
const LIQUOR_CATEGORIES = [
  { name: 'Whisky', description: 'Whisky escocés, irlandés, bourbon, etc.' },
  { name: 'Ron', description: 'Ron blanco, añejo, premium' },
  { name: 'Vodka', description: 'Vodka nacional e importado' },
  { name: 'Tequila', description: 'Tequila blanco, reposado, añejo' },
  { name: 'Ginebra', description: 'Ginebra dry, London dry, premium' },
  { name: 'Aguardiente', description: 'Aguardiente nacional' },
  { name: 'Cerveza Nacional', description: 'Cervezas nacionales' },
  { name: 'Cerveza Importada', description: 'Cervezas importadas' },
  { name: 'Vino Tinto', description: 'Vinos tintos nacionales e importados' },
  { name: 'Vino Blanco', description: 'Vinos blancos nacionales e importados' },
  { name: 'Vino Rosado', description: 'Vinos rosados' },
  { name: 'Champagne/Espumosos', description: 'Champagne y vinos espumosos' },
  { name: 'Licores', description: 'Licores cremosos y digestivos' },
  { name: 'Brandy/Cognac', description: 'Brandy y cognac' },
  { name: 'Aperitivos', description: 'Aperitivos y vermut' },
] as const;

const LIQUOR_BRANDS = [
  // Colombian
  { name: 'Aguardiente Antioqueño', description: 'Aguardiente colombiano' },
  { name: 'Ron Viejo de Caldas', description: 'Ron colombiano' },
  { name: 'Club Colombia', description: 'Cerveza premium colombiana' },
  { name: 'Poker', description: 'Cerveza colombiana' },
  { name: 'Aguila', description: 'Cerveza colombiana' },
  { name: 'Pilsen', description: 'Cerveza colombiana' },
  { name: 'Tres Cordilleras', description: 'Ron colombiano' },
  // International
  { name: 'Johnnie Walker', description: 'Whisky escocés' },
  { name: 'Jack Daniels', description: 'Whisky americano' },
  { name: 'Bacardi', description: 'Ron caribeño' },
  { name: 'Absolut', description: 'Vodka sueco' },
  { name: 'Smirnoff', description: 'Vodka' },
  { name: 'Jose Cuervo', description: 'Tequila mexicano' },
  { name: 'Heineken', description: 'Cerveza holandesa' },
  { name: 'Corona', description: 'Cerveza mexicana' },
  { name: 'Budweiser', description: 'Cerveza americana' },
  { name: 'Stella Artois', description: 'Cerveza belga' },
] as const;

const LIQUOR_UNIT_MEASURES = [
  { name: 'Botella', abbreviation: 'bot' },
  { name: 'Lata', abbreviation: 'lata' },
  { name: 'Litro', abbreviation: 'L' },
  { name: 'Mililitro', abbreviation: 'ml' },
  { name: 'Caja', abbreviation: 'cj' },
  { name: 'Six-pack', abbreviation: '6pk' },
  { name: 'Twelve-pack', abbreviation: '12pk' },
  { name: 'Docena', abbreviation: 'doc' },
  { name: 'Barril', abbreviation: 'barril' },
] as const;

export const INITIAL_CATALOGS: Record<BusinessType, InitialCatalog> = {
  liquor_store: { categories: LIQUOR_CATEGORIES, brands: LIQUOR_BRANDS, unitMeasures: LIQUOR_UNIT_MEASURES },
  shoe_store: { categories: FOOTWEAR_CATEGORIES, brands: FOOTWEAR_BRANDS, unitMeasures: FOOTWEAR_UNIT_MEASURES },
};

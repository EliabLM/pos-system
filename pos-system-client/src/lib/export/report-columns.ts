/**
 * Excel column headers of every report, keyed by the property of the exported
 * row. They use the wording of the on-screen table; reports without a table use
 * the labels of their lists and charts.
 */
export const REPORT_COLUMNS = {
  salesDetailed: {
    periodo: 'Período',
    ventas: 'Ventas',
    ingresos: 'Ingresos',
    costo: 'Costo',
    ganancia: 'Ganancia',
    margen: 'Margen',
  },
  salesByProduct: {
    producto: 'Producto',
    categoria: 'Categoría',
    unidad: 'Unidad',
    marca: 'Marca',
    // Liquor stores only
    volumen: 'Volumen',
    graduacion: 'Alcohol',
    // Shoe stores only
    talla: 'Talla',
    color: 'Color',
    cantidad: 'Cantidad',
    ingresos: 'Ingresos',
    ganancia: 'Ganancia',
    margen: 'Margen',
  },
  salesByCategory: {
    categoria: 'Categoría',
    ventas: 'Ventas',
    ingresos: 'Ingresos',
    ganancia: 'Ganancia',
    margen: 'Margen',
    porcentaje: '% Total',
  },
  salesByPayment: {
    metodo: 'Método',
    tipo: 'Tipo',
    transacciones: 'Transacciones',
    monto: 'Monto Total',
    ticketPromedio: 'Ticket Promedio',
    porcentaje: '% Total',
  },
  salesBySeller: {
    vendedor: 'Vendedor',
    ventas: 'Ventas',
    ingresos: 'Ingresos',
    ticketPromedio: 'Ticket Promedio',
    articulos: 'Artículos',
  },
  inventoryStockStatus: {
    producto: 'Producto',
    sku: 'SKU',
    unidad: 'Unidad',
    stock_actual: 'Stock actual',
    stock_minimo: 'Stock mínimo',
    costo: 'Costo',
    valor_stock: 'Valor en inventario',
    estado: 'Estado',
    categoria: 'Categoría',
    marca: 'Marca',
  },
  inventoryMovements: {
    fecha: 'Fecha',
    producto: 'Producto',
    tipo: 'Tipo',
    cantidad: 'Cantidad',
    stock_anterior: 'Stock anterior',
    stock_nuevo: 'Stock nuevo',
    razon: 'Razón',
    usuario: 'Usuario',
  },
  inventoryRotation: {
    producto: 'Producto',
    sku: 'SKU',
    stock_actual: 'Stock actual',
    total_vendido: 'Vendidos',
    tasa_rotacion: 'Tasa de rotación',
    dias_inventario: 'Días en inventario',
    clasificacion: 'Clasificación',
    categoria: 'Categoría',
    marca: 'Marca',
  },
  inventoryValuation: {
    producto: 'Producto',
    sku: 'SKU',
    stock_actual: 'Stock actual',
    costo_unitario: 'Costo unitario',
    valor_total: 'Valor total',
    categoria: 'Categoría',
    marca: 'Marca',
  },
  financialProfitLoss: {
    periodo: 'Período',
    ingresos: 'Ingresos',
    costo: 'Costo',
    ganancia_bruta: 'Ganancia Bruta',
    ganancia_neta: 'Ganancia Neta',
  },
  financialCashFlow: {
    periodo: 'Período',
    entradas: 'Entradas',
    salidas: 'Salidas',
    flujo_neto: 'Flujo Neto',
  },
  financialProfitability: {
    producto: 'Producto',
    unidades: 'Unidades',
    ingresos: 'Ingresos',
    costo: 'Costo',
    ganancia: 'Ganancia',
    margen: 'Margen',
  },
  customersTop: {
    cliente: 'Cliente',
    email: 'Email',
    compras: 'Compras',
    total: 'Total Gastado',
    ticket_promedio: 'Ticket Promedio',
    frecuencia: 'Frecuencia',
    ultima_compra: 'Última Compra',
  },
  customersSegments: {
    segmento: 'Segmento',
    clientes: 'Clientes',
    ingresos: 'Ingresos',
    promedio_gastado: 'Promedio Gastado',
    porcentaje: '% Ingresos',
  },
  customersRetention: {
    segmento: 'Segmento',
    clientes: 'Clientes',
    porcentaje: '% Total',
    promedio_gastado: 'Promedio Gastado',
    dias_ultima_compra: 'Días Última Compra',
  },
};

/** Row of a report: one value per column of its header set */
export type ReportRow<Report extends keyof typeof REPORT_COLUMNS> = Record<
  keyof (typeof REPORT_COLUMNS)[Report],
  string | number | null
>;

const money = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', minimumFractionDigits: 0 });

export const formatProfitLossMoney = (value: number): string => money.format(value);

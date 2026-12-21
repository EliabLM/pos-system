import React from 'react';
import ProductsList from './features/products-list';

const ProductsPage = async ({
  searchParams,
}: {
  searchParams: Promise<{ belowCost?: string }>;
}) => {
  const belowCost = (await searchParams).belowCost === 'true';

  return (
    <div className="flex flex-1 flex-col">
      <ProductsList key={String(belowCost)} initialBelowCostOnly={belowCost} />
    </div>
  );
};

export default ProductsPage;

import React from 'react';
import ProductAssetImage from './ProductAssetImage.jsx';
import './RecommendationProduct.css';

export default function RecommendationProduct({option,product,fitting,onOpen,showBrandOnly=false,imageAndNameOnly=false}) {
 const brand=product?.brand||option.brand;
 const country=product?.country||product?.countryOfOrigin||product?.specs?.country;
 const name=product?.family||option.model||product?.model||option.article;
 const photo=(imageAndNameOnly&&fitting?.thumbnailUrl)||product?.imageUrl||option.photo?.url;
 const content=<>
  {!imageAndNameOnly&&<span className="recommendation-product-brand">
   {!showBrandOnly&&product?.brandLogoUrl&&<ProductAssetImage src={product.brandLogoUrl} alt="" className="recommendation-product-logo"/>}
   {showBrandOnly?brand:[brand,country].filter(Boolean).join(' · ')}
  </span>}
  {photo&&<ProductAssetImage src={photo} alt="" className="recommendation-product-photo"/>}
  <strong>{name}</strong>
 </>;
 return onOpen?<button type="button" className="recommendation-product" aria-label={'View specification for '+name} onClick={onOpen}>{content}</button>:<div className="recommendation-product">{content}</div>;
}

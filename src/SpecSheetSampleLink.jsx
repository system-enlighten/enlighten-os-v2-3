import React from 'react';

export function sampleSheetPath(fitting={},product={}){
 const code=String(fitting?.fittingType||'').trim();
 const linear=/^(?:L[\d.]|ALP)/i.test(code)||
  /\b(?:linear|strip|profile)\b/i.test([fitting?.category,fitting?.type,product?.family].filter(Boolean).join(' '));
 return linear?'linear.pdf':'recessed.pdf';
}

export default function SpecSheetSampleLink({fitting,product}){
 return <a className="spec-sheet-sample-link" href={import.meta.env.BASE_URL+'spec-sheet-samples/'+sampleSheetPath(fitting,product)}
  target="_blank" rel="noopener noreferrer">Show sample</a>;
}

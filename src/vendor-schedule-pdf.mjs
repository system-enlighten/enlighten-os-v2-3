import helvetica from './invoice-assets/HelveticaNeue-Light.woff2?url';
import helveticaBold from './invoice-assets/HelveticaNeue-Bold.woff2?url';
import fixtureStyles from './FixtureSymbol.css?raw';

export function printVendorSchedule(paper){
 const heading=paper.querySelector('.luminaire-document-heading').cloneNode(true);
 const table=paper.querySelector('.vendor-design-table').cloneNode(true);
 const productColumn=table.querySelector('.vendor-manufacturer-products').cellIndex;
 table.querySelectorAll('col')[productColumn].remove();
 table.querySelectorAll('col').forEach((column,index)=>{column.style.width=[12,18,36,9,25][index]+'%';});
 for(const row of table.rows)row.deleteCell(productColumn);
 return printScheduleDocument(heading,table,'Luminaire Schedule');
}

export function printRecommendedProducts(paper){
 const heading=paper.querySelector('.luminaire-document-heading').cloneNode(true);
 const table=paper.querySelector('.recommended-products-table').cloneNode(true);
 const header=table.tHead.rows[0];
 const specificationColumn=header.querySelector('[data-print-omit]').cellIndex;
 header.cells[0].textContent='Approval';
 header.cells[0].removeAttribute('aria-label');
 header.deleteCell(specificationColumn);
 for(const body of table.tBodies)for(const row of body.rows){
  row.cells[0].textContent=row.cells[0].dataset.printStatus||'—';
  row.deleteCell(specificationColumn);
 }
 for(const row of table.tFoot.rows)row.cells[0].colSpan=header.cells.length-1;
 const columns=document.createElement('colgroup');
 for(const width of [9,10,16,8,27,14,7,9]){
  const column=document.createElement('col');
  column.style.width=width+'%';
  columns.append(column);
 }
 table.prepend(columns);
 return printScheduleDocument(heading,table,'Recommended Products');
}

function printScheduleDocument(heading,table,title){
 for(const image of [...heading.querySelectorAll('img'),...table.querySelectorAll('img')]){
  image.src=new URL(image.getAttribute('src'),document.baseURI).href;
  image.loading='eager';
 }
 const frame=document.createElement('iframe');
 frame.title='Print '+title;
 Object.assign(frame.style,{position:'fixed',width:'1px',height:'1px',border:'0',right:'0',bottom:'0'});
 return new Promise((resolve,reject)=>{
  frame.onload=async()=>{
   try{
    await frame.contentDocument.fonts.ready;
    const output=frame.contentWindow;
    output.addEventListener('afterprint',()=>frame.remove(),{once:true});
    output.focus();
    output.print();
    resolve();
   }catch(error){frame.remove();reject(error);}
  };
  const url=asset=>new URL(asset,document.baseURI).href;
  frame.srcdoc=`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title><style>
  @font-face{font-family:Sheet;src:url('${url(helvetica)}');font-weight:400}
  @font-face{font-family:Sheet;src:url('${url(helveticaBold)}');font-weight:700}
  @page{size:A4 landscape;margin:10mm}
  *{box-sizing:border-box;print-color-adjust:exact;-webkit-print-color-adjust:exact}
  body{margin:0;font:10pt/1.35 Sheet,Arial,sans-serif;color:#132237}
  header{border-top:3pt solid #b6f516;padding:10pt 0 6pt}
  h1,h2,p{margin:0 0 5pt}h1,h2{font-family:Sheet,Arial,sans-serif;color:#000}
  h1{text-transform:uppercase;font-size:23pt}h2{font-size:14pt}
  table{width:100%;table-layout:fixed;border-collapse:collapse;font-size:9pt}
  thead{display:table-header-group}tr{break-inside:avoid}
  th,td{border:.5pt solid #b6b6b6;padding:5pt;text-align:center;overflow-wrap:anywhere}
  th{background:#c7f51f}td:nth-child(3),td:last-child{text-align:left;white-space:pre-wrap}
  img{display:block;width:36pt;height:30pt;object-fit:contain;margin:0 auto 3pt}
  ${fixtureStyles}
  .technical-fixture-symbol{width:min(100%,36pt);margin-inline:auto}
  .technical-fixture-symbol > .technical-fixture-art{margin:0}
  small{display:block;color:#994c2f}
  .recommended-products-table td:nth-child(3),.recommended-products-table td:last-child{text-align:center}
  .recommended-products-table .recommendation-approved-row>td{background:#e5f3e9}
  .recommended-products-table .recommendation-approved-row>.recommended-brand-cell{background:#fff}
  .recommended-products-table .recommendation-product-photo{width:100%;height:36pt}
  .recommended-products-table .recommended-fitting-quantity{white-space:pre-line}
  .recommended-products-table .recommended-fitting-circuits{color:#535b64;font-size:8pt;margin-top:3pt}
  .recommended-products-table tfoot{display:table-row-group}
  .recommended-products-table tfoot th{background:#e7e5df}
  </style></head><body>${heading.outerHTML}${table.outerHTML}</body></html>`;
  document.body.append(frame);
 });
}

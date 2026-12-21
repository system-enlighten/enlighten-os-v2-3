export function mockupMail(record){
  const products=record.items.map(({article,brand,code,details,quantity,unit},index)=>
    `${index+1}. ${[brand,article,code&&`Fitting ${code}`,details].filter(Boolean).join(' · ')} — ${quantity} ${unit}`);
  const date=record.requiredBy;
  return {
    subject:`Mockup request · ${record.site}`,
    body:[
      'Hello Retina team,',
      'Please arrange the following products for a site mockup alongside the client presentation.',
      [`Site: ${record.site}`,record.siteStage&&`Construction stage: ${record.siteStage}`,
        date&&`Required by: ${date}`].filter(Boolean).join('\n'),
      products.join('\n'),
      record.notes,
      'Please confirm availability and when the products can be ready.',
      `Request reference: ${record.id}`,
      'Enlighten Designs'
    ].filter(Boolean).join('\n\n')
  };
}

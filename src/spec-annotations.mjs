export const sheetWidth=1123;
export const sheetHeight=794;
export const annotationLimit=40;
export const penPointLimit=160;
export const commentLimit=1000;
export const annotationTools=['line','arrow','rectangle','triangle','pen'];

export function normalizeSpecAnnotations(marks){
 if(!Array.isArray(marks)||marks.length>annotationLimit)throw Error('Use up to '+annotationLimit+' annotations per sheet.');
 const ids=new Set();
 return marks.map(mark=>{
  const {id,kind,points,comment=''}=mark||{};
  if(typeof id!=='string'||!/^[0-9a-f-]{36}$/i.test(id)||ids.has(id)||!annotationTools.includes(kind)||
     !Array.isArray(points)||points.length<2||points.length>(kind==='pen'?penPointLimit:2)||
     points.some(p=>!Array.isArray(p)||p.length!==2||p.some(n=>!Number.isInteger(n)||n<0||n>10000))||
     typeof comment!=='string'||comment.length>commentLimit){
   throw Error('A sheet annotation is invalid. Check the drawing and comment length.');
  }
  if(points.every(([x,y])=>x===points[0][0]&&y===points[0][1]))throw Error('Draw a larger annotation.');
  ids.add(id);
  return {id,kind,points,comment:comment.trim()};
 });
}

const clamp=(value,min,max)=>Math.min(max,Math.max(min,value));

export function frameValues(media){
 return {zoom:clamp(Number(media.zoom??1),1,5),x:clamp(Number(media.x??50),0,100),y:clamp(Number(media.y??50),0,100)};
}

// object-position and transform-origin use the same percentage, so the
// displayed overflow is positioned by that percentage at every zoom level.
export function reframeImage(media,frame,image,from,to,scale=1){
 const old=frameValues(media);
 const zoom=clamp(old.zoom*scale,1,5);
 const cover=Math.max(frame.width/image.width,frame.height/image.height);
 function position(size,natural,previous,start,end){
  if(zoom===old.zoom&&start===end)return previous;
  const base=natural*cover;
  const overflow=base*zoom-size;
  if(overflow<=0.01)return previous;
  const anchor=(base*old.zoom-size)*previous/100+start;
  return clamp((anchor*zoom/old.zoom-end)/overflow*100,0,100);
 }
 return {
  zoom,
  x:position(frame.width,image.width,old.x,from.x,to.x),
  y:position(frame.height,image.height,old.y,from.y,to.y),
 };
}

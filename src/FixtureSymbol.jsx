import React from 'react';
import icons from './technical-icon-map.json';
import fixtureBounds from './fixture-icon-bounds.json';
import './FixtureSymbol.css';

export default function FixtureSymbol({url,alt,onMissing}){
 const src=icons[url]||url;
 const bounds=fixtureBounds[src];
 let style;
 if(bounds){
  const [width,height,left,top,right,bottom]=bounds;
  const extent=Math.max(right-left,bottom-top);
  style={
   width:`${100*width/extent}%`,height:`${100*height/extent}%`,
   left:`${50-50*(left+right)/extent}%`,top:`${50-50*(top+bottom)/extent}%`,
  };
 }
 return <span className="technical-fixture-symbol"><img className="technical-fixture-art" src={src} alt={alt} onError={onMissing} style={style}/></span>;
}

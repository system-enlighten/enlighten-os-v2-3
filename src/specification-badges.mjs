import led from './spec-sheet-icons/led.png?inline';
import video from './spec-sheet-icons/video.png?inline';
import dali from './spec-sheet-icons/dali.png?inline';

export function specificationBadges(product,fitting={},showVideoGuide=false){
 const specs=product.specs||{},detail=specs.specSheet||{};
 const cutoff=detail.cutoffAngle||specs.cutoffAngle;
 const control=[specs.control,specs.dimming,detail.dimmingType].flat().filter(Boolean).join(' ');
 const compatibility=[detail.videoCompatible,specs.videoCompatible,detail.notes,product.notes];
 const videoCompatible=compatibility.some(value=>value===true||/^(yes|true)$/i.test(String(value))||
  /(?:^|[.;]\s*)video[ -]compatible\b/i.test(String(value)));
 return [
  {slot:'led',label:'LED',image:led},
  ...(fitting.iconUrl?[{slot:'fitting',label:'Fitting icon',image:fitting.iconUrl}]:[]),
  ...(cutoff?[{slot:'cutoff',label:'Cutoff',value:/^\d+(?:\.\d+)?$/.test(String(cutoff))?cutoff+'°':String(cutoff)}]:[]),
  ...(/\bDALI\b/i.test(control)?[{slot:'control',label:'DALI',image:dali}]:/\b0\s*(?:–|-|to)\s*10\s*(?:V|volts?)\b/i.test(control)?[{slot:'control',label:'Dimming',value:'0–10 V'}]:[]),
  ...(specs.ip?[{slot:'ip',label:'IP rating',value:String(specs.ip)}]:[]),
  ...(videoCompatible||showVideoGuide?[{slot:'video',label:'Video compatible',image:video,guide:!videoCompatible}]:[]),
 ];
}

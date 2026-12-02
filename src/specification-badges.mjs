import led from './spec-sheet-icons/led.png?inline';
import video from './spec-sheet-icons/video.png?inline';

export function specificationBadges(product,fitting={},showVideoGuide=false){
 const specs=product.specs||{},detail=specs.specSheet||{};
 const cutoff=detail.cutoffAngle||specs.cutoffAngle;
 const controls=[specs.control,specs.dimming,detail.dimmingType].flat().filter(Boolean);
 const controlText=controls.join(' ');
 const normalizedControls=[
  [/\b(?:on\s*[/–-]?\s*off|non[ -]dimmable)\b/i,'On/Off'],
  [/\bDALI(?:[- ]?2)?\b/i,'DALI'],
  [/\b0\s*(?:–|-|to)\s*10\s*(?:V|volts?)\b/i,'0–10 V'],
  [/\bTRIAC\b/i,'TRIAC'],
 ].filter(([pattern])=>pattern.test(controlText)).map(([,label])=>label);
 const control=normalizedControls.length?normalizedControls.join(' / '):[...new Set(controls)].join(' / ');
 const compatibility=[detail.videoCompatible,specs.videoCompatible,detail.notes,product.notes];
 const videoCompatible=compatibility.some(value=>value===true||/^(yes|true)$/i.test(String(value))||
  /(?:^|[.;]\s*)video[ -]compatible\b/i.test(String(value)));
 return [
  {slot:'led',label:'LED',image:led},
  ...(fitting.iconUrl?[{slot:'fitting',label:'Fitting icon',image:fitting.iconUrl}]:[]),
  ...(cutoff?[{slot:'cutoff',label:'Cutoff',value:/^\d+(?:\.\d+)?$/.test(String(cutoff))?cutoff+'°':String(cutoff)}]:[]),
  ...(control?[{slot:'control',label:'Control',value:control}]:[]),
  ...(specs.ip?[{slot:'ip',label:'IP rating',value:String(specs.ip)}]:[]),
  ...(videoCompatible||showVideoGuide?[{slot:'video',label:'Video compatible',image:video,guide:!videoCompatible}]:[]),
 ];
}

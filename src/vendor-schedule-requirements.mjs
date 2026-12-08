import {assessmentGroups} from './product-assessment.mjs';
import {vendorQuoteEligible} from './recommendations.mjs';

const fields=[
 ['Colour temperature',/^(CCT|COLOU?R(?: TEMPERATURE)?)$/i],
 ['CRI',/^CRI$/i],
 ['Beam angle / spread',/^(BEAM[ _|/-]*(?:ANGLE|SPREAD|DEG(?:REE)?S?)?(?:[ (°DEG)]*)?|OPTICS|DISTRIBUTION)$/i],
 ['Wattage',/^WATTAGE$/i],
 ['IP rating',/^IP(?:[ _-]*RATING)?$/i],
 ['Control',/^CONTROL$/i],
];
const clean=value=>String(value??'').trim().replace(/\s+/g,' ');
export function normalizedVendorIp(value){
 const rating=clean(value).toUpperCase().replace(/\s/g,'').replace(/^IP/,'');
 return rating==='<>'?'':rating;
}
export function vendorScheduleIpSuffix(headers){
 const column=headers.findIndex(header=>/^IP(?:RATING)?$/i.test(String(header).replace(/[^a-z]/gi,'')));
 return row=>'|IP:'+normalizedVendorIp(row[column]);
}
export function vendorScheduleGroups(design,assessment,products=[],includeLegacy=false){
 const options={includeMedia:false,includeRow:(index,id)=>vendorQuoteEligible(design,assessment,index,id)};
 const grouped=assessmentGroups(design,products,{...options,groupSuffix:vendorScheduleIpSuffix(design.headers)}).groups;
 if(includeLegacy)grouped.push(...assessmentGroups(design,products,options).groups);
 return grouped.filter(group=>assessment?.groups?.[group.id]?.recommendation?.status!=='approved');
}
function unique(values){
 const seen=new Set();
 return values.map(clean).filter(value=>{
  if(!value||/^(?:<>|[—–-])$/.test(value)||seen.has(value.toLowerCase()))return false;
  seen.add(value.toLowerCase());return true;
 });
}
export function designRequirements(data,group,related){
 const rows=group.sourceIndices.map(i=>data.rows[i]).filter(Boolean);
 const values=pattern=>unique(rows.flatMap(row=>data.headers.flatMap((header,i)=>pattern.test(clean(header))?[row[i]]:[])));
 const column=pattern=>data.headers.findIndex(header=>pattern.test(clean(header)));
 const surface=column(/^SURFACE$/i),mount=column(/^MOUNT(?:ING)?$/i);
 const mounting=unique(rows.map(row=>[row[surface],row[mount]].map(clean).filter(value=>value&&value!=='<>').join(' ')));
 const sections=[
  ['Design Intent',values(/^DESIGN[\s_.:/-]*INTENT$/i)],
  ['Applications',unique([...values(/^APPLICATIONS?$/i),...related.flatMap(row=>String(row.application||'').split(' / '))])],
  ['Lighting performance / CMF',unique(related.flatMap(row=>String(row.cmf||'').split(' / ')))],
  ['Surface / mount',mounting],
  ['Illuminance',unique(related.flatMap(row=>String(row.illuminance||'').split(' / ')))],
  ...fields.map(([label,pattern])=>[label,values(pattern)]),
 ];
 return sections.filter(([,items])=>items.length).map(([label,items])=>label+': '+items.join(' · ')).join('\n');
}
export function requirementSections(text){
 return String(text||'').split(/\r?\n/).filter(Boolean).map(line=>{
  const match=/^\s*(Design Intent|Applications?|Lighting performance \/ CMF|Illuminance|Surface \/ mount|Colour temperature|CRI|Optics \/ beam angle|Beam angle \/ optics|Beam angle \/ spread|Wattage|IP rating|Control)\s*:\s*(.*)$/.exec(line);
  return match?{label:match[1]==='Application'?'Applications':match[1],values:match[2].split(' · ')}:{label:'',values:[line]};
 });
}

export function requirementValues(sections,label){
 return unique(sections.filter(section=>section.label===label).flatMap(section=>section.values));
}

export function scheduleDesignIntent(requirements){
 const sections=requirementSections(requirements);
 const intent=requirementValues(sections,'Design Intent');
 return (intent.length?intent:requirementValues(sections,'Applications')).join(' · ');
}

// Format both structured requirements and older invitation snapshots.
export function requirementDescription(text){
 const groups={mount:[],power:[],flux:[],colour:[],beam:[],ip:[],control:[],cri:[],other:[]};
 const add=(key,value)=>groups[key].push(clean(value));
 const performance=value=>{
  const power=/\b0*(\d+(?:\.\d+)?)\s*W(?:\s*\/\s*M)?\b/ig;
  const flux=/\b0*(\d+(?:\.\d+)?)\s*(?:LUMENS?|LM)(?:\s*\/\s*M)?\b/ig;
  for(const match of value.matchAll(power))add('power',match[1]+' W'+(/\/\s*M/i.test(match[0])?'/m':''));
  for(const match of value.matchAll(flux))add('flux',match[1]+' lm'+(/\/\s*M/i.test(match[0])?'/m':''));
  const rest=clean(value.replace(power,'').replace(flux,'').replace(/^[,;\s]+|[,;\s]+$/g,''));
  if(rest)add('other',rest);
 };
 for(const {label,values} of requirementSections(text)){
  for(const value of values.flatMap(v=>v.split(' · '))){
   if(label==='Design Intent'||label==='Applications')continue;
   if(label==='Surface / mount'){add('mount',value);continue;}
   if(/beam|optics/i.test(label)){add('beam',value);continue;}
   if(label==='Colour temperature'){add('colour',value);continue;}
   if(label==='IP rating'){add('ip',value);continue;}
   if(label==='Control'){add('control',value);continue;}
   if(label==='CRI'){add('cri',value);continue;}
   if(label==='Wattage'&&/^\d+(?:\.\d+)?$/.test(value)){add('power',value+' W');continue;}
   if(/Wattage|Illuminance|CMF/.test(label)){performance(value);continue;}
   const tagged=/^(IP|CONTROL|COLOU?R(?: TEMPERATURE)?|CCT|CRI)\s*[: ]\s*(.+)$/i.exec(value);
   if(tagged){const key=tagged[1].toUpperCase();add(key==='IP'?'ip':key==='CONTROL'?'control':key==='CRI'?'cri':'colour',tagged[2]);}
   else if(/\d\s*(?:W|LM|LUMENS?)\b/i.test(value))performance(value);
   else if(/^\d{4}\s*K$/i.test(value))add('colour',value);
  }
 }
 const list=(key,format=v=>v)=>unique(groups[key].map(format)).join(', ');
 const sentence=value=>value?value.charAt(0).toUpperCase()+value.slice(1).replace(/[.]+$/,'')+'.':'';
 const mount=list('mount',v=>v.replace(/ceilling/ig,'ceiling').replace(/\b(surface|recessed|suspended)\b/ig,m=>m.toLowerCase()==='surface'?'surface-mounted':m.toLowerCase()).toLowerCase());
 const power=list('power'),flux=list('flux'),colour=list('colour',v=>v.replace(/\s*K$/i,' K'));
 const beam=list('beam',v=>/^\d+(?:\.\d+)?$/.test(v)?v+'°':v);
 const ip=list('ip',v=>/^\d+$/.test(v)?'IP'+v:v.replace(/^IP\s+IP/i,'IP').toUpperCase());
 const control=list('control',v=>/^on\s*\/\s*off$/i.test(v)?'on/off switching':v);
 return [
  [sentence(mount),sentence([power&&power+' LED',flux&&'luminous flux '+flux,colour&&'colour temperature '+colour].filter(Boolean).join(', ')),sentence(list('other'))].filter(Boolean).join(' '),
  [sentence(beam&&(/^[\d.,° ]+$/.test(beam)?'Beam angles ':'Beam spread ')+beam),sentence(ip&&'Degree of protection '+ip),sentence(list('cri')&&'CRI '+list('cri')),sentence(control)].filter(Boolean).join(' ')
 ].filter(Boolean);
}

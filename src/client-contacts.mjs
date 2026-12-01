export const CLIENT_RELATION_OPTIONS=[
 'Primary Client',
 'Spouse / Partner',
 'Son',
 'Daughter',
 'Parent',
 'Co-owner',
 'Family Member',
 'Client Team',
 'Other'
];

export const DEFAULT_FLOOR_OPTIONS=[
 'Basement',
 'Stilt Floor',
 'GF',
 '1F',
 '2F',
 '3F',
 'Terrace',
 'Facade',
 'Landscape'
];

export function isAdditionalClientRole(role){
 return String(role||'').startsWith('Owner:');
}

export function isClientRole(role){
 return role==='Owner'||isAdditionalClientRole(role);
}

export function extraClientRoles(contacts){
 return Object.keys(contacts||{}).filter(isAdditionalClientRole);
}

export function nextClientRoleKey(contacts){
 const existing=new Set(Object.keys(contacts||{}));
 let index=extraClientRoles(contacts).length+2;
 while(existing.has(`Owner:${index}`))index++;
 return `Owner:${index}`;
}

export function normalizeAssignedList(value){
 if(Array.isArray(value)){
  return [...new Set(value.map(v=>String(v??'').trim()).filter(Boolean))];
 }
 const raw=String(value??'').trim();
 if(!raw)return [];
 if(raw.startsWith('[')){
  try{
   const parsed=JSON.parse(raw);
   if(Array.isArray(parsed))return [...new Set(parsed.map(v=>String(v??'').trim()).filter(Boolean))];
  }catch{}
 }
 return [...new Set(raw.split(',').map(v=>v.trim()).filter(Boolean))];
}

export function projectFloorAndZoneOptions(project){
 const s=project?.scope||{};
 const defs=[
  ['basement','Basement'],['stilt_floor','Stilt Floor'],['gf','GF'],['1f','1F'],['2f','2F'],['3f','3F'],
  ['terrace','Terrace'],['facade','Facade'],['landscape','Landscape'],
  ['bath_elevation','Bath Elevation'],['wardrobe','Furniture'],['art_curation','Art Curation']
 ];
 const scopeFloors=defs.filter(([k])=>Boolean(s[k])).map(([,label])=>label);
 const rawRows=Array.isArray(project?.floorZones)&&project.floorZones.length
  ? project.floorZones
  : Object.entries(project?.zones||{}).map(([zoneCode,v],i)=>({zoneCode,floor:v?.floor||'',area:v?.room||'',seq:i+1}));
 const zoneFloors=rawRows.map(r=>String(r.floor||'').trim()).filter(Boolean);
 const floors=[...new Set([...scopeFloors,...zoneFloors])];
 const zones=rawRows
  .map(r=>({
   code:String(r.zoneCode||'').trim().toUpperCase(),
   floor:String(r.floor||'').trim(),
   area:String(r.area||r.room||'').trim(),
  }))
  .filter(z=>z.code)
  .map(z=>({
   ...z,
   label:z.area?(z.floor?`${z.code} | ${z.area} (${z.floor})`:`${z.code} | ${z.area}`):z.code,
  }));
 return {
  floors:floors.length?floors:DEFAULT_FLOOR_OPTIONS,
  hasProjectFloors:floors.length>0,
  zones,
 };
}

export function projectContactsMatch(expected, saved) {
 if (!Array.isArray(saved) || expected.length !== saved.length) return false;
 const byRole = new Map(saved.map(contact => [contact.role, contact]));
 const textFields = ['name', 'email', 'mobile', 'company', 'rating', 'relation'];
 const listFields = ['assignedFloors', 'assignedZones'];
 const text = value => String(value ?? '').trim();
 return expected.every(contact => {
  const actual = byRole.get(contact.role);
  return actual &&
   textFields.every(field => text(contact[field]) === text(actual[field])) &&
   (!contact.staffUserId || text(contact.staffUserId) === text(actual.staffUserId)) &&
   listFields.every(field =>
    JSON.stringify(normalizeAssignedList(contact[field]).sort()) ===
    JSON.stringify(normalizeAssignedList(actual[field]).sort())
   );
 });
}

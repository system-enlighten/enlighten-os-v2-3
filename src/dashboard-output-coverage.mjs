export const SHEET_DASHBOARD_WORK = [
  {label:'Finalise Controls',match:/control finalisation|finalise controls/i},
  {label:'Wall Elec Drawings',match:/wall electrical|lighting user interface/i,legacy:'wallElectrical'},
  {label:'Concept',match:/concept.*freeze|concept.*2d|initial concept/i,legacy:'concept'},
  {label:'FC Drawings',match:/false ceiling|fc corrections|^fc(?: drawings?)?$/i,legacy:'falseCeiling'},
  {label:'3D Renders',match:/night renders|^3d renders$/i,legacy:'renders3d'},
  {label:'Wiring Drawings',match:/lighting layout|wiring drawings|rcp\/flr\/cir/i,legacy:'light'},
  {label:'Documentation',match:/^documentation$|technical table \/ documentation|execution bundle.*gfc/i,legacy:'documentationBoq'},
  {label:'Bathroom Stone Drawings',scopeKey:'bath_elevation',match:/bathroom|bath elevation/i,legacy:'bathroomElevation'},
  {label:'Facade Elevation Drawings',scopeKey:'facade',match:/facade/i,legacy:'facadeElevation'},
  {label:'Furniture Drawings',scopeKey:'wardrobe',match:/furniture|joinery/i,legacy:'furniture'},
  {label:'Finalize Decorative Lighting',scopeKey:'art_curation',match:/decorative/i,legacy:'decorativeSelection'}
];

export function dashboardWiringStatus(status,{ceilingReceived,ceilingStatus}){
  return status||(ceilingReceived||ceilingStatus==='Completed'?'Pending':'');
}

const normalize=value=>String(value??'').trim().toLowerCase();
export const dashboardZoneKey=zone=>JSON.stringify([normalize(zone.floor),normalize(zone.area||zone.room)]);

// Saved zones have their own codes even when several zones use the same room label.
export function dashboardZoneRowKey(zone) {
  const code=normalize(zone.zoneCode||zone.cn);
  const id=normalize(zone.floorZoneId);
  return code?'code:'+code:id?'id:'+id:'room:'+dashboardZoneKey(zone);
}

export function dashboardZoneRows(project,confirmedZones) {
  const rows=Array.isArray(confirmedZones)?confirmedZones:project.floorZones??
    Object.entries(project.zones||{}).map(([zoneCode,zone])=>({zoneCode,...zone}));
  return [...new Map(rows.filter(zone=>zone?.floor&&(zone.area||zone.room))
    .map(zone=>[dashboardZoneRowKey(zone),zone])).values()];
}

export const dashboardDrawingStage=task=>{
  const title=String(task.parentTask||task.taskType||'').replace(/ · Revision \d+$/i,'').trim();
  return SHEET_DASHBOARD_WORK.find(column=>column.match.test(title))?.label||normalize(title);
};
export function recordedOutputCoverage(file) {
  try {
    const rows=JSON.parse(file.zoneCoverageJson||'[]');
    return Array.isArray(rows)?rows.filter(zone=>zone?.floor&&zone?.area):[];
  } catch {
    return [];
  }
}

export function dashboardOutputLinks(file) {
  if (Array.isArray(file.dashboardWorkCoverage)) return file.dashboardWorkCoverage;
  const coverage=recordedOutputCoverage(file);
  return file.linkedEntityId&&coverage.length?[{taskId:String(file.linkedEntityId),coverage}]:[];
}

export function dashboardOutputIndex(files) {
  const index=new Map();
  for (const file of files) {
    if (!/^(output|sent)$/i.test(String(file.direction))||file.trashed===true||normalize(file.trashed)==='true') continue;
    for (const {taskId,coverage} of dashboardOutputLinks(file)) {
      if (!index.has(taskId)) index.set(taskId,new Map());
      for (const zone of coverage) {
        const key=dashboardZoneKey(zone),prior=index.get(taskId).get(key);
        if (!prior||String(file.dashboardRecordedAt||file.uploadedAt)>String(prior.dashboardRecordedAt||prior.uploadedAt)) {
          index.get(taskId).set(key,file);
        }
      }
    }
  }
  return index;
}


// Drawing coverage belongs to a floor and area, even when the task spans several floors.
export function falseCeilingOutputByZone(files,tasks) {
  const ceilingTaskIds=new Set(tasks.filter(task=>dashboardDrawingStage(task)==='FC Drawings')
    .map(task=>String(task.designTaskId)));
  const byZone=new Map();
  for (const [taskId,coverage] of dashboardOutputIndex(files)) {
    for (const [zone,file] of coverage) {
      if (!ceilingTaskIds.has(String(taskId))&&dashboardDrawingStage({taskType:file.drawingType})!=='FC Drawings') continue;
      const prior=byZone.get(zone);
      if (!prior||String(file.dashboardRecordedAt||file.uploadedAt)>String(prior.dashboardRecordedAt||prior.uploadedAt)) byZone.set(zone,file);
    }
  }
  return byZone;
}

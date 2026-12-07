const fields = new Map([
  ['project','Project'],['site','Site'],['location','Site'],['milestone','Milestone'],
  ['floor','Floor'],['floors','Floor'],['visit date','Visit date'],['meeting date','Visit date'],
  ['visited by','Visited by'],['site visit time','Time'],['visit time','Time'],['meeting time','Time'],
  ['time','Time'],['participants','Participants'],['meeting format','Meeting format'],
]);

const sectionNames = new Map([
  ['visit summary',''],['meeting summary',''],['discussion','Discussion'],
  ['decisions','Decisions'],['action items','Action items'],['next steps','Next steps'],
]);

export function clientMeetingMinutes(meeting,project){
  const visit = new Map([
    ['Visit date',meeting.date],['Site',meeting.location || project.name],['Time',meeting.time],
    ['Meeting format',meeting.mode],['Participants',meeting.people === 'Shared meeting' ? '' : meeting.people],
  ]);
  const sections=new Map();
  function append(section,line){
    if(!sections.has(section))sections.set(section,[]);
    const items=sections.get(section);
    if(!items.includes(line))items.push(line);
  }
  let section='Discussion',inHeader=true;
  for(const raw of meeting.minutes||[]){
    const line=String(raw).trim().replace(/^(?:[-•*]|\d+[.)])\s+/,'');
    if(!line)continue;
    const title=line.replace(/:$/,'').toLowerCase();
    if(sectionNames.has(title)){
      section=sectionNames.get(title)||'Discussion';
      inHeader=!sectionNames.get(title);
      continue;
    }
    const field=/^([^:]+):\s*(.+)$/.exec(line);
    if(inHeader&&field&&fields.has(field[1].trim().toLowerCase())){
      visit.set(fields.get(field[1].trim().toLowerCase()),field[2].trim());
    }else{
      inHeader=false;
      append(section,line);
    }
  }
  for(const [section,items] of [['Decisions',meeting.decisions],['Action items',meeting.actions]]){
    for(const value of items||[]){
      const line=String(value).trim().replace(/^(?:[-•*]|\d+[.)])\s+/,'');
      if(line)append(section,line);
    }
  }
  return {visit:[...visit].filter(([,value])=>value),sections:[...sections]};
}

export const sunsetStages=[
 {minutes:0,color:'#F4D990',label:'0–5 min'},
 {minutes:5,color:'#F2BD75',label:'5–15 min'},
 {minutes:15,color:'#EE9D68',label:'15–30 min'},
 {minutes:30,color:'#E78C83',label:'30–60 min'},
 {minutes:60,color:'#CB9BC8',label:'60+ min'}
];
export function sunsetTimer(day,now=Date.now()){
 if(!day?.checkIn||day.checkOut||day.breakStart||day.timerRunning!==false)return null;
 const since=Date.parse(day.idleSince);
 if(!Number.isFinite(since))return null;
 const minutes=Math.max(0,(now-since)/60000);
 return {...sunsetStages.filter(stage=>minutes>=stage.minutes).at(-1),label:Math.floor(minutes)+' min without an active task timer'};
}

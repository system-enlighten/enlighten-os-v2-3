const effectiveDate='2026-12-02';
export const systemLateWarningCutoff='10:05';

export function payrollWorkDay(date){
 const day=new Date(date+'T00:00:00Z').getUTCDay();
 const current=date>=effectiveDate;
 return {
  arrival:current?'09:00':'10:00',
  highlightedDeparture:current?'19:00':'17:46',
  dayOff:day===0?'Sunday':date>='2026-12-01'&&day===6?'Saturday':'',
 };
}
